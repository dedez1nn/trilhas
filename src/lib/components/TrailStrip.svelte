<!--
  Onde o livro está no grafo: o que vem antes, ele (marca amarela) e o que vem
  depois, ligados por uma linha. Horizontal no desktop, vertical no celular.
-->
<script lang="ts">
  type Ref = { slug: string; title: string; authors: string[]; rationale: string | null };
  let { before, title, after }: { before: Ref[]; title: string; after: Ref[] } = $props();
</script>

<figure class="strip" class:starts-here={before.length === 0} class:ends-here={after.length === 0} aria-label="Posição na trilha de leitura">
  <div class="side before">
    <span class="caption ui">{before.length ? "Leia antes" : "Ponto de partida"}</span>
    {#each before as w (w.slug)}
      <a class="stop" href="/obra/{w.slug}" title={w.rationale ?? undefined}>
        <span class="node" aria-hidden="true"></span>
        <span class="name">{w.title}</span>
      </a>
    {:else}
      <p class="empty small muted">Não exige leitura anterior.</p>
    {/each}
  </div>

  <div class="here">
    <span class="caption ui">Você está aqui</span>
    <span class="blaze" aria-hidden="true"></span>
    <span class="name current">{title}</span>
  </div>

  <div class="side after">
    <span class="caption ui">{after.length ? "Depois deste" : "Fim desta trilha"}</span>
    {#each after as w (w.slug)}
      <a class="stop" href="/obra/{w.slug}" title={w.rationale ?? undefined}>
        <span class="node open" aria-hidden="true"></span>
        <span class="name">{w.title}</span>
      </a>
    {:else}
      <p class="empty small muted">Nenhuma leitura marcada como próxima.</p>
    {/each}
  </div>
</figure>

<style>
  .strip {
    --line: 2px;
    /* alturas fixas para a linha passar no centro das marcas */
    --cap: 1.2rem;
    --gap: var(--space-2);
    --row: 1.4rem;
    position: relative;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: var(--space-5);
    margin: 0;
    padding: var(--space-5) 0;
    border-block: 1px solid var(--rule);
  }
  /* A linha da trilha corre por trás das marcas, na altura delas. */
  .strip::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: calc(var(--space-5) + var(--cap) + var(--gap) + var(--row) / 2 - var(--line) / 2);
    height: var(--line);
    background: var(--blaze);
  }

  /* sem leituras de um lado, a trilha começa ou termina no livro */
  .strip.starts-here::before {
    left: 50%;
  }
  .strip.ends-here::before {
    right: 50%;
  }
  .strip.starts-here.ends-here::before {
    display: none;
  }

  .side,
  .here {
    position: relative;
    display: grid;
    align-content: start;
    gap: var(--space-2);
  }
  .after {
    justify-items: end;
    text-align: right;
  }
  .here {
    justify-items: center;
    text-align: center;
    max-width: 18rem;
  }

  .caption {
    font-size: var(--step--1);
    color: var(--ink-soft);
    height: var(--cap);
  }

  .stop {
    display: grid;
    grid-template-columns: auto auto;
    align-items: center;
    gap: 0;
    text-decoration: none;
  }
  .after .stop .node {
    order: 2;
  }
  .stop:hover .name {
    text-decoration: underline;
    text-decoration-color: var(--rule);
  }

  .node {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    background: var(--ink);
    box-shadow: 0 0 0 3px var(--paper);
  }
  .node.open {
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  /* só a primeira marca de cada lado fica sobre a linha */
  .stop:not(:nth-of-type(1)) .node {
    box-shadow: none;
  }

  .blaze {
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 50%;
    background: var(--blaze);
    border: 2px solid var(--ink);
    box-shadow: 0 0 0 4px var(--paper);
    margin-block: calc((var(--row) - 1.5rem) / 2);
  }
  .name {
    font-size: var(--step-0);
    line-height: var(--row);
  }
  /* a linha passa por trás do título, sem riscá-lo */
  .stop .name,
  .caption {
    background: var(--paper);
    padding-inline: var(--space-2);
  }
  /* o fundo só cobre o texto, não a coluna inteira */
  .before {
    justify-items: start;
  }
  .stop {
    justify-content: start;
  }
  .after .stop {
    justify-content: end;
  }
  .before .caption {
    padding-left: 0;
  }
  .after .caption {
    padding-right: 0;
  }
  .name.current {
    font-weight: 650;
  }
  .empty {
    margin-top: 0.15rem;
  }

  @media (max-width: 720px) {
    /* na vertical a linha fica à esquerda do texto: não precisa de máscara */
    .stop .name,
    .caption {
      background: none;
      padding-inline: 0;
    }
    .stop {
      gap: var(--space-2);
    }
    .strip.starts-here::before,
    .strip.ends-here::before {
      left: 0.45rem;
      right: auto;
    }
    .strip {
      grid-template-columns: 1fr;
      padding-left: var(--space-5);
    }
    .strip::before {
      left: 0.45rem;
      right: auto;
      top: var(--space-5);
      bottom: var(--space-5);
      width: var(--line);
      height: auto;
    }
    .after,
    .here {
      justify-items: start;
      text-align: left;
    }
    .after .stop {
      justify-content: start;
    }
    .after .stop .node {
      order: 0;
    }
    .here {
      grid-template-columns: auto 1fr;
      align-items: center;
      column-gap: var(--space-3);
      margin-left: calc(-1 * var(--space-5) - 0.3rem);
    }
    .here .caption {
      grid-column: 2;
      grid-row: 1;
    }
    .here .blaze {
      grid-row: 1 / span 2;
      margin: 0;
    }
    .here .name {
      grid-column: 2;
    }
    .side {
      margin-left: calc(-1 * var(--space-5));
    }
    .side .caption,
    .side .empty {
      padding-left: var(--space-5);
    }
  }
</style>
