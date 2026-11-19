<script lang="ts">
  import { enhance } from "$app/forms";
  import Cover from "#lib/components/Cover.svelte";
  import { joinNames } from "#lib/labels.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let importing = $state<string | null>(null);
  const moreHref = $derived(`/busca?q=${encodeURIComponent(data.q)}&externo=1`);
</script>

<svelte:head><title>{data.q ? `${data.q} | ` : ""}Busca | trilhas</title></svelte:head>

<div class="search-page">
  {#if !data.q}
    <h1>Buscar</h1>
    <p class="muted">Digite o título ou o autor no campo de busca, lá em cima.</p>
  {:else}
    <h1 class="query">{data.q}</h1>

    <section aria-labelledby="local-h">
      <h2 id="local-h">No catálogo</h2>
      {#if data.local.length}
        <ol class="results">
          {#each data.local as w (w.id)}
            <li class="local">
              <a href="/obra/{w.slug}" tabindex="-1" aria-hidden="true"><Cover src={w.coverUrl} title={w.title} width={44} /></a>
              <div class="info">
                <a class="title" href="/obra/{w.slug}">{w.localTitle ?? w.title}</a>
                <span class="muted">{joinNames(w.authors)}</span>
              </div>
            </li>
          {/each}
        </ol>
      {:else}
        <p class="muted">Nenhum livro do catálogo corresponde a essa busca.</p>
      {/if}
    </section>

    {#if data.usedExternal}
      <section aria-labelledby="ext-h">
        <h2 id="ext-h">Fora do catálogo</h2>
        <p class="muted small ui">Encontrados no Google Books e no Open Library. Ao adicionar, o livro passa a fazer parte do catálogo para todos.</p>
        {#each data.warnings as w (w)}<p class="warning small ui" role="status">Parte da busca falhou: {w}</p>{/each}
        {#if data.external.length}
          <ol class="results external">
            {#each data.external as g (g.key)}
              <li class:derivative={g.derivative}>
                {#if g.coverUrl}<img src={g.coverUrl} alt="" width="44" loading="lazy" />{:else}<span class="nocover" aria-hidden="true"></span>{/if}
                <div class="info">
                  <span class="title">{g.title}</span>
                  <span class="muted">{joinNames(g.authors) || "Autor não informado"}</span>
                  <span class="small muted ui">
                    {g.editions === 1 ? "1 edição" : `${g.editions} edições`}{g.publishers.length ? `, ${g.publishers.join(", ")}` : ""}{g.derivative ? ". Parece ser um resumo ou guia de outro livro" : ""}
                  </span>
                </div>
                {#if data.user}
                  <form
                    method="post"
                    action="?/importar"
                    use:enhance={() => {
                      importing = g.key;
                      return async ({ update }) => {
                        await update();
                        importing = null;
                      };
                    }}
                  >
                    <input type="hidden" name="q" value={data.q} />
                    <input type="hidden" name="key" value={g.key} />
                    <button class="quiet" disabled={importing !== null}>{importing === g.key ? "Adicionando…" : "Adicionar ao catálogo"}</button>
                  </form>
                {/if}
                {#if form?.key === g.key && form?.message}<p class="error small ui" role="alert">{form.message}</p>{/if}
              </li>
            {/each}
          </ol>
          {#if !data.user}<p class="small muted ui"><a href="/entrar?para={encodeURIComponent(moreHref)}">Entre</a> para adicionar livros ao catálogo.</p>{/if}
        {:else}
          <p class="muted">Também não encontramos nada fora do catálogo. Tente outra grafia ou só o sobrenome do autor.</p>
        {/if}
      </section>
    {:else}
      <p class="ui small"><a href={moreHref}>Não achei meu livro, procurar fora do catálogo</a></p>
    {/if}
  {/if}
</div>

<style>
  .search-page {
    display: grid;
    gap: var(--space-6);
    max-width: var(--measure);
  }
  .query {
    font-style: italic;
    font-weight: 500;
  }
  section {
    display: grid;
    gap: var(--space-3);
  }
  .results {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  .results li {
    display: grid;
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--rule);
  }
  .results li:first-child {
    border-top: 1px solid var(--rule);
  }
  .title {
    font-size: var(--step-1);
    font-weight: 600;
    line-height: 1.3;
  }
  .local {
    grid-template-columns: 44px 1fr;
    gap: var(--space-4);
    align-items: center;
  }
  .external li {
    grid-template-columns: 44px 1fr auto;
    gap: var(--space-4);
    align-items: center;
  }
  .external img,
  .nocover {
    width: 44px;
    height: 64px;
    object-fit: cover;
    border: 1px solid var(--rule);
  }
  .nocover {
    display: block;
    background: repeating-linear-gradient(135deg, transparent 0 6px, var(--rule) 6px 7px);
  }
  .info {
    display: grid;
  }
  .derivative .title {
    font-weight: 500;
  }
  .error {
    grid-column: 1 / -1;
    color: var(--danger);
  }
  .warning {
    color: var(--ink-soft);
  }
  @media (max-width: 560px) {
    .external li {
      grid-template-columns: 44px 1fr;
    }
    .external form {
      grid-column: 2;
    }
  }
</style>
