import { db } from "#lib/server/db/client.ts";
import { currentlyReading, listTracks } from "#lib/server/queries/pages.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => ({
  tracks: await listTracks(db),
  reading: locals.user ? await currentlyReading(db, locals.user.id) : [],
});
