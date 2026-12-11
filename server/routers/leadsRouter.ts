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

import { randomBytes } from "crypto";
import { TRPCError } from "@trpc/server";
import { publicProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { sendLeadToFacebookCapi } from "../services/facebookCapiService";
import { sendLeadToSheets } from "../services/sheetsSync";
import { dentroDoLimite, ipDaRequisicao } from "../utils/rateLimit";

/**
 * ID LEAD único sem depender de banco: data/hora + 10 caracteres aleatórios
 * (ex.: 2612111530-9f3a1c7b2e). A parte aleatória impede que alguém adivinhe
 * o código de outro lead e sobrescreva a linha dele na planilha.
 */
export function gerarLeadCode(): string {
  const agora = new Date(Date.now() - 3 * 60 * 60 * 1000); // horário de Brasília
  const p = (n: number) => String(n).padStart(2, "0");
  const data = `${String(agora.getUTCFullYear()).slice(2)}${p(agora.getUTCMonth() + 1)}${p(agora.getUTCDate())}`;
  const hora = `${p(agora.getUTCHours())}${p(agora.getUTCMinutes())}`;
  return `${data}${hora}-${randomBytes(5).toString("hex")}`;
}

// ─── Proteções contra robôs e abuso ──────────────────────────────────────────
const DEZ_MIN = 10 * 60 * 1000;
/** Por pessoa (IP) a cada 10 min. */
const LIMITE_IP = { inicial: 5, conclusao: 8 };
/** Site inteiro a cada 10 min: teto de segurança contra ataque com muitos IPs. */
const LIMITE_GERAL = 120;

function conferirLimite(req: Parameters<typeof ipDaRequisicao>[0], passo: "inicial" | "conclusao") {
  const ip = ipDaRequisicao(req);
  const ok =
    dentroDoLimite(`ip:${passo}:${ip}`, LIMITE_IP[passo], DEZ_MIN) &&
    dentroDoLimite(`geral:${passo}`, LIMITE_GERAL, DEZ_MIN);
  if (!ok) {
    console.warn(`[Leads] Limite de envios atingido (${passo}) para ${ip}`);
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Muitos envios em pouco tempo. Aguarde alguns minutos e tente de novo.",
    });
  }
}

/** Celular brasileiro: DDD (11–99, sem zero) + 9 + 8 dígitos. Aceita 55 na frente. */
const telefoneSchema = z
  .string()
  .max(30)
  .transform((t) => t.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, ""))
  .refine((t) => /^[1-9][1-9]9\d{8}$/.test(t), "Telefone inválido");

const contatoSchema = {
  nome: z.string().trim().min(2).max(100),
  telefone: telefoneSchema,
  email: z.string().trim().max(150).email(),
  cidade: z.string().trim().min(2).max(100),
  /** Campo-armadilha invisível: pessoas deixam vazio, robôs preenchem. */
  website: z.string().max(200).optional(),
};
const resposta = z.string().max(60);

/** Formato gerado por gerarLeadCode(): 10 dígitos + hífen + 10 caracteres hexadecimais. */
export function codigoValido(codigo: string): boolean {
  return /^\d{10}-[0-9a-f]{10}$/.test(codigo);
}

function ehRobo(website?: string) {
  return Boolean(website && website.trim());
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
    .input(z.object(contatoSchema))
    .mutation(async ({ input, ctx }) => {
      const leadCode = gerarLeadCode();
      if (ehRobo(input.website)) {
        // Responde como se tivesse dado certo, para o robô não perceber; nada é gravado
        console.warn("[Leads] PASSO 1 — Campo-armadilha preenchido; envio ignorado.");
        return { success: true, leadCode, sheetsSent: true };
      }
      conferirLimite(ctx.req, "inicial");
      const telefoneLimpo = input.telefone;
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
        leadCode: z.string().max(40),   // ID LEAD gerado no Passo 1
        ...contatoSchema,
        tempo_compra: resposta,
        situacao_atual: resposta,
        renda: resposta,
        criterio_escolha: resposta,
        cnpj_mei: resposta,
        idades: z.string().max(100),
      })
    )
    .mutation(async ({ input, ctx }) => {
      // Só aceita um código no formato que o próprio site gera. Qualquer outro
      // (ex.: "0000" quando o Passo 1 falhou, ou um ID antigo da planilha) vira
      // um código novo — assim ninguém sobrescreve a linha de outro lead.
      const leadCode = codigoValido(input.leadCode) ? input.leadCode : gerarLeadCode();
      if (ehRobo(input.website)) {
        console.warn("[Leads] PASSO 2 — Campo-armadilha preenchido; envio ignorado.");
        return { success: true, leadCode, pontuacao: 0, temperatura: "frio" as const, message: "Lead concluído com sucesso" };
      }
      conferirLimite(ctx.req, "conclusao");
      console.log("[Leads] PASSO 2 — Conclusão do quiz:", input.nome, "| ID LEAD:", leadCode);

      const telefoneLimpo = input.telefone;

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
