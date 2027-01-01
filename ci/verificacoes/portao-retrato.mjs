// BC-4 (PR 3; inventario no PR 5B; G.7 (b) no PR protegido 1; tabela e politica no PR 6B): portao do banco local. Compara o retrato do
// banco do PR com o retrato de referencia da CLI, com o calendario de vigencia, com o inventario
// esperado da D-2 (INV.X1) e com a lista do historico da CLI (I7), todos do commit base da main.
// Sem rede e sem banco: le so texto. O relatorio traz regra, linha da matriz e nome do
// objeto do catalogo; nunca valor de ambiente. Falha fechada em qualquer duvida.
import console from "node:console";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const TITULO = /^PR ([1-9][0-9]?)([A-Z]?): \S/;
const ID = /^(?:G|CFG|L[0-9])\.[0-9]+(?:\.[a-z])?$/;
const TIPOS = /^(?:config|versao|papel|membro|esquema|padrao|objeto|politica|funcao|extensao|banco)\|[ -~]*$/;
// I5: texto de USING e de WITH CHECK em hexadecimal minusculo, vazio quando nao ha expressao. A
// consulta do retrato traz os dois campos desde o PR 6B; linha politica em outro formato falha
// fechada.
const POLITICA = /^politica\|[a-z_][a-z0-9_]*\|[a-z_][a-z0-9_]*\|[^|]+\|(?:PERMISSIVE|RESTRICTIVE)\|(?:ALL|SELECT|INSERT|UPDATE|DELETE)\|[^|]*\|using=(?:[0-9a-f]{2})*\|check=(?:[0-9a-f]{2})*$/;
const NOMES = ["config-cli.txt", "retrato-antes.txt", "retrato-depois.txt"];
const LIMITE = 256 * 1024;
const INVENTARIO = "inventario-esperado-d2.jsonl";
const HISTORICO = "plataforma-historico-cli.txt";
const NOME = /^[a-z_][a-z0-9_]*$/;
const ACOES = { a: "INSERT", r: "SELECT", w: "UPDATE", d: "DELETE", D: "TRUNCATE", x: "REFERENCES", t: "TRIGGER", m: "MAINTAIN", X: "EXECUTE", U: "USAGE", C: "CREATE", c: "CONNECT", T: "TEMPORARY", s: "SET", A: "ALTER SYSTEM" };
const BOOLEANOS = ["login", "super", "bypass", "herda", "criadb", "criapapel", "replica"];
// I2 (95, item 6): sete tipos iniciais, chaves fechadas. Primeiro a identidade, depois os atributos.
const CHAVES = {
  papel: [["nome"], [...BOOLEANOS, "limite", "membro_de"]],
  esquema: [["nome"], ["dono", "concessoes"]],
  tabela: [["esquema", "nome"], ["dono", "rls", "forcado", "concessoes"]],
  funcao: [["esquema", "assinatura"], ["dono", "definidor", "search_path", "execute"]],
  politica: [["esquema", "tabela", "nome"], ["modo", "comando", "papeis", "using", "with_check"]],
  padrao: [["papel", "esquema", "tipo_objeto"], ["concessoes"]],
  banco: [["nome"], ["dono", "concessoes"]],
};
// Tipos que esta versao compara. Os outros tem o formato validado; em registro vigente, falham
// fechado ate o PR com letra que trouxer a comparacao deles. O PR 6B trouxe tabela e politica.
const COMPARADOS = new Set(["papel", "esquema", "padrao", "tabela", "politica"]);
const OBJETOS_PADRAO = new Set(["r", "S", "f", "T", "n", "L"]);
const COMANDOS = new Set(["ALL", "SELECT", "INSERT", "UPDATE", "DELETE"]);
// Padrao de fabrica do Postgres sem linha global: EXECUTE em funcao e USAGE em tipo para PUBLIC.
const FABRICA = { f: "EXECUTE", T: "USAGE" };
// G.7 (b) (105d, item 1; 106, D2.1 e D2.2): excecao nominal no B3. So o supabase_admin, e so com a
// linha identica a do retrato de referencia, sai da conta do superusuario; se for dono, tiver CREATE
// ou herdar de quem cria, segue no B3, e qualquer outro superusuario tambem. Funcao inesperada dele
// no ERP segue sobra em G.11. Risco no 106, D2.4: o padrao de fabrica dele nao e verificado antes.
const EXCECAO_B3 = "supabase_admin";
// A4 (a), 110c: somente o item papel postgres em L0.9 compara o concedente dos vinculos.
const A4 = { id: "L0.9", papel: "postgres" };
const CHAVES_VINCULO = ["admin", "herda", "set"];

function chaveVinculo(grupo, concedente) {
  return concedente === undefined ? grupo : `${grupo}|${concedente}`;
}

export function lerTitulo(titulo) {
  const m = TITULO.exec(titulo ?? "");
  if (!m) throw new Error("titulo fora do formato \"PR <n>: ...\" (letra maiuscula opcional depois do numero)");
  return { numero: Number(m[1]), letra: m[2] };
}

export function lerCalendario(texto) {
  const vigencia = new Map();
  texto.split("\n").forEach((bruta, i) => {
    const linha = bruta.replace(/\r$/, "");
    if (linha.trim() === "" || linha.startsWith("#")) return;
    const partes = linha.split("\t");
    if (partes.length !== 2 || !ID.test(partes[0]) || !/^[1-9][0-9]?$/.test(partes[1])) {
      throw new Error(`calendario: linha ${i + 1} fora do formato "ID<TAB>PR"`);
    }
    if (vigencia.has(partes[0])) throw new Error(`calendario: ${partes[0]} repetida na linha ${i + 1}`);
    vigencia.set(partes[0], Number(partes[1]));
  });
  if (vigencia.size === 0) throw new Error("calendario vazio");
  return vigencia;
}

