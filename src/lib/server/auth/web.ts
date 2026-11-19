/** Ligação entre auth e as rotas SvelteKit (cookies, redirecionamentos). */
import { redirect, type Cookies, type RequestEvent } from "@sveltejs/kit";
import { db } from "../db/client.ts";
import { createSession, generateSessionToken, SESSION_COOKIE, type SessionUser } from "./session.ts";

export async function startSession(cookies: Cookies, userId: number) {
  const token = generateSessionToken();
  const session = await createSession(db, token, userId);
  cookies.set(SESSION_COOKIE, token, { sameSite: "lax", expires: session.expiresAt });
}

/** Só caminhos internos: "/estante" sim; "//site.com" e "https://..." não. */
export function safeNext(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}

/** Usuário logado ou redireciona para o login, voltando para a página atual depois. */
export function requireUser(event: Pick<RequestEvent, "locals" | "url">): SessionUser {
  if (!event.locals.user) redirect(303, `/entrar?para=${encodeURIComponent(event.url.pathname + event.url.search)}`);
  return event.locals.user;
}
