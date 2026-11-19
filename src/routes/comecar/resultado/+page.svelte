<script lang="ts">
  import { page } from "$app/state";
  import Cover from "#lib/components/Cover.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const here = $derived(page.url.pathname + page.url.search);
  const editHref = $derived(`/comecar?passo=1&${data.query}`);
</script>

<svelte:head><title>Suas trilhas | trilhas</title></svelte:head>

<div class="results">
  <header>
    <h1>Trilhas para você</h1>
    <p class="ui small muted">A partir das suas respostas. <a href={editHref}>Mudar respostas</a></p>
  </header>

  {#if data.recommendations.length === 0}
    <p>Ainda não há trilhas publicadas para recomendar.</p>
  {/if}

  <ol class="recs">
    {#each data.recommendations as r, i (r.slug)}
      <li class:first={i === 0}>
        <div class="head">
          <h2><a href="/trilha/{r.slug}">{r.title}</a></h2>
          {#if !r.isPublic}<span class="draft ui">rascunho</span>{/if}
        </div>
        {#if r.description}<p class="desc">{r.description}</p>{/if}

        <span class="covers" aria-hidden="true">
          {#each r.covers as src, j (j)}<Cover {src} title="" width={44} />{/each}
          {#each Array(r.hiddenCovers) as _, j (j)}<span class="ghost-cover"></span>{/each}
        </span>

        {#if r.reasons.length}
          <ul class="reasons">
            {#each r.reasons as reason (reason)}<li>{reason}</li>{/each}
          </ul>
        {/if}

        <div class="actions ui">
          {#if data.user}
            <form method="post" action="?/comecar">
              <input type="hidden" name="respostas" value={data.query} />
              <input type="hidden" name="trilha" value={r.slug} />
              <button class:quiet={i > 0}>{r.startStage > 1 ? `Começar pela etapa ${r.startStage}` : "Começar esta trilha"}</button>
            </form>
          {:else}
            <a class="button" class:quiet={i > 0} href="/cadastrar?para={encodeURIComponent(here)}">Criar conta e começar</a>
          {/if}
          <a href="/trilha/{r.slug}">Ver a trilha</a>
        </div>
      </li>
    {/each}
  </ol>

  {#if !data.user && data.recommendations.length}
    <p class="small muted ui">Com a conta, suas respostas e os livros que você marcou ficam salvos. Já tem conta? <a href="/entrar?para={encodeURIComponent(here)}">Entrar</a></p>
  {/if}
</div>

<style>
  .results {
    max-width: var(--measure);
    display: grid;
    gap: var(--space-6);
  }
  header {
    display: grid;
    gap: var(--space-2);
  }
  .recs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-6);
  }
  .recs > li {
    display: grid;
    gap: var(--space-3);
    padding-top: var(--space-5);
    border-top: 1px solid var(--rule);
  }
  .recs > li.first {
    border-top: 3px solid var(--blaze);
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    flex-wrap: wrap;
  }
  h2 a {
    text-decoration: none;
  }
  h2 a:hover {
    text-decoration: underline;
    text-decoration-thickness: 1px;
  }
  .draft {
    font-size: var(--step--1);
    color: var(--ink-soft);
    border: 1px dashed var(--ink-soft);
    border-radius: var(--radius);
    padding: 0 var(--space-2);
  }
  .desc {
    font-size: var(--step-0);
  }
  .covers {
    display: flex;
    gap: var(--space-2);
    overflow: hidden;
  }
  .ghost-cover {
    width: 44px;
    aspect-ratio: 2 / 3;
    flex: none;
    background: var(--rule);
    filter: blur(3px);
  }
  .reasons {
    margin: 0;
    padding-left: 1.1rem;
    display: grid;
    gap: var(--space-1);
  }
  .reasons li::marker {
    color: var(--blaze);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    font-size: var(--step--1);
    margin-top: var(--space-2);
  }
</style>
