import { fail, redirect } from "@sveltejs/kit";
import { requireUser } from "#lib/server/auth/web.ts";
import { importGroup } from "#lib/server/catalog/import.ts";
import { searchCatalog } from "#lib/server/catalog/search.ts";
import { db } from "#lib/server/db/client.ts";
import { searchExternal } from "#lib/server/external/search.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url }) => {
  const q = (url.searchParams.get("q") ?? "").trim();
  const forceExternal = url.searchParams.get("externo") === "1";
  if (q.length < 2) return { q, local: [], external: [], usedExternal: false, warnings: [] };

  const r = await searchCatalog(db, q, { forceExternal });
  return {
    q,
    local: r.local,
    usedExternal: r.usedExternal,
    warnings: r.warnings,
    // Só o necessário para exibir: o grupo completo é refeito no servidor ao importar.
    external: r.external.map((g) => ({
      key: g.key,
      title: g.title,
      authors: g.authors,
      editions: g.editions.length,
      earliestEditionYear: g.earliestEditionYear,
      coverUrl: g.editions.find((e) => e.coverUrl)?.coverUrl ?? null,
      publishers: [...new Set(g.editions.map((e) => e.publisher).filter((p): p is string => !!p))].slice(0, 3),
      derivative: g.derivative,
    })),
  };
};

export const actions: Actions = {
  importar: async (event) => {
    requireUser(event);
    const form = await event.request.formData();
    const q = String(form.get("q") ?? "").trim();
    const key = String(form.get("key") ?? "");
    // Não confia no que veio do navegador: refaz a busca (o cache evita nova chamada às APIs).
    const { groups } = await searchExternal(q, { db });
    const group = groups.find((g) => g.key === key);
    if (!group) return fail(400, { key, message: "Esse resultado não está mais disponível. Busque de novo." });
    const result = await importGroup(db, group);
    redirect(303, `/obra/${result.slug}`);
  },
};
