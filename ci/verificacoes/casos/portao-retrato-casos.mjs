// BC-4 (PR 3; inventario no PR 5B): casos sinteticos de IMPLEMENTACAO do portao, sobre retratos
// ficticios, sem banco. Seguem o Esperado da D-2, do calendario e do registro B2 de I3 e I8 (97c),
// com A2, A3, B3 e B4 do 97 e o formato do I5; nao sao gabarito nem teste de aceite.
import console from "node:console";
import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { avaliar, lerAcl, lerCalendario, lerHistorico, lerInventario, lerRetrato, lerTitulo } from "../portao-retrato.mjs";

let erros = 0;
function confere(id, obtido, esperado) {
  const ok = obtido === esperado;
  if (!ok) erros += 1;
  console.log(`${ok ? "ok" : "ERRO"} ${id}: obtido ${obtido}, esperado ${esperado}`);
}
function lanca(fn) {
  try {
    fn();
    return "aceita";
  } catch {
    return "recusa";
  }
}

for (const [t, esperado] of [
  ["PR 3: portao do banco local", "aceita"],
  ["PR 4B: build e V3 em jobs separados, com deteccao de pasta de rotas", "aceita"],
  ["PR 5B: inventario esperado", "aceita"],
  ["PR 12: telas", "aceita"],
  ["PR 4b: minuscula", "recusa"],
  ["PR4B: sem espaco", "recusa"],
  ["PR 4 B: letra separada", "recusa"],
  ["PR 04: zero a esquerda", "recusa"],
  ["PR 100: tres digitos", "recusa"],
  ["PR 4 sem dois-pontos", "recusa"],
  ["PR 4:", "recusa"],
]) confere(`titulo "${t}"`, lanca(() => lerTitulo(t)), esperado);
confere("titulo 4B vale como PR 4", lerTitulo("PR 4B: x").numero, 4);
confere("titulo 5B vale como PR 5", lerTitulo("PR 5B: x").numero, 5);

const CAL = "# comentario\nG.1\t3\nL0.1.a\t6\nL0.1.b\t10\nCFG.1\t11\n";
confere("calendario valido", lerCalendario(CAL).get("L0.1.b"), 10);
confere("calendario com linha repetida", lanca(() => lerCalendario(CAL + "G.1\t3\n")), "recusa");
confere("calendario com PR invalido", lanca(() => lerCalendario("G.1\t0\n")), "recusa");
confere("calendario com espaco no lugar do TAB", lanca(() => lerCalendario("G.1 3\n")), "recusa");
confere("calendario com ID fora do padrao", lanca(() => lerCalendario("X.1\t3\n")), "recusa");
confere("retrato com linha fora do formato", lanca(() => lerRetrato("papel|a\nsenha=1\n", "r")), "recusa");
confere("retrato com caractere de controle", lanca(() => lerRetrato("papel|a\u0007\n", "r")), "recusa");

// I5: linha politica com USING e WITH CHECK em hexadecimal minusculo; outro formato e recusado.
const POL = "politica|erp|t01|p_08a|PERMISSIVE|SELECT|erp_operador|using=74727565|check=";
confere("I5: politica com using e check em hexadecimal", lanca(() => lerRetrato(POL + "\n", "r")), "aceita");
confere("I5: politica no formato anterior, sem using e check", lanca(() => lerRetrato("politica|erp|t01|p_08a|PERMISSIVE|SELECT|erp_operador\n", "r")), "recusa");
confere("I5: politica com hexadecimal maiusculo", lanca(() => lerRetrato(POL.replace("74727565", "7472756A") + "\n", "r")), "recusa");
confere("I5: politica com hexadecimal de tamanho impar", lanca(() => lerRetrato(POL.replace("74727565", "7472756") + "\n", "r")), "recusa");
confere("I5: politica com texto em claro", lanca(() => lerRetrato(POL.replace("74727565", "true") + "\n", "r")), "recusa");

const vigencia = lerCalendario(CAL);
const config = lerRetrato("config|\"major_version\": 17,\n", "c");
const base = lerRetrato("esquema|public|dono=pg_database_owner|acl=\npapel|anon|login=false\n", "b");
const referencia = new Set([...config, ...base]);
const sit = (r) => (r.achados.length === 0 ? "passa" : "falha");
const regras = (r) => [...new Set(r.achados.map((x) => x.regra))].sort().join(";") || "nenhuma";
const caso = (numero, antes, depois, ref = referencia) => sit(avaliar({ numero, vigencia, referencia: ref, config, antes, depois }));

confere("PR 3 sem migracao, plataforma igual", caso(3, base, base), "passa");
confere("PR 4 sem migracao, plataforma igual", caso(4, base, base), "passa");
confere("plataforma com papel a mais", caso(4, new Set([...base, "papel|x|login=true"]), new Set([...base, "papel|x|login=true"])), "falha");
confere("plataforma sem item da referencia", caso(4, new Set(["papel|anon|login=false"]), new Set(["papel|anon|login=false"])), "falha");
confere("objeto do ERP antes da vigencia (sobra G.11)", caso(4, base, new Set([...base, "esquema|erp|dono=erp_dono|acl="])), "falha");
confere("migracao remove item da base", caso(4, base, new Set(["esquema|public|dono=pg_database_owner|acl="])), "falha");
confere("linha L vigente sem esperado versionado", caso(6, base, new Set([...base, "papel|erp_dono|login=false"])), "falha");
confere("4B lido como PR 4 nao antecipa linha do PR 6", caso(lerTitulo("PR 4B: x").numero, base, base), "passa");
confere("5B lido como PR 5 nao antecipa linha do PR 6", caso(lerTitulo("PR 5B: x").numero, base, base), "passa");

// PR 5B: inventario esperado da main (INV.X1; I1 a I10; I3 e I8 do 97b e do 97c) e historico da CLI (I7).
const ref = (n) => readFileSync(fileURLToPath(new URL(`../../referencias/${n}`, import.meta.url)), "utf8");
const calReal = lerCalendario(ref("calendario-vigencia.txt"));
const invReal = lerInventario(ref("inventario-esperado-d2.jsonl"), calReal);
const histReal = lerHistorico(ref("plataforma-historico-cli.txt"));
confere("inventario da main: registros", [...invReal.keys()].join(","), "L0.1.a,L0.2.a,L0.3.a,L0.4.a,L0.5.a,L0.6,L0.7,L0.8,L0.9,L1.2,L1.3,L1.5,L1.6,L1.15,L1.16,L1.17");
confere("historico da CLI: itens", [...histReal].sort().join(","), "esquema|supabase_migrations,tabela|supabase_migrations.schema_migrations");

