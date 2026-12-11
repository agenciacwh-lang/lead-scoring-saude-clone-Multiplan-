import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  // A landing page não tem área logada: nenhuma consulta de login/banco por requisição.
  const user: User | null = null;

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
