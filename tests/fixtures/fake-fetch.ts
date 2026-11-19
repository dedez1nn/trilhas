/** fetch falso que responde com as amostras reais de tests/fixtures. */
import { readFileSync } from "node:fs";
import { normalize } from "../../src/lib/server/external/text.ts";
import type { FetchLike } from "../../src/lib/server/external/types.ts";

const dir = new URL(".", import.meta.url).pathname;

export function fixtureName(query: string): string {
  return normalize(query).replace(/\s+/g, "_");
}

export type FakeFetch = FetchLike & { calls: string[] };

/** `fail` força erro HTTP numa fonte. */
export function fakeFetch(fail: { google?: number; openLibrary?: number } = {}): FakeFetch {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    const isGoogle = u.hostname === "www.googleapis.com";
    const status = isGoogle ? fail.google : fail.openLibrary;
    if (status) return { ok: false, status, json: async () => ({}) };
    const file = `${isGoogle ? "gb" : "ol"}_${fixtureName(u.searchParams.get("q") ?? "")}.json`;
    let body: unknown;
    try {
      body = JSON.parse(readFileSync(dir + file, "utf8"));
    } catch {
      body = isGoogle ? { totalItems: 0 } : { numFound: 0, docs: [] };
    }
    return { ok: true, status: 200, json: async () => body };
  }) as FakeFetch;
  fn.calls = calls;
  return fn;
}
