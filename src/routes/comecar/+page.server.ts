import { db } from "#lib/server/db/client.ts";
import { GOALS, interestOptions, LEVELS, loadCandidates, PACES, parseAnswers, readOptions } from "#lib/server/onboarding.ts";
import type { PageServerLoad } from "./$types";

const STEPS = 5;

export const load: PageServerLoad = async ({ url }) => {
  const step = Math.min(Math.max(Number(url.searchParams.get("passo")) || 1, 1), STEPS);
  const answers = parseAnswers(url.searchParams);
  const candidates = await loadCandidates(db);
  return {
    step,
    steps: STEPS,
    answers,
    interests: step === 1 ? interestOptions(candidates) : [],
    reads: step === 5 ? readOptions(candidates, answers.interests) : [],
    goals: Object.entries(GOALS).map(([value, label]) => ({ value, label })),
    levels: Object.entries(LEVELS).map(([value, l]) => ({ value, label: l.label })),
    paces: Object.entries(PACES).map(([value, label]) => ({ value: Number(value), label })),
    hasCandidates: candidates.length > 0,
  };
};
