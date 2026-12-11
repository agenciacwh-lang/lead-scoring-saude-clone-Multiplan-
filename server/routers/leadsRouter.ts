/**
 * Router tRPC para gerenciar leads
 *
 * Caminho do lead: Site → Google Planilha → BotConversa (sem banco de dados).
 * O site só grava na planilha; o robô da planilha (Apps Script) é quem envia
 * para o BotConversa, uma vez por passo.
 *
 * Arquitetura de dois tempos (Carrinho Abandonado):
 *   Passo 1 — leads.submitInitial   → Gera leadCode e cria a linha na planilha (Lead Incompleto)
 *   Passo 2 — leads.submitCompleted → Calcula o scoring e atualiza a mesma linha (Lead Concluiu)
 *
 * Regras:
 *   - O frontend DEVE armazenar o leadCode retornado no Passo 1 e enviá-lo no Passo 2
 *   - Scoring calculado exclusivamente no backend (não confiar no frontend)
 *   - O Passo 2 só responde sucesso depois que a planilha confirmou a gravação;
 *     se falhar, o frontend mostra o erro e deixa tentar de novo
 */

import { randomInt } from "crypto";
import { TRPCError } from "@trpc/server";
import { publicProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { sendLeadToFacebookCapi } from "../services/facebookCapiService";
import { sendLeadToSheets } from "../services/sheetsSync";

/** ID LEAD único sem depender de banco: data/hora + 3 dígitos aleatórios (ex.: 2612111530-427). */
function gerarLeadCode(): string {
  const agora = new Date(Date.now() - 3 * 60 * 60 * 1000); // horário de Brasília
  const p = (n: number) => String(n).padStart(2, "0");
  const data = `${String(agora.getUTCFullYear()).slice(2)}${p(agora.getUTCMonth() + 1)}${p(agora.getUTCDate())}`;
  const hora = `${p(agora.getUTCHours())}${p(agora.getUTCMinutes())}`;
  return `${data}${hora}-${String(randomInt(0, 1000)).padStart(3, "0")}`;
}

// ─── Lógica de Lead Scoring (espelho do frontend) ────────────────────────────
const SCORE_MAP: Record<string, number> = {
  // tempo_compra (IDs reais do quizData.ts)
  pesquisando: 0,
  proximos_meses: 1,
  esse_mes: 2,
  quanto_antes: 3,
  // situacao_atual
  nunca_tive: 1,
  ja_tive: 2,
  quero_trocar: 3,
  // renda
  ate_1500: 0,
  "1500_3000": 0,
  "3000_6000": 2,
  acima_6000: 3,
  // criterio_escolha
  preco: 0,
  custo_beneficio: 1,
  qualidade: 2,
  // cnpj_mei
  sim_cnpj: 1,
  nao_cnpj: 0,
};

export function calcularScoreBackend(answers: Record<string, string>): {
  total: number;
  temperatura: "frio" | "morno" | "quente";
  prioridade: "Sim" | "Não";
} {
  let total = 0;
  const campos = ["tempo_compra", "situacao_atual", "renda", "criterio_escolha", "cnpj_mei"];
  for (const campo of campos) {
    const valor = answers[campo];
    if (valor && SCORE_MAP[valor] !== undefined) {
      total += SCORE_MAP[valor];
    }
  }
  total = Math.min(total, 10);

  const isPriority =
    answers.tempo_compra === "quanto_antes" || answers.situacao_atual === "quero_trocar";

  let temperatura: "frio" | "morno" | "quente";
  if (total <= 3) {
    temperatura = "frio";
  } else if (total <= 7) {
    temperatura = "morno";
  } else {
    temperatura = "quente";
  }

  // Bump: frio com prioridade sobe para morno
  if (isPriority && temperatura === "frio") {
    temperatura = "morno";
  }

  return { total, temperatura, prioridade: isPriority ? "Sim" : "Não" };
}

// ─── Router ──────────────────────────────────────────────────────────────────
export const leadsRouter = router({

  /**
   * PASSO 1 — Captura Imediata
   * Disparado quando o usuário clica em "Responder perguntas".
   * Gera o leadCode e cria a linha na planilha com status "Lead Incompleto".
   * Retorna o leadCode para o frontend armazenar e usar no Passo 2.
   */
  submitInitial: publicProcedure
    .input(
      z.object({
        nome: z.string(),
        telefone: z.string(),
        email: z.string(),
        cidade: z.string(),
      })
    )
    .mutation(async ({ input }) => {
      const telefoneLimpo = input.telefone.replace(/\D/g, "");
      const leadCode = gerarLeadCode();
      console.log("[Leads] PASSO 1 — Captura imediata:", input.nome, telefoneLimpo, "| ID LEAD:", leadCode);

      const sheetsSent = await sendLeadToSheets({
        leadCode,
        nome: input.nome,
        telefone: telefoneLimpo,
        email: input.email,
        cidade: input.cidade,
        tempo_compra: "",
        situacao_atual: "",
        renda: "",
        criterio_escolha: "",
        cnpj_mei: "",
        idades: "",
        pontuacao: 0,
        temperatura: "frio",
        prioridade: "Não",
        status: "incompleto",
        createdAt: new Date(),
      }, "inserir");
      console.log("[Leads] PASSO 1 — Google Sheets:", sheetsSent ? "✅ Enviado" : "❌ Falhou");

      return {
        success: true,
        leadCode,   // ← Frontend DEVE armazenar e enviar no Passo 2
        sheetsSent,
      };
    }),

  /**
   * PASSO 2 — Conclusão do quiz
   * Calcula o scoring no backend e atualiza a linha do Passo 1 na planilha.
   * Só responde sucesso depois que a planilha confirmou; se falhar, lança erro
   * para o frontend mostrar "Tentar enviar de novo" sem perder as respostas.
   */
  submitCompleted: publicProcedure
    .input(
      z.object({
        leadCode: z.string(),           // ID LEAD gerado no Passo 1
        nome: z.string(),
        telefone: z.string(),
        email: z.string(),
        cidade: z.string(),
        tempo_compra: z.string(),
        situacao_atual: z.string(),
        renda: z.string(),
        criterio_escolha: z.string(),
        cnpj_mei: z.string(),
        idades: z.string(),
      })
    )
    .mutation(async ({ input }) => {
      // Se o Passo 1 falhou no navegador, o leadCode chega "0000": gera um novo
      // para não misturar leads diferentes na mesma linha.
      const leadCode = input.leadCode && input.leadCode !== "0000" ? input.leadCode : gerarLeadCode();
      console.log("[Leads] PASSO 2 — Conclusão do quiz:", input.nome, "| ID LEAD:", leadCode);

      const telefoneLimpo = input.telefone.replace(/\D/g, "");

      // Calcular scoring no backend (não confiar no frontend)
      const answers = {
        tempo_compra: input.tempo_compra,
        situacao_atual: input.situacao_atual,
        renda: input.renda,
        criterio_escolha: input.criterio_escolha,
        cnpj_mei: input.cnpj_mei,
        idades: input.idades,
      };
      const { total: pontuacao, temperatura, prioridade } = calcularScoreBackend(answers);
      console.log("[Leads] PASSO 2 — Scoring calculado:", { pontuacao, temperatura, prioridade });

      const sheetsSent = await sendLeadToSheets({
        leadCode,
        nome: input.nome,
        telefone: telefoneLimpo,
        email: input.email,
        cidade: input.cidade,
        ...answers,
        pontuacao,
        temperatura,
        prioridade,
        status: "completo",
        createdAt: new Date(),
      }, "atualizar");
      console.log("[Leads] PASSO 2 — Google Sheets:", sheetsSent ? "✅ Enviado" : "❌ Falhou");

      if (!sheetsSent) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Não foi possível registrar suas respostas. Tente novamente.",
        });
      }

      // Facebook CAPI em segundo plano: não prende o visitante
      void sendLeadToFacebookCapi({
        leadId: leadCode,
        email: input.email,
        telefone: telefoneLimpo,
        pageUrl: undefined,
      })
        .then((ok) => console.log("[Leads] PASSO 2 — Facebook CAPI:", ok ? "✅ Enviado" : "❌ Falhou"))
        .catch((fbError) => console.error("[Leads] PASSO 2 — Erro Facebook CAPI:", fbError));

      return {
        success: true,
        leadCode,
        pontuacao,
        temperatura,
        message: "Lead concluído com sucesso",
      };
    }),
});
