// PR 6B (I5, G.8, L1.15, L1.16): controle independente das politicas e do RLS no retrato. Sem rede e
// sem banco: le so o retrato depois das migracoes. Complementa o portao principal e nao o substitui:
// vale para toda tabela e toda politica do retrato, esteja ou nao no inventario esperado.
//   1. toda linha politica| no formato do I5 (USING e WITH CHECK em hexadecimal minusculo, vazio sem expressao);
//   2. toda tabela de erp e de erp_interno com RLS habilitado e forcado (G.8, L1.16);
//   3. toda politica em tabela do mesmo retrato, com RLS habilitado e forcado;
//   4. nenhuma politica para anon, para PUBLIC nem sem papel (P-10, L1.15).
// O relatorio traz regra e nome do objeto; nunca o texto das expressoes. Falha fechada em qualquer duvida.
import console from "node:console";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

const LIMITE = 256 * 1024;
const NOME = "[a-z_][a-z0-9_]*";
const ESQUEMAS_ERP = new Set(["erp", "erp_interno"]);
const POLITICA = new RegExp(`^politica\\|(${NOME})\\|(${NOME})\\|([^|]+)\\|(?:PERMISSIVE|RESTRICTIVE)\\|(?:ALL|SELECT|INSERT|UPDATE|DELETE)\\|([^|]*)\\|using=(?:[0-9a-f]{2})*\\|check=(?:[0-9a-f]{2})*$`);

function camposDe(partes) {
  const f = {};
  for (const p of partes) {
    const i = p.indexOf("=");
    if (i > 0) f[p.slice(0, i)] = p.slice(i + 1);
  }
  return f;
}

export function verificarPoliticas(texto) {
  if (typeof texto !== "string" || !/^[\x20-\x7e\n]*$/.test(texto) || Buffer.byteLength(texto) > LIMITE) {
    throw new Error("retrato fora de ASCII imprimivel com LF ou acima de 256 KiB");
  }
  const linhas = texto.split("\n").filter((l) => l !== "");
  const tabelas = new Map();
  const erros = [];
  let doErp = 0;
  for (const l of linhas) {
    if (!l.startsWith("objeto|")) continue;
    const p = l.split("|");
    const f = camposDe(p.slice(3));
    tabelas.set(`${p[1]}|${p[2]}`, f);
    if (ESQUEMAS_ERP.has(p[1]) && (f.tipo === "r" || f.tipo === "p")) {
      doErp += 1;
      if (f.rls !== "true" || f.forcado !== "true") erros.push(`tabela ${p[1]}.${p[2]} sem RLS habilitado e forcado (G.8, L1.16)`);
    }
  }
  let politicas = 0;
  linhas.forEach((l, i) => {
    if (!l.startsWith("politica|")) return;
    politicas += 1;
    const m = POLITICA.exec(l);
    if (!m) {
      erros.push(`linha ${i + 1}: politica fora do formato do I5`);
      return;
    }
    const [, esquema, tabela, nome, papeis] = m;
    const alvo = `${esquema}.${tabela}.${nome}`;
    const t = tabelas.get(`${esquema}|${tabela}`);
    if (t === undefined) erros.push(`politica ${alvo} sem a tabela no mesmo retrato`);
    else if (t.rls !== "true" || t.forcado !== "true") erros.push(`politica ${alvo} em tabela sem RLS habilitado e forcado (G.8, L1.16)`);
    const lista = papeis === "" ? [] : papeis.split(",");
    if (lista.length === 0) erros.push(`politica ${alvo} sem papel (P-10, L1.15)`);
    for (const r of lista) if (r === "anon" || r.toLowerCase() === "public") erros.push(`politica ${alvo} para ${r} (P-10, L1.15)`);
  });
  return { erros, politicas, tabelas: doErp };
}

function lerArquivo(caminho) {
  const st = lstatSync(caminho);
  if (!st.isFile() || st.isSymbolicLink() || st.size > LIMITE) throw new Error("retrato nao e arquivo comum ou passa de 256 KiB");
  return readFileSync(caminho, "utf8");
}

function principal() {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw new Error("informe so o retrato depois das migracoes");
  const r = verificarPoliticas(lerArquivo(args[0]));
  for (const e of r.erros) console.log(`FALHA I5 (G.8, L1.15, L1.16): ${e}`);
  if (r.erros.length === 0) console.log(`I5: passou (${r.politicas} politicas; ${r.tabelas} tabelas do ERP, todas com RLS habilitado e forcado; nenhuma politica para anon, PUBLIC ou sem papel).`);
  return r.erros.length === 0 ? 0 : 1;
}

// Ponto de entrada: compara o caminho real deste arquivo com o do script chamado, para valer tambem
// por link simbolico. Importado pelos casos, nao avalia. Se a comparacao falhar, falha fechada.
function chamadoDireto() {
  if (process.argv[1] === undefined) return false;
  return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
}

let direto = false;
try {
  direto = chamadoDireto();
} catch (erro) {
  console.log(`FALHA I5 de entrada: ponto de entrada nao conferido (${erro.message})`);
  process.exitCode = 1;
}
if (direto) {
  try {
    process.exitCode = principal();
  } catch (erro) {
    console.log(`FALHA I5 de entrada: ${erro.message}`);
    process.exitCode = 1;
  }
}
