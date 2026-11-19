<script lang="ts">
  import { enhance } from "$app/forms";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let sending = $state(false);
</script>

<svelte:head><title>Entrar | trilhas</title></svelte:head>

<section class="auth">
  <h1>Entrar</h1>
  <form
    method="post"
    use:enhance={() => {
      sending = true;
      return async ({ update }) => {
        await update();
        sending = false;
      };
    }}
  >
    <input type="hidden" name="para" value={data.next} />
    <label>
      E-mail
      <input name="email" type="email" autocomplete="email" required value={form?.email ?? ""} />
    </label>
    <label>
      Senha
      <input name="password" type="password" autocomplete="current-password" required />
    </label>
    {#if form?.message}<p class="error ui" role="alert">{form.message}</p>{/if}
    <button disabled={sending}>{sending ? "Entrando…" : "Entrar"}</button>
  </form>
  <p class="muted small ui">Ainda não tem conta? <a href="/cadastrar">Criar conta</a></p>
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
  button {
    justify-self: start;
  }
  .error {
    color: var(--danger);
    font-size: var(--step--1);
  }
</style>
