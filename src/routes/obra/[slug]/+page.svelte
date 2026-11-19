<script lang="ts">
  import { enhance } from "$app/forms";
  import { page } from "$app/state";
  import TrailStrip from "#lib/components/TrailStrip.svelte";
  import { DIFFICULTY_LABEL, joinNames, langName, ratingLabel, STATUS_LABEL, type StatusKey, year } from "#lib/labels.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const work = $derived(data.work);
  const after = $derived([...work.after, ...work.deeper]);
  const cover = $derived(work.editions.find((e) => e.coverUrl)?.coverUrl ?? null);

  let status = $state<StatusKey | null>(null);
  let rating = $state<number | null>(null);
  $effect.pre(() => {
    status = (work.entry?.status as StatusKey | undefined) ?? null;
    rating = work.entry?.rating ?? null;
  });
  const canRate = $derived(status === "read" || status === "abandoned");
  let saving = $state(false);

  const statuses = Object.entries(STATUS_LABEL) as [StatusKey, string][];
  const loginHref = $derived(`/entrar?para=${encodeURIComponent(page.url.pathname)}`);
</script>

<svelte:head>
  <title>{work.title} | trilhas</title>
  {#if work.description}<meta name="description" content={work.description.slice(0, 160)} />{/if}
</svelte:head>

<article>
  <header class="head">
    <div class="titles">
      <h1>{work.title}</h1>
      {#if work.authors.length}<p class="byline">{joinNames(work.authors)}</p>{/if}
      <p class="facts ui small muted">
        {#if work.firstPublished != null}<span>{work.firstPublished < 1450 ? `Escrito por volta de ${year(work.firstPublished)}` : `Publicado em ${year(work.firstPublished)}`}</span>{/if}
        {#if work.pageCount}<span>Cerca de {work.pageCount} páginas</span>{/if}
        {#each work.themes as t (t.slug)}<span>{t.name}, {DIFFICULTY_LABEL[t.difficulty]}</span>{/each}
      </p>
    </div>
    {#if cover}<img class="cover" src={cover} alt="" width="96" loading="lazy" />{/if}
  </header>

  <TrailStrip before={work.before} title={work.title} {after} />

  <section class="reading ui" aria-labelledby="reading-h">
    <h2 id="reading-h" class="visually-hidden">Sua leitura</h2>
    {#if data.user}
      <form
        method="post"
        action="?/status"
        use:enhance={() => {
          saving = true;
          return async ({ update }) => {
            await update({ reset: false });
            saving = false;
          };
        }}
      >
        <fieldset class="statuses">
          <legend>Sua leitura</legend>
          {#each statuses as [value, label] (value)}
            <label class="pill">
              <input type="radio" name="status" {value} bind:group={status} />
              <span>{label}</span>
            </label>
          {/each}
        </fieldset>

        {#if canRate}
          <label class="rating">
            Nota
            <select name="rating" bind:value={rating}>
              <option value={null}>Sem nota</option>
              {#each [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as r (r)}<option value={r}>{ratingLabel(r)}</option>{/each}
            </select>
          </label>
        {/if}

        <div class="actions">
          <button disabled={!status || saving}>{saving ? "Salvando…" : work.entry ? "Salvar" : "Adicionar à estante"}</button>
          {#if work.entry}
            <button class="quiet" formaction="?/remover" formnovalidate>Tirar da estante</button>
          {/if}
          <span class="feedback small" role="status">
            {#if form?.message}<span class="error">{form.message}</span>
            {:else if form?.saved && !saving}Salvo na sua estante.
            {:else if form?.removed}Removido da estante.{/if}
          </span>
        </div>
      </form>
    {:else}
      <p><a href={loginHref}>Entre</a> para marcar este livro na sua estante.</p>
    {/if}
  </section>

  <div class="columns">
    <div class="main">
      {#if work.description}
        <section>
          <h2>Sobre o livro</h2>
          <p class="description">{work.description}</p>
        </section>
      {/if}

      {#if work.before.some((b) => b.rationale) || after.some((a) => a.rationale)}
        <section>
          <h2>Por que nesta ordem</h2>
          <dl class="reasons">
            {#each work.before.filter((b) => b.rationale) as b (b.slug)}
              <dt><a href="/obra/{b.slug}">{b.title}</a>, antes</dt>
              <dd>{b.rationale}</dd>
            {/each}
            {#each after.filter((a) => a.rationale) as a (a.slug)}
              <dt><a href="/obra/{a.slug}">{a.title}</a>, depois</dt>
              <dd>{a.rationale}</dd>
            {/each}
          </dl>
        </section>
      {/if}

      {#if work.counterpoints.length || work.deepens.length}
        <section>
          <h2>Leituras relacionadas</h2>
          <ul class="related">
            {#each work.counterpoints as c (c.slug)}
              <li><a href="/obra/{c.slug}">{c.title}</a> <span class="muted">contraponto{c.rationale ? `: ${c.rationale}` : ""}</span></li>
            {/each}
            {#each work.deepens as d (d.slug)}
              <li><a href="/obra/{d.slug}">{d.title}</a> <span class="muted">este livro aprofunda</span></li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>

    <aside class="side">
      {#if work.tracks.length}
        <section>
          <h2>Nas trilhas</h2>
          <ul class="tracks">
            {#each work.tracks as t (t.slug)}
              <li>
                <a href="/trilha/{t.slug}">{t.title}</a>
                <span class="small muted ui">Etapa {t.stage} de {t.stages}{t.isOptional ? ", opcional" : ""}</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <section>
        <h2>Edições</h2>
        {#if work.editions.length}
          <ul class="editions ui">
            {#each work.editions as e (e.isbn13)}
              <li>
                <span class="ed-title">{e.title ?? work.title}{e.editionNote ? `, ${e.editionNote.toLowerCase()}` : ""}</span>
                <span class="small muted">
                  {[e.publisher, e.publishedYear, e.pageCount ? `${e.pageCount} p.` : null, langName(e.lang)].filter(Boolean).join(", ")}
                </span>
                {#if e.isbn13}<span class="small muted isbn">ISBN {e.isbn13}</span>{/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="small muted ui">Nenhuma edição cadastrada ainda. <a href="/busca?q={encodeURIComponent(work.title)}&externo=1">Procurar edições</a></p>
        {/if}
      </section>
    </aside>
  </div>
</article>

<style>
  article {
    display: grid;
    gap: var(--space-6);
    max-width: 72rem;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: start;
    gap: var(--space-5);
  }
  .titles {
    display: grid;
    gap: var(--space-2);
    max-width: var(--measure);
  }
  .byline {
    font-size: var(--step-1);
    font-style: italic;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
  }
  .cover {
    border: 1px solid var(--rule);
    height: auto;
  }

  .reading form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-4) var(--space-5);
  }
  .statuses {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .statuses legend {
    font-size: var(--step--1);
    font-weight: 600;
    margin-bottom: var(--space-2);
  }
  .pill input {
    position: absolute;
    opacity: 0;
  }
  .pill span {
    display: inline-block;
    font-size: var(--step--1);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--rule);
    border-radius: 999px;
    cursor: pointer;
  }
  .pill:hover span {
    border-color: var(--ink);
  }
  .pill input:checked + span {
    background: var(--ink);
    color: var(--paper);
    border-color: var(--ink);
  }
  .pill input:focus-visible + span {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .rating {
    display: grid;
    gap: var(--space-1);
    font-size: var(--step--1);
    font-weight: 600;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .feedback {
    color: var(--ink-soft);
  }
  .error {
    color: var(--danger);
  }

  .columns {
    display: grid;
    grid-template-columns: minmax(0, var(--measure)) minmax(16rem, 1fr);
    gap: var(--space-7);
  }
  .main,
  .side {
    display: grid;
    gap: var(--space-6);
    align-content: start;
  }
  section {
    display: grid;
    gap: var(--space-3);
  }
  .side h2 {
    font-size: var(--step-1);
  }
  .description {
    white-space: pre-line;
  }
  .reasons {
    margin: 0;
    display: grid;
    gap: var(--space-1);
  }
  .reasons dt {
    font-weight: 600;
  }
  .reasons dd {
    margin: 0 0 var(--space-3);
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: var(--space-3);
  }
  .tracks li,
  .editions li {
    display: grid;
  }
  .editions {
    font-size: var(--step--1);
    gap: var(--space-3);
  }
  .ed-title {
    font-weight: 600;
  }
  .isbn {
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 900px) {
    .columns {
      grid-template-columns: 1fr;
      gap: var(--space-6);
    }
  }
  @media (max-width: 560px) {
    .cover {
      display: none;
    }
  }
</style>
