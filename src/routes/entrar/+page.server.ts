import { fail, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { getDummyHash, verifyPassword } from "#lib/server/auth/password.ts";
import { safeNext, startSession } from "#lib/server/auth/web.ts";
import { db } from "#lib/server/db/client.ts";
import { users } from "#lib/server/db/schema.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals, url }) => {
  if (locals.user) redirect(303, safeNext(url.searchParams.get("para")));
  return { next: safeNext(url.searchParams.get("para")) };
};

export const actions: Actions = {
  default: async ({ request, cookies, url }) => {
    const form = await request.formData();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const next = safeNext(String(form.get("para") ?? url.searchParams.get("para") ?? ""));

    if (!email || !password) return fail(400, { email, message: "Preencha e-mail e senha." });

    const [user] = await db.select().from(users).where(eq(users.email, email));
    // Sem usuário, verifica contra um hash falso: a resposta leva o mesmo tempo
    // e não revela quais e-mails têm conta.
    const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !user.passwordHash || !ok) return fail(400, { email, message: "E-mail ou senha incorretos." });

    await startSession(cookies, user.id);
    redirect(303, next);
  },
};
