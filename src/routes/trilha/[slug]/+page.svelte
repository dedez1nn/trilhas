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

  {#if track.hiddenTotal > 0}
    <section class="locked" aria-labelledby="locked-h">
      <div class="blurred" aria-hidden="true">
        {#each track.hidden as h (h.stage)}
          <div class="ghost-stage">
            <span class="ghost-marker"></span>
            <span class="ghost-heading">Etapa {h.stage}</span>
            {#each Array(h.count) as _, i (i)}
              <div class="ghost-item">
                <span class="ghost-cover"></span>
                <span class="ghost-lines">
                  <span style:width="{55 + ((h.stage * 7 + i * 13) % 35)}%"></span>
                  <span style:width="{30 + ((h.stage * 11 + i * 5) % 25)}%"></span>
                </span>
              </div>
            {/each}
          </div>
        {/each}
      </div>
      <div class="gate">
        <h2 id="locked-h">Veja a trilha inteira</h2>
        <p>Crie uma conta para ver os outros {track.hiddenTotal} livros, marcar o que já leu e saber quanto falta no seu ritmo.</p>
        <p class="gate-actions ui">
          <a class="button" href="/cadastrar?para={encodeURIComponent(page.url.pathname)}">Criar conta</a>
          <a href="/entrar?para={encodeURIComponent(page.url.pathname)}">Já tenho conta</a>
        </p>
      </div>
    </section>
  {/if}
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

  /* Visitante: o resto da trilha aparece como blocos embaçados (sem dados reais). */
  .locked {
    position: relative;
    margin-top: calc(-1 * var(--space-6));
  }
  .blurred {
    filter: blur(5px);
    opacity: 0.7;
    user-select: none;
    pointer-events: none;
    mask-image: linear-gradient(to bottom, black 30%, transparent);
  }
  .ghost-stage {
    position: relative;
    display: grid;
    gap: var(--space-4);
    padding: 0 0 var(--space-6) var(--space-6);
    margin-left: 0.55rem;
    border-left: 2px dashed var(--rule);
  }
  .ghost-marker {
    position: absolute;
    left: calc(-0.55rem - 1px);
    top: 0.35rem;
    width: 1.1rem;
    height: 1.1rem;
    border-radius: 50%;
    border: 2px solid var(--ink);
    background: var(--paper);
  }
  .ghost-heading {
    font-size: var(--step-1);
    font-weight: 600;
  }
  .ghost-item {
    display: grid;
    grid-template-columns: 52px 1fr;
    gap: var(--space-4);
    align-items: start;
  }
  .ghost-cover {
    aspect-ratio: 2 / 3;
    background: var(--rule);
  }
  .ghost-lines {
    display: grid;
    gap: var(--space-2);
    padding-top: var(--space-1);
  }
  .ghost-lines span {
    height: 0.9rem;
    border-radius: 2px;
    background: var(--ink-soft);
    opacity: 0.45;
  }
  .gate {
    position: absolute;
    inset: var(--space-6) 0 auto 0;
    max-width: 30rem;
    margin-inline: auto;
    display: grid;
    gap: var(--space-3);
    padding: var(--space-5);
    background: var(--paper-raised);
    border: 1px solid var(--rule);
    border-top: 3px solid var(--blaze);
    border-radius: var(--radius);
    text-align: center;
  }
  .gate h2 {
    font-size: var(--step-2);
  }
  .gate-actions {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: var(--space-4);
    font-size: var(--step--1);
    margin-top: var(--space-2);
  }

</style>
