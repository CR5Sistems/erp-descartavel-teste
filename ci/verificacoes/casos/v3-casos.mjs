// BC-3b: casos sinteticos de IMPLEMENTACAO das verificacoes estaticas, positivos e negativos.
// Seguem o Esperado da matriz v3; nao sao gabarito (D-3) nem teste de aceite.
// "sem-objeto": alvo sem rota, cliente ou banco; nunca conta como passou.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { aplicarCommit, conferir, criarRepo, descartar } from "./repo-sintetico.mjs";
import { carregarReferencias, verificarV3 } from "../v3-estaticas.mjs";

const REFS_SEM_ENVOLTORIO = {
  "ci/referencias/lista-nao-secretos.txt": "",
  "ci/referencias/lista-excecoes.txt": "",
};
const REFS = { ...REFS_SEM_ENVOLTORIO, "ci/referencias/envoltorio-transacao.txt": "src/db/envoltorio.ts\n" };
const LAYOUT = 'export const dynamic = "force-dynamic";\nexport const fetchCache = "force-no-store";\n';
const PAGINA = "export default function Pagina() {\n  return null;\n}\n";
const APP = { "app/layout.tsx": LAYOUT, "app/painel/page.tsx": PAGINA };
const PG = 'import pg from "pg";\nexport const cliente = pg;\n';

function situacao(resultado, regra) {
  const toca = (lista) => lista.some((x) => x.regra.split("/").some((r) => r.startsWith(regra)));
  if (toca(resultado.achados)) return "falha";
  if (toca(resultado.pendencias)) return "pendente";
  if (toca(resultado.naoAplicaveis)) return "sem-objeto";
  return "passa";
}

function caso(id, regra, esperado, arquivos, { refs = REFS, rotas = null } = {}) {
  const { dir, base } = criarRepo(refs);
  const build = rotas ? mkdtempSync(join(tmpdir(), "bc3-build-")) : null;
  try {
    const head = aplicarCommit(dir, arquivos, id);
    if (build) writeFileSync(join(build, "prerender-manifest.json"), JSON.stringify({ routes: rotas }));
    const obtido = situacao(verificarV3(dir, head, carregarReferencias(dir, base), build), regra);
    return { id, esperado, obtido };
  } finally {
    descartar(dir);
    if (build) descartar(build);
  }
}

