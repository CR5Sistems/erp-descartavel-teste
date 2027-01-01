// PR 6B (I5): casos sinteticos de IMPLEMENTACAO do controle independente das politicas. Retratos
// ficticios, sem banco. Seguem o formato do I5, G.8, L1.15 e L1.16; nao sao gabarito nem teste de aceite.
import console from "node:console";
import { spawnSync } from "node:child_process";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { verificarPoliticas } from "../portao-politicas.mjs";

let erros = 0;
function confere(id, obtido, esperado) {
  const ok = obtido === esperado;
  if (!ok) erros += 1;
  console.log(`${ok ? "ok" : "ERRO"} ${id}: obtido ${obtido}, esperado ${esperado}`);
}
const lanca = (fn) => {
  try {
    fn();
    return "aceita";
  } catch {
    return "recusa";
  }
};
const hex = (s) => Buffer.from(s, "utf8").toString("hex");
const obj = (nome, { esquema = "erp", tipo = "r", rls = true, forcado = true } = {}) => `objeto|${esquema}|${nome}|tipo=${tipo}|dono=erp_dono|rls=${rls}|forcado=${forcado}|acl=`;
const pol = (tab, nome, { esquema = "erp", papeis = "erp_funcoes", using = "true", check = "" } = {}) => `politica|${esquema}|${tab}|${nome}|PERMISSIVE|SELECT|${papeis}|using=${hex(using)}|check=${hex(check)}`;
const retrato = (...l) => `${l.join("\n")}\n`;
const sit = (texto, trecho) => {
  const r = verificarPoliticas(texto);
  if (r.erros.length === 0) return "passa";
  return trecho === undefined || r.erros.some((e) => e.includes(trecho)) ? "falha" : `falha sem "${trecho}"`;
};

confere("sem politica e sem tabela do ERP", sit(retrato("papel|a|login=false")), "passa");
confere("tabela com RLS habilitado e forcado, sem politica", sit(retrato(obj("t01"))), "passa");
confere("politica valida em tabela com RLS habilitado e forcado", sit(retrato(obj("t02"), pol("t02", "p_08a"))), "passa");
confere("politica valida em erp_interno", sit(retrato(obj("t02", { esquema: "erp_interno" }), pol("t02", "p_08a", { esquema: "erp_interno" }))), "passa");
confere("duas politicas, uma sem expressao de USING", sit(retrato(obj("t02"), pol("t02", "p_08a"), pol("t02", "p_x", { using: "" }))), "passa");
confere("tabela fora do ERP sem RLS", sit(retrato(obj("t99", { esquema: "public", rls: false, forcado: false }))), "passa");
confere("visao do ERP sem RLS nao e tabela", sit(retrato(obj("v01", { tipo: "v", rls: false, forcado: false }))), "passa");
confere("tabela do ERP sem RLS e sem politica", sit(retrato(obj("t01", { rls: false, forcado: false })), "tabela erp.t01 sem RLS habilitado e forcado (G.8, L1.16)"), "falha");
confere("tabela de erp_interno com RLS habilitado e nao forcado", sit(retrato(obj("t02", { esquema: "erp_interno", forcado: false })), "tabela erp_interno.t02 sem RLS habilitado e forcado (G.8, L1.16)"), "falha");
confere("tabela particionada do ERP sem RLS", sit(retrato(obj("t03", { tipo: "p", rls: false, forcado: false })), "tabela erp.t03 sem RLS"), "falha");
confere("formato anterior, sem using e check", sit(retrato(obj("t02"), "politica|erp|t02|p_08a|PERMISSIVE|SELECT|erp_funcoes"), "fora do formato do I5"), "falha");
confere("hexadecimal maiusculo", sit(retrato(obj("t02"), pol("t02", "p_08a").replace(hex("true"), "74727565".replace("7", "A"))), "fora do formato do I5"), "falha");
confere("hexadecimal de tamanho impar", sit(retrato(obj("t02"), pol("t02", "p_08a").replace(hex("true"), "7472756")), "fora do formato do I5"), "falha");
confere("texto em claro no lugar do hexadecimal", sit(retrato(obj("t02"), pol("t02", "p_08a").replace(hex("true"), "true")), "fora do formato do I5"), "falha");
confere("comando fora da lista", sit(retrato(obj("t02"), pol("t02", "p_08a").replace("|SELECT|", "|MERGE|")), "fora do formato do I5"), "falha");
confere("politica em tabela com RLS habilitado e nao forcado", sit(retrato(obj("t02", { forcado: false }), pol("t02", "p_08a")), "politica erp.t02.p_08a em tabela sem RLS habilitado e forcado"), "falha");
confere("politica sem a tabela no retrato", sit(retrato(obj("t01"), pol("t02", "p_08a")), "sem a tabela no mesmo retrato"), "falha");
confere("politica para anon", sit(retrato(obj("t02"), pol("t02", "p_08a", { papeis: "anon" })), "para anon (P-10, L1.15)"), "falha");
confere("politica para PUBLIC", sit(retrato(obj("t02"), pol("t02", "p_08a", { papeis: "public" })), "para public (P-10, L1.15)"), "falha");
confere("politica com anon entre outros papeis", sit(retrato(obj("t02"), pol("t02", "p_08a", { papeis: "erp_funcoes,anon" })), "para anon (P-10, L1.15)"), "falha");
confere("politica sem papel", sit(retrato(obj("t02"), pol("t02", "p_08a", { papeis: "" })), "sem papel (P-10, L1.15)"), "falha");
confere("relatorio sem o texto das expressoes", String(verificarPoliticas(retrato(obj("t02", { forcado: false }), pol("t02", "p_08a", { using: "segredo_x" }))).erros.some((e) => e.includes("segredo_x") || e.includes(hex("segredo_x")))), "false");
confere("retrato com caractere fora de ASCII", lanca(() => verificarPoliticas("papel|a\u00e9\n")), "recusa");
confere("retrato com caractere de controle", lanca(() => verificarPoliticas("papel|a\u0007\n")), "recusa");
confere("retrato sem texto", lanca(() => verificarPoliticas(null)), "recusa");

