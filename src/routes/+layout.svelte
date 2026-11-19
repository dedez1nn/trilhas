<script lang="ts">
  import "@fontsource-variable/literata";
  import "@fontsource-variable/instrument-sans";
  import "../app.css";
  import { page } from "$app/state";
  import type { LayoutProps } from "./$types";

  let { data, children }: LayoutProps = $props();
  const q = $derived(page.url.pathname === "/busca" ? (page.url.searchParams.get("q") ?? "") : "");
</script>

<svelte:head>
  <title>trilhas</title>
</svelte:head>

<a class="skip ui" href="#conteudo">Ir para o conteúdo</a>

<header class="site ui">
  <a class="wordmark" href="/" aria-label="trilhas, página inicial">
    <svg viewBox="0 0 28 14" aria-hidden="true"><path d="M1 12 L9 4 L15 9 L27 2" /><circle cx="15" cy="9" r="2.6" /></svg>
    trilhas
  </a>

  <form class="search" action="/busca" method="get" role="search">
    <label for="busca-global" class="visually-hidden">Buscar livro ou autor</label>
    <input id="busca-global" name="q" type="search" placeholder="Buscar livro ou autor" value={q} autocomplete="off" />
  </form>

  <nav aria-label="Conta">
    {#if data.user}
      <a href="/estante" aria-current={page.url.pathname === "/estante" ? "page" : undefined}>Minha estante</a>
      <form method="post" action="/sair">
        <button class="link">Sair</button>
      </form>
    {:else}
      <a href="/entrar?para={encodeURIComponent(page.url.pathname + page.url.search)}">Entrar</a>
      <a class="button" href="/cadastrar">Criar conta</a>
    {/if}
  </nav>
</header>

<main id="conteudo">
  {@render children()}
</main>

<style>
  .skip {
    position: absolute;
    left: -999px;
  }
  .skip:focus {
    left: var(--space-4);
    top: var(--space-2);
    background: var(--paper-raised);
    padding: var(--space-2) var(--space-3);
    z-index: 10;
  }

  .site {
    display: grid;
    grid-template-columns: auto minmax(0, 28rem) 1fr;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-4) clamp(var(--space-4), 4vw, var(--space-7));
    border-bottom: 1px solid var(--rule);
  }

  .wordmark {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-family: var(--serif);
    font-size: var(--step-1);
    font-weight: 650;
    letter-spacing: -0.01em;
    text-decoration: none;
  }
  .wordmark svg {
    width: 1.6rem;
    height: 0.8rem;
    overflow: visible;
  }
  .wordmark path {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.6;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .wordmark circle {
    fill: var(--blaze);
    stroke: var(--ink);
    stroke-width: 1.2;
  }

  .search input {
    width: 100%;
  }

  nav {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: var(--space-4);
    font-size: var(--step--1);
  }
  nav form {
    display: contents;
  }
  nav a[aria-current="page"] {
    text-decoration-color: var(--ink);
  }
  .link {
    all: unset;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--rule);
    text-underline-offset: 0.18em;
  }
  .link:hover {
    text-decoration-color: currentColor;
  }
  .link:focus-visible {
    outline: 2px solid var(--focus);
  }

  main {
    padding: var(--space-6) clamp(var(--space-4), 4vw, var(--space-7)) var(--space-7);
  }

  @media (max-width: 720px) {
    .site {
      grid-template-columns: auto 1fr;
      gap: var(--space-3);
    }
    .search {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }
</style>
