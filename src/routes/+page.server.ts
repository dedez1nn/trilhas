import { db } from "#lib/server/db/client.ts";
import { currentlyReading, listTracks } from "#lib/server/queries/pages.ts";
import { limitCovers } from "#lib/server/visitor.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => ({
  tracks: (await listTracks(db)).map((t) => {
    const { covers, hidden } = limitCovers(t.covers, !!locals.user);
    return { ...t, covers, hiddenCovers: hidden };
  }),
  reading: locals.user ? await currentlyReading(db, locals.user.id) : [],
});