export function lerRetrato(texto, nome) {
  const linhas = texto.split("\n").filter((l) => l !== "");
  linhas.forEach((l, i) => {
    if (!TIPOS.test(l)) throw new Error(`${nome}: linha ${i + 1} fora do formato do retrato`);
    if (l.startsWith("politica|") && !POLITICA.test(l)) throw new Error(`${nome}: linha ${i + 1} politica fora do formato do I5`);
  });
  const conjunto = new Set(linhas);
  if (conjunto.size !== linhas.length) throw new Error(`${nome}: linha repetida`);
  return conjunto;
}

function diferenca(a, b) {
  return [...a].filter((x) => !b.has(x)).sort();
}

function exatas(obj, chaves, onde) {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) throw new Error(`${onde}: esperado objeto JSON`);
  const tem = Object.keys(obj).sort().join(",");
  const quer = [...chaves].sort().join(",");
  if (tem !== quer) throw new Error(`${onde}: chaves [${tem}], esperado [${quer}] (I2)`);
}

function nome(v, onde, { nulo = false, estrela = false } = {}) {
  if (nulo && v === null) return;
  if (estrela && v === "*") return;
  if (typeof v !== "string" || !NOME.test(v)) throw new Error(`${onde}: nome fora do formato`);
}

function booleano(v, onde, nulo) {
  if (nulo && v === null) return;
  if (typeof v !== "boolean") throw new Error(`${onde}: esperado true ou false`);
}

function textoOuNulo(v, onde) {
  if (v !== null && typeof v !== "string") throw new Error(`${onde}: esperado texto ou null`);
}

function validarConcessoes(v, onde) {
  if (!Array.isArray(v)) throw new Error(`${onde}: concessoes fora de lista`);
  const vistas = new Set();
  for (const c of v) {
    exatas(c, ["papel", "acao", "conceder"], `${onde}, concessao`);
    if (c.papel !== "PUBLIC") nome(c.papel, `${onde}, concessao`);
    if (!Object.values(ACOES).includes(c.acao)) throw new Error(`${onde}: acao ${String(c.acao)} desconhecida`);
    booleano(c.conceder, `${onde}, conceder`, false);
    const k = `${c.papel}|${c.acao}`;
    if (vistas.has(k)) throw new Error(`${onde}: concessao repetida ${k}`);
    vistas.add(k);
  }
}

// I1: so "limite" aceita a faixa {"minimo": n}; em qualquer outro atributo, formato invalido.
function validarPapel(a, onde, a4) {
  for (const k of BOOLEANOS) booleano(a[k], `${onde}, ${k}`, true);
  const l = a.limite;
  if (l !== null && !(Number.isInteger(l) && l >= -1)) {
    exatas(l, ["minimo"], `${onde}, limite`);
    if (!Number.isInteger(l.minimo) || l.minimo < 0) throw new Error(`${onde}: limite.minimo fora do formato (I1)`);
  }
  if (a4 && (!Array.isArray(a.membro_de) || a.membro_de.length === 0)) throw new Error(`${onde}: A4 exige membro_de nao vazio`);
  if (a.membro_de === null) return;
  if (!Array.isArray(a.membro_de)) throw new Error(`${onde}: membro_de fora de lista`);
  const vistos = new Set();
  for (const m of a.membro_de) {
    exatas(m, ["grupo", ...CHAVES_VINCULO, ...(a4 ? ["concedente"] : [])], `${onde}, membro_de`);
    nome(m.grupo, `${onde}, membro_de`);
    if (a4) nome(m.concedente, `${onde}, membro_de.concedente`);
    for (const k of CHAVES_VINCULO) booleano(m[k], `${onde}, membro_de.${k}`, false);
    const k = chaveVinculo(m.grupo, a4 ? m.concedente : undefined);
    if (vistos.has(k)) throw new Error(`${onde}: membro_de repetido ${k}`);
    vistos.add(k);
  }
}

// Atributos por tipo, tambem dos registros ainda nao vigentes. null e "nao fixado neste registro".
function validarAtributos(t, a, onde, a4) {
  if (t === "papel") return validarPapel(a, onde, a4);
  if (t === "padrao") return validarConcessoes(a.concessoes, onde);
  if (t === "politica") {
    if (a.modo !== null && a.modo !== "PERMISSIVE" && a.modo !== "RESTRICTIVE") throw new Error(`${onde}: modo fora do formato`);
    if (a.comando !== null && !COMANDOS.has(a.comando)) throw new Error(`${onde}: comando fora do formato`);
    if (a.papeis !== null) {
      if (!Array.isArray(a.papeis)) throw new Error(`${onde}: papeis fora de lista`);
      for (const p of a.papeis) if (p !== "PUBLIC") nome(p, `${onde}, papeis`);
      if (new Set(a.papeis).size !== a.papeis.length) throw new Error(`${onde}: papel repetido na politica`);
    }
    textoOuNulo(a.using, `${onde}, using`);
    textoOuNulo(a.with_check, `${onde}, with_check`);
    return undefined;
  }
  nome(a.dono, `${onde}, dono`, { nulo: true });
  if (t === "funcao") {
    booleano(a.definidor, `${onde}, definidor`, true);
    textoOuNulo(a.search_path, `${onde}, search_path`);
    return validarConcessoes(a.execute, onde);
  }
  if (t === "tabela") {
    booleano(a.rls, `${onde}, rls`, true);
    booleano(a.forcado, `${onde}, forcado`, true);
  }
  return validarConcessoes(a.concessoes, onde);
}

function chaveItem(it) {
  return `${it.tipo}|${CHAVES[it.tipo][0].map((k) => it.identidade[k]).join("|")}`;
}

