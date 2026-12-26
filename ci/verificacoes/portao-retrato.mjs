// BC-4 (PR 3): portao do banco local. Compara o retrato do banco do PR com o retrato de
// referencia da CLI e com o calendario de vigencia, ambos do commit base da main.
// Sem rede e sem banco: le so texto. O relatorio traz regra, linha da matriz e nome do
// objeto do catalogo; nunca valor de ambiente. Falha fechada em qualquer duvida.
import console from "node:console";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const TITULO = /^PR ([1-9][0-9]?)([A-Z]?): \S/;
const ID = /^(?:G|CFG|L[0-9])\.[0-9]+(?:\.[a-z])?$/;
const TIPOS = /^(?:config|versao|papel|membro|esquema|padrao|objeto|politica|funcao|extensao|banco)\|[ -~]*$/;
const NOMES = ["config-cli.txt", "retrato-antes.txt", "retrato-depois.txt"];
const LIMITE = 256 * 1024;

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
  });
  const conjunto = new Set(linhas);
  if (conjunto.size !== linhas.length) throw new Error(`${nome}: linha repetida`);
  return conjunto;
}

function diferenca(a, b) {
  return [...a].filter((x) => !b.has(x)).sort();
}

// Plataforma: o retrato antes das migracoes, mais a configuracao, igual a referencia.
// Migracao: o que existe depois e nao existia antes e obra do PR; nada da base pode sumir.
export function avaliar({ numero, vigencia, referencia, config, antes, depois }) {
  const achados = [];
  const informes = [];
  const plataforma = new Set([...config, ...antes]);
  for (const l of diferenca(plataforma, referencia)) achados.push({ regra: "G.4/G.7/G.11 plataforma", motivo: `sobra em relacao ao retrato de referencia: ${l}` });
  for (const l of diferenca(referencia, plataforma)) achados.push({ regra: "G.4/G.7/G.11 plataforma", motivo: `falta em relacao ao retrato de referencia: ${l}` });
  for (const l of diferenca(antes, depois)) achados.push({ regra: "G.11 base", motivo: `migracao do PR alterou ou removeu item da base: ${l}` });
  const novos = diferenca(depois, antes);
  const vigentes = [...vigencia].filter(([id, pr]) => !id.startsWith("G.") && pr <= numero).map(([id]) => id).sort();
  if (vigentes.length === 0) {
    for (const l of novos) achados.push({ regra: "G.11 sobra", motivo: `objeto ou concessao sem linha vigente no PR ${numero}: ${l}` });
  } else {
    for (const id of vigentes) achados.push({ regra: id, motivo: `vigente no PR ${numero}, sem esperado versionado na main; nao avaliado, falha fechada` });
  }
  for (const [id, pr] of [...vigencia].sort()) {
    if (id.startsWith("G.") && pr <= numero) informes.push(`${id}: vigente desde o PR ${pr}, avaliada acima pelo que existe no banco`);
    if (!id.startsWith("G.") && pr > numero) informes.push(`${id}: nao vigente, prevista no PR ${pr}`);
  }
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

// O titulo chega por arquivo gravado pelo shell do job, nunca dentro do comando.
function principal() {
  const args = lerArgs(process.argv.slice(2));
  const { numero, letra } = lerTitulo(lerArquivo(args["titulo-arquivo"], "titulo"));
  const vigencia = lerCalendario(lerArquivo(args.calendario, "calendario"));
  const referencia = lerRetrato(lerArquivo(args.referencia, "retrato de referencia"), "retrato de referencia");
  const [config, antes, depois] = NOMES.map((n) => lerRetrato(lerArquivo(join(args.artefato, n), n), n));
  const r = avaliar({ numero, vigencia, referencia, config, antes, depois });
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
