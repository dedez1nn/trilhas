import type { Handle } from "@sveltejs/kit/hooks";
import { SESSION_COOKIE, validateSessionToken } from "#lib/server/auth/session.ts";
import { db } from "#lib/server/db/client.ts";

export const handle: Handle = async ({ event, resolve }) => {
  const token = event.cookies.get(SESSION_COOKIE);
  event.locals.user = null;
  event.locals.session = null;

  if (token) {
    const result = await validateSessionToken(db, token);
    if (result) {
      event.locals.user = result.user;
      event.locals.session = result.session;
      if (result.renewed)
        event.cookies.set(SESSION_COOKIE, token, { sameSite: "lax", expires: result.session.expiresAt });
    } else {
      event.cookies.delete(SESSION_COOKIE, {});
    }
  }

  return resolve(event);
};
