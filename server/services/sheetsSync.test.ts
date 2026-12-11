import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ENV } from "../_core/env";
import { sendLeadToSheets } from "./sheetsSync";

// Nunca falar com a planilha de verdade nos testes: o fetch é simulado.
const lead = {
  leadCode: "2612111530-001",
  nome: "João Silva",
  telefone: "11999999999",
  email: "joao@email.com",
  cidade: "São Paulo",
  tempo_compra: "quanto_antes",
  situacao_atual: "quero_trocar",
  renda: "3000_6000",
  criterio_escolha: "custo_beneficio",
  cnpj_mei: "nao_cnpj",
  idades: "35, 32",
  pontuacao: 9,
  temperatura: "quente",
  prioridade: "Sim",
  status: "completo",
  createdAt: new Date(),
};

function respostaDoRobo(body: string, ok = true) {
  return vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 500, text: async () => body });
}

describe("sendLeadToSheets", () => {
  const urlOriginal = ENV.googleSheetsWebhookUrl;
  beforeEach(() => {
    (ENV as { googleSheetsWebhookUrl: string }).googleSheetsWebhookUrl = "https://exemplo.test/robo";
  });
  afterEach(() => {
    (ENV as { googleSheetsWebhookUrl: string }).googleSheetsWebhookUrl = urlOriginal;
    vi.unstubAllGlobals();
  });

  it("confirma quando o robô responde success:true", async () => {
    const fetchMock = respostaDoRobo('{"success":true,"action":"update","row":130}');
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendLeadToSheets(lead, "atualizar")).toBe(true);

    const enviado = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(enviado["ID LEAD"]).toBe("2612111530-001");
    expect(enviado.acao).toBe("atualizar");
    expect(enviado.Temperatura).toBe("QUENTE");
    expect(JSON.parse(enviado.Respostas)["Quando pretende comprar?"]).toBe("O quanto antes");
  });

  it("falha quando o robô responde 200 mas com success:false", async () => {
    vi.stubGlobal("fetch", respostaDoRobo('{"success":false,"error":"planilha travada"}'));
    expect(await sendLeadToSheets(lead, "inserir")).toBe(false);
  });

  it("falha quando o robô devolve uma página em vez de JSON", async () => {
    vi.stubGlobal("fetch", respostaDoRobo("<html>Erro</html>"));
    expect(await sendLeadToSheets(lead, "inserir")).toBe(false);
  });

  it("falha quando a URL da planilha não está configurada", async () => {
    (ENV as { googleSheetsWebhookUrl: string }).googleSheetsWebhookUrl = "";
    expect(await sendLeadToSheets(lead, "inserir")).toBe(false);
  });
});
