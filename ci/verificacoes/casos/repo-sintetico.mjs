// BC-3: repositorio git sintetico e temporario para os casos de implementacao.
// Sem rede, sem dado real; identidade de commit ficticia em dominio .invalid.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { git } from "../comum.mjs";

export function aplicarCommit(dir, arquivos, mensagem) {
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    if (conteudo === null) {
      git(dir, ["rm", "-q", caminho]);
    } else {
      mkdirSync(dirname(join(dir, caminho)), { recursive: true });
      writeFileSync(join(dir, caminho), conteudo);
    }
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "--allow-empty", "--no-verify", "-m", mensagem]);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}

export function criarRepo(referencias) {
  const dir = mkdtempSync(join(tmpdir(), "bc3-caso-"));
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "caso-sintetico"]);
  git(dir, ["config", "user.email", "caso-sintetico@exemplo.invalid"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  const base = aplicarCommit(dir, { "src/base.ts": "export const base = 1;\n", ...referencias }, "base sintetica");
  return { dir, base };
}

export function descartar(dir) {
  rmSync(dir, { recursive: true, force: true });
}

export function conferir(casos) {
  let divergentes = 0;
  for (const { id, esperado, obtido } of casos) {
    if (esperado !== obtido) divergentes += 1;
    process.stdout.write(`- ${id}: esperado ${esperado}, obtido ${obtido}${esperado === obtido ? "" : " DIVERGENTE"}\n`);
  }
  process.stdout.write(`Casos de implementacao divergentes: ${divergentes} de ${casos.length}\n`);
  return divergentes === 0 ? 0 : 1;
}
