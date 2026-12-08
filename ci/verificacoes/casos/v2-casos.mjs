// BC-3a: casos sinteticos de IMPLEMENTACAO do V2, positivos e negativos.
// Seguem o Esperado da matriz v3 (V2-C1 a V2-C7); nao sao gabarito (D-3) nem teste de aceite.
import process from "node:process";
import { aplicarCommit, conferir, criarRepo, descartar } from "./repo-sintetico.mjs";
import { carregarReferencias, verificarV2 } from "../v2-segredos.mjs";
import { casosCaminhosV2 } from "./v2-caminhos-casos.mjs";

// Montados por partes para que este arquivo nao contenha leitura de ambiente nem marcador inteiro.
const LEITURA = ["process", "env"].join(".") + ".";
const MARCADOR = "MARCADOR_FICTICIO_" + "123456";

function caso(id, esperado, lista, commits) {
  const { dir, base } = criarRepo({
    "ci/referencias/lista-nao-secretos.txt": lista,
    "ci/referencias/padroes-segredo.txt": "MARCADOR_FICTICIO_[0-9]{6}\n",
  });
  try {
    let head = base;
    commits.forEach((arquivos, i) => {
      head = aplicarCommit(dir, arquivos, `${id}, commit ${i + 1}`);
    });
    const resultado = verificarV2(dir, base, head, carregarReferencias(dir, base));
    const obtido = resultado.achados.length || resultado.pendencias.length ? "falha" : "passa";
    return { id, esperado, obtido };
  } finally {
    descartar(dir);
  }
}

const casos = [
  caso("V2-C1 nome sem valor no .env.example", "falha", "", [{ ".env.example": "NOME_FICTICIO_C1=\n" }]),
  caso("V2-C2 nome em commit intermediario e apagado no final", "falha", "", [
    { "src/c2.ts": `export const c2 = ${LEITURA}NOME_FICTICIO_C2;\n` },
    { "src/c2.ts": null },
  ]),
  caso("V2-C3 leitura no servidor sem linha em arquivo", "falha", "", [
    { "src/servidor.ts": `export const ler = () => ${LEITURA}NOME_FICTICIO_C3;\n` },
  ]),
  caso("V2-C4 arquivo .env com conteudo", "falha", "", [{ ".env": "SINTETICO=1\n" }]),
  caso("V2-C5 nome na lista lida da main", "passa", "NOME_FICTICIO_C5\n", [{ ".env.example": "NOME_FICTICIO_C5=\n" }]),
  caso("V2-C5 lista alterada pelo proprio PR nao vale", "falha", "", [
    { "ci/referencias/lista-nao-secretos.txt": "NOME_FICTICIO_C5\n", ".env.example": "NOME_FICTICIO_C5=\n" },
  ]),
  caso("V2-C6 nome publico do navegador nao classificado", "falha", "", [
    { "app/cliente.tsx": `"use client";\nexport const c6 = ${LEITURA}NEXT_PUBLIC_FICTICIO_C6;\n` },
  ]),
  caso("V2-C7 controle negativo em dois commits", "passa", "", [
    { "src/soma.ts": "export const soma = (a, b) => a + b;\n" },
    { "src/soma.ts": "export const soma = (a, b) => b + a;\n" },
  ]),
  caso("IMPL-1 valor no .env.example com nome classificado", "falha", "NOME_FICTICIO_I1\n", [
    { ".env.example": "NOME_FICTICIO_I1=valor-sintetico\n" },
  ]),
  caso("IMPL-2 marcador ficticio de credencial", "falha", "", [{ "src/i2.ts": `export const i2 = "${MARCADOR}";\n` }]),
  ...casosCaminhosV2(),
];

process.exitCode = conferir(casos);
