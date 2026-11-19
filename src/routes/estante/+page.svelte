<script lang="ts">
  import Cover from "#lib/components/Cover.svelte";
  import { joinNames, ratingLabel, type StatusKey } from "#lib/labels.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const ORDER: StatusKey[] = ["reading", "want", "read", "abandoned"];
  const HEADINGS: Record<StatusKey, string> = { reading: "Lendo agora", want: "Quero ler", read: "Lidos", abandoned: "Abandonados" };
  const groups = $derived(
    ORDER.map((status) => ({ status, items: data.shelf.filter((e) => e.status === status) })).filter((g) => g.items.length),
  );
  /** "Terminado em 2 de set. de 2026, 4,5 estrelas" */
  const meta = (e: (typeof data.shelf)[number]) =>
    [
      e.status === "read" && e.finishedAt ? `Terminado em ${fmt(e.finishedAt)}` : null,
      e.status === "reading" && e.startedAt ? `Começou em ${fmt(e.startedAt)}` : null,
      e.rating ? ratingLabel(e.rating) : null,
    ]
      .filter(Boolean)
      .join(", ");
  const fmt = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" }) : "");
</script>

<svelte:head><title>Minha estante | trilhas</title></svelte:head>

<div class="shelf">
  <h1>Minha estante</h1>

  {#if groups.length === 0}
    <p>Sua estante está vazia. <a href="/busca">Busque um livro</a> e marque como lendo, lido ou quero ler, ou comece por uma <a href="/">trilha</a>.</p>
  {/if}

  {#each groups as g (g.status)}
    <section aria-labelledby="h-{g.status}">
      <h2 id="h-{g.status}">{HEADINGS[g.status]} <span class="count ui">{g.items.length}</span></h2>
      <ul>
        {#each g.items as e (e.slug)}
          <li>
            <a href="/obra/{e.slug}" tabindex="-1" aria-hidden="true"><Cover src={e.coverUrl} title={e.title} width={56} /></a>
            <div class="info">
              <a class="title" href="/obra/{e.slug}">{e.title}</a>
              <span class="muted">{joinNames(e.authors)}</span>
              {#if meta(e)}<span class="meta small muted ui">{meta(e)}</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/each}

</div>

<style>
  .shelf {
    display: grid;
    gap: var(--space-6);
    max-width: var(--measure);
  }
  section {
    display: grid;
    gap: var(--space-3);
  }
  .count {
    font-size: var(--step--1);
    font-weight: 500;
    color: var(--ink-soft);
    vertical-align: middle;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-4);
    align-items: start;
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--rule);
  }
  li:first-child {
    border-top: 1px solid var(--rule);
  }
  .info {
    display: grid;
  }
  .title {
    font-size: var(--step-1);
    font-weight: 600;
    line-height: 1.3;
  }
</style>