const P = (nome, login, limite, herda = "true", bypass = "false") => `papel|${nome}|login=${login}|super=false|bypass=${bypass}|herda=${herda}|criadb=false|criapapel=false|replica=false|limite=${limite}`;
const ANTES6 = [
  P("authenticator", "true", "-1", "false"),
  P("service_role", "false", "-1", "true", "true"),
  P("postgres", "true", "-1", "true", "true"),
  "membro|anon|authenticator|concedente=supabase_admin|admin=false|herda=false|set=true",
  "esquema|public|dono=pg_database_owner|acl={pg_database_owner=UC/pg_database_owner,=U/pg_database_owner}",
];
const NOVOS6 = {
  dono: P("erp_dono", "false", "0"),
  funcoes: P("erp_funcoes", "false", "0"),
  consulta: P("erp_consulta", "true", "5", "false"),
  operador: P("erp_operador", "false", "0"),
  suporte: P("erp_suporte", "false", "0"),
  vop: "membro|erp_operador|authenticator|concedente=postgres|admin=false|herda=false|set=true",
  vsu: "membro|erp_suporte|authenticator|concedente=postgres|admin=false|herda=false|set=true",
  admDono: "membro|erp_dono|postgres|concedente=supabase_admin|admin=true|herda=false|set=false",
  setDono: "membro|erp_dono|postgres|concedente=postgres|admin=false|herda=false|set=true",
  admFuncoes: "membro|erp_funcoes|postgres|concedente=supabase_admin|admin=true|herda=false|set=false",
  setFuncoes: "membro|erp_funcoes|postgres|concedente=postgres|admin=false|herda=false|set=true",
  admConsulta: "membro|erp_consulta|postgres|concedente=supabase_admin|admin=true|herda=false|set=false",
  admOperador: "membro|erp_operador|postgres|concedente=supabase_admin|admin=true|herda=false|set=false",
  admSuporte: "membro|erp_suporte|postgres|concedente=supabase_admin|admin=true|herda=false|set=false",
  erp: "esquema|erp|dono=erp_dono|acl={erp_dono=UC/erp_dono,erp_funcoes=UC/erp_dono,erp_operador=U/erp_dono,erp_suporte=U/erp_dono}",
  interno: "esquema|erp_interno|dono=erp_dono|acl={erp_dono=UC/erp_dono,erp_funcoes=UC/erp_dono,erp_consulta=U/erp_dono,erp_suporte=U/erp_dono}",
  donoF: "padrao|erp_dono|*|f|{erp_dono=X/erp_dono}",
  donoT: "padrao|erp_dono|*|T|{erp_dono=U/erp_dono}",
  funcoesF: "padrao|erp_funcoes|*|f|{erp_funcoes=X/erp_funcoes}",
  funcoesT: "padrao|erp_funcoes|*|T|{erp_funcoes=U/erp_funcoes}",
  hEsq: "esquema|supabase_migrations|dono=postgres|acl=",
  hTab: "objeto|supabase_migrations|schema_migrations|tipo=r|dono=postgres|rls=false|forcado=false|acl=",
};
// Avalia o PR 6 sintetico: base (antes) dada, linhas novas do NOVOS6 com trocas e linhas extras.
const avaliar6 = (antesLinhas, troca = {}, { numero = 6, inv = invReal, extra = [] } = {}) => {
  const antes = lerRetrato(antesLinhas.join("\n") + "\n", "antes6");
  const linhas = Object.values({ ...NOVOS6, ...troca }).filter((v) => v !== null);
  const depois = lerRetrato([...antesLinhas, ...linhas, ...extra].join("\n") + "\n", "depois6");
  return avaliar({ numero, vigencia: calReal, referencia: new Set([...config, ...antes]), config, antes, depois, inventario: inv, historico: histReal });
};
const caso6 = (troca = {}, opcoes = {}) => sit(avaliar6(ANTES6, troca, opcoes));
const regras6 = (troca = {}, opcoes = {}) => regras(avaliar6(ANTES6, troca, opcoes));
const antes6 = lerRetrato(ANTES6.join("\n") + "\n", "antes6");
const ava6 = (numero, depois, inv = invReal) => avaliar({ numero, vigencia: calReal, referencia: new Set([...config, ...antes6]), config, antes: antes6, depois, inventario: inv, historico: histReal });

