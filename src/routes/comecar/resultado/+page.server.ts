import { error, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { requireUser } from "#lib/server/auth/web.ts";
import { db } from "#lib/server/db/client.ts";
import { tracks } from "#lib/server/db/schema.ts";
import { answersToParams, loadCandidates, parseAnswers, recommend, saveOnboarding } from "#lib/server/onboarding.ts";
import { limitCovers } from "#lib/server/visitor.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, locals }) => {
  const answers = parseAnswers(url.searchParams);
  const recs = recommend(await loadCandidates(db), answers);
  return {
    answers,
    query: answersToParams(answers).toString(),
    recommendations: recs.map((r) => {
      const { covers, hidden } = limitCovers(r.covers, !!locals.user);
      return { ...r, covers: covers.slice(0, 7), hiddenCovers: Math.min(hidden, 5) };
    }),
  };
};

export const actions: Actions = {
  comecar: async (event) => {
    const user = requireUser(event);
    const form = await event.request.formData();
    const answers = parseAnswers(new URLSearchParams(String(form.get("respostas") ?? "")));
    const slug = String(form.get("trilha") ?? "");
    // Só trilhas que o questionário pode recomendar (públicas, ou rascunhos em desenvolvimento).
    const candidates = await loadCandidates(db);
    if (!candidates.some((c) => c.slug === slug)) error(400, "Trilha indisponível.");
    const [track] = await db.select({ id: tracks.id }).from(tracks).where(eq(tracks.slug, slug));
    if (!track) error(400, "Trilha indisponível.");
    await saveOnboarding(db, user.id, answers, track.id);
    redirect(303, `/trilha/${slug}`);
  },
};
