// BC-4 (PR 3): casos sinteticos de IMPLEMENTACAO do portao, sobre retratos ficticios, sem banco.
// Seguem o Esperado da D-2 e do calendario; nao sao gabarito nem teste de aceite.
import console from "node:console";
import process from "node:process";
import { avaliar, lerCalendario, lerRetrato, lerTitulo } from "../portao-retrato.mjs";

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

const vigencia = lerCalendario(CAL);
const config = lerRetrato("config|\"major_version\": 17,\n", "c");
const base = lerRetrato("esquema|public|dono=pg_database_owner|acl=\npapel|anon|login=false\n", "b");
const referencia = new Set([...config, ...base]);
const sit = (r) => (r.achados.length === 0 ? "passa" : "falha");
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

console.log(erros === 0 ? "Casos do portao: todos conferem" : `Casos do portao: ${erros} divergencia(s)`);
process.exitCode = erros === 0 ? 0 : 1;
