/**
 * Envio de leads para a Google Planilha (via robô Apps Script).
 * A planilha é o registro oficial dos leads; o robô dela repassa ao BotConversa.
 */

import { ENV } from "../_core/env";
import { formatAllResponses } from "../utils/valueMapper";

/**
 * Formata um lead para envio ao Google Sheets
 */
function formatLeadForSheets(lead: any) {
  const createdAt = lead.createdAt ? new Date(lead.createdAt) : new Date();
  const temperatura = String(lead.temperatura || 'frio').toUpperCase();
  
  // Formatar respostas do quiz
  const respostasFormatadas = {
    "Quando pretende comprar?": lead.tempo_compra ? formatAllResponses({ tempo_compra: lead.tempo_compra }).tempo_compra : "",
    "Qual é sua situação atual?": lead.situacao_atual ? formatAllResponses({ situacao_atual: lead.situacao_atual }).situacao_atual : "",
    "Qual é sua faixa de renda?": lead.renda ? formatAllResponses({ renda: lead.renda }).renda : "",
    "O que é mais importante para você?": lead.criterio_escolha ? formatAllResponses({ criterio_escolha: lead.criterio_escolha }).criterio_escolha : "",
    "Você tem CNPJ/MEI?": lead.cnpj_mei ? formatAllResponses({ cnpj_mei: lead.cnpj_mei }).cnpj_mei : "",
    "Quais são as idades?": lead.idades || "",
  };
  
  // Normalizar status para exibição amigável
  const statusDisplay = lead.status === "completo" ? "Concluído" : "Incompleto";

  return {
    "ID LEAD": lead.leadCode ?? "",
    "Data/Hora": createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    "Nome": lead.nome || "",
    "Telefone": lead.telefone || "",
    "Email": lead.email || "",
    "Cidade": lead.cidade || "",
    "Status": statusDisplay,
    "Respostas": JSON.stringify(respostasFormatadas, null, 2),
    "pontuacao": lead.pontuacao ?? 0,       // chave explícita para a Coluna G da planilha
    "Pontuação": lead.pontuacao ?? 0,       // alias amigável para o cabeçalho
    "Temperatura": temperatura,
    "Prioridade": lead.prioridade || "Não",
  };
}

/**
 * Envia um lead para o Google Sheets
 * @param lead - dados do lead
 * @param acao - "inserir" (Passo 1, linha nova) ou "atualizar" (Passo 2, atualiza linha existente pelo ID LEAD)
 */
export async function sendLeadToSheets(lead: any, acao: "inserir" | "atualizar" = "inserir"): Promise<boolean> {
  const webhookUrl = ENV.googleSheetsWebhookUrl;
  if (!webhookUrl) {
    console.warn("[Sheets Sync] GOOGLE_SHEETS_WEBHOOK_URL não configurada");
    return false;
  }

  try {
    const formattedLead = formatLeadForSheets(lead);
    // Adicionar campo acao para o Google Apps Script saber se deve inserir ou atualizar
    const payload = { ...formattedLead, acao };
    console.log("[Sheets Sync] Payload formatado a enviar:", JSON.stringify(payload, null, 2));

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25_000),
    });

    const responseText = await response.text();
    if (!response.ok) {
      console.error("[Sheets Sync] Erro na resposta:", response.status, responseText.slice(0, 500));
      return false;
    }

    // O robô responde 200 mesmo quando dá erro por dentro: só vale se disser success:true
    let resultado: { success?: boolean; ok?: boolean; error?: string; row?: number } = {};
    try {
      resultado = JSON.parse(responseText);
    } catch {
      console.error("[Sheets Sync] Resposta inesperada do robô (não é JSON):", responseText.slice(0, 300));
      return false;
    }
    if (!(resultado.success || resultado.ok)) {
      console.error("[Sheets Sync] Robô recusou o lead:", resultado.error ?? responseText.slice(0, 300));
      return false;
    }

    console.log(`[Sheets Sync] ✅ Lead ${lead.leadCode} gravado na linha ${resultado.row ?? "?"}`);
    return true;
  } catch (error) {
    console.error("[Sheets Sync] Erro ao enviar lead para Google Sheets:", error);
    return false;
  }
}
