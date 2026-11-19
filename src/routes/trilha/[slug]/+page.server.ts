import { error } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { requireUser } from "#lib/server/auth/web.ts";
import { db } from "#lib/server/db/client.ts";
import { tracks, userTracks } from "#lib/server/db/schema.ts";
import { getTrackPage } from "#lib/server/queries/pages.ts";
import { limitTrackForVisitor } from "#lib/server/visitor.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals }) => {
  const track = await getTrackPage(db, params.slug, locals.user?.id ?? null);
  if (!track) error(404, "Não encontramos essa trilha.");
  // Visitante vê só os primeiros livros; o resto não sai do servidor.
  return { track: locals.user ? { ...track, hidden: [], hiddenTotal: 0 } : limitTrackForVisitor(track) };
};

export const actions: Actions = {
  seguir: async (event) => {
    const user = requireUser(event);
    const [t] = await db.select({ id: tracks.id }).from(tracks).where(eq(tracks.slug, event.params.slug));
    if (!t) error(404, "Não encontramos essa trilha.");
    await db.insert(userTracks).values({ userId: user.id, trackId: t.id }).onConflictDoNothing();
    return { following: true };
  },
};
