import { requireUser } from "#lib/server/auth/web.ts";
import { db } from "#lib/server/db/client.ts";
import { getShelf } from "#lib/server/queries/pages.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const user = requireUser(event);
  return { shelf: await getShelf(db, user.id) };
};
