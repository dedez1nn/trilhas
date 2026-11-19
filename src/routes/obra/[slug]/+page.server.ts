import { error, fail, redirect } from "@sveltejs/kit";
import { requireUser } from "#lib/server/auth/web.ts";
import { resolveWorkSlug } from "#lib/server/catalog/merge.ts";
import { db } from "#lib/server/db/client.ts";
import { getWorkPage, removeReading, setReading, STATUSES, type Status } from "#lib/server/queries/pages.ts";
import type { Actions, PageServerLoad } from "./$types";

async function workIdFor(slug: string) {
  const resolved = await resolveWorkSlug(db, slug);
  if (!resolved) error(404, "Não encontramos essa obra.");
  return resolved;
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const resolved = await workIdFor(params.slug);
  // Obra juntada a outra: link antigo leva à que ficou.
  if (resolved.redirected) redirect(301, `/obra/${resolved.slug}`);
  const work = await getWorkPage(db, resolved.id, locals.user?.id ?? null);
  if (!work) error(404, "Não encontramos essa obra.");
  return { work };
};

export const actions: Actions = {
  status: async (event) => {
    const user = requireUser(event);
    const { id } = await workIdFor(event.params.slug);
    const form = await event.request.formData();
    const status = String(form.get("status") ?? "") as Status;
    if (!STATUSES.includes(status)) return fail(400, { message: "Escolha um status de leitura." });

    const raw = form.get("rating");
    const rating = raw === null || raw === "" ? null : Number(raw);
    if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 10))
      return fail(400, { message: "A nota vai de meia a cinco estrelas." });

    // Nota só faz sentido para quem leu ou abandonou.
    await setReading(db, user.id, id, status, status === "read" || status === "abandoned" ? rating : null);
    return { saved: true };
  },

  remover: async (event) => {
    const user = requireUser(event);
    const { id } = await workIdFor(event.params.slug);
    await removeReading(db, user.id, id);
    return { removed: true };
  },
};
