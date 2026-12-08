// BC-3 (1c): utilidades comuns das verificacoes. Sem rede e sem banco.
// O relatorio traz so regra, tipo, arquivo, linha e commit; nunca valor.
import { execFileSync } from "node:child_process";
import process from "node:process";

export function git(repo, args) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

export function lerArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--") || argv[i + 1] === undefined) throw new Error(`argumento invalido na posicao ${i}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  for (const obrigatorio of ["repo", "base", "head", "referencias-sha"]) {
    if (!args[obrigatorio]) throw new Error(`argumento ausente: --${obrigatorio}`);
  }
  return args;
}

// Le uma referencia de um commit da main (nunca da arvore do PR). Arquivo ausente: null.
export function lerListaGit(repo, sha, caminho) {
  let texto;
  try {
    texto = execFileSync("git", ["-C", repo, "show", `${sha}:${caminho}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
  return texto.split("\n").map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("#"));
}

export function relatar(titulo, versoes, resultado) {
  const { achados, pendencias, naoAplicaveis = [] } = resultado;
  const linhas = [`## ${titulo}`, `PR: ${versoes.head} | base: ${versoes.base} | referencias: ${versoes.referencias}`];
  for (const a of achados) {
    const commit = a.commit ? ` commit ${a.commit.slice(0, 12)}` : "";
    linhas.push(`- FALHOU ${a.regra} ${a.tipo} em ${a.arquivo}:${a.linha ?? "-"}${commit}`);
  }
  for (const p of pendencias) linhas.push(`- PENDENTE ${p.regra}: ${p.motivo}`);
  for (const n of naoAplicaveis) linhas.push(`- SEM OBJETO ${n.regra}: ${n.motivo}; nao comprova a regra`);
  let situacao = "passou";
  if (achados.length) situacao = "falhou";
  else if (pendencias.length) situacao = "pendente, nao executado para fins de aceite";
  else if (naoAplicaveis.length) situacao = "sem objeto nesta versao, nao comprova";
  linhas.push(`Situacao: ${situacao}`);
  process.stdout.write(`${linhas.join("\n")}\n`);
  return achados.length || pendencias.length ? 1 : 0;
}
