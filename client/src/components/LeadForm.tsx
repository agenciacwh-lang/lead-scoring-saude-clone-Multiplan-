/**
 * LeadForm – Formulário de Captura Premium
 * Primeiro passo do cartão da Home, antes das perguntas
 * Campos: Nome, Telefone, E-mail, Cidade
 */

import { useState } from "react";
import { btnPrimary, inputClass } from "@/components/quizStyles";
import { useLeadContext } from "@/contexts/LeadContext";
import { LeadData } from "@/lib/types";

interface LeadFormProps {
  onSubmit: (data: LeadData) => void;
}

export default function LeadForm({ onSubmit }: LeadFormProps) {
  const { setLeadData } = useLeadContext();
  const [formData, setFormData] = useState({
    nome: "",
    telefone: "",
    email: "",
    cidade: "",
    website: "", // campo-armadilha invisível contra robôs
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.nome.trim()) {
      newErrors.nome = "Nome é obrigatório";
    }

    if (!formData.telefone.trim()) {
      newErrors.telefone = "Telefone é obrigatório";
    } else if (formData.telefone.replace(/\D/g, "").length !== 11) {
      newErrors.telefone = "Digite um celular com DDD + 9 dígitos. Ex: (79) 99999-9999";
    }

    if (!formData.email.trim()) {
      newErrors.email = "E-mail é obrigatório";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = "E-mail inválido";
    }

    if (!formData.cidade.trim()) {
      newErrors.cidade = "Cidade é obrigatória";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Manter apenas dígitos e limitar a 11 (DDD 2 + 9 dígitos)
    let digits = e.target.value.replace(/\D/g, "").slice(0, 11);

    // Aplicar máscara progressiva: (XX) XXXXX-XXXX
    let masked = "";
    if (digits.length === 0) {
      masked = "";
    } else if (digits.length <= 2) {
      masked = `(${digits}`;
    } else if (digits.length <= 6) {
      masked = `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    } else if (digits.length <= 10) {
      masked = `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    } else {
      // 11 dígitos: (XX) XXXXX-XXXX
      masked = `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    }

    setFormData((prev) => ({ ...prev, telefone: masked }));

    // Limpar erro ao atingir 11 dígitos
    if (digits.length === 11 && errors.telefone) {
      setErrors((prev) => ({ ...prev, telefone: "" }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setSubmitting(true);
    
    // Salvar dados imediatamente
    setLeadData(formData);
    
    // Chamar callback imediatamente (sem delay)
    onSubmit(formData);

    setSubmitting(false);
  };

  const field = (
    name: "nome" | "telefone" | "email" | "cidade",
    label: string,
    placeholder: string,
    type: string,
    autoComplete: string,
    onChange = handleInputChange
  ) => (
    <div>
      <label htmlFor={`lead-${name}`} className="mb-1.5 block text-sm font-medium text-gray-900">
        {label}
      </label>
      <input
        id={`lead-${name}`}
        type={type}
        name={name}
        autoComplete={autoComplete}
        value={formData[name]}
        onChange={onChange}
        placeholder={placeholder}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `erro-${name}` : undefined}
        className={inputClass}
      />
      {errors[name] && (
        <p id={`erro-${name}`} className="mt-1 text-sm text-red-600">
          {errors[name]}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={handleSubmit} noValidate>
      {/* Campo-armadilha: invisível para pessoas; robôs costumam preencher */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>
          Site
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={formData.website} onChange={handleInputChange} />
        </label>
      </div>

      <h2 className="text-xl sm:text-2xl font-bold leading-snug text-gray-900">Para começar, como falamos com você?</h2>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {field("nome", "Seu nome completo", "Ex: João Silva", "text", "name")}
        {field("telefone", "Telefone com WhatsApp", "(79) 99999-9999", "tel", "tel-national", handlePhoneChange)}
        {field("email", "E-mail", "seu@email.com", "email", "email")}
        {field("cidade", "Cidade", "Ex: Aracaju", "text", "address-level2")}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-gray-600">Seus dados são confidenciais e protegidos.</p>
        <button type="submit" disabled={submitting} className={btnPrimary}>
          Continuar
        </button>
      </div>
    </form>
  );
}