const pasta = mkdtempSync(join(tmpdir(), "i5-casos-"));
const arquivo = (nome, texto) => {
  const caminho = join(pasta, nome);
  writeFileSync(caminho, texto);
  return caminho;
};
const verificador = fileURLToPath(new URL("../portao-politicas.mjs", import.meta.url));
const roda = (...args) => spawnSync(process.execPath, [verificador, ...args], { encoding: "utf8" });
const bom = arquivo("bom.txt", retrato(obj("t02"), pol("t02", "p_08a")));
const ruim = arquivo("ruim.txt", retrato(obj("t02", { forcado: false }), pol("t02", "p_08a")));
const ligacao = join(pasta, "ligacao.txt");
symlinkSync(bom, ligacao);
const ligVerificador = join(pasta, "verificador-ligado.mjs");
symlinkSync(verificador, ligVerificador);
const rodaLigado = (...args) => spawnSync(process.execPath, [ligVerificador, ...args], { encoding: "utf8" });
confere("linha de comando, retrato bom: saida 0", String(roda(bom).status), "0");
confere("linha de comando, retrato bom: relatorio de aprovacao", String(/^I5: passou \(1 politicas; 1 tabelas do ERP/.test(roda(bom).stdout)), "true");
confere("linha de comando, retrato ruim: saida 1", String(roda(ruim).status), "1");
confere("linha de comando, retrato ruim: relatorio com regra e nome", String(/FALHA I5 \(G\.8, L1\.15, L1\.16\): tabela erp\.t02 sem RLS habilitado e forcado/.test(roda(ruim).stdout)), "true");
confere("linha de comando, sem argumento: saida 1", String(roda().status), "1");
confere("linha de comando, dois argumentos: saida 1", String(roda(bom, bom).status), "1");
confere("linha de comando, arquivo inexistente: saida 1", String(roda(join(pasta, "nao-existe.txt")).status), "1");
confere("linha de comando, retrato por ligacao simbolica: saida 1", String(roda(ligacao).status), "1");
confere("verificador chamado por ligacao simbolica, retrato ruim: saida 1", String(rodaLigado(ruim).status), "1");
confere("verificador chamado por ligacao simbolica avalia mesmo assim", String(/FALHA I5/.test(rodaLigado(ruim).stdout)), "true");
confere("verificador chamado por ligacao simbolica, retrato bom: saida 0", String(rodaLigado(bom).status), "0");

console.log(erros === 0 ? "Casos I5: todos conferem" : `Casos I5: ${erros} divergencia(s)`);
process.exitCode = erros === 0 ? 0 : 1;
