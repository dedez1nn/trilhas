<!--
  Capa de livro em proporção 2:3. Sem capa (ou se a imagem falhar), mostra um
  marcador com a inicial do título. Decorativa: o título sempre está ao lado.
-->
<script lang="ts">
  let { src, title, width = 52 }: { src: string | null; title: string; width?: number } = $props();
  let failed = $state(false);
  const initial = $derived(title.replace(/^(o|a|os|as|um|uma|the)\s+/i, "").charAt(0).toUpperCase());
</script>

<span class="cover" style:--w="{width}px" aria-hidden="true">
  {#if src && !failed}
    <img {src} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => (failed = true)} />
  {:else}
    <span class="placeholder">{initial}</span>
  {/if}
</span>

<style>
  .cover {
    display: block;
    width: var(--w);
    aspect-ratio: 2 / 3;
    flex: none;
    border: 1px solid var(--rule);
    background: var(--paper-raised);
    overflow: hidden;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .placeholder {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    font-family: var(--serif);
    font-size: calc(var(--w) * 0.42);
    font-weight: 600;
    color: var(--ink-soft);
    background: repeating-linear-gradient(135deg, transparent 0 6px, var(--rule) 6px 7px);
  }
</style>
