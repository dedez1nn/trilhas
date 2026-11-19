<script lang="ts">
  import { enhance } from "$app/forms";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let sending = $state(false);
  const v = $derived(form?.values);
  const e = $derived(form?.errors as Record<string, string> | undefined);
</script>

<svelte:head><title>Criar conta | trilhas</title></svelte:head>

<section class="auth">
  <h1>Criar conta</h1>
  <form
    method="post"
    novalidate
    use:enhance={() => {
      sending = true;
      return async ({ update }) => {
        await update({ reset: false });
        sending = false;
      };
    }}
  >
    <input type="hidden" name="para" value={data.next} />
    <label>
      Nome de usuário
      <input name="username" autocomplete="username" required value={v?.username ?? ""} aria-invalid={!!e?.username} aria-describedby="u-help" />
      <span id="u-help" class:error={e?.username} class="help">{e?.username ?? "Aparece no seu perfil e nas trilhas que você criar."}</span>
    </label>
    <label>
      Nome para exibir <span class="muted">(opcional)</span>
      <input name="displayName" autocomplete="name" value={v?.displayName ?? ""} />
    </label>
    <label>
      E-mail
      <input name="email" type="email" autocomplete="email" required value={v?.email ?? ""} aria-invalid={!!e?.email} />
      {#if e?.email}<span class="help error">{e.email}</span>{/if}
    </label>
    <label>
      Senha
      <input name="password" type="password" autocomplete="new-password" required minlength="8" aria-invalid={!!e?.password} aria-describedby="p-help" />
      <span id="p-help" class:error={e?.password} class="help">{e?.password ?? "Pelo menos 8 caracteres."}</span>
    </label>
    <button disabled={sending}>{sending ? "Criando…" : "Criar conta"}</button>
  </form>
  <p class="muted small ui">Já tem conta? <a href="/entrar?para={encodeURIComponent(data.next)}">Entrar</a></p>
</section>

<style>
  .auth {
    max-width: 24rem;
    display: grid;
    gap: var(--space-5);
  }
  form {
    display: grid;
    gap: var(--space-4);
  }
  label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--step--1);
    font-weight: 600;
  }
  label input {
    font-weight: 400;
  }
  .help {
    font-weight: 400;
    color: var(--ink-soft);
  }
  .help.error {
    color: var(--danger);
  }
  [aria-invalid="true"] {
    border-color: var(--danger);
  }
  button {
    justify-self: start;
  }
</style>