confere("PR 6 conforme o inventario, com historico da CLI", caso6(), "passa");
confere("PR 6 conforme o inventario, sem historico da CLI", caso6({ hEsq: null, hTab: null }), "passa");
confere("PR 6 sem o registro L0.6 no inventario", caso6({}, { inv: new Map([...invReal].filter(([k]) => k !== "L0.6")) }), "falha");
confere("A4: sete vinculos exatos do postgres passam no PR 6", regras6(), "nenhuma");
confere("A4: L0.9 vigente so no PR 6", calReal.get("L0.9"), 6);
confere("A4: PR 5D sem migracao nao exige L0.9", sit(ava6(lerTitulo("PR 5D: x").numero, antes6)), "passa");
confere("A4: vinculo antecipado no PR 5D continua sobra G.11", regras(ava6(5, new Set([...antes6, NOVOS6.admDono]))), "G.11 sobra");
confere("A4: no PR 6, vinculo automatico do supabase_admin como membro ainda e sobra G.11", regras6({}, { extra: [NOVOS6.admDono.replace("|postgres|", "|supabase_admin|")] }), "G.11 sobra");
confere("A4: falta o registro L0.9 no PR 6", avaliar6(ANTES6, {}, { inv: new Map([...invReal].filter(([k]) => k !== "L0.9")) }).achados.some(({ regra, motivo }) => regra === "L0.9" && motivo.includes("sem registro")), true);
for (const k of ["admDono", "setDono", "admFuncoes", "setFuncoes", "admConsulta", "admOperador", "admSuporte"]) {
  confere(`A4: falta ${k} acusa L0.9`, regras6({ [k]: null }), "L0.9");
}
confere("A4: postgres fora do retrato acusa L0.9", regras(avaliar6(ANTES6.filter((l) => !l.startsWith("papel|postgres|")))), "L0.9");
confere("A4: vinculo novo do postgres fora dos cinco grupos e sobra", regras6({}, { extra: [NOVOS6.admDono.replace("|erp_dono|", "|erp_outro|")] }), "G.11 sobra;L0.9");
confere("A4: terceira linha em erp_dono e sobra", regras6({}, { extra: [NOVOS6.setDono.replace("concedente=postgres", "concedente=outro")] }), "G.11 sobra;L0.9");
confere("A4: outro concedente na linha administrativa fecha em falta e sobra", regras6({ admDono: NOVOS6.admDono.replace("concedente=supabase_admin", "concedente=outro") }), "G.11 sobra;L0.9");
confere("A4: falta concedente na linha observada fecha em falta e sobra", regras6({ admDono: NOVOS6.admDono.replace("concedente=supabase_admin|", "") }), "G.11 sobra;L0.9");
confere("A4: mesma chave de vinculo com duas linhas e recusada", avaliar6(ANTES6, {}, { extra: [NOVOS6.setDono.replace("set=true", "set=false")] }).achados.some(({ regra, motivo }) => regra === "L0.9" && motivo.includes("repetido")), true);
confere("A4: campo observado repetido nao vira linha valida", regras6({ setDono: NOVOS6.setDono + "|herda=false" }), "G.11 sobra;L0.9");
confere("A4: admin divergente acusa L0.9", regras6({ admDono: NOVOS6.admDono.replace("admin=true", "admin=false") }), "L0.9");
confere("A4: set divergente acusa L0.9", regras6({ setDono: NOVOS6.setDono.replace("set=true", "set=false") }), "L0.9");
const herdaAssuncao = { setDono: NOVOS6.setDono.replace("herda=false", "herda=true") };
confere("A4: segunda linha de erp_dono com herda=true falha em L0.9 e no B3", regras6(herdaAssuncao), "G.7 (B3);L0.9");
confere("A4: L0.9 aponta herda=true na linha de assuncao de postgres", avaliar6(ANTES6, herdaAssuncao).achados.some(({ regra, motivo }) => regra === "L0.9" && motivo.includes("concedente=postgres: herda=true, esperado false")), true);
confere("A4: segunda linha de erp_funcoes com herda=true falha em L0.9 e no B3", regras6({ setFuncoes: NOVOS6.setFuncoes.replace("herda=false", "herda=true") }), "G.7 (B3);L0.9");
confere("A4: vinculo preexistente de plataforma do postgres nao e sobra do PR", sit(avaliar6([...ANTES6, "membro|pg_read_all_data|postgres|concedente=supabase_admin|admin=false|herda=true|set=true"])), "passa");
confere("I3: authenticator em erp_operador com herda=true", caso6({ vop: NOVOS6.vop.replace("herda=false", "herda=true") }), "falha");
confere("I3: authenticator em erp_suporte com admin=true", caso6({ vsu: NOVOS6.vsu.replace("admin=false", "admin=true") }), "falha");
confere("I3: authenticator em erp_operador com set=false", caso6({ vop: NOVOS6.vop.replace("set=true", "set=false") }), "falha");
confere("I3: falta authenticator em erp_suporte", caso6({ vsu: null }), "falha");
confere("I3: divergencia citada em L0.6", regras6({ vop: NOVOS6.vop.replace("admin=false", "admin=true") }), "L0.6");
confere("A2: vinculo de I3 com outro concedente", caso6({ vop: NOVOS6.vop.replace("concedente=postgres", "concedente=supabase_admin") }), "passa");
confere("A2: vinculo de I3 concedido duas vezes, por concedentes distintos", regras6({}, { extra: [NOVOS6.vop.replace("concedente=postgres", "concedente=supabase_admin")] }), "L0.6");
confere("A3: vinculo de plataforma do authenticator so na base", caso6(), "passa");
confere("L0.3.a: erp_consulta membro de erp_operador (lista vazia e fechada)", regras6({}, { extra: ["membro|erp_operador|erp_consulta|concedente=postgres|admin=false|herda=false|set=true"] }), "L0.3.a");
confere("L0.6: authenticator membro de erp_dono", regras6({}, { extra: ["membro|erp_dono|authenticator|concedente=postgres|admin=false|herda=false|set=true"] }), "L0.6");
confere("L0.7: service_role membro de erp_suporte", regras6({}, { extra: ["membro|erp_suporte|service_role|concedente=postgres|admin=false|herda=false|set=true"] }), "L0.7");
confere("I1: erp_consulta com limite 1", caso6({ consulta: P("erp_consulta", "true", "1", "false") }), "passa");
confere("I1: erp_consulta com limite 0", caso6({ consulta: P("erp_consulta", "true", "0", "false") }), "falha");
confere("I1: erp_consulta sem limite (-1)", caso6({ consulta: P("erp_consulta", "true", "-1", "false") }), "falha");
confere("L0.3.a: erp_consulta com INHERIT", caso6({ consulta: P("erp_consulta", "true", "5", "true") }), "falha");
confere("L0.1.a: erp_dono com login", caso6({ dono: P("erp_dono", "true", "0") }), "falha");
confere("L0.4.a: erp_operador com bypass", caso6({ operador: P("erp_operador", "false", "0", "true", "true") }), "falha");
confere("L0.5.a: falta erp_suporte", caso6({ suporte: null }), "falha");
confere("I8: padrao f de erp_dono com EXECUTE a PUBLIC", caso6({ donoF: "padrao|erp_dono|*|f|{=X/erp_dono,erp_dono=X/erp_dono}" }), "falha");
confere("I8: padrao f de erp_funcoes com opcao de conceder", caso6({ funcoesF: "padrao|erp_funcoes|*|f|{erp_funcoes=X*/erp_funcoes}" }), "falha");
confere("I8: padrao T de erp_dono com USAGE a erp_operador", caso6({ donoT: "padrao|erp_dono|*|T|{erp_dono=U/erp_dono,erp_operador=U/erp_dono}" }), "falha");
confere("I8: falta padrao global T de erp_funcoes", caso6({ funcoesT: null }), "falha");
confere("I8 e B4: entrada por esquema no lugar da global", caso6({ donoF: "padrao|erp_dono|erp|f|{erp_dono=X/erp_dono}" }), "falha");
confere("I8 e B4: entrada por esquema alem da global", caso6({}, { extra: ["padrao|erp_dono|erp|f|{erp_dono=X/erp_dono}"] }), "falha");
confere("L0.8: USAGE a PUBLIC em erp", caso6({ erp: NOVOS6.erp.replace("{", "{=U/erp_dono,") }), "falha");
confere("L0.7: USAGE a service_role em erp_interno", caso6({ interno: NOVOS6.interno.replace("}", ",service_role=U/erp_dono}") }), "falha");
confere("L0.2.a: falta CREATE de erp_funcoes em erp", caso6({ erp: NOVOS6.erp.replace("erp_funcoes=UC", "erp_funcoes=U") }), "falha");
confere("L0.1.a: erp com outro dono", caso6({ erp: NOVOS6.erp.replace("dono=erp_dono", "dono=erp_funcoes") }), "falha");
confere("L0.2.a: erp_funcoes membro de erp_dono", caso6({}, { extra: ["membro|erp_dono|erp_funcoes|concedente=postgres|admin=false|herda=true|set=true"] }), "falha");
confere("I4: concessao em erp com outro concedente", caso6({ erp: NOVOS6.erp.replace("erp_operador=U/erp_dono", "erp_operador=U/postgres") }), "passa");
confere("I4: concessao repetida por concedentes distintos, com opcao de conceder", caso6({ erp: NOVOS6.erp.replace("}", ",erp_operador=U*/postgres}") }), "falha");
confere("I4: concessao repetida por concedentes distintos, mesma opcao", caso6({ erp: NOVOS6.erp.replace("}", ",erp_operador=U/postgres}") }), "falha");

