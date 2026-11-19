<script lang="ts">
  import Cover from "#lib/components/Cover.svelte";
  import { joinNames } from "#lib/labels.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>trilhas</title>
  <meta name="description" content="Trilhas de leitura por tema: o que ler, em que ordem, no seu ritmo." />
</svelte:head>

<div class="home">
  <section class="intro">
    <h1>Saiba o que ler depois.</h1>
    <p>
      Cada trilha organiza os livros de um tema em etapas, do primeiro contato aos estudos mais densos, e mostra por que
      cada um vem antes do outro. Marque o que já leu e veja quanto falta no seu ritmo.
    </p>
    <p class="start ui">
      <a class="button" href="/comecar">Descobrir minha trilha</a>
      <span class="muted small">5 perguntas rápidas, sem precisar de conta.</span>
    </p>
  </section>

  {#if data.reading.length}
    <section>
      <h2>Lendo agora</h2>
      <ul class="plain">
        {#each data.reading as w (w.slug)}
          <li class="reading">
            <a href="/obra/{w.slug}" tabindex="-1" aria-hidden="true"><Cover src={w.coverUrl} title={w.title} width={40} /></a>
            <span><a href="/obra/{w.slug}">{w.title}</a> <span class="muted">{joinNames(w.authors)}</span></span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section>
    <h2>Trilhas</h2>
    <ul class="tracks">
      {#each data.tracks as t (t.slug)}
        <li>
          <a class="track" href="/trilha/{t.slug}">
            <span class="track-title">{t.title}</span>
            {#if t.description}<span class="desc">{t.description}</span>{/if}
            {#if t.covers.length}
              <span class="covers" aria-hidden="true">
                {#each t.covers.slice(0, 7) as src, i (i)}<Cover {src} title="" width={48} />{/each}
                {#each Array(Math.min(t.hiddenCovers, 5)) as _, i (i)}<span class="ghost-cover"></span>{/each}
              </span>
            {/if}
            <span class="meta small muted ui">{t.theme}, {t.works} livros em {t.stages} etapas{t.isOfficial ? ", curadoria do trilhas" : ""}</span>
            <span class="ticks" aria-hidden="true">
              {#each Array(t.stages) as _, i (i)}<span></span>{/each}
            </span>
          </a>
        </li>
      {:else}
        <li class="muted">Ainda não há trilhas publicadas.</li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .home {
    display: grid;
    gap: var(--space-7);
    max-width: var(--measure);
  }
  .intro {
    display: grid;
    gap: var(--space-4);
  }
  .intro h1 {
    font-size: clamp(var(--step-3), 6vw, 3.4rem);
    max-width: 14ch;
  }
  .intro p {
    font-size: var(--step-1);
    line-height: 1.5;
    max-width: 54ch;
  }
  section {
    display: grid;
    gap: var(--space-4);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-3);
  }
  .track {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-5) 0;
    border-block: 1px solid var(--rule);
    text-decoration: none;
  }
  .track-title {
    font-size: var(--step-2);
    font-weight: 650;
    line-height: 1.2;
  }
  .track:hover .track-title {
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 0.15em;
  }
  .reading {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-3);
    align-items: center;
  }
  .start {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-4);
    margin-top: var(--space-2);
  }
  .ghost-cover {
    width: 48px;
    aspect-ratio: 2 / 3;
    flex: none;
    background: var(--rule);
    filter: blur(3px);
  }
  .covers {
    display: flex;
    gap: var(--space-2);
    margin-block: var(--space-2);
    overflow: hidden;
  }
  /* uma marca por etapa, ligadas pela linha da trilha */
  .ticks {
    display: flex;
    gap: 0;
    align-items: center;
    margin-top: var(--space-2);
  }
  .ticks span {
    flex: 1;
    height: 2px;
    background: var(--blaze);
    position: relative;
  }
  .ticks span::before {
    content: "";
    position: absolute;
    left: 0;
    top: 50%;
    width: 0.7rem;
    height: 0.7rem;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  .ticks span:first-child::before {
    background: var(--blaze);
  }
  .ticks span:last-child {
    flex: 0 0 0.5rem;
  }
</style>
