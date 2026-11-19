# trilhas

Rede social de livros com roteiros de leitura ("trilhas") montados a partir de um grafo de relações entre obras.

SvelteKit 3 + PostgreSQL (Drizzle). Tem busca (no catálogo e no Google Books/Open Library, com importação sob demanda), página da obra com a posição dela na trilha, página de trilha com progresso, estante pessoal e login por e-mail e senha.

## Rodando

Pré-requisitos: Node 22.17+ e Docker.

```sh
npm install
cp .env.example .env   # e preencha GOOGLE_BOOKS_API_KEY
npm run db:up        # Postgres 18 + pgvector na porta 5433
npm run db:migrate   # aplica drizzle/*.sql
npm run db:seed      # limpa e recria os dados de estoicismo
npm run dev          # app em http://localhost:5173 (login de teste: ana@exemplo.com / senha-de-teste)
npm run demo         # roda as consultas do grafo contra o seed
npm run search -- "epiteto"   # busca por título ou autor
npm run search:external -- "cartas a lucilio" --editions   # Google Books + Open Library
npm run import -- "cartas a lucilio" --pick 1 --dry-run   # importa (ou simula) uma obra
npm run review       # fila de possíveis duplicatas (--merge N, --dismiss N, --dry-run)
npm test             # testes (precisam do seed recém-carregado: rode db:seed antes)
```

`npm run db:reset` apaga o volume e refaz tudo. `npm run db:studio` abre o Drizzle Studio.

## Estrutura

```
src/routes/            páginas (busca, obra, trilha, estante, entrar, cadastrar)
src/lib/components/    componentes (TrailStrip: a faixa da trilha na página da obra)
src/lib/server/auth/   senha (scrypt) e sessões
src/lib/server/db/schema.ts       tabelas, enums e constraints
src/lib/server/db/client.ts       conexão (postgres-js)
src/lib/server/queries/graph.ts   ciclo, prerrequisitos faltantes, progresso e validação de trilho
src/lib/server/queries/search.ts  busca por título e autor (pg_trgm, sem acento, tolera erro)
src/lib/server/external/          clientes do Google Books e do Open Library, normalização, agrupamento e cache
src/lib/server/catalog/           busca unificada (banco + APIs), importação com deduplicação e junção de obras
scripts/seed.ts        tema estoicismo: 14 obras, 12 arestas, 1 trilho oficial, 3 usuários
scripts/demo.ts        demonstração das consultas (não altera dados)
scripts/search.ts      busca pela linha de comando
tests/                 testes com node:test; os que alteram dados rodam em transação desfeita
tests/fixtures/        respostas reais das APIs, para testar a normalização sem rede
drizzle/               migrations geradas pelo drizzle-kit
decisions/             registro das decisões de arquitetura
```

## Alterando o schema

Edite `src/lib/server/db/schema.ts`, depois `npm run db:generate` e `npm run db:migrate`. As migrations geradas vão pro git.

Extensões, funções e triggers ficam em migrations customizadas (`npx drizzle-kit generate --custom --name <nome>`), porque o Drizzle não gera esse tipo de SQL.
