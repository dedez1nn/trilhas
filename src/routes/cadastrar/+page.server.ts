import { fail, redirect } from "@sveltejs/kit";
import { eq, or } from "drizzle-orm";
import { hashPassword } from "#lib/server/auth/password.ts";
import { safeNext, startSession } from "#lib/server/auth/web.ts";
import { db } from "#lib/server/db/client.ts";
import { users } from "#lib/server/db/schema.ts";
import type { Actions, PageServerLoad } from "./$types";

const USERNAME = /^[a-z0-9_]{3,24}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** NIST 800-63B: mínimo de 8, sem regras de composição; teto só para limitar o custo do hash. */
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 256;

export const load: PageServerLoad = ({ locals, url }) => {
  // Sem destino, quem acabou de chegar vai para o questionário.
  const next = safeNext(url.searchParams.get("para"), "/comecar");
  if (locals.user) redirect(303, next);
  return { next };
};

export const actions: Actions = {
  default: async ({ request, cookies, url }) => {
    const form = await request.formData();
    const next = safeNext(String(form.get("para") ?? url.searchParams.get("para") ?? ""), "/comecar");
    const username = String(form.get("username") ?? "").trim().toLowerCase();
    const displayName = String(form.get("displayName") ?? "").trim() || null;
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const values = { username, displayName, email };

    const errors: Record<string, string> = {};
    if (!USERNAME.test(username)) errors.username = "Use de 3 a 24 letras minúsculas, números ou _.";
    if (!EMAIL.test(email)) errors.email = "Informe um e-mail válido.";
    if (password.length < PASSWORD_MIN) errors.password = `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
    if (password.length > PASSWORD_MAX) errors.password = `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`;
    if (Object.keys(errors).length) return fail(400, { values, errors });

    const taken = await db
      .select({ username: users.username, email: users.email })
      .from(users)
      .where(or(eq(users.username, username), eq(users.email, email)));
    if (taken.some((t) => t.username === username)) errors.username = "Esse nome de usuário já está em uso.";
    if (taken.some((t) => t.email === email)) errors.email = "Já existe uma conta com esse e-mail.";
    if (Object.keys(errors).length) return fail(400, { values, errors });

    const [user] = await db
      .insert(users)
      .values({ username, displayName, email, passwordHash: await hashPassword(password) })
      .onConflictDoNothing()
      .returning({ id: users.id });
    // corrida entre a checagem acima e o insert
    if (!user) return fail(400, { values, errors: { username: "Esse nome de usuário ou e-mail acabou de ser usado." } });

    await startSession(cookies, user.id);
    redirect(303, next);
  },
};
