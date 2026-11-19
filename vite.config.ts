import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// O código de servidor (db, APIs externas) lê process.env, igual aos scripts.
// Em produção as variáveis vêm do ambiente; aqui só completamos o dev.
try {
  process.loadEnvFile(".env");
} catch {
  // sem .env: segue com o ambiente atual
}

export default defineConfig({
  plugins: [
    sveltekit({
      compilerOptions: {
        runes: ({ filename }) => (filename.split(/[/\\]/).includes("node_modules") ? undefined : true),
      },
      adapter: adapter(),
    }),
  ],
});
