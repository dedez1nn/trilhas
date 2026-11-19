<script lang="ts">
  import { page } from "$app/state";
</script>

<svelte:head><title>{page.status === 404 ? "Página não encontrada" : "Erro"} | trilhas</title></svelte:head>

<section class="err">
  <h1>{page.status === 404 ? "Página não encontrada" : "Algo deu errado"}</h1>
  <p>{page.error?.message ?? "Erro inesperado."}</p>
  <p class="ui small"><a href="/">Voltar para o início</a> ou use a busca acima.</p>
</section>

<style>
  .err {
    display: grid;
    gap: var(--space-4);
    max-width: var(--measure);
  }
</style>