// B3: padrao efetivo de todo papel que cria em erp e erp_interno, lido mesmo sem linha explicita.
// G.7 (b): o supabase_admin com a linha da referencia sai da conta do superusuario; os casos de
// superusuario do 5B passam a usar outro superusuario, que segue no B3 (106, D2.1).
const SUPER = "papel|supabase_admin|login=true|super=true|bypass=true|herda=true|criadb=true|criapapel=true|replica=true|limite=-1";
const OUTRO = SUPER.replace("|supabase_admin|", "|outro_super|");
const GLOBAL_OUTRO = ["padrao|outro_super|*|f|{outro_super=X/outro_super}", "padrao|outro_super|*|T|{outro_super=U/outro_super}"];
confere("B3: outro superusuario sem linha global cria em erp e erp_interno", regras(avaliar6([...ANTES6, OUTRO])), "G.7 (B3)");
confere("B3: outro superusuario sem linha global, um achado por esquema e tipo", avaliar6([...ANTES6, OUTRO]).achados.length, 4);
confere("B3: outro superusuario com linha global so do titular", sit(avaliar6([...ANTES6, OUTRO, ...GLOBAL_OUTRO])), "passa");
confere("B3: outro superusuario com EXECUTE a PUBLIC na linha global", regras(avaliar6([...ANTES6, OUTRO, GLOBAL_OUTRO[0].replace("{", "{=X/outro_super,"), GLOBAL_OUTRO[1]])), "G.7 (B3)");

// G.7 (b) (105d, item 1; 106, D2.1 e D2.2): excecao nominal, aviso INFO em cada execucao, e o que
// segue no B3 e em G.11.
const info = (r) => r.informes.filter((i) => i.startsWith("G.7 (b): ")).map((i) => (i.includes(" nao contado no B3 ") ? "excecao" : i.includes(" excecao nao aplicada") ? "sem excecao" : "outro")).join(";") || "nenhum";
const criam = (r, s) => r.informes.find((i) => i.startsWith(`G.7 (B3): papeis que criam em ${s},`)) ?? "";
const avaliarRef = (refLinhas, antesLinhas, extra = []) => {
  const antes = lerRetrato(antesLinhas.join("\n") + "\n", "antesR");
  const depois = lerRetrato([...antesLinhas, ...Object.values(NOVOS6), ...extra].join("\n") + "\n", "depoisR");
  const refR = lerRetrato(refLinhas.join("\n") + "\n", "refR");
  return avaliar({ numero: 6, vigencia: calReal, referencia: new Set([...config, ...refR]), config, antes, depois, inventario: invReal, historico: histReal });
};
const antesS = lerRetrato([...ANTES6, SUPER].join("\n") + "\n", "antesS");
const pr5S = avaliar({ numero: 5, vigencia: calReal, referencia: new Set([...config, ...antesS]), config, antes: antesS, depois: antesS, inventario: invReal, historico: histReal });
confere("G.7 (b): supabase_admin da referencia, sem linha global, nao conta no B3", regras(avaliar6([...ANTES6, SUPER])), "nenhuma");
confere("G.7 (b): supabase_admin fora da lista de quem cria em erp", criam(avaliar6([...ANTES6, SUPER]), "erp").includes("supabase_admin"), false);
confere("G.7 (b): aviso INFO da excecao no PR 6", info(avaliar6([...ANTES6, SUPER])), "excecao");
confere("G.7 (b): aviso INFO da excecao no PR 5, sem registro vigente", `${sit(pr5S)} ${info(pr5S)}`, "passa excecao");
confere("G.7 (b): referencia sem supabase_admin superusuario, aviso sem excecao", info(ava6(5, antes6)), "sem excecao");
confere("G.7 (b): supabase_admin com linha diferente da referencia segue no B3", regras(avaliarRef([...ANTES6, SUPER], [...ANTES6, SUPER.replace("limite=-1", "limite=5")])), "G.4/G.7/G.11 plataforma;G.7 (B3)");
confere("G.7 (b): supabase_admin com CREATE em erp segue no B3", regras(avaliar6([...ANTES6, SUPER], { erp: NOVOS6.erp.replace("}", ",supabase_admin=C/erp_dono}") })), "G.11 sobra;G.7 (B3)");
// Sem CREATE na ACL para o supabase_admin: so a titularidade o leva ao B3 neste caso.
const donoO2 = avaliar6([...ANTES6, SUPER], { erp: NOVOS6.erp.replace("dono=erp_dono", "dono=supabase_admin").replace("erp_dono=UC/erp_dono,", "") });
confere("O2: supabase_admin dono de erp segue no B3 mesmo com a linha da referencia", donoO2.achados.some(({ regra, motivo }) => regra === "G.7 (B3)" && motivo.includes("de supabase_admin em erp, tipo")) && criam(donoO2, "erp").includes("supabase_admin"), true);
confere("G.7 (b): supabase_admin que herda de erp_dono segue no B3", regras(avaliar6([...ANTES6, SUPER], {}, { extra: ["membro|erp_dono|supabase_admin|concedente=postgres|admin=false|herda=true|set=false"] })), "G.11 sobra;G.7 (B3)");
confere("G.7 (b): funcao inesperada do supabase_admin em erp segue sobra G.11", regras(avaliar6([...ANTES6, SUPER], {}, { extra: ["funcao|erp|f_sa()|dono=supabase_admin|definidor=false|config=|acl={=X/supabase_admin,supabase_admin=X/supabase_admin}"] })), "G.11 sobra");
confere("G.7 (b): outro superusuario ao lado do supabase_admin segue no B3", regras(avaliar6([...ANTES6, SUPER, OUTRO])), "G.7 (B3)");
confere("G.7 (b): so o outro superusuario na lista de quem cria em erp", criam(avaliar6([...ANTES6, SUPER, OUTRO]), "erp").includes("outro_super") && !criam(avaliar6([...ANTES6, SUPER, OUTRO]), "erp").includes("supabase_admin"), true);

