import { describe, expect, it } from "vitest";

describe("soma sintética", () => {
  it("soma três parcelas sem rede nem banco", () => {
    const parcelas = [2, 3, 5];
    expect(parcelas.reduce((total, parcela) => total + parcela, 0)).toBe(10);
  });
});
