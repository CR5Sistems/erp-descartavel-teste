// BC-3b (1c-2): verificacoes estaticas na versao exata do PR: V3.1 metodos 1 e 2 (configuracao
// global e sobreposicoes de cache), V3.2.a e V3.3 estatica. Referencias lidas da main.
// Fora daqui (1d): metodo 3, respostas do aplicativo e consulta sem transacao. Nunca relata valor.
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import process from "node:process";
import { git, lerArgs, lerListaGit, relatar } from "./comum.mjs";

const CODIGO = /\.[cm]?[jt]sx?$/;
const ENTRADA = /^(?:src\/)?(?:app\/(?:.+\/)?(?:page|route|layout|template|default)|pages\/.+|middleware)\.[cm]?[jt]sx?$/;
const ACAO_DE_SERVIDOR = /^\s*["']use server["']/m;
const LAYOUT_RAIZ = /^(?:src\/)?app\/layout\.[cm]?[jt]sx?$/;
const DINAMICA = /export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/;
const SEM_CACHE_DE_FETCH = /export\s+const\s+fetchCache\s*=\s*["']force-no-store["']/;
const CLIENTE = /^\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*["']use client["']/;
const SO_SERVIDOR = /^\s*import\s+["']server-only["']/m;
const IMPORTACAO = /(?:from\s+|import\s*\(?\s*|require\s*\(\s*)["']([^"']+)["']/g;
const PACOTES_SQL = new Set(["pg", "pg-pool", "postgres", "@vercel/postgres"]);
const PUBLICO = /\bNEXT_PUBLIC_([A-Za-z0-9_]+)/g;
// Revalidacao com zero literal nao acusa quando o valor termina no zero: no sinal da regra (";" na
// pagina; "," ou "}" no fetch), com comentario de bloco opcional antes, ou no fim da linha ou num
// comentario de linha, desde que a proxima linha de codigo nao continue a expressao com operador.
// As formas ATE_O_SINAL nao aceitam fim de linha nem comentario de linha; valem com CONTINUA.
const SO_COMENTARIO = /^\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*(?:\/\/.*)?\s*$/;
const CONTINUA = /^\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*(?:[-+*%&|^?.<>=([`]|!=|\/(?![/*])|(?:in|instanceof|as|satisfies)\b)/;
const PAGINA_ATE_O_SINAL = /export\s+const\s+revalidate\s*=(?!\s*0\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*;)/;
const FETCH_ATE_O_SINAL = /next\s*:\s*\{[^}]*\brevalidate\s*:(?!\s*0\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*[,}])/;
const SOBREPOSICOES = [
  ["revalidacao", /export\s+const\s+revalidate\s*=(?!\s*0\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*(?:;|\/\/|$))/, PAGINA_ATE_O_SINAL],
  ["revalidacao-sob-demanda", /\brevalidate(?:Path|Tag)\s*\(/],
  ["renderizacao-estatica", /export\s+const\s+dynamic\s*=\s*["'](?:force-static|auto|error)["']/],
  ["cache-de-dados", /\bunstable_cache\b|["']use cache(?::[^"']*)?["']|\bcache(?:Life|Tag)\s*\(/],
  ["cache-de-fetch", /cache\s*:\s*["'](?:force-cache|default)["']|next\s*:\s*\{[^}]*\brevalidate\s*:(?!\s*0\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*(?:[,}]|\/\/|$))/, FETCH_ATE_O_SINAL],
  ["cache-de-fetch-global", /export\s+const\s+fetchCache\s*=\s*["'](?!force-no-store)/],
  ["geracao-estatica", /\b(?:generateStaticParams|getStaticProps|getStaticPaths)\b/],
  ["cabecalho-de-cache", /cache-control[^\n]*(?:\bpublic\b|s-maxage|stale-while-revalidate|max-age=(?!0\b))/i],
  ["cache-react", /import\s*\{[^}]*\bcache\b[^}]*\}\s*from\s*["']react["']/],
];

export function carregarReferencias(repo, sha) {
  const naoSecretos = lerListaGit(repo, sha, "ci/referencias/lista-nao-secretos.txt");
  const excecoes = lerListaGit(repo, sha, "ci/referencias/lista-excecoes.txt");
  const envoltorio = lerListaGit(repo, sha, "ci/referencias/envoltorio-transacao.txt");
  const pendencias = [];
  if (naoSecretos === null) pendencias.push({ regra: "V3.2.a", motivo: "lista de nao secretos ausente na main" });
  if (excecoes === null) pendencias.push({ regra: "V3.1.g", motivo: "lista de excecoes ausente na main" });
  else if (excecoes.length > 0) pendencias.push({ regra: "V3.1.g", motivo: "formato de excecao nao definido; nada aplicado" });
  return { naoSecretos: new Set(naoSecretos ?? []), envoltorio: envoltorio?.[0] ?? null, pendencias };
}

function resolver(especificador, origem, codigo) {
  let candidatos = [];
  if (especificador.startsWith("@/")) candidatos = [`src/${especificador.slice(2)}`, especificador.slice(2)];
  else if (especificador.startsWith(".")) candidatos = [posix.join(posix.dirname(origem), especificador)];
  for (const c of candidatos) {
    for (const s of ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"]) {
      if (codigo.has(c + s)) return c + s;
    }
  }
  return null;
}

function eModuloDeServidor(especificador, origem, codigo) {
  if (especificador === "server-only" || PACOTES_SQL.has(especificador)) return true;
  const alvo = resolver(especificador, origem, codigo);
  return alvo !== null && (/(^|\/)server\/|\.server\./.test(alvo) || SO_SERVIDOR.test(codigo.get(alvo)));
}

// A proxima linha de codigo depois de i, sem linhas em branco ou so de comentario, comeca por operador.
function continuaNaSeguinte(linhas, i) {
  const proxima = linhas.slice(i + 1).find((l) => !SO_COMENTARIO.test(l));
  return proxima !== undefined && CONTINUA.test(proxima);
}

function porLinha(texto, re, aoAchar) {
  texto.split("\n").forEach((linha, i) => {
    for (const m of linha.matchAll(re)) aoAchar(m, i + 1);
  });
}

export function verificarV3(repo, head, ref, build) {
  const achados = [];
  const pendencias = [...ref.pendencias];
  const naoAplicaveis = [];
  const marcar = (regra, tipo, arquivo, linha) => achados.push({ regra, tipo, arquivo, linha });
  const caminhos = git(repo, ["ls-tree", "-r", "-z", "--name-only", head]).split("\0").filter(Boolean);
  const lidos = caminhos.filter((c) => !c.startsWith("ci/") && (CODIGO.test(c) || /(?<!lock)\.json$/.test(c)));
  const codigo = new Map(lidos.map((c) => [c, git(repo, ["show", `${head}:${c}`])]));

  // V3.1 metodo 1: inventario estatico e busca de sobreposicoes em todo o codigo.
  const entradas = lidos.filter((c) => ENTRADA.test(c) || ACAO_DE_SERVIDOR.test(codigo.get(c)));
  for (const [caminho, texto] of codigo) {
    const linhas = texto.split("\n");
    linhas.forEach((linha, i) => {
      for (const [tipo, re, ateOSinal] of SOBREPOSICOES) {
        if (re.test(linha) || (ateOSinal?.test(linha) && continuaNaSeguinte(linhas, i))) marcar("V3.1.b", tipo, caminho, i + 1);
      }
    });
  }
  if (entradas.length === 0) {
    naoAplicaveis.push({ regra: "V3.1.a/V3.1.c", motivo: "alvo sem pagina, rota, acao de servidor ou middleware" });
  } else {
    const layout = caminhos.find((c) => LAYOUT_RAIZ.test(c));
    const texto = layout ? codigo.get(layout) : "";
    if (!DINAMICA.test(texto) || !SEM_CACHE_DE_FETCH.test(texto)) {
      marcar("V3.1.a", "sem-configuracao-global-sem-cache", layout ?? "app/layout", null);
    }
    // V3.1 metodo 2: saida do build da mesma versao; rota pre-renderizada ou com revalidacao falha.
    const manifesto = build ? join(build, "prerender-manifest.json") : null;
    if (!manifesto || !existsSync(manifesto)) {
      pendencias.push({ regra: "V3.1.c", motivo: "saida do build desta versao nao fornecida" });
    } else {
      const dados = JSON.parse(readFileSync(manifesto, "utf8"));
      for (const rota of [...Object.keys(dados.routes ?? {}), ...Object.keys(dados.dynamicRoutes ?? {})]) {
        if (!rota.startsWith("/_")) marcar("V3.1.c", "rota-estatica-ou-com-revalidacao", `build:${rota}`, null);
      }
    }
  }

  // V3.2.a: modulo de servidor importado em componente de cliente; nome publico nao classificado.
  const clientes = lidos.filter((c) => CLIENTE.test(codigo.get(c)));
  if (clientes.length === 0) naoAplicaveis.push({ regra: "V3.2.a", motivo: "alvo sem componente de cliente" });
  for (const cliente of clientes) {
    porLinha(codigo.get(cliente), IMPORTACAO, (m, linha) => {
      if (eModuloDeServidor(m[1], cliente, codigo)) marcar("V3.2.a", "modulo-de-servidor-em-cliente", cliente, linha);
    });
  }
  for (const [caminho, texto] of codigo) {
    porLinha(texto, PUBLICO, (m, linha) => {
      if (!ref.naoSecretos.has(`NEXT_PUBLIC_${m[1]}`)) marcar("V3.2.a", "nome-publico-nao-classificado", caminho, linha);
    });
  }

  // V3.3 estatica: cliente SQL e credencial de consulta so no envoltorio declarado na main.
  const usos = [];
  for (const [caminho, texto] of codigo) {
    porLinha(texto, IMPORTACAO, (m, linha) => {
      if (PACOTES_SQL.has(m[1])) usos.push({ caminho, linha, tipo: "cliente-sql-fora-do-envoltorio" });
    });
    porLinha(texto, /\berp_consulta\b/g, (m, linha) => usos.push({ caminho, linha, tipo: "credencial-fora-do-envoltorio" }));
  }
  if (usos.length === 0) naoAplicaveis.push({ regra: "V3.3", motivo: "alvo sem cliente SQL nem credencial de consulta" });
  else if (ref.envoltorio === null) pendencias.push({ regra: "V3.3", motivo: "envoltorio de transacao nao declarado na main" });
  else for (const u of usos) if (u.caminho !== ref.envoltorio) marcar("V3.3", u.tipo, u.caminho, u.linha);
  return { entradas, achados, pendencias, naoAplicaveis };
}

if (import.meta.main) {
  const a = lerArgs(process.argv.slice(2));
  const resultado = verificarV3(a.repo, a.head, carregarReferencias(a.repo, a["referencias-sha"]), a.build ?? null);
  process.stdout.write(`Inventario do metodo 1: ${resultado.entradas.length} pontos de entrada\n`);
  const versoes = { head: a.head, base: a.base, referencias: a["referencias-sha"] };
  process.exitCode = relatar("Estaticas V3.1 (metodos 1 e 2), V3.2.a e V3.3", versoes, resultado);
}