function validarItem(it, onde, a4) {
  exatas(it, ["tipo", "identidade", "presenca", "atributos"], onde);
  const chaves = CHAVES[it.tipo];
  if (!chaves) throw new Error(`${onde}: tipo ${String(it.tipo)} fora da lista fechada (I2)`);
  exatas(it.identidade, chaves[0], `${onde}, identidade`);
  if (a4 && (it.tipo !== "papel" || it.identidade.nome !== A4.papel || it.presenca !== "presente")) {
    throw new Error(`${onde}: ${A4.id} exige o item papel ${A4.papel} presente`);
  }
  for (const k of chaves[0]) {
    const v = it.identidade[k];
    if (it.tipo === "padrao" && k === "tipo_objeto") {
      if (!OBJETOS_PADRAO.has(v)) throw new Error(`${onde}: tipo_objeto fora do formato`);
    } else if (it.tipo === "funcao" && k === "assinatura") {
      if (typeof v !== "string" || v === "") throw new Error(`${onde}: assinatura fora do formato`);
    } else {
      nome(v, `${onde}, identidade.${k}`, { estrela: it.tipo === "padrao" && k === "esquema" });
    }
  }
  if (it.presenca === "ausente") {
    exatas(it.atributos, [], `${onde}, atributos de item ausente`);
  } else if (it.presenca === "presente") {
    exatas(it.atributos, chaves[1], `${onde}, atributos`);
    validarAtributos(it.tipo, it.atributos, onde, a4);
  } else {
    throw new Error(`${onde}: presenca fora de "presente" ou "ausente"`);
  }
  return chaveItem(it);
}

// I10: ASCII imprimivel com LF, um registro por linha, sem linha vazia nem comentario; ID do
// calendario, sem registro G (I8), sem repeticao. Valida tambem os registros ainda nao vigentes.
export function lerInventario(texto, vigencia) {
  if (!/^[\x20-\x7e\n]*$/.test(texto)) throw new Error("inventario: fora de ASCII imprimivel com LF (I10)");
  if (texto === "" || !texto.endsWith("\n")) throw new Error("inventario: vazio ou sem LF no fim (I10)");
  const registros = new Map();
  texto.slice(0, -1).split("\n").forEach((linha, i) => {
    const onde = `inventario: linha ${i + 1}`;
    if (linha.trim() === "") throw new Error(`${onde} vazia (I10)`);
    let r;
    try {
      r = JSON.parse(linha);
    } catch {
      throw new Error(`${onde} nao e JSON (I10)`);
    }
    exatas(r, ["id", "itens"], onde);
    if (typeof r.id !== "string" || !ID.test(r.id) || r.id.startsWith("G.")) throw new Error(`${onde}: id fora do formato ou registro G (I8, I10)`);
    if (!vigencia.has(r.id)) throw new Error(`${onde}: ${r.id} fora do calendario (I10)`);
    if (registros.has(r.id)) throw new Error(`${onde}: ${r.id} repetido`);
    if (!Array.isArray(r.itens) || r.itens.length === 0) throw new Error(`${onde}: itens vazios ou fora de lista`);
    const a4 = r.id === A4.id;
    if (a4 && r.itens.length !== 1) throw new Error(`${onde}: ${A4.id} exige um unico item`);
    const vistos = new Set();
    r.itens.forEach((it, j) => {
      const k = validarItem(it, `${onde}, item ${j + 1}`, a4);
      if (vistos.has(k)) throw new Error(`${onde}: item repetido ${k}`);
      vistos.add(k);
    });
    registros.set(r.id, r.itens);
  });
  return registros;
}