// D1.1 a D1.3 (105b; 106): super=false em L0.3.a, L0.4.a e L0.5.a; super=true acusa o proprio
// registro, sem depender so de G.7 ou G.11 (com super=null, so o G.7 (B3) acusaria).
for (const [chave, id] of [["consulta", "L0.3.a"], ["operador", "L0.4.a"], ["suporte", "L0.5.a"]]) {
  confere(`${id}: erp_${chave} com super=true acusa ${id}`, regras6({ [chave]: NOVOS6[chave].replace("super=false", "super=true") }), `G.7 (B3);${id}`);
}
confere("B3: papel que herda de erp_dono, sem linha global", regras6({}, { extra: ["membro|erp_dono|teste_b3|concedente=supabase_admin|admin=false|herda=true|set=false"] }), "G.11 sobra;G.7 (B3)");
confere("B3: postgres que so assume erp_dono cria como erp_dono", criam(avaliar6(ANTES6), "erp").endsWith(": erp_dono,erp_funcoes"), true);
confere("B3: papel com CREATE em erp_interno, sem linha global", regras6({ interno: NOVOS6.interno.replace("erp_consulta=U/", "erp_consulta=UC/") }), "G.11 sobra;G.7 (B3)");
confere("B3: CREATE a PUBLIC em erp", regras6({ erp: NOVOS6.erp.replace("{", "{=C/erp_dono,") }), "G.11 sobra;G.7 (B3)");

confere("PR 6 nao antecipa tabela do ERP", caso6({}, { extra: ["objeto|erp|t01|tipo=r|dono=erp_dono|rls=true|forcado=true|acl="] }), "falha");
confere("I7: outra tabela no esquema do historico", caso6({}, { extra: ["objeto|supabase_migrations|seed_files|tipo=r|dono=postgres|rls=false|forcado=false|acl="] }), "falha");
confere("I7: historico como visao, tipo diferente", caso6({ hTab: NOVOS6.hTab.replace("tipo=r", "tipo=v") }), "falha");
confere("PR 5 com o inventario da main e sem migracao", sit(ava6(5, antes6)), "passa");
confere("PR 5 com objeto do PR 6 antecipado", caso6({}, { numero: 5 }), "falha");

