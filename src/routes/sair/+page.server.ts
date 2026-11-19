import { redirect } from "@sveltejs/kit";
import { invalidateSession, SESSION_COOKIE } from "#lib/server/auth/session.ts";
import { db } from "#lib/server/db/client.ts";
import type { Actions, PageServerLoad } from "./$types";

// GET não desloga (um link ou pré-carregamento não pode encerrar a sessão).
export const load: PageServerLoad = () => redirect(303, "/");

export const actions: Actions = {
  default: async ({ locals, cookies }) => {
    if (locals.session) await invalidateSession(db, locals.session.id);
    cookies.delete(SESSION_COOKIE, {});
    redirect(303, "/");
  },
};