// I7: lista fixa do historico da CLI, com tipo e nome exatos.
export function lerHistorico(texto) {
  const itens = new Set();
  texto.split("\n").forEach((bruta, i) => {
    if (bruta === "" || bruta.startsWith("#")) return;
    const m = /^(?:esquema\|([a-z_][a-z0-9_]*)|tabela\|([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*))$/.exec(bruta);
    if (!m) throw new Error(`historico da CLI: linha ${i + 1} fora do formato "tipo|nome exato" (I7)`);
    const k = m[1] !== undefined ? `esquema|${m[1]}` : `tabela|${m[2]}`;
    if (itens.has(k)) throw new Error(`historico da CLI: ${k} repetido`);
    itens.add(k);
  });
  if (itens.size === 0) throw new Error("historico da CLI vazio");
  return itens;
}

// ACL do catalogo: papel (vazio = PUBLIC), acao e opcao de conceder; o concedente fica fora (I4).
export function lerAcl(acl) {
  if (acl === "") return [];
  const m = /^\{(.*)\}$/.exec(acl);
  if (!m) throw new Error("acl fora do formato");
  if (m[1] === "") return [];
  const lista = [];
  for (const e of m[1].split(",")) {
    const x = /^([a-z_][a-z0-9_]*)?=([a-zA-Z*]+)\/([a-z_][a-z0-9_]*)$/.exec(e);
    if (!x) throw new Error(`acl com entrada fora do formato: ${e}`);
    const papel = x[1] === undefined ? "PUBLIC" : x[1];
    for (let i = 0; i < x[2].length; i += 1) {
      const acao = ACOES[x[2][i]];
      if (acao === undefined) throw new Error(`acl com privilegio desconhecido: ${e}`);
      const conceder = x[2][i + 1] === "*";
      if (conceder) i += 1;
      lista.push({ papel, acao, conceder });
    }
  }
  return lista;
}

function camposDe(partes) {
  const f = {};
  for (const p of partes) {
    const i = p.indexOf("=");
    if (i <= 0) return null;
    f[p.slice(0, i)] = p.slice(i + 1);
  }
  return f;
}

function indice(depois, novos) {
  const ix = { papeis: new Map(), membros: [], esquemas: new Map(), padroes: new Map(), objetos: new Map(), politicas: new Map(), novos: new Set(novos) };
  const junta = (mapa, chave, linha) => mapa.set(chave, [...(mapa.get(chave) ?? []), linha]);
  for (const l of depois) {
    const p = l.split("|");
    if (p[0] === "papel") ix.papeis.set(p[1], l);
    if (p[0] === "membro") ix.membros.push({ grupo: p[1], membro: p[2], f: camposDe(p.slice(3)) ?? {}, linha: l });
    if (p[0] === "esquema") ix.esquemas.set(p[1], l);
    if (p[0] === "padrao") ix.padroes.set(`${p[1]}|${p[2]}|${p[3]}`, l);
    if (p[0] === "objeto") junta(ix.objetos, `${p[1]}|${p[2]}`, l);
    if (p[0] === "politica") junta(ix.politicas, `${p[1]}|${p[2]}|${p[3]}`, l);
  }
  return ix;
}

// Esperado composto dos registros vigentes: concessoes e vinculos se somam, sem que a lista de um
// registro apague o que outro preve (95, item 6). Valor fixado por dois registros tem de ser igual.
function montar(registros, ids) {
  const esperado = new Map();
  const ausentes = new Map();
  const achados = [];
  for (const id of ids) {
    for (const it of registros.get(id)) {
      const k = chaveItem(it);
      if (!COMPARADOS.has(it.tipo)) {
        achados.push({ regra: id, motivo: `item ${k} de tipo sem comparacao nesta versao do portao; nao avaliado, falha fechada` });
        continue;
      }
      if (it.presenca === "ausente") {
        ausentes.set(k, [...(ausentes.get(k) ?? []), id]);
        continue;
      }
      let e = esperado.get(k);
      if (!e) {
        e = { tipo: it.tipo, identidade: it.identidade, ids: [], atributos: {}, concessoes: new Map(), membros: new Map(), fechados: [] };
        esperado.set(k, e);
      }
      e.ids.push(id);
      for (const [a, v] of Object.entries(it.atributos)) {
        if (a === "concessoes") {
          for (const c of v) {
            const ck = `${c.papel}|${c.acao}`;
            const ant = e.concessoes.get(ck);
            if (ant && ant.conceder !== c.conceder) throw new Error(`inventario: opcao de conceder em conflito em ${k}, ${ck} (${ant.ids.join(",")} e ${id})`);
            e.concessoes.set(ck, { ...c, ids: [...(ant?.ids ?? []), id] });
          }
        } else if (a === "membro_de") {
          const a4 = id === A4.id && k === `papel|${A4.papel}`;
          if (v !== null && e.fechados.some((ant) => (ant === A4.id) !== a4)) throw new Error(`inventario: listas de vinculos A4 e I3 misturadas em ${k}`);
          if (v !== null) e.fechados.push(id);
          for (const m of v ?? []) {
            const mk = chaveVinculo(m.grupo, a4 ? m.concedente : undefined);
            const ant = e.membros.get(mk);
            if (ant && (ant.admin !== m.admin || ant.herda !== m.herda || ant.set !== m.set)) throw new Error(`inventario: vinculo em conflito em ${k}, ${mk} (${ant.ids.join(",")} e ${id})`);
            e.membros.set(mk, { ...m, ids: [...(ant?.ids ?? []), id] });
          }
        } else if (v !== null) {
          const ant = e.atributos[a];
          if (ant && JSON.stringify(ant.v) !== JSON.stringify(v)) throw new Error(`inventario: ${a} em conflito em ${k} (${ant.id} e ${id})`);
          e.atributos[a] = { v, id };
        }
      }
    }
  }
  for (const k of ausentes.keys()) if (esperado.has(k)) throw new Error(`inventario: ${k} presente e ausente em registros vigentes`);
  return { esperado, ausentes, achados };
}

// I4 e 97, A2: o concedente fica fora da igualdade, mas concessoes distintas nao se fundem. Numa
// ACL do catalogo, a mesma acao ao mesmo papel duas vezes so existe com concedentes distintos.
function compararConcessoes(objeto, e, observadas, achados, regraSobra) {
  const obs = new Map();
  for (const c of observadas) {
    const ck = `${c.papel}|${c.acao}`;
    if (obs.has(ck)) {
      achados.push({ regra: e.concessoes.get(ck)?.ids.join(",") ?? regraSobra, motivo: `concessao repetida por concedentes distintos em ${objeto}: ${c.acao} a ${c.papel}` });
    } else {
      obs.set(ck, c);
    }
  }
  for (const [ck, c] of e.concessoes) {
    const o = obs.get(ck);
    if (!o) achados.push({ regra: c.ids.join(","), motivo: `falta concessao em ${objeto}: ${c.acao} a ${c.papel}` });
    else if (o.conceder !== c.conceder) achados.push({ regra: c.ids.join(","), motivo: `divergencia em ${objeto}: ${c.acao} a ${c.papel} com opcao de conceder ${o.conceder}, esperado ${c.conceder}` });
  }
  for (const [ck, o] of obs) {
    if (!e.concessoes.has(ck)) achados.push({ regra: regraSobra, motivo: `concessao sem item esperado em ${objeto}: ${o.acao} a ${o.papel}${o.conceder ? " com opcao de conceder" : ""}` });
  }
}

function compararVinculosA4(e, ix, achados, explicados) {
  const n = e.identidade.nome;
  const membros = ix.membros.filter((x) => x.membro === n);
  for (const m of e.membros.values()) {
    const vinculo = `${n} membro de ${m.grupo}, concedente=${m.concedente}`;
    const obs = membros.filter((x) => x.grupo === m.grupo && x.f.concedente === m.concedente);
    if (obs.length === 0) achados.push({ regra: A4.id, motivo: `falta vinculo A4: ${vinculo}` });
    if (obs.length > 1) achados.push({ regra: A4.id, motivo: `vinculo A4 repetido: ${vinculo}` });
    for (const o of obs) {
      if (o.linha.split("|").length !== 7 || Object.keys(o.f).length !== 4 || !CHAVES_VINCULO.every((a) => Object.hasOwn(o.f, a))) {
        achados.push({ regra: A4.id, motivo: `formato do vinculo A4 divergente: ${vinculo}` });
        continue;
      }
      explicados.add(o.linha);
      for (const a of CHAVES_VINCULO) {
        if (o.f[a] !== String(m[a])) achados.push({ regra: A4.id, motivo: `divergencia no vinculo A4 ${vinculo}: ${a}=${o.f[a]}, esperado ${m[a]}` });
      }
    }
  }
  // Sobras novas, mesmo no mesmo par, nao sao explicadas: tambem seguem em G.11.
  for (const o of membros) {
    if (ix.novos.has(o.linha) && (o.f.concedente === undefined || !e.membros.has(chaveVinculo(o.grupo, o.f.concedente)))) {
      achados.push({ regra: A4.id, motivo: `vinculo A4 sem item esperado (sobra): ${o.linha}` });
    }
  }
}

function compararPapel(e, ix, achados, explicados) {
  const n = e.identidade.nome;
  const linha = ix.papeis.get(n);
  if (!linha) {
    achados.push({ regra: e.ids.join(","), motivo: `falta papel ${n}` });
  } else {
    explicados.add(linha);
    const f = camposDe(linha.split("|").slice(2)) ?? {};
    for (const [a, { v, id }] of Object.entries(e.atributos)) {
      const obs = f[a];
      const inteiro = /^-?[0-9]+$/.test(obs ?? "");
      const ok = a === "limite" ? inteiro && (typeof v === "number" ? Number(obs) === v : Number(obs) >= v.minimo) : obs === String(v);
      if (!ok) achados.push({ regra: id, motivo: `divergencia no papel ${n}: ${a}=${obs ?? "ausente"}, esperado ${typeof v === "object" ? `minimo ${v.minimo}` : v}` });
    }
  }
  if (e.fechados.includes(A4.id)) return compararVinculosA4(e, ix, achados, explicados);
  // I3 e 97, A2: vinculo identificado por membro e grupo, com admin, herda e set comparados; o
  // concedente fica fora, e o mesmo vinculo concedido mais de uma vez nao se funde.
  for (const [g, m] of e.membros) {
    const regra = m.ids.join(",");
    const obs = ix.membros.filter((x) => x.grupo === g && x.membro === n);
    if (obs.length === 0) {
      achados.push({ regra, motivo: `falta vinculo: ${n} membro de ${g}` });
      continue;
    }
    if (obs.length > 1) achados.push({ regra, motivo: `vinculo ${n} membro de ${g} concedido ${obs.length} vezes, por concedentes distintos` });
    for (const o of obs) {
      explicados.add(o.linha);
      for (const a of ["admin", "herda", "set"]) {
        if (o.f[a] !== String(m[a])) achados.push({ regra, motivo: `divergencia no vinculo ${n} membro de ${g}: ${a}=${o.f[a] ?? "ausente"}, esperado ${m[a]}` });
      }
    }
  }
  // membro_de fixado, inclusive vazio, e lista fechada para os vinculos novos. Os da plataforma,
  // que ja existiam antes das migracoes, seguem na comparacao de plataforma (97, A3).
  if (e.fechados.length === 0) return;
  for (const x of ix.membros) {
    if (x.membro === n && !e.membros.has(x.grupo) && ix.novos.has(x.linha)) {
      explicados.add(x.linha);
      achados.push({ regra: e.fechados.join(","), motivo: `vinculo sem item esperado (sobra): ${n} membro de ${x.grupo}` });
    }
  }
}

function compararEsquema(e, ix, achados, explicados) {
  const n = e.identidade.nome;
  const regra = e.ids.join(",");
  const linha = ix.esquemas.get(n);
  if (!linha) return achados.push({ regra, motivo: `falta esquema ${n}` });
  explicados.add(linha);
  const f = camposDe(linha.split("|").slice(2));
  if (!f || f.dono === undefined || f.acl === undefined) return achados.push({ regra, motivo: `linha do esquema ${n} fora do formato` });
  if (e.atributos.dono && f.dono !== e.atributos.dono.v) achados.push({ regra: e.atributos.dono.id, motivo: `divergencia no dono do esquema ${n}: ${f.dono}, esperado ${e.atributos.dono.v}` });
  let acl;
  try {
    acl = lerAcl(f.acl);
  } catch (erro) {
    return achados.push({ regra, motivo: `esquema ${n}: ${erro.message}` });
  }
  // I4: a entrada do dono e titularidade, nao concessao a outro papel.
  compararConcessoes(`esquema ${n}`, e, acl.filter((c) => c.papel !== f.dono), achados, "G.11 sobra");
}

function compararPadrao(e, ix, achados, explicados) {
  const { papel, esquema, tipo_objeto: t } = e.identidade;
  const objeto = `padrao ${papel} ${esquema} ${t}`;
  const linha = ix.padroes.get(`${papel}|${esquema}|${t}`);
  if (!linha) return achados.push({ regra: e.ids.join(","), motivo: `falta ${objeto}` });
  explicados.add(linha);
  let acl;
  try {
    acl = lerAcl(linha.split("|").slice(4).join("|"));
  } catch (erro) {
    return achados.push({ regra: e.ids.join(","), motivo: `${objeto}: ${erro.message}` });
  }
  // I8: no item padrao, a entrada do proprio titular e a concessao esperada; nada alem dela.
  compararConcessoes(objeto, e, acl, achados, "G.7/G.11 sobra");
}

const hexDe = (texto) => Buffer.from(texto, "utf8").toString("hex");

// O relatorio traz regra e nome do objeto, nunca o texto das expressoes de uma politica.
function descrever(linha) {
  return linha.startsWith("politica|") ? linha.split("|").slice(0, 7).join("|") : linha;
}

// PR 6B, L1.16 e I4: tabela vigente. Tipo r, dono, RLS e forcado quando fixados; concessoes em lista
// fechada, sem a entrada do dono (titularidade, nao concessao a outro papel).
function compararTabela(e, ix, achados, explicados) {
  const { esquema, nome } = e.identidade;
  const objeto = `tabela ${esquema}.${nome}`;
  const regra = e.ids.join(",");
  const linhas = ix.objetos.get(`${esquema}|${nome}`) ?? [];
  if (linhas.length === 0) return achados.push({ regra, motivo: `falta ${objeto}` });
  if (linhas.length > 1) return achados.push({ regra, motivo: `${objeto} com mais de uma linha no retrato` });
  explicados.add(linhas[0]);
  const f = camposDe(linhas[0].split("|").slice(3));
  if (!f || ["tipo", "dono", "rls", "forcado", "acl"].some((k) => f[k] === undefined)) return achados.push({ regra, motivo: `linha da ${objeto} fora do formato` });
  if (f.tipo !== "r") return achados.push({ regra, motivo: `${objeto} com tipo ${f.tipo}, esperado r` });
  for (const a of ["dono", "rls", "forcado"]) {
    const x = e.atributos[a];
    if (x && f[a] !== String(x.v)) achados.push({ regra: x.id, motivo: `divergencia em ${objeto}: ${a}=${f[a]}, esperado ${x.v}` });
  }
  let acl;
  try {
    acl = lerAcl(f.acl);
  } catch (erro) {
    return achados.push({ regra, motivo: `${objeto}: ${erro.message}` });
  }
  compararConcessoes(objeto, e, acl.filter((c) => c.papel !== f.dono), achados, "G.11 sobra");
}

// PR 6B, I5, L1.3 e L1.6: politica vigente. Modo, comando e papeis quando fixados; USING e WITH CHECK
// pelo hexadecimal do texto do catalogo, quando fixados. Texto nao fixado (S.7 aberta) vira informe.
function compararPolitica(e, ix, achados, explicados, informes) {
  const { esquema, tabela, nome } = e.identidade;
  const objeto = `politica ${esquema}.${tabela}.${nome}`;
  const regra = e.ids.join(",");
  const linhas = ix.politicas.get(`${esquema}|${tabela}|${nome}`) ?? [];
  if (linhas.length === 0) return achados.push({ regra, motivo: `falta ${objeto}` });
  if (linhas.length > 1) return achados.push({ regra, motivo: `${objeto} com mais de uma linha no retrato` });
  explicados.add(linhas[0]);
  const [, , , , modo, comando, papeis, usando, verificando] = linhas[0].split("|");
  const obs = { modo, comando, using: usando.slice("using=".length), with_check: verificando.slice("check=".length) };
  for (const a of ["modo", "comando"]) {
    const x = e.atributos[a];
    if (x && obs[a] !== x.v) achados.push({ regra: x.id, motivo: `divergencia em ${objeto}: ${a}=${obs[a]}, esperado ${x.v}` });
  }
  const p = e.atributos.papeis;
  if (p) {
    const esperados = p.v.map((r) => (r === "PUBLIC" ? "public" : r)).sort().join(",");
    const observados = (papeis === "" ? [] : papeis.split(",")).sort().join(",");
    if (esperados !== observados) achados.push({ regra: p.id, motivo: `divergencia em ${objeto}: papeis=${observados || "nenhum"}, esperado ${esperados || "nenhum"}` });
  }
  const livres = [];
  for (const [a, rotulo] of [["using", "USING"], ["with_check", "WITH CHECK"]]) {
    const x = e.atributos[a];
    if (!x) livres.push(rotulo);
    else if (hexDe(x.v) !== obs[a]) achados.push({ regra: x.id, motivo: `divergencia em ${objeto}: texto de ${rotulo} diferente do esperado` });
  }
  if (livres.length > 0) informes.push(`G.8: texto de ${livres.join(" e ")} de ${objeto} nao fixado no inventario (S.7 aberta); comparados so existencia, modo, comando e papeis`);
}

// G.7 (b): linha do supabase_admin no retrato de referencia, se ele for superusuario nela; senao null.
function linhaExcecao(referencia) {
  for (const l of referencia) {
    const p = l.split("|");
    if (p[0] === "papel" && p[1] === EXCECAO_B3 && (camposDe(p.slice(2)) ?? {}).super === "true") return l;
  }
  return null;
}

// B3 (97): papeis que de fato criam objetos no esquema, lidos do catalogo, sem lista fixa: o dono,
// quem tem CREATE, quem herda de um deles e o superusuario. Quem so assume outro papel cria como
// esse papel, que ja esta na lista. G.7 (b): o superusuario com a linha da excecao fica fora.
function criadores(esquema, ix, excecao) {
  const quem = new Set();
  const linha = ix.esquemas.get(esquema);
  const f = linha === undefined ? null : camposDe(linha.split("|").slice(2));
  if (!f || f.dono === undefined) return quem;
  quem.add(f.dono);
  try {
    for (const c of lerAcl(f.acl ?? "")) if (c.acao === "CREATE") quem.add(c.papel);
  } catch {
    // ACL fora do formato ja e achado na comparacao do esquema.
  }
  let cresceu = true;
  while (cresceu) {
    cresceu = false;
    for (const m of ix.membros) {
      if (m.f.herda === "true" && quem.has(m.grupo) && !quem.has(m.membro)) {
        quem.add(m.membro);
        cresceu = true;
      }
    }
  }
  for (const [papel, l] of ix.papeis) if (l !== excecao && (camposDe(l.split("|").slice(2)) ?? {}).super === "true") quem.add(papel);
  return quem;
}

// B3 e G.7: em cada esquema do ERP do inventario, padrao efetivo de cada criador, mesmo sem linha
// explicita. Sem linha global vale o de fabrica; com ela, a linha global e a do esquema somadas
// nao concedem nada alem do titular. O criador com item padrao no inventario ja foi comparado.
// O esquema public segue como plataforma: retrato de referencia e base sem alteracao.
function compararCriadores(esperado, ix, achados, informes, excecao) {
  const esquemas = [...esperado.values()].filter((e) => e.tipo === "esquema").map((e) => e.identidade.nome).sort();
  for (const s of esquemas) {
    const quem = criadores(s, ix, excecao);
    if (quem.delete("PUBLIC")) achados.push({ regra: "G.7 (B3)", motivo: `CREATE a PUBLIC em ${s}: todo papel cria nele, padrao efetivo nao avaliavel` });
    const lista = [...quem].sort();
    informes.push(`G.7 (B3): papeis que criam em ${s}, lidos do catalogo: ${lista.join(",") || "nenhum"}`);
    for (const c of lista) {
      for (const t of Object.keys(FABRICA)) {
        if (esperado.has(`padrao|${c}|*|${t}`)) continue;
        const global = ix.padroes.get(`${c}|*|${t}`);
        if (global === undefined) {
          achados.push({ regra: "G.7 (B3)", motivo: `padrao efetivo de fabrica de ${c} em ${s}, tipo ${t}: ${FABRICA[t]} a PUBLIC (papel que cria em ${s}, sem linha global)` });
          continue;
        }
        for (const l of [global, ix.padroes.get(`${c}|${s}|${t}`)]) {
          if (l === undefined) continue;
          let acl;
          try {
            acl = lerAcl(l.split("|").slice(4).join("|"));
          } catch (erro) {
            achados.push({ regra: "G.7 (B3)", motivo: `padrao de ${c} em ${s}, tipo ${t}: ${erro.message}` });
            continue;
          }
          for (const x of acl) {
            if (x.papel !== c) achados.push({ regra: "G.7 (B3)", motivo: `padrao efetivo de ${c} em ${s}, tipo ${t}: ${x.acao} a ${x.papel}` });
          }
        }
      }
    }
  }
}

// INV.X1: compara falta, sobra e divergencia das linhas vigentes, sem derivar o esperado do
// catalogo observado. Todo item novo depois das migracoes precisa de item esperado vigente ou
// da lista do historico da CLI; o resto e sobra em G.11. Sem retrato de referencia, nao ha excecao.
export function compararInventario({ numero, registros, vigencia, antes, depois, historico, referencia = new Set() }) {
  const achados = [];
  const informes = [];
  const ids = [...vigencia].filter(([id, pr]) => !id.startsWith("G.") && pr <= numero).map(([id]) => id).sort();
  for (const id of ids) {
    if (!registros.has(id)) achados.push({ regra: id, motivo: `vigente no PR ${numero}, sem registro no inventario esperado da main; nao avaliado, falha fechada` });
  }
  const comRegistro = ids.filter((id) => registros.has(id));
  const { esperado, ausentes, achados: semComparacao } = montar(registros, comRegistro);
  achados.push(...semComparacao);
  const novos = diferenca(depois, antes);
  const ix = indice(depois, novos);
  const explicados = new Set();
  for (const e of esperado.values()) {
    if (e.tipo === "papel") compararPapel(e, ix, achados, explicados);
    if (e.tipo === "esquema") compararEsquema(e, ix, achados, explicados);
    if (e.tipo === "padrao") compararPadrao(e, ix, achados, explicados);
    if (e.tipo === "tabela") compararTabela(e, ix, achados, explicados);
    if (e.tipo === "politica") compararPolitica(e, ix, achados, explicados, informes);
  }
  compararCriadores(esperado, ix, achados, informes, linhaExcecao(referencia));
  for (const [k, quais] of ausentes) {
    const p = k.split("|");
    const existe = p[0] === "papel" ? ix.papeis.has(p[1]) : p[0] === "esquema" ? ix.esquemas.has(p[1]) : p[0] === "tabela" ? ix.objetos.has(`${p[1]}|${p[2]}`) : p[0] === "politica" ? ix.politicas.has(`${p[1]}|${p[2]}|${p[3]}`) : ix.padroes.has(p.slice(1).join("|"));
    if (existe) achados.push({ regra: quais.join(","), motivo: `${k} presente, esperado ausente` });
  }
  for (const l of novos) {
    const p = l.split("|");
    let k = null;
    if (p[0] === "esquema") k = `esquema|${p[1]}`;
    if (p[0] === "objeto" && (camposDe(p.slice(3)) ?? {}).tipo === "r") k = `tabela|${p[1]}.${p[2]}`;
    if (k !== null && historico.has(k)) {
      explicados.add(l);
      informes.push(`I7: historico da CLI, fora do inventario da D-2; dono e ACL nao comparados aqui (conferencia da Dalva no PR 6): ${l}`);
    }
  }
  // L1.15 e P-10: nenhuma politica para anon, para PUBLIC nem sem papel, em tabela nenhuma.
  if (comRegistro.includes("L1.15")) {
    for (const l of novos) {
      if (!l.startsWith("politica|")) continue;
      const p = l.split("|");
      const papeis = p[6] === "" ? [] : p[6].split(",");
      if (papeis.length === 0 || papeis.some((r) => r === "anon" || r === "public")) achados.push({ regra: "L1.15", motivo: `P-10: politica ${p[1]}.${p[2]}.${p[3]} para anon, para PUBLIC ou sem papel` });
    }
  }
  for (const l of novos) {
    if (!explicados.has(l)) achados.push({ regra: "G.11 sobra", motivo: `objeto ou concessao sem item esperado vigente no PR ${numero}: ${descrever(l)}` });
  }
  informes.push(`inventario: ${registros.size} registros validados; ${comRegistro.length} vigentes comparados; ${registros.size - comRegistro.length} ainda nao vigentes, so validados`);
  return { achados, informes };
}

// Plataforma: o retrato antes das migracoes, mais a configuracao, igual a referencia.
// Migracao: o que existe depois e nao existia antes e obra do PR; nada da base pode sumir.
export function avaliar({ numero, vigencia, referencia, config, antes, depois, inventario = new Map(), historico = new Set() }) {
  const achados = [];
  const informes = [];
  const plataforma = new Set([...config, ...antes]);
  for (const l of diferenca(plataforma, referencia)) achados.push({ regra: "G.4/G.7/G.11 plataforma", motivo: `sobra em relacao ao retrato de referencia: ${descrever(l)}` });
  for (const l of diferenca(referencia, plataforma)) achados.push({ regra: "G.4/G.7/G.11 plataforma", motivo: `falta em relacao ao retrato de referencia: ${descrever(l)}` });
  for (const l of diferenca(antes, depois)) achados.push({ regra: "G.11 base", motivo: `migracao do PR alterou ou removeu item da base: ${descrever(l)}` });
  const novos = diferenca(depois, antes);
  const vigentes = [...vigencia].filter(([id, pr]) => !id.startsWith("G.") && pr <= numero).map(([id]) => id).sort();
  if (vigentes.length === 0) {
    for (const l of novos) achados.push({ regra: "G.11 sobra", motivo: `objeto ou concessao sem linha vigente no PR ${numero}: ${descrever(l)}` });
    informes.push(`inventario: ${inventario.size} registros validados; nenhum vigente no PR ${numero}`);
  } else {
    const r = compararInventario({ numero, registros: inventario, vigencia, antes, depois, historico, referencia });
    achados.push(...r.achados);
    informes.push(...r.informes);
  }
  for (const [id, pr] of [...vigencia].sort()) {
    if (id.startsWith("G.") && pr <= numero) informes.push(`${id}: vigente desde o PR ${pr}, avaliada acima pelo que existe no banco`);
    if (!id.startsWith("G.") && pr > numero) informes.push(`${id}: nao vigente, prevista no PR ${pr}`);
  }
  // G.7 (b), 106, D2.2: aviso em cada execucao, com ou sem registro vigente. Nao dispensa nada.
  const excecao = linhaExcecao(referencia);
  informes.push(excecao === null
    ? `G.7 (b): ${EXCECAO_B3} nao e superusuario no retrato de referencia; excecao nao aplicada, todo superusuario conta no B3`
    : `G.7 (b): ${EXCECAO_B3} do retrato de referencia (${excecao}) nao contado no B3 como superusuario. Risco (106, D2.4): o retrato nao captura USAGE de fabrica a PUBLIC em tipos e dominios criados por ele; em funcoes criadas por ele, o EXECUTE de fabrica deixa de ser verificado antes, e o G.11 acusa a funcao inesperada depois da criacao. Isso nao demonstra exposicao pela API. Este aviso nao dispensa as outras verificacoes`);
  informes.push("G.4: exposicao pela API nao observada neste job (so o banco sobe); configuracao comparada como plataforma");
  return { achados, informes, novos: novos.length };
}

function lerArquivo(caminho, nome) {
  if (!existsSync(caminho)) throw new Error(`${nome} ausente`);
  const st = lstatSync(caminho);
  if (!st.isFile() || st.isSymbolicLink()) throw new Error(`${nome} nao e arquivo comum`);
  if (st.size > LIMITE) throw new Error(`${nome} acima de 256 KiB`);
  return readFileSync(caminho, "utf8");
}

function lerArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--") || argv[i + 1] === undefined) throw new Error(`argumento invalido na posicao ${i}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  for (const obrigatorio of ["artefato", "titulo-arquivo", "calendario", "referencia"]) {
    if (!args[obrigatorio]) throw new Error(`argumento ausente: --${obrigatorio}`);
  }
  return args;
}

