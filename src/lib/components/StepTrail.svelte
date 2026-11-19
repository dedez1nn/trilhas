<!-- Progresso do questionário no mesmo desenho das trilhas: marcas ligadas por uma linha. -->
<script lang="ts">
  let { step, steps }: { step: number; steps: number } = $props();
</script>

<ol class="steps" aria-label="Pergunta {step} de {steps}">
  {#each Array(steps) as _, i (i)}
    <li class:done={i + 1 < step} class:current={i + 1 === step} aria-current={i + 1 === step ? "step" : undefined}>
      <span class="visually-hidden">Pergunta {i + 1}{i + 1 < step ? ", respondida" : ""}</span>
    </li>
  {/each}
</ol>

<style>
  .steps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    align-items: center;
    max-width: 18rem;
  }
  li {
    flex: 1;
    height: 2px;
    background: var(--rule);
    position: relative;
  }
  li.done,
  li.current {
    background: var(--blaze);
  }
  li:last-child {
    flex: 0 0 0.5rem;
    background: transparent;
  }
  li::before {
    content: "";
    position: absolute;
    left: 0;
    top: 50%;
    width: 0.75rem;
    height: 0.75rem;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    border: 2px solid var(--ink);
    background: var(--paper);
  }
  li.done::before {
    background: var(--ink);
  }
  li.current::before {
    background: var(--blaze);
    width: 1rem;
    height: 1rem;
  }
</style>