const linhaInv = (id, itens) => JSON.stringify({ id, itens });
const ESQ = (nome, dono = null, concessoes = []) => ({ tipo: "esquema", identidade: { nome }, presenca: "presente", atributos: { dono, concessoes } });
const PAPEL = (nome, mais = {}) => ({ tipo: "papel", identidade: { nome }, presenca: "presente", atributos: { login: null, super: null, bypass: null, herda: null, criadb: null, criapapel: null, replica: null, limite: null, membro_de: null, ...mais } });
const ok1 = linhaInv("L0.8", [ESQ("erp")]);
const inv = (t) => lanca(() => lerInventario(t, calReal));
confere("inventario minimo valido", inv(ok1 + "\n"), "aceita");
confere("inventario com id fora do calendario (I10)", inv(linhaInv("L0.99", [ESQ("erp")]) + "\n"), "recusa");
confere("inventario com registro G (I8)", inv(linhaInv("G.7", [ESQ("erp")]) + "\n"), "recusa");
confere("inventario com id repetido", inv(ok1 + "\n" + ok1 + "\n"), "recusa");
confere("inventario com linha vazia (I10)", inv(ok1 + "\n\n"), "recusa");
confere("inventario com comentario (I10)", inv("# x\n" + ok1 + "\n"), "recusa");
confere("inventario com CRLF (I10)", inv(ok1 + "\r\n"), "recusa");
confere("inventario sem LF no fim (I10)", inv(ok1), "recusa");
confere("inventario fora de ASCII (I10)", inv(ok1.replace("erp", "erp\u00e9") + "\n"), "recusa");
confere("inventario com chave a mais no item (I2)", inv(linhaInv("L0.8", [{ ...ESQ("erp"), nota: "x" }]) + "\n"), "recusa");
confere("inventario sem chave obrigatoria (I2)", inv(linhaInv("L0.8", [{ tipo: "esquema", identidade: { nome: "erp" }, presenca: "presente", atributos: { dono: null } }]) + "\n"), "recusa");
confere("inventario com tipo fora da lista, coluna (I6)", inv(linhaInv("L0.8", [{ tipo: "coluna", identidade: { nome: "x" }, presenca: "presente", atributos: {} }]) + "\n"), "recusa");
confere("inventario com PUBLIC como papel (I2)", inv(linhaInv("L0.8", [PAPEL("PUBLIC")]) + "\n"), "recusa");
confere("inventario com faixa no limite (I1)", inv(linhaInv("L0.3.a", [PAPEL("erp_consulta", { limite: { minimo: 1 } })]) + "\n"), "aceita");
confere("inventario com faixa em outro atributo (I1)", inv(linhaInv("L0.3.a", [PAPEL("erp_consulta", { login: { minimo: 1 } })]) + "\n"), "recusa");
confere("inventario com outro operador no limite (I1)", inv(linhaInv("L0.3.a", [PAPEL("erp_consulta", { limite: { maximo: 9 } })]) + "\n"), "recusa");
confere("inventario com vinculo sem opcao fixada (I3)", inv(linhaInv("L0.6", [PAPEL("authenticator", { membro_de: [{ grupo: "erp_operador", admin: false, herda: false, set: null }] })]) + "\n"), "recusa");
confere("inventario com vinculo com concedente (A2)", inv(linhaInv("L0.6", [PAPEL("authenticator", { membro_de: [{ grupo: "erp_operador", admin: false, herda: false, set: true, concedente: "postgres" }] })]) + "\n"), "recusa");
const mA4 = { grupo: "erp_dono", concedente: "supabase_admin", admin: true, herda: false, set: false };
const invA4 = (membro_de, papel = "postgres", id = "L0.9") => inv(linhaInv(id, [PAPEL(papel, { membro_de })]) + "\n");
confere("A4: concedente no papel postgres fora do L0.9 e recusado", invA4([mA4], "postgres", "L0.6"), "recusa");
confere("A4: concedente em outro papel no L0.9 e recusado", invA4([mA4], "authenticator"), "recusa");
confere("A4: concedente ausente no esperado e recusado", invA4([{ grupo: "erp_dono", admin: true, herda: false, set: false }]), "recusa");
confere("A4: concedente invalido no esperado e recusado", invA4([{ ...mA4, concedente: "outro|postgres" }]), "recusa");
confere("A4: chave duplicada no esperado e recusada", invA4([mA4, { ...mA4, admin: false }]), "recusa");
confere("A4: lista vazia no esperado e recusada", invA4([]), "recusa");
confere("inventario com registro ainda nao vigente invalido", inv(ok1 + "\n" + linhaInv("L1.2", [{ tipo: "tabela", identidade: { nome: "t01" }, presenca: "presente", atributos: {} }]) + "\n"), "recusa");
const TAB = { tipo: "tabela", identidade: { esquema: "erp", nome: "t01" }, presenca: "presente", atributos: { dono: "erp_dono", rls: true, forcado: true, concessoes: [] } };
const FUN = { tipo: "funcao", identidade: { esquema: "erp", assinatura: "f_ctx()" }, presenca: "presente", atributos: { dono: "erp_funcoes", definidor: true, search_path: "", execute: [] } };
const POLI = { tipo: "politica", identidade: { esquema: "erp", tabela: "t01", nome: "p_08a" }, presenca: "presente", atributos: { modo: "PERMISSIVE", comando: "SELECT", papeis: ["erp_operador"], using: "true", with_check: null } };
confere("inventario com registros futuros validos (tabela, funcao, politica)", inv(ok1 + "\n" + linhaInv("L1.2", [TAB, FUN, POLI]) + "\n"), "aceita");
confere("inventario futuro com rls fora de booleano", inv(ok1 + "\n" + linhaInv("L1.2", [{ ...TAB, atributos: { ...TAB.atributos, rls: "sim" } }]) + "\n"), "recusa");
confere("inventario futuro com execute fora de lista", inv(ok1 + "\n" + linhaInv("L1.2", [{ ...FUN, atributos: { ...FUN.atributos, execute: null } }]) + "\n"), "recusa");
confere("inventario futuro com comando de politica invalido", inv(ok1 + "\n" + linhaInv("L1.2", [{ ...POLI, atributos: { ...POLI.atributos, comando: "MERGE" } }]) + "\n"), "recusa");
confere("inventario com concessao repetida", inv(linhaInv("L0.8", [ESQ("erp", null, [{ papel: "PUBLIC", acao: "USAGE", conceder: false }, { papel: "PUBLIC", acao: "USAGE", conceder: false }])]) + "\n"), "recusa");
const invConflito = lerInventario(linhaInv("L0.7", [ESQ("erp", "erp_dono")]) + "\n" + linhaInv("L0.8", [ESQ("erp", "erp_funcoes")]) + "\n", calReal);
confere("inventario com dono em conflito entre registros vigentes", lanca(() => ava6(6, antes6, invConflito)), "recusa");
const invTabela = new Map([...invReal].map(([k, v]) => [k, k === "L0.8" ? [...v, TAB] : v]));
confere("PR 6B: tabela vigente no inventario, ausente do retrato", caso6({}, { inv: invTabela }), "falha");
const BANCO6B = { tipo: "banco", identidade: { nome: "postgres" }, presenca: "presente", atributos: { dono: null, concessoes: [] } };
const invBanco = new Map([...invReal].map(([k, v]) => [k, k === "L0.8" ? [...v, BANCO6B] : v]));
confere("tipo sem comparacao nesta versao em registro vigente (banco)", caso6({}, { inv: invBanco }), "falha");
confere("acl com PUBLIC e opcao de conceder", JSON.stringify(lerAcl("{=U/a,b=X*/a}")), JSON.stringify([{ papel: "PUBLIC", acao: "USAGE", conceder: false }, { papel: "b", acao: "EXECUTE", conceder: true }]));
confere("acl com nome entre aspas", lanca(() => lerAcl("{\"a b\"=U/a}")), "recusa");
confere("historico com espaco no lugar da barra", lanca(() => lerHistorico("esquema supabase_migrations\n")), "recusa");
confere("historico com TAB no lugar da barra", lanca(() => lerHistorico("esquema\tsupabase_migrations\n")), "recusa");
confere("historico com CRLF", lanca(() => lerHistorico("esquema|supabase_migrations\r\n")), "recusa");
confere("historico com prefixo", lanca(() => lerHistorico("esquema|supabase_*\n")), "recusa");
confere("historico com esquema inteiro como tabela", lanca(() => lerHistorico("tabela|supabase_migrations\n")), "recusa");

