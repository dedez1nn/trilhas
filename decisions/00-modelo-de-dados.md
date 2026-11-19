# 00. Modelo de dados do MVP

## Contexto

O diferencial do produto é sugerir uma ordem de leitura por tema, adaptada ao que a pessoa já leu. Nenhuma API de livros (Open Library, Google Books) fornece relações de ordem ou dificuldade entre obras, então esse dado precisa ser produzido e mantido pelo próprio sistema.

## Decisões

**Roadmap é algoritmo, não geração.** O roadmap é calculado percorrendo um grafo salvo no banco. Isso deixa o resultado determinístico, barato e explicável ("este livro está aqui porque depende de X"). LLM fica restrito a sugerir arestas offline, que entram como `proposed` com `source = 'llm'` e só valem depois de aprovadas.

**Obra separada de edição.** Grafo, trilhos e leituras apontam pra `works`. `editions` guarda ISBN, idioma e tradução.

**Dificuldade por tema.** Fica em `work_themes`, não em `works`, porque a mesma obra pode ser introdutória num tema e avançada em outro.

**Arestas tipadas.** Só `prerequisite` define ordem e precisa formar um DAG. Os outros tipos (`deepens`, `counterpoint`, `same_universe`, `series_next`) enriquecem a recomendação sem restringir a ordem. A unicidade usa `NULLS NOT DISTINCT` porque `theme_id` nulo significa "vale em qualquer tema".

**Ciclos barrados na aprovação, não no banco.** `approveEdge` checa alcançabilidade com CTE recursiva dentro de uma transação com advisory lock, pra duas aprovações simultâneas não fecharem um ciclo juntas. Arestas propostas podem formar ciclo à vontade, já que nenhuma consulta as considera.

**Trilho é um recorte curado, com estágios.** `track_items.stage` permite leitura em paralelo dentro do estágio. `trackViolations` verifica se o trilho respeita os prerrequisitos aprovados.

**Progresso é derivado.** `user_tracks` só registra que a pessoa segue o trilho. O status de cada item vem de `reading_entries`, então marcar um livro como lido em qualquer lugar atualiza todos os trilhos.

## Fora do MVP

- Social: follows, feed, comentários, clubes.
- `embedding vector(384)` em `works` (a imagem Docker já tem pgvector).
- Releituras (exige remover `UNIQUE (user_id, work_id)` e criar sessões de leitura).
- Moderação automática de arestas por votos e reputação.
- Importação do Open Library e do CSV do Goodreads.
