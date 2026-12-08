// Casos sinteticos de implementacao do V2; nao sao casos de aceite.
import { Buffer } from "node:buffer";
import { aplicarCommit, criarRepo, descartar } from "./repo-sintetico.mjs";
import { carregarReferencias, verificarV2 } from "../v2-segredos.mjs";

export function casosCaminhosV2() {
  const marca = ["MARCA_DE_TESTE", "V2"].join("_");
  const leitura = ["process", "env", "NOME_SINTETICO_V2"].join(".");
  const casos = [
    {
      id: "IMPL-V2 caminho com acento",
      arquivos: { "src/ação/x.ts": `// linha neutra\nexport const x = "${marca}";\n` },
      esperado: ["V2.a/credencial:src/ação/x.ts:2"],
    },
    {
      id: "IMPL-V2 caminho com espaco",
      arquivos: { "src/com espaco/y.ts": `export const y = ${leitura};\n` },
      esperado: ["V2.b/nome-nao-classificado:src/com espaco/y.ts:1"],
    },
    {
      id: "IMPL-V2 binario sem linhas textuais",
      arquivos: {
        "src/0-binario.ts": Buffer.from(`\0${marca}\n${leitura}\n`),
        "src/binário/.env": Buffer.from(`\0${marca}\n`),
        "src/z-texto.ts": `export const z = "${marca}";\n`,
      },
      esperado: [
        "V2.a/arquivo-env:src/binário/.env:-",
        "V2.a/credencial:src/z-texto.ts:1",
      ],
    },
  ];

  return casos.map(({ id, arquivos, esperado }) => {
    const { dir, base } = criarRepo({
      "ci/referencias/lista-nao-secretos.txt": "",
      "ci/referencias/padroes-segredo.txt": `^.*${marca}.*$\n`,
    });
    try {
      const head = aplicarCommit(dir, arquivos, id);
      const resultado = verificarV2(dir, base, head, carregarReferencias(dir, base));
      const obtido = resultado.achados.map((a) => `${a.regra}/${a.tipo}:${a.arquivo}:${a.linha ?? "-"}`).sort().join("|");
      return { id, esperado: esperado.join("|"), obtido: resultado.pendencias.length ? "pendente" : obtido };
    } finally {
      descartar(dir);
    }
  });
}
