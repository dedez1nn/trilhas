/**
 * Sessões: token aleatório no cookie, SHA-256 do token no banco.
 * Duram 30 dias e são renovadas quando passam da metade.
 */
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { sessions, users } from "../db/schema.ts";

export const SESSION_COOKIE = "session";
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_DURATION_MS = 30 * DAY_MS;
const RENEW_BEFORE_MS = 15 * DAY_MS;

export type SessionUser = { id: number; username: string; displayName: string | null };
export type Session = { id: string; userId: number; expiresAt: Date };

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

const sessionIdFromToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(db: Pick<DB, "insert">, token: string, userId: number): Promise<Session> {
  const session = { id: sessionIdFromToken(token), userId, expiresAt: new Date(Date.now() + SESSION_DURATION_MS) };
  await db.insert(sessions).values(session);
  return session;
}

/** Sessão e usuário, ou null. `renewed` = a validade mudou e o cookie precisa ser regravado. */
export async function validateSessionToken(
  db: Pick<DB, "select" | "update" | "delete">,
  token: string,
): Promise<{ session: Session; user: SessionUser; renewed: boolean } | null> {
  const id = sessionIdFromToken(token);
  const [row] = await db
    .select({
      session: { id: sessions.id, userId: sessions.userId, expiresAt: sessions.expiresAt },
      user: { id: users.id, username: users.username, displayName: users.displayName },
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id));
  if (!row) return null;

  const now = Date.now();
  if (row.session.expiresAt.getTime() <= now) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  let renewed = false;
  if (row.session.expiresAt.getTime() - now < RENEW_BEFORE_MS) {
    row.session.expiresAt = new Date(now + SESSION_DURATION_MS);
    await db.update(sessions).set({ expiresAt: row.session.expiresAt }).where(eq(sessions.id, id));
    renewed = true;
  }
  return { ...row, renewed };
}

export async function invalidateSession(db: Pick<DB, "delete">, sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}
