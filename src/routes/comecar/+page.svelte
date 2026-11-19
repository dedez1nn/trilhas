<script lang="ts">
  import Cover from "#lib/components/Cover.svelte";
  import StepTrail from "#lib/components/StepTrail.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const a = $derived(data.answers);

  /** Campo de cada pergunta (o que ela responde). */
  const FIELD = { 1: "interesses", 2: "objetivo", 3: "nivel", 4: "ritmo", 5: "lidos" } as Record<number, string>;

  /** Respostas atuais como pares de URL, sem o campo da pergunta indicada. */
  function carried(except: string | null): [string, string][] {
    const all: [string, string][] = [
      ["interesses", a.interests.join(",")],
      ["objetivo", a.goal ?? ""],
      ["nivel", a.level ?? ""],
      ["ritmo", a.pace ? String(a.pace) : ""],
      ["lidos", a.read.join(",")],
    ];
    return all.filter(([k, v]) => v && k !== except);
  }
  const hrefFor = (step: number, except: string | null) => {
    const p = new URLSearchParams(carried(except));
    if (step <= data.steps) p.set("passo", String(step));
    return `${step <= data.steps ? "/comecar" : "/comecar/resultado"}?${p}`;
  };

  const isLast = $derived(data.step === data.steps);
  const field = $derived(FIELD[data.step]!);
  const skipHref = $derived(hrefFor(data.step + 1, field));
  const backHref = $derived(data.step > 1 ? hrefFor(data.step - 1, null) : "/");
</script>

<svelte:head><title>Descobrir minha trilha | trilhas</title></svelte:head>

<div class="quiz">
  <StepTrail step={data.step} steps={data.steps} />

  {#if !data.hasCandidates}
    <h1>Ainda não há trilhas publicadas</h1>
    <p>Volte em breve, ou <a href="/busca">busque um livro</a> enquanto isso.</p>
  {:else}
    <form method="get" action={isLast ? "/comecar/resultado" : "/comecar"}>
      {#if !isLast}<input type="hidden" name="passo" value={data.step + 1} />{/if}
      {#each carried(field) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}

      {#if data.step === 1}
        <fieldset>
          <legend><h1>O que você gostaria de ler?</h1></legend>
          <p class="hint ui">Escolha quantos quiser.</p>
          <div class="options">
            {#each data.interests as o (o.slug)}
              <label class="option">
                <input type="checkbox" name="interesses" value={o.slug} checked={a.interests.includes(o.slug)} />
                <span class="label">{o.name}</span>
                <span class="detail">{o.examples.slice(0, 3).join(", ")}</span>
              </label>
            {/each}
          </div>
        </fieldset>
      {:else if data.step === 2}
        <fieldset>
          <legend><h1>O que você busca num livro?</h1></legend>
          <div class="options">
            {#each data.goals as o (o.value)}
              <label class="option">
                <input type="radio" name="objetivo" value={o.value} checked={a.goal === o.value} required />
                <span class="label">{o.label}</span>
              </label>
            {/each}
          </div>
        </fieldset>
      {:else if data.step === 3}
        <fieldset>
          <legend><h1>Como está sua leitura hoje?</h1></legend>
          <div class="options">
            {#each data.levels as o (o.value)}
              <label class="option">
                <input type="radio" name="nivel" value={o.value} checked={a.level === o.value} required />
                <span class="label">{o.label}</span>
              </label>
            {/each}
          </div>
        </fieldset>
      {:else if data.step === 4}
        <fieldset>
          <legend><h1>Qual o seu ritmo?</h1></legend>
          <p class="hint ui">Serve para estimar quanto tempo cada trilha leva. Dá para mudar depois.</p>
          <div class="options">
            {#each data.paces as o (o.value)}
              <label class="option">
                <input type="radio" name="ritmo" value={o.value} checked={a.pace === o.value} required />
                <span class="label">{o.label}</span>
                <span class="detail">cerca de {o.value} páginas por semana</span>
              </label>
            {/each}
          </div>
        </fieldset>
      {:else}
        <fieldset>
          <legend><h1>Já leu algum destes?</h1></legend>
          <p class="hint ui">Marque os que leu. A trilha começa depois deles.</p>
          <div class="books">
            {#each data.reads as b (b.slug)}
              <label class="book">
                <input type="checkbox" name="lidos" value={b.slug} checked={a.read.includes(b.slug)} />
                <Cover src={b.coverUrl} title={b.title} width={72} />
                <span class="book-title">{b.title}</span>
              </label>
            {/each}
          </div>
        </fieldset>
      {/if}

      <div class="nav ui">
        <a class="back" href={backHref}>{data.step > 1 ? "Voltar" : "Cancelar"}</a>
        <span class="right">
          <a href={skipHref}>{isLast ? "Não li nenhum" : "Pular"}</a>
          <button>{isLast ? "Ver minhas trilhas" : "Continuar"}</button>
        </span>
      </div>
    </form>
  {/if}
</div>

<style>
  .quiz {
    max-width: 40rem;
    display: grid;
    gap: var(--space-6);
  }
  form {
    display: grid;
    gap: var(--space-6);
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-4);
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-2);
  }
  legend h1 {
    font-size: var(--step-3);
  }
  .hint {
    color: var(--ink-soft);
    font-size: var(--step--1);
    margin-top: calc(-1 * var(--space-2));
  }

  .options {
    display: grid;
    gap: var(--space-2);
  }
  .option {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: var(--space-3);
    align-items: baseline;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--rule);
    border-radius: var(--radius);
    cursor: pointer;
  }
  .option:hover {
    border-color: var(--ink-soft);
  }
  .option:has(input:checked) {
    border-color: var(--ink);
    box-shadow: inset 3px 0 0 var(--blaze);
  }
  .option:has(input:focus-visible) {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .option input {
    accent-color: var(--ink);
  }
  .label {
    font-family: var(--serif);
    font-size: var(--step-1);
  }
  .detail {
    grid-column: 2;
    font-size: var(--step--1);
    color: var(--ink-soft);
  }

  .books {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: var(--space-4);
  }
  .book {
    position: relative;
    display: grid;
    justify-items: start;
    gap: var(--space-2);
    cursor: pointer;
  }
  .book input {
    position: absolute;
    top: var(--space-1);
    left: var(--space-1);
    width: 1.1rem;
    height: 1.1rem;
    accent-color: var(--ink);
  }
  .book:has(input:checked) :global(.cover) {
    outline: 3px solid var(--blaze);
    outline-offset: 2px;
  }
  .book:has(input:focus-visible) :global(.cover) {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .book-title {
    font-size: var(--step--1);
    line-height: 1.3;
  }

  .nav {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-4);
    padding-top: var(--space-4);
    border-top: 1px solid var(--rule);
    font-size: var(--step--1);
  }
  .right {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
</style>
