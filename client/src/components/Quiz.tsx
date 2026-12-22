/**
 * Quiz – uma pergunta por vez, dentro do cartão branco da Home.
 * As perguntas e respostas vêm de lib/quizData.ts; aqui fica só a aparência e a navegação.
 */

import { useEffect, useRef, useState } from "react";
import { QUIZ_QUESTIONS } from "@/lib/quizData";
import { btnPrimary, btnBack, inputClass } from "@/components/quizStyles";

export interface QuizProps {
  onSubmit: (answers: Record<string, string>) => void;
  /** Avisa a Home em qual pergunta está (1 a 6), para a barra de progresso */
  onStepChange?: (step: number) => void;
  /** Bloqueia os botões enquanto o envio final está em andamento */
  isSubmitting?: boolean;
  /** Mensagem de erro do envio final; as respostas ficam mantidas para tentar de novo */
  submitError?: string | null;
}

export default function Quiz({ onSubmit, onStepChange, isSubmitting = false, submitError = null }: QuizProps) {
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [advancing, setAdvancing] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const question = QUIZ_QUESTIONS[step - 1];
  const isLast = step === QUIZ_QUESTIONS.length;
  const answer = answers[question.key] ?? "";
  const locked = advancing || isSubmitting;

  useEffect(() => {
    onStepChange?.(step);
    titleRef.current?.focus({ preventScroll: true });
  }, [step]);

  const chooseOption = (optionId: string) => {
    if (locked) return;
    const next = { ...answers, [question.key]: optionId };
    setAnswers(next);
    setAdvancing(true);
    // Pequena pausa para a pessoa ver a opção marcada
    setTimeout(() => {
      setAdvancing(false);
      if (isLast) onSubmit(next);
      else setStep(step + 1);
    }, 220);
  };

  const submitText = (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || !answer.trim()) return;
    if (isLast) onSubmit(answers);
    else setStep(step + 1);
  };

  const backButton =
    step > 1 ? (
      <button type="button" onClick={() => setStep(step - 1)} disabled={locked} className={btnBack}>
        Voltar
      </button>
    ) : null;

  return (
    <div key={step} className="animate-fade-up" style={{ animationDuration: "200ms" }}>
      <h2 ref={titleRef} tabIndex={-1} className="text-xl sm:text-2xl font-bold leading-snug text-gray-900 outline-none">
        {question.title}
      </h2>
      {question.subtitle && <p className="mt-2 text-sm leading-relaxed text-gray-600">{question.subtitle}</p>}

      {question.isTextInput ? (
        <form onSubmit={submitText} className="mt-6">
          <input
            type="text"
            aria-label={question.title}
            value={answer}
            maxLength={100}
            onChange={(e) => setAnswers({ ...answers, [question.key]: e.target.value })}
            placeholder="Ex: 35, 32, 8"
            className={inputClass}
          />
          {submitError && !isSubmitting && (
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {submitError} Suas respostas foram mantidas — é só enviar de novo.
            </p>
          )}
          <div className="mt-6 flex items-center justify-between gap-4">
            {backButton}
            <button type="submit" disabled={locked || !answer.trim()} className={btnPrimary}>
              {isSubmitting ? "Enviando..." : isLast ? "Ver meu resultado" : "Continuar"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className={`mt-6 grid gap-3 ${question.options.length % 2 === 0 ? "sm:grid-cols-2" : ""}`}>
            {question.options.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={answer === option.id}
                onClick={() => chooseOption(option.id)}
                className={`min-h-14 rounded-lg border px-4 py-3 text-center text-base font-medium text-gray-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 ${
                  answer === option.id
                    ? "border-orange-500 bg-orange-50"
                    : "border-gray-200 bg-gray-50/60 hover:border-orange-500 hover:bg-orange-50"
                }`}
              >
                {option.text}
              </button>
            ))}
          </div>
          {backButton && <div className="mt-6">{backButton}</div>}
        </>
      )}
    </div>
  );
}
