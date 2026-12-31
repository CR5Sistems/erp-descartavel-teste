// D2.3 / G.11: verifica somente o retrato complementar dos tipos, sem rede e sem banco.
import { lstatSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const LIMITE = 256 * 1024;
const ERP = new Set(['erp', 'erp_interno']);
const HEX = '(?:[0-9a-f]{2})+';
const TIPO = new RegExp(`^tipo\\|(${HEX})\\|(${HEX})\\|classe=([bcdempr])\\|definido=(true|false)\\|dono=(${HEX})\\|acl=(-|${HEX})$`);

function deHex(entrada, rotulo, identificador = false) {
  const bytes = Buffer.from(entrada, 'hex');
  const texto = bytes.toString('utf8');
  if (Buffer.from(texto, 'utf8').compare(bytes) !== 0 || texto.includes('\0') || (identificador && bytes.length > 63)) {
    throw new Error(`${rotulo}: campo de tipo fora do formato`);
  }
  return texto;
}

export function lerTipos(texto, rotulo) {
  if (!/^(?:[ -~]+\n)+$/.test(texto) || Buffer.byteLength(texto) > LIMITE) {
    throw new Error(`${rotulo}: retrato de tipos ausente ou fora do formato`);
  }
  let quantidade;
  const tipos = new Map();
  for (const linha of texto.slice(0, -1).split('\n')) {
    const meta = /^tipos\|v1\|(0|[1-9][0-9]{0,5})$/.exec(linha);
    if (meta) {
      if (quantidade !== undefined) throw new Error(`${rotulo}: cabecalho de tipos repetido`);
      quantidade = Number(meta[1]);
      continue;
    }
    const item = TIPO.exec(linha);
    if (!item) throw new Error(`${rotulo}: linha de tipo fora do formato`);
    const [, esqHex, tipoHex, classe, definido, donoHex, aclHex] = item;
    const esquema = deHex(esqHex, rotulo, true);
    const nome = deHex(tipoHex, rotulo, true);
    deHex(donoHex, rotulo, true);
    if (aclHex !== '-' && !/^\{[\s\S]*\}$/.test(deHex(aclHex, rotulo))) throw new Error(`${rotulo}: ACL de tipo fora do formato`);
    const id = `${esqHex}|${tipoHex}`;
    if (tipos.has(id)) throw new Error(`${rotulo}: identidade de tipo repetida`);
    tipos.set(id, { esquema, nome, classe, definido, donoHex, aclHex });
  }
  if (quantidade !== tipos.size) throw new Error(`${rotulo}: cabecalho ausente ou contagem de tipos divergente`);
  return tipos;
}

function mostra({ esquema, nome }) {
  const simples = /^[a-z_][a-z0-9_]{0,62}$/;
  return [esquema, nome].map((s) => simples.test(s) ? s : '<identificador citado>').join('.');
}

export function verificarTipos(antes, depois, referencia) {
  const inicio = lerTipos(antes, 'antes');
  const fim = lerTipos(depois, 'depois');
  const esperado = lerTipos(referencia, 'referencia');
  if (esperado.size !== 0) throw new Error('referencia: o ERP 6A nao admite tipos esperados');
  const erros = [];
  for (const item of inicio.values()) {
    if (ERP.has(item.esquema)) erros.push(`tipo inesperado antes: ${mostra(item)}`);
  }
  for (const [id, item] of fim) {
    const antigo = inicio.get(id);
    if (ERP.has(item.esquema) || !antigo) {
      erros.push(`tipo inesperado depois: ${mostra(item)}`);
    } else {
      if (item.classe !== antigo.classe || item.definido !== antigo.definido) erros.push(`classe/definicao de tipo divergente: ${mostra(item)}`);
      if (item.donoHex !== antigo.donoHex) erros.push(`dono de tipo divergente: ${mostra(item)}`);
      if (item.aclHex !== antigo.aclHex) erros.push(`ACL de tipo divergente: ${mostra(item)}`);
    }
  }
  for (const [id, item] of inicio) {
    if (!fim.has(id)) erros.push(`tipo removido: ${mostra(item)}`);
  }
  return { erros, antes: inicio.size, depois: fim.size };
}

function lerArquivo(caminho) {
  const st = lstatSync(caminho);
  if (!st.isFile() || st.size > LIMITE) throw new Error('arquivo de tipos fora do limite ou nao regular');
  return readFileSync(caminho, 'latin1');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 3) throw new Error('informe tipos antes, tipos depois e referencia');
    const r = verificarTipos(...args.map(lerArquivo));
    if (r.erros.length) {
      for (const erro of r.erros) console.error(`ERRO G.11 (D2.3): ${erro}`);
      process.exitCode = 1;
    } else {
      console.log(`D2.3: passou (${r.antes} tipos antes, ${r.depois} depois; zero tipos nos esquemas ERP).`);
    }
  } catch (e) {
    console.error(`ERRO G.11 (D2.3): ${e.code ?? e.message}`);
    process.exitCode = 1;
  }
}
