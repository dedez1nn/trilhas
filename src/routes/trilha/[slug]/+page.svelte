<script lang="ts">
  import { enhance } from "$app/forms";
  import { page } from "$app/state";
  import Cover from "#lib/components/Cover.svelte";
  import { joinNames, STATUS_LABEL, type StatusKey } from "#lib/labels.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const RELATION: Record<string, string> = {
    prerequisite: "vem antes de",
    deepens: "é aprofundado por",
    counterpoint: "é contraponto de",
    same_universe: "se passa no mesmo universo que",
    series_next: "continua em",
  };
  const track = $derived(data.track);

  const required = $derived(track.stages.flatMap((s) => s.items).filter((i) => !i.isOptional));
  const done = $derived(required.filter((i) => i.status === "read").length);
  const pagesLeft = $derived(required.filter((i) => i.status !== "read").reduce((n, i) => n + (i.pageCount ?? 0), 0));
  const weeks = $derived(track.pagesPerWeek ? Math.ceil(pagesLeft / track.pagesPerWeek) : null);
  /** Primeira etapa com leitura obrigatória ainda não concluída. */
  const currentStage = $derived(
    data.user ? (track.stages.find((s) => s.items.some((i) => !i.isOptional && i.status !== "read"))?.stage ?? null) : undefined,
  );
  /** Etapa já percorrida: só existe para quem está logado. */
  const cleared = (stage: number) =>
    currentStage !== undefined && (currentStage === null || stage < currentStage);
</script>

<svelte:head><title>{track.title} | trilhas</title></svelte:head>

<article class="track">
  {#if track.isDraft}
    <aside class="draft ui" aria-label="Rascunho">
      <p><strong>Rascunho em revisão.</strong> Esta trilha não aparece na página inicial, e as relações abaixo ainda não aparecem nas páginas dos livros.</p>
      {#if track.proposed.length}
        <details>
          <summary>{track.proposed.length} relações propostas</summary>
          <ul class="proposed">
            {#each track.proposed as e, i (i)}
              <li><strong>{e.from}</strong> {RELATION[e.type] ?? e.type} <strong>{e.to}</strong>{#if e.rationale}<span class="muted">{e.rationale}</span>{/if}</li>
            {/each}
          </ul>
        </details>
      {/if}
    </aside>
  {/if}

  <header>
    <h1>{track.title}</h1>
    {#if track.description}<p class="lead">{track.description}</p>{/if}
    <p class="small muted ui">{track.theme}{track.author ? `, por ${track.author}` : ""}</p>
  </header>

  <section class="progress ui" aria-label="Seu progresso">
    {#if data.user}
      <p>
        <strong>{done} de {required.length}</strong> leituras obrigatórias concluídas.
        {#if pagesLeft > 0}
          Faltam cerca de {pagesLeft} páginas{weeks ? `, umas ${weeks} semanas no seu ritmo de ${track.pagesPerWeek} páginas por semana` : ""}.
        {:else}
          Trilha concluída.
        {/if}
      </p>
      {#if !track.following}
        <form method="post" action="?/seguir" use:enhance>
          <button class="quiet">Seguir esta trilha</button>
        </form>
      {/if}
    {:else}
      <p><a href="/entrar?para={encodeURIComponent(page.url.pathname)}">Entre</a> para marcar o que já leu e ver quanto falta.</p>
    {/if}
  </section>

  <ol class="stages">
    {#each track.stages as s (s.stage)}
      <li class="stage" class:current={s.stage === currentStage} class:cleared={cleared(s.stage)}>
        <span class="marker" aria-hidden="true"></span>
        <h2>
          Etapa {s.stage}
          {#if s.stage === currentStage}<span class="here ui">você está aqui</span>{/if}
        </h2>
        <ul>
          {#each s.items as item (item.slug)}
            <li class:optional={item.isOptional}>
              <a href="/obra/{item.slug}" tabindex="-1" aria-hidden="true"><Cover src={item.coverUrl} title={item.title} /></a>
              <div>
                <a class="title" href="/obra/{item.slug}">{item.title}</a>
                <span class="muted">{joinNames(item.authors)}{item.isOptional ? ", opcional" : ""}</span>
                {#if data.user && item.status}
                  <span class="status ui" data-status={item.status}>{STATUS_LABEL[item.status as StatusKey]}</span>
                {/if}
                {#if item.note}<p class="note small">{item.note}</p>{/if}
              </div>
            </li>
          {/each}
        </ul>
      </li>
    {/each}
  </ol>
</article>

<style>
  .track {
    display: grid;
    gap: var(--space-6);
    max-width: var(--measure);
  }
  header {
    display: grid;
    gap: var(--space-3);
  }
  .draft {
    display: grid;
    gap: var(--space-3);
    font-size: var(--step--1);
    padding: var(--space-4);
    border: 1px dashed var(--ink-soft);
    border-radius: var(--radius);
  }
  .draft summary {
    cursor: pointer;
    font-weight: 600;
  }
  .proposed {
    display: grid;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  .proposed li {
    display: grid;
    grid-template-columns: none;
  }
  .lead {
    font-size: var(--step-1);
    line-height: 1.5;
  }
  .progress {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-5);
    padding: var(--space-4) 0;
    border-block: 1px solid var(--rule);
    font-size: var(--step--1);
  }

  .stages {
    list-style: none;
    margin: 0;
    padding: 0;
    position: relative;
  }
  /* a linha da trilha: tracejada no que falta, contínua no que já foi percorrido */
  .stage {
    position: relative;
    padding: 0 0 var(--space-6) var(--space-6);
    border-left: 2px dashed var(--rule);
    margin-left: 0.55rem;
  }
  .stage.cleared,
  .stage.current {
    border-left: 2px solid var(--blaze);
  }
  .stage:last-child {
    border-left-color: transparent;
    padding-bottom: 0;
  }
  .marker {
    position: absolute;
    left: calc(-0.55rem - 1px);
    top: 0.35rem;
    width: 1.1rem;
    height: 1.1rem;
    border-radius: 50%;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  .cleared .marker {
    background: var(--ink);
  }
  .current .marker {
    background: var(--blaze);
    width: 1.4rem;
    height: 1.4rem;
    left: calc(-0.7rem - 1px);
    top: 0.2rem;
  }
  h2 {
    font-size: var(--step-1);
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }
  .here {
    font-size: var(--step--1);
    font-weight: 600;
    color: var(--blaze-ink);
    background: var(--blaze);
    padding: 0 var(--space-2);
    border-radius: var(--radius);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-4);
  }
  ul li {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-4);
    align-items: start;
  }
  ul li > div {
    display: grid;
  }
  .title {
    font-weight: 600;
    font-size: var(--step-0);
  }
  .optional .title {
    font-weight: 500;
  }
  .status {
    justify-self: start;
    margin-top: var(--space-1);
    font-size: var(--step--1);
    color: var(--ink-soft);
    border: 1px solid var(--rule);
    border-radius: 999px;
    padding: 0 var(--space-2);
  }
  .status[data-status="read"] {
    color: var(--ink);
    font-weight: 600;
  }
  .note {
    color: var(--ink-soft);
    margin-top: var(--space-1);
  }

</style>