// PR 6B: tabela e politica no inventario (L1.2, L1.3, L1.5, L1.6, L1.15, L1.16, L1.17), avaliadas no PR 7.
// Retratos sinteticos; nomes e papeis conforme o desenho (T01, T02, T04; P-08a e P-08b).
const hex6b = (s) => Buffer.from(s, "utf8").toString("hex");
const TXT6B = "(usuario_id = auth.uid())";
const tab6b = (esq, nome, { tipo = "r", dono = "erp_dono", rls = "true", forcado = "true", acl = "" } = {}) => `objeto|${esq}|${nome}|tipo=${tipo}|dono=${dono}|rls=${rls}|forcado=${forcado}|acl=${acl}`;
const pol6b = (esq, tabela, nome, { modo = "PERMISSIVE", cmd = "SELECT", papeis = "erp_funcoes", using = TXT6B, check = "" } = {}) => `politica|${esq}|${tabela}|${nome}|${modo}|${cmd}|${papeis}|using=${hex6b(using)}|check=${hex6b(check)}`;
const SEL6B = "{erp_funcoes=r/erp_dono}";
const T01_6B = tab6b("erp", "tenant");
const T02_6B = tab6b("erp_interno", "usuario_vinculo", { acl: SEL6B });
const T04_6B = tab6b("erp_interno", "operador_plataforma", { acl: SEL6B });
const P08A_6B = pol6b("erp_interno", "usuario_vinculo", "p_08a");
const P08B_6B = pol6b("erp_interno", "operador_plataforma", "p_08b");
const RET7 = [T01_6B, T02_6B, T04_6B, P08A_6B, P08B_6B];
const avaliar7 = (linhas, numero = 7, inv = invReal) => avaliar6(ANTES6, {}, { numero, inv, extra: linhas });
const motivos7 = (linhas, numero = 7) => avaliar7(linhas, numero).achados.map((a) => `${a.regra}: ${a.motivo}`).join("\n");
const falha7 = (linhas, trecho) => (sit(avaliar7(linhas)) === "falha" && motivos7(linhas).includes(trecho) ? "falha" : `sem "${trecho}": ${sit(avaliar7(linhas))}`);
const troca7 = (de, para) => RET7.map((l) => (l === de ? para : l));
const sem7 = (...fora) => RET7.filter((l) => !fora.includes(l));

confere("PR 7: tres tabelas e duas politicas conforme o inventario", sit(avaliar7(RET7)), "passa");
confere("PR 6 nao antecipa tabela e politica do PR 7", sit(avaliar7(RET7, 6)), "falha");
confere("L1.16: falta T01", falha7(sem7(T01_6B), "falta tabela erp.tenant"), "falha");
confere("L1.16: falta T02", falha7(sem7(T02_6B), "falta tabela erp_interno.usuario_vinculo"), "falha");
confere("L1.16: falta T04", falha7(sem7(T04_6B), "falta tabela erp_interno.operador_plataforma"), "falha");
confere("L1.16: T02 sem RLS", falha7(troca7(T02_6B, tab6b("erp_interno", "usuario_vinculo", { rls: "false", forcado: "false", acl: SEL6B })), "rls=false, esperado true"), "falha");
confere("L1.16: T04 com RLS habilitado e nao forcado", falha7(troca7(T04_6B, tab6b("erp_interno", "operador_plataforma", { forcado: "false", acl: SEL6B })), "forcado=false, esperado true"), "falha");
confere("L1.16: T01 sem RLS", falha7(troca7(T01_6B, tab6b("erp", "tenant", { rls: "false", forcado: "false" })), "rls=false, esperado true"), "falha");
confere("L1.16: T02 com outro dono", falha7(troca7(T02_6B, tab6b("erp_interno", "usuario_vinculo", { dono: "erp_funcoes", acl: SEL6B })), "dono=erp_funcoes, esperado erp_dono"), "falha");
confere("T02 como visao", falha7(troca7(T02_6B, tab6b("erp_interno", "usuario_vinculo", { tipo: "v", acl: SEL6B })), "tipo v, esperado r"), "falha");
confere("L1.2: SELECT de erp_consulta em T02", falha7(troca7(T02_6B, tab6b("erp_interno", "usuario_vinculo", { acl: "{erp_funcoes=r/erp_dono,erp_consulta=r/erp_dono}" })), "erp_consulta"), "falha");
confere("L1.2: SELECT de authenticated em T02", falha7(troca7(T02_6B, tab6b("erp_interno", "usuario_vinculo", { acl: "{erp_funcoes=r/erp_dono,authenticated=r/erp_dono}" })), "authenticated"), "falha");
confere("L1.5: SELECT a anon em T04", falha7(troca7(T04_6B, tab6b("erp_interno", "operador_plataforma", { acl: "{erp_funcoes=r/erp_dono,anon=r/erp_dono}" })), "anon"), "falha");
confere("L1.15: SELECT a PUBLIC em T04", falha7(troca7(T04_6B, tab6b("erp_interno", "operador_plataforma", { acl: "{erp_funcoes=r/erp_dono,=r/erp_dono}" })), "PUBLIC"), "falha");
confere("L1.17: INSERT de erp_funcoes em T01", falha7(troca7(T01_6B, tab6b("erp", "tenant", { acl: "{erp_funcoes=a/erp_dono}" })), "INSERT"), "falha");
confere("L1.3: falta SELECT de erp_funcoes em T02", falha7(troca7(T02_6B, tab6b("erp_interno", "usuario_vinculo")), "falta concessao"), "falha");
confere("L1.6: SELECT de erp_funcoes em T04 com opcao de conceder", falha7(troca7(T04_6B, tab6b("erp_interno", "operador_plataforma", { acl: "{erp_funcoes=r*/erp_dono}" })), "opcao de conceder"), "falha");
confere("L1.3: falta p_08a", falha7(sem7(P08A_6B), "falta politica erp_interno.usuario_vinculo.p_08a"), "falha");
confere("L1.6: falta p_08b", falha7(sem7(P08B_6B), "falta politica erp_interno.operador_plataforma.p_08b"), "falha");
confere("L1.6: p_08b para authenticated", falha7(troca7(P08B_6B, pol6b("erp_interno", "operador_plataforma", "p_08b", { papeis: "authenticated" })), "papeis=authenticated, esperado erp_funcoes"), "falha");
confere("L1.3: p_08a com comando UPDATE", falha7(troca7(P08A_6B, pol6b("erp_interno", "usuario_vinculo", "p_08a", { cmd: "UPDATE" })), "comando=UPDATE, esperado SELECT"), "falha");
confere("L1.3: p_08a restritiva", falha7(troca7(P08A_6B, pol6b("erp_interno", "usuario_vinculo", "p_08a", { modo: "RESTRICTIVE" })), "modo=RESTRICTIVE, esperado PERMISSIVE"), "falha");
confere("L1.3: p_08a com WITH CHECK", falha7(troca7(P08A_6B, pol6b("erp_interno", "usuario_vinculo", "p_08a", { check: "true" })), "texto de WITH CHECK diferente do esperado"), "falha");
confere("G.11: politica extra em T01", falha7([...RET7, pol6b("erp", "tenant", "p_extra")], "G.11 sobra"), "falha");
confere("G.11: tabela extra no ERP", falha7([...RET7, tab6b("erp", "t03")], "G.11 sobra"), "falha");
confere("L1.15: politica para anon em T01", falha7([...RET7, pol6b("erp", "tenant", "p_anon", { papeis: "anon" })], "P-10"), "falha");
confere("L1.15: politica para PUBLIC em T01", falha7([...RET7, pol6b("erp", "tenant", "p_publica", { papeis: "public" })], "P-10"), "falha");
confere("G.8: informe de USING nao fixado em p_08a e p_08b", String(avaliar7(RET7).informes.filter((i) => i.startsWith("G.8: texto de USING de politica")).length), "2");
confere("relatorio sem o texto das expressoes", String(motivos7([...RET7, pol6b("erp", "tenant", "p_extra")]).includes(hex6b(TXT6B))), "false");
confere("politica no formato anterior, sem using e check", lanca(() => lerRetrato("politica|erp|t|p|PERMISSIVE|SELECT|erp_funcoes\n", "antigo")), "recusa");
const invUsing = new Map([...invReal].map(([k, v]) => [k, k === "L1.3" ? v.map((it) => (it.tipo === "politica" ? { ...it, atributos: { ...it.atributos, using: TXT6B } } : it)) : v]));
confere("USING fixado no inventario e igual ao do retrato", sit(avaliar7(RET7, 7, invUsing)), "passa");
confere("USING fixado: sem informe de texto livre para p_08a", String(avaliar7(RET7, 7, invUsing).informes.some((i) => i.includes("usuario_vinculo.p_08a"))), "false");
confere("USING fixado e diferente no retrato", sit(avaliar7(troca7(P08A_6B, pol6b("erp_interno", "usuario_vinculo", "p_08a", { using: "true" })), 7, invUsing)), "falha");
confere("PR 6 nao antecipa tabela e politica do PR 7: so G.11 sobra", regras(avaliar7(RET7, 6)), "G.11 sobra");

