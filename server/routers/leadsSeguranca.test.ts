import { describe, it, expect, vi, beforeEach } from "vitest";

// Nunca falar com a planilha nem com o Facebook nos testes
const sheets = vi.hoisted(() => ({ sendLeadToSheets: vi.fn(async () => true) }));
vi.mock("../services/sheetsSync", () => sheets);
vi.mock("../services/facebookCapiService", () => ({ sendLeadToFacebookCapi: vi.fn(async () => true) }));

import { leadsRouter, gerarLeadCode, codigoValido } from "./leadsRouter";
import { limparLimites, dentroDoLimite } from "../utils/rateLimit";

function caller(ip = "200.1.1.1") {
  const req = { headers: { "x-forwarded-for": ip }, socket: {} } as any;
  return leadsRouter.createCaller({ req, res: {} as any, user: null });
}

const contato = { nome: "Maria Teste", telefone: "(79) 99999-0000", email: "maria@exemplo.com", cidade: "Aracaju" };
const respostas = { tempo_compra: "quanto_antes", situacao_atual: "quero_trocar", renda: "3000_6000", criterio_escolha: "qualidade", cnpj_mei: "nao_cnpj", idades: "30" };

beforeEach(() => {
  limparLimites();
  sheets.sendLeadToSheets.mockClear();
});

describe("código do lead", () => {
  it("é aleatório e no formato esperado", () => {
    const a = gerarLeadCode(), b = gerarLeadCode();
    expect(codigoValido(a)).toBe(true);
    expect(a).not.toBe(b);
  });
  it("códigos antigos ou inventados não são aceitos", () => {
    for (const c of ["83", "0000", "2612111530-427", "2612111530-ZZZZZZZZZZ", ""]) expect(codigoValido(c)).toBe(false);
  });
});

describe("proteções do formulário", () => {
  it("lead normal é gravado com telefone só em dígitos", async () => {
    const r = await caller().submitInitial(contato);
    expect(codigoValido(r.leadCode)).toBe(true);
    expect(sheets.sendLeadToSheets).toHaveBeenCalledTimes(1);
    expect(sheets.sendLeadToSheets.mock.calls[0][0].telefone).toBe("79999990000");
  });

  it("robô que preenche o campo-armadilha não grava nada", async () => {
    await caller().submitInitial({ ...contato, website: "http://spam" });
    await caller().submitCompleted({ ...contato, ...respostas, leadCode: "0000", website: "http://spam" });
    expect(sheets.sendLeadToSheets).not.toHaveBeenCalled();
  });

  it("telefone inválido é recusado", async () => {
    await expect(caller().submitInitial({ ...contato, telefone: "123" })).rejects.toThrow();
    await expect(caller().submitInitial({ ...contato, telefone: "(00) 99999-0000" })).rejects.toThrow();
    expect(sheets.sendLeadToSheets).not.toHaveBeenCalled();
  });

  it("texto gigante é recusado", async () => {
    await expect(caller().submitInitial({ ...contato, nome: "a".repeat(500) })).rejects.toThrow();
  });

  it("ID antigo da planilha é trocado por um código novo (não sobrescreve outro lead)", async () => {
    const r = await caller().submitCompleted({ ...contato, ...respostas, leadCode: "83" });
    expect(r.leadCode).not.toBe("83");
    expect(codigoValido(r.leadCode)).toBe(true);
    expect(sheets.sendLeadToSheets.mock.calls[0][0].leadCode).toBe(r.leadCode);
  });

  it("limita envios repetidos do mesmo IP", async () => {
    const c = caller("200.9.9.9");
    for (let i = 0; i < 5; i++) await c.submitInitial(contato);
    await expect(c.submitInitial(contato)).rejects.toThrow(/Muitos envios/);
    // outra pessoa continua conseguindo
    await expect(caller("201.1.1.1").submitInitial(contato)).resolves.toMatchObject({ success: true });
  });
});

describe("limite de envios", () => {
  it("libera de novo depois da janela", () => {
    const t = 1_000_000;
    expect(dentroDoLimite("x", 1, 1000, t)).toBe(true);
    expect(dentroDoLimite("x", 1, 1000, t + 10)).toBe(false);
    expect(dentroDoLimite("x", 1, 1000, t + 1001)).toBe(true);
  });
});