// O titulo chega por arquivo gravado pelo shell do job, nunca dentro do comando. O inventario e a
// lista do historico ficam na mesma pasta do calendario, extraida do commit base da main.
function principal() {
  const args = lerArgs(process.argv.slice(2));
  const { numero, letra } = lerTitulo(lerArquivo(args["titulo-arquivo"], "titulo"));
  const vigencia = lerCalendario(lerArquivo(args.calendario, "calendario"));
  const pasta = dirname(args.calendario);
  const inventario = lerInventario(lerArquivo(join(pasta, INVENTARIO), "inventario esperado"), vigencia);
  const historico = lerHistorico(lerArquivo(join(pasta, HISTORICO), "historico da CLI"));
  const referencia = lerRetrato(lerArquivo(args.referencia, "retrato de referencia"), "retrato de referencia");
  const [config, antes, depois] = NOMES.map((n) => lerRetrato(lerArquivo(join(args.artefato, n), n), n));
  const r = avaliar({ numero, vigencia, referencia, config, antes, depois, inventario, historico });
  console.log(`## Portao do banco local: PR ${numero}${letra} (vigencia de PR ${numero})`);
  console.log(`Itens novos depois das migracoes: ${r.novos}`);
  for (const a of r.achados) console.log(`FALHA ${a.regra}: ${a.motivo}`);
  for (const i of r.informes) console.log(`INFO ${i}`);
  console.log(r.achados.length === 0 ? "Resultado: passou" : `Resultado: falhou (${r.achados.length})`);
  return r.achados.length === 0 ? 0 : 1;
}

// Ponto de entrada: compara o caminho real deste arquivo com o caminho real do script chamado,
// para valer tambem por link simbolico ou caminho com caractere codificado na URL. Importado
// pelos casos, nao avalia. Se a comparacao nao puder ser feita, falha fechada, sem avaliar.
function chamadoDireto() {
  if (process.argv[1] === undefined) return false;
  return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
}

let direto = false;
try {
  direto = chamadoDireto();
} catch (erro) {
  console.log(`FALHA de entrada: ponto de entrada nao conferido (${erro.message})`);
  process.exitCode = 1;
}
if (direto) {
  try {
    process.exitCode = principal();
  } catch (erro) {
    console.log(`FALHA de entrada: ${erro.message}`);
    process.exitCode = 1;
  }
}