// PR 6B: nenhum caminho do relatorio traz USING ou WITH CHECK, nem em hexadecimal (I5). Alteracao de politica
// ja existente na base, sobra e falta em relacao a referencia e politica nova com expressoes, com achados e informes.
const TXT6B_NOVO = "(usuario_id = auth.uid() and ativo)";
const saida6b = (r) => [...r.achados.map((a) => `${a.regra}: ${a.motivo}`), ...r.informes].join("\n");
const vaza6b = (r, ...textos) => String(["using=", "check=", hex6b(TXT6B), hex6b(TXT6B_NOVO), ...textos.map(hex6b)].some((t) => saida6b(r).includes(t)));
const avalia6b = (antes, depois, referencia = new Set([...config, ...antes])) => avaliar({ numero: 7, vigencia: calReal, referencia, config, antes, depois, inventario: invReal, historico: histReal });
const ret6b = (linhas) => lerRetrato(linhas.join("\n") + "\n", "ret6b");
const P08A_NOVO = pol6b("erp_interno", "usuario_vinculo", "p_08a", { using: TXT6B_NOVO });
const ID_P08A = "politica|erp_interno|usuario_vinculo|p_08a|PERMISSIVE|SELECT|erp_funcoes";
const acha6b = (r, regra, inicio) => String(r.achados.some((a) => a.regra === regra && a.motivo.startsWith(inicio + ID_P08A)));

const alterada = avalia6b(ret6b([...ANTES6, P08A_6B]), ret6b([...ANTES6, P08A_NOVO]));
confere("G.11 base: politica ja existente na base alterada pelo PR", acha6b(alterada, "G.11 base", "migracao do PR alterou ou removeu item da base: "), "true");
confere("G.11 base: relatorio da alteracao sem expressao", vaza6b(alterada), "false");
const aMais = avalia6b(ret6b([...ANTES6, P08A_6B]), ret6b([...ANTES6, P08A_6B]), ret6b(ANTES6));
confere("G.11 plataforma: politica a mais no retrato antes, em relacao a referencia", acha6b(aMais, "G.4/G.7/G.11 plataforma", "sobra em relacao ao retrato de referencia: "), "true");
confere("G.11 plataforma: relatorio da sobra sem expressao", vaza6b(aMais), "false");
const aMenos = avalia6b(ret6b(ANTES6), ret6b(ANTES6), ret6b([...ANTES6, P08A_6B]));
confere("G.11 plataforma: politica da referencia ausente do retrato antes", acha6b(aMenos, "G.4/G.7/G.11 plataforma", "falta em relacao ao retrato de referencia: "), "true");
confere("G.11 plataforma: relatorio da falta sem expressao", vaza6b(aMenos), "false");
confere("relatorio inteiro sem expressao: politica nova com USING e WITH CHECK", vaza6b(avaliar7([...RET7, pol6b("erp", "tenant", "p_extra", { using: TXT6B_NOVO, check: TXT6B_NOVO })])), "false");
confere("relatorio inteiro sem expressao: USING fixado e diferente", vaza6b(avaliar7(troca7(P08A_6B, pol6b("erp_interno", "usuario_vinculo", "p_08a", { using: "true" })), 7, invUsing), "true"), "false");


console.log(erros === 0 ? "Casos do portao: todos conferem" : `Casos do portao: ${erros} divergencia(s)`);
process.exitCode = erros === 0 ? 0 : 1;
