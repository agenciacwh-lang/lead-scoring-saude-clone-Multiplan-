/**
 * Limite simples de envios, em memória (o site roda num processo só).
 * Protege a planilha e o BotConversa de robôs mandando leads em massa.
 */
import type { Request } from "express";

const janelas = new Map<string, number[]>();

/** IP de quem está enviando (o proxy da Hostinger acrescenta o IP real no fim do x-forwarded-for). */
export function ipDaRequisicao(req: Request): string {
  const real = req.headers["x-real-ip"];
  if (typeof real === "string" && real.trim()) return real.trim();
  const xff = req.headers["x-forwarded-for"];
  const lista = (Array.isArray(xff) ? xff.join(",") : xff ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (lista.length) return lista[lista.length - 1];
  return req.socket?.remoteAddress ?? "desconhecido";
}

/**
 * Registra uma tentativa e diz se ainda está dentro do limite.
 * @returns true se pode seguir; false se estourou o limite.
 */
export function dentroDoLimite(chave: string, maximo: number, janelaMs: number, agora = Date.now()): boolean {
  const desde = agora - janelaMs;
  const lista = (janelas.get(chave) ?? []).filter((t) => t > desde);
  if (lista.length >= maximo) {
    janelas.set(chave, lista);
    return false;
  }
  lista.push(agora);
  janelas.set(chave, lista);

  // Faxina ocasional para a memória não crescer
  if (janelas.size > 5000) {
    janelas.forEach((ts, k) => {
      if (!ts.some((t) => t > desde)) janelas.delete(k);
    });
  }
  return true;
}

/** Só para testes. */
export function limparLimites() {
  janelas.clear();
}
