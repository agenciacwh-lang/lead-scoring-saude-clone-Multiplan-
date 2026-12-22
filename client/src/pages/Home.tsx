/**
 * Home Page – só o quiz: logo, título e um cartão com um passo por vez
 * Fluxo de dois tempos (Carrinho Abandonado):
 *   Passo 1 → leads.submitInitial  ao clicar "Responder perguntas" (status: Incompleto)
 *   Passo 2 → leads.submitCompleted ao concluir o quiz              (status: Concluído)
 * Sem timers no frontend — controle de tempo feito pelo BotConversa.
 */

import React, { useState } from "react";
import { useLocation } from "wouter";
import { useLeadContext } from "@/contexts/LeadContext";
import LeadForm from "@/components/LeadForm";
import Quiz from "@/components/Quiz";
import { QUIZ_QUESTIONS } from "@/lib/quizData";
import { trpc } from "@/lib/trpc";

export default function Home() {
  const [, setLocation] = useLocation();
  const { leadData, setLeadData } = useLeadContext();
  const [showQuiz, setShowQuiz] = useState(false);
  const [quizStep, setQuizStep] = useState(1);

  // Ref para armazenar leadCode de forma síncrona (não depende de re-render)
  const leadCodeRef = React.useRef<string>("0000");

  // ─── Mutations tRPC ───────────────────────────────────────────────────────
  const submitInitial = trpc.leads.submitInitial.useMutation({
    onSuccess: (data) => {
      console.log("[Home] PASSO 1 — Lead inicial capturado:", data);
      // Armazenar leadCode no ref E no contexto
      if (data.leadCode) {
        leadCodeRef.current = data.leadCode;
        if (leadData) {
          setLeadData({ ...leadData, leadCode: data.leadCode });
        }
      }
    },
    onError: (error) => console.error("[Home] PASSO 1 — Erro ao capturar lead inicial:", error),
  });

  const submitCompleted = trpc.leads.submitCompleted.useMutation({
    onSuccess: (data) => {
      console.log("[Home] PASSO 2 — Lead concluído:", data);
      // Navegar SOMENTE após sucesso da mutation
      // Quente/Morno -> /obrigado | Frio -> /confirmado
      const temp = (data.temperatura ?? "morno").toLowerCase();
      if (temp === "frio") {
        setLocation("/confirmado");
      } else {
        setLocation("/obrigado");
      }
    },
    onError: (error) => console.error("[Home] PASSO 2 — Erro ao concluir lead:", error),
  });

  // Mensagem mostrada no quiz se o envio final falhar (o quiz deixa tentar de novo)
  const submitError = submitCompleted.isError
    ? "Não conseguimos registrar suas respostas agora."
    : null;

  // Flag de bloqueio: impede duplo clique no botão final do quiz
  const isSubmitting = submitCompleted.isPending;

  // ─── Passo 1: Formulário → Quiz ──────────────────────────────────────────
  const handleFormSubmit = (data: { nome: string; telefone: string; email: string; cidade: string; website?: string }) => {
    setLeadData(data);
    const telefoneLimpo = data.telefone.replace(/\D/g, "");
    submitInitial.mutate({ nome: data.nome, telefone: telefoneLimpo, email: data.email, cidade: data.cidade, website: data.website });
    setShowQuiz(true);
  };

  // ─── Passo 2: Conclusão do Quiz ──────────────────────────────────────────
  const handleQuizSubmit = (answers: Record<string, string>) => {
    if (!leadData?.nome) {
      setShowQuiz(false);
      return;
    }
    const telefoneLimpo = leadData.telefone.replace(/\D/g, "");
    // leadCode: prioriza ref (síncrono), depois contexto, depois fallback
    const leadCode = leadCodeRef.current !== "0000"
      ? leadCodeRef.current
      : (leadData.leadCode ?? "0000");

    console.log("[Home] PASSO 2 — Enviando com leadCode:", leadCode, "respostas:", answers);

    submitCompleted.mutate({
      leadCode,
      nome: leadData.nome,
      telefone: telefoneLimpo,
      email: leadData.email,
      cidade: leadData.cidade,
      website: leadData.website,
      tempo_compra: answers.tempo_compra ?? "",
      situacao_atual: answers.situacao_atual ?? "",
      renda: answers.renda ?? "",
      criterio_escolha: answers.criterio_escolha ?? "",
      cnpj_mei: answers.cnpj_mei ?? "",
      idades: answers.idades ?? "",
    });
    // NÃO navegar aqui! A navegação acontece no onSuccess do submitCompleted
  };

  const shouldShowQuiz = showQuiz && leadData?.nome;

  // Progresso: contato conta como o primeiro passo, depois as perguntas
  const totalSteps = QUIZ_QUESTIONS.length + 1;
  const currentStep = shouldShowQuiz ? quizStep + 1 : 1;

  return (
    <div className="flex min-h-svh flex-col bg-gradient-to-br from-blue-950 via-blue-900 to-blue-950 px-4">
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col py-8 sm:py-14">
        <header className="text-center">
          <img
            src="/hapvida-logo.jpg"
            alt="Hapvida"
            width={1000}
            height={533}
            className="mx-auto h-16 w-auto rounded-xl sm:h-20"
          />
          <h1 className="mt-5 text-balance text-2xl font-bold leading-tight text-white sm:text-3xl">
            Plano de Saúde para a Família com <span className="text-orange-400">10% de Desconto Vitalício</span>
          </h1>
          <p className="mx-auto mt-3 max-w-md text-pretty text-base leading-relaxed text-blue-200">
            Responda algumas perguntas rápidas e receba a melhor indicação para o seu perfil e orçamento.
          </p>
        </header>

        <section className="mt-7 rounded-xl bg-white p-5 shadow-xl sm:p-8">
          <div
            role="progressbar"
            aria-label="Progresso"
            aria-valuemin={1}
            aria-valuemax={totalSteps}
            aria-valuenow={currentStep}
            className="mb-7 h-1.5 overflow-hidden rounded-full bg-gray-100"
          >
            <div
              className="h-full rounded-full bg-orange-500 transition-[width] duration-300"
              style={{ width: `${(currentStep / totalSteps) * 100}%` }}
            />
          </div>

          {shouldShowQuiz ? (
            <Quiz
              onSubmit={handleQuizSubmit}
              onStepChange={setQuizStep}
              isSubmitting={isSubmitting}
              submitError={submitError}
            />
          ) : (
            <LeadForm onSubmit={handleFormSubmit} />
          )}
        </section>
      </main>

      <footer className="mx-auto max-w-xl pb-6 text-center text-xs leading-relaxed text-blue-200">
        Multiplan Seguros e Planos de Saúde · CNPJ 26.200.497/0001-85 · SUSEP nº 251164987
      </footer>
    </div>
  );
}
