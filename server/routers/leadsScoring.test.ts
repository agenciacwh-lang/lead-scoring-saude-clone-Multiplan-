import { describe, it, expect } from "vitest";
import { calcularScoreBackend } from "./leadsRouter";

const base = { tempo_compra: "pesquisando", situacao_atual: "nunca_tive", renda: "ate_1500", criterio_escolha: "preco", cnpj_mei: "nao_cnpj" };

describe("pontuação do quiz", () => {
  it("mínimo: 1 ponto, frio, sem prioridade", () => {
    expect(calcularScoreBackend(base)).toEqual({ total: 1, temperatura: "frio", prioridade: "Não" });
  });
  it("3 pontos ainda é frio", () => {
    expect(calcularScoreBackend({ ...base, situacao_atual: "ja_tive", criterio_escolha: "custo_beneficio" }).temperatura).toBe("frio");
  });
  it("4 pontos vira morno", () => {
    const r = calcularScoreBackend({ ...base, renda: "3000_6000", criterio_escolha: "custo_beneficio" });
    expect(r).toMatchObject({ total: 4, temperatura: "morno" });
  });
  it("7 pontos ainda é morno e 8 vira quente", () => {
    expect(calcularScoreBackend({ ...base, tempo_compra: "esse_mes", renda: "3000_6000", criterio_escolha: "qualidade" })).toMatchObject({ total: 7, temperatura: "morno" });
    expect(calcularScoreBackend({ ...base, tempo_compra: "esse_mes", renda: "3000_6000", criterio_escolha: "qualidade", cnpj_mei: "sim_cnpj" })).toMatchObject({ total: 8, temperatura: "quente" });
  });
  it("prioridade faz frio subir para morno", () => {
    expect(calcularScoreBackend({ ...base, tempo_compra: "quanto_antes" })).toEqual({ total: 4, temperatura: "morno", prioridade: "Sim" });
    expect(calcularScoreBackend({ ...base, situacao_atual: "quero_trocar", tempo_compra: "pesquisando" })).toMatchObject({ total: 3, temperatura: "morno", prioridade: "Sim" });
  });
  it("máximo fica em 10", () => {
    expect(calcularScoreBackend({ tempo_compra: "quanto_antes", situacao_atual: "quero_trocar", renda: "acima_6000", criterio_escolha: "qualidade", cnpj_mei: "sim_cnpj" })).toMatchObject({ total: 10, temperatura: "quente" });
  });
});
