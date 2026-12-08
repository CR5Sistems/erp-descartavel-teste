// BC-3a (1c-1): V2.a e V2.b (Opcao C) em todos os commits entre a base e o PR.
// Relata arquivo, linha, commit e tipo; nunca valor nem nome nao classificado.
import process from "node:process";
import { git, lerArgs, lerListaGit, relatar } from "./comum.mjs";

const ARQUIVO_ENV = /(^|\/)\.env(\.[^/]*)?$/;
const LINHA_ENV = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;
const CODIGO = /\.[cm]?[jt]sx?$/;
const LEITURAS = [
  /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
  /process\.env\[\s*["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]\s*\]/g,
  /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
];
const nomeBase = (caminho) => caminho.split("/").pop();

// Referencias lidas do commit da main informado; a versao do PR nunca vale como referencia.
export function carregarReferencias(repo, sha) {
  const lista = lerListaGit(repo, sha, "ci/referencias/lista-nao-secretos.txt");
  const padroes = lerListaGit(repo, sha, "ci/referencias/padroes-segredo.txt");
  const pendencias = [];
  if (lista === null) pendencias.push({ regra: "V2.b", motivo: "lista de nao secretos ausente na main" });
  if (padroes === null) pendencias.push({ regra: "V2.a", motivo: "padroes de credencial ausentes na main" });
  return { naoSecretos: new Set(lista ?? []), padroes: (padroes ?? []).map((p) => new RegExp(p)), pendencias };
}

export function commitsDoPr(repo, base, head) {
  const inicio = git(repo, ["merge-base", base, head]).trim();
  return git(repo, ["rev-list", "--reverse", `${inicio}..${head}`]).split("\n").filter(Boolean);
}

const MOSTRAR = ["show", "--format=", "--no-color", "--no-renames", "--no-ext-diff", "--diff-merges=first-parent"];

function arquivosTocados(repo, commit) {
  return git(repo, [...MOSTRAR, "--name-status", commit])
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [status, caminho] = l.split("\t");
      return { status, caminho };
    });
}

function linhasAdicionadas(repo, commit) {
  const itens = [];
  let arquivo = null;
  let linha = 0;
  let anterior = "";
  for (const bruta of git(repo, [...MOSTRAR, "--unified=0", commit]).split("\n")) {
    if (bruta.startsWith("+++ ") && anterior.startsWith("--- ")) {
      arquivo = bruta.startsWith("+++ b/") ? bruta.slice(6) : null;
    } else if (bruta.startsWith("@@ ")) {
      linha = Number(/\+(\d+)/.exec(bruta)[1]);
    } else if (arquivo !== null && bruta.startsWith("+")) {
      itens.push({ arquivo, linha, texto: bruta.slice(1) });
      linha += 1;
    }
    anterior = bruta;
  }
  return itens;
}

export function analisarCommit(commit, arquivos, adicionadas, ref) {
  const achados = [];
  const marcar = (regra, tipo, arquivo, linha) => achados.push({ regra, tipo, arquivo, linha, commit });
  for (const { status, caminho } of arquivos) {
    if (status !== "D" && ARQUIVO_ENV.test(caminho) && nomeBase(caminho) !== ".env.example") {
      marcar("V2.a", "arquivo-env", caminho, null);
    }
  }
  for (const { arquivo, linha, texto } of adicionadas) {
    if (ref.padroes.some((p) => p.test(texto))) marcar("V2.a", "credencial", arquivo, linha);
    const nomes = [];
    const env = nomeBase(arquivo) === ".env.example" ? LINHA_ENV.exec(texto) : null;
    if (env) {
      nomes.push(env[1]);
      if (env[2].trim() !== "") marcar("V2.a", "valor-em-env-example", arquivo, linha);
    }
    if (CODIGO.test(arquivo)) for (const re of LEITURAS) for (const m of texto.matchAll(re)) nomes.push(m[1]);
    for (const nome of nomes) if (!ref.naoSecretos.has(nome)) marcar("V2.b", "nome-nao-classificado", arquivo, linha);
  }
  return achados;
}

export function verificarV2(repo, base, head, ref) {
  const commits = commitsDoPr(repo, base, head);
  const achados = commits.flatMap((c) => analisarCommit(c, arquivosTocados(repo, c), linhasAdicionadas(repo, c), ref));
  const pendencias = [...ref.pendencias];
  if (commits.length === 0) pendencias.push({ regra: "V2", motivo: "nenhum commit lido entre a base e o PR" });
  return { commits, achados, pendencias };
}

if (import.meta.main) {
  const a = lerArgs(process.argv.slice(2));
  const resultado = verificarV2(a.repo, a.base, a.head, carregarReferencias(a.repo, a["referencias-sha"]));
  process.stdout.write(`Commits do PR lidos: ${resultado.commits.length}\n`);
  const versoes = { head: a.head, base: a.base, referencias: a["referencias-sha"] };
  process.exitCode = relatar("V2 segredos em todos os commits do PR", versoes, resultado);
}