const casos = [
  caso("SEM-ROTA alvo sem rota nao comprova V3.1.a", "V3.1.a", "sem-objeto", { "src/soma.ts": "export const s = 1;\n" }),
  caso("V3.1.a-POS configuracao global sem cache", "V3.1.a", "passa", APP, { rotas: {} }),
  caso("V3.1.a-NEG layout sem configuracao global", "V3.1.a", "falha", { ...APP, "app/layout.tsx": PAGINA }, { rotas: {} }),
  caso("V3.1.b-POS pagina sem sobreposicao", "V3.1.b", "passa", APP, { rotas: {} }),
  caso("V3.1.b-NEG revalidacao na pagina", "V3.1.b", "falha", { ...APP, "app/painel/page.tsx": `export const revalidate = 60;\n${PAGINA}` }),
  caso("V3.1.b-NEG cache de fetch", "V3.1.b", "falha", { "src/dados.ts": 'export const f = () => fetch("/x", { cache: "force-cache" });\n' }),
  caso("V3.1.b-POS revalidate zero com espaco na pagina", "V3.1.b", "passa", {
    ...APP,
    "app/painel/page.tsx": `export const revalidate = 0;\n${PAGINA}`,
    "app/relatorio/page.tsx": `export const revalidate = 0\n${PAGINA}`,
  }, { rotas: {} }),
  caso("V3.1.b-POS revalidate zero com espaco no fetch", "V3.1.b", "passa", {
    ...APP,
    "src/dados.ts": 'export const f = () => fetch("/x", { next: { revalidate: 0 } });\n',
    "src/dados-fim.ts": 'export const f = () => fetch("/x", { next: { revalidate: 0\n} });\n',
  }, { rotas: {} }),
  caso("V3.1.b-POS zero com comentario na pagina", "V3.1.b", "passa", {
    ...APP,
    "app/painel/page.tsx": `export const revalidate = 0 // sem cache\n${PAGINA}`,
    "app/relatorio/page.tsx": `export const revalidate =0 // sem cache\n${PAGINA}`,
  }, { rotas: {} }),
  caso("V3.1.b-POS zero com comentario no fetch", "V3.1.b", "passa", {
    ...APP,
    "src/dados.ts": [
      'export const c1 = () => fetch("/x", { next: { revalidate:0/* sem cache */ } });',
      'export const c2 = () => fetch("/x", { next: { revalidate:0 /* sem cache */ } });',
      'export const c3 = () => fetch("/x", { next: { revalidate:0 // sem cache',
      "} });",
      'export const c4 = () => fetch("/x", { next: { revalidate: 0 /* sem cache */ } });',
      'export const c5 = () => fetch("/x", { next: { revalidate: 0 // sem cache',
      "} });",
      'export const c7 = () => fetch("/x", { next: { revalidate:0, /* sem cache */ } });',
      "",
    ].join("\n"),
  }, { rotas: {} }),
  caso("V3.1.b-NEG valor continua na linha seguinte na pagina", "V3.1.b", "falha", {
    ...APP,
    "app/painel/page.tsx": `export const revalidate = 0\n  + 60;\n${PAGINA}`,
  }),
  caso("V3.1.b-NEG valor continua na linha seguinte no fetch", "V3.1.b", "falha", {
    "src/dados.ts": 'export const f = () => fetch("/x", { next: { revalidate: 0\n  + 60 } });\n',
  }),
  caso("V3.1.b-NEG fetch com revalidate 0.5", "V3.1.b", "falha", {
    "src/dados.ts": 'export const f = () => fetch("/x", { next: { revalidate: 0.5 } });\n',
  }),
  caso("V3.1.b-NEG fetch com revalidate 0 + 60", "V3.1.b", "falha", {
    "src/dados.ts": 'export const f = () => fetch("/x", { next: { revalidate: 0 + 60 } });\n',
  }),
  caso("V3.1.c-POS build sem rota estatica", "V3.1.c", "passa", APP, { rotas: { "/_not-found": {} } }),
  caso("V3.1.c-NEG rota estatica no build", "V3.1.c", "falha", APP, { rotas: { "/painel": {} } }),
  caso("V3.1.c-PEND sem saida de build", "V3.1.c", "pendente", APP),
  caso("V3.2.a-POS cliente sem modulo de servidor", "V3.2.a", "passa", {
    "app/botao.tsx": '"use client";\nimport { rotulo } from "./rotulo";\nexport const b = rotulo;\n',
    "app/rotulo.ts": 'export const rotulo = "ok";\n',
  }),
  caso("V3.2.a-NEG cliente importa modulo de servidor", "V3.2.a", "falha", {
    "app/botao.tsx": '"use client";\nimport { s } from "../src/server/sessao";\nexport const b = s;\n',
    "src/server/sessao.ts": 'import "server-only";\nexport const s = 1;\n',
  }),
  caso("V3.2.a-NEG nome publico nao classificado", "V3.2.a", "falha", {
    "app/botao.tsx": '"use client";\nexport const b = "NEXT_PUBLIC_FICTICIO_X";\n',
  }),
  caso("SEM-BANCO alvo sem cliente SQL nao comprova V3.3", "V3.3", "sem-objeto", { "src/soma.ts": "export const s = 1;\n" }),
  caso("V3.3-POS cliente SQL so no envoltorio", "V3.3", "passa", { "src/db/envoltorio.ts": PG }),
  caso("V3.3-NEG cliente SQL fora do envoltorio", "V3.3", "falha", { "src/db/envoltorio.ts": PG, "src/relatorio.ts": PG }),
  caso("V3.3-PEND envoltorio nao declarado na main", "V3.3", "pendente", { "src/relatorio.ts": PG }, { refs: REFS_SEM_ENVOLTORIO }),
];

process.exitCode = conferir(casos);
