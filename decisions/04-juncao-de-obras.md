# 04. Junção de obras e fila de revisão

## Contexto

A importação nunca junta obras por similaridade: registra pares suspeitos em `work_duplicate_candidates`. Alguém precisa revisar esses pares e, quando forem a mesma obra, juntá-los. Juntar mexe em tudo que aponta para a obra, e cada tabela tem um conflito próprio.

## Decisões

**Uma transação, tudo ou nada.** `mergeWorks(keep, remove)` move tudo de `remove` para `keep` e apaga `remove`. Usa o mesmo advisory lock da importação, para ninguém importar edições para a obra que está sumindo.

**Conflitos por tabela:**

| Tabela | Conflito | Resolução |
|---|---|---|
| `editions` | nenhum | move tudo (os triggers atualizam o `search_text`) |
| `work_authors` | autores diferentes | a obra que fica mantém os seus; só herda se não tiver nenhum |
| `work_themes` | mesmo tema nas duas | fica o da obra que fica (dificuldade curada) |
| `reading_entries` | mesmo usuário nas duas | fica o status mais avançado (lido > lendo > abandonado > quero ler); nota, resenha e datas vazias são completadas pela outra |
| `work_edges` | aresta entre as duas | removida (viraria laço) |
| `work_edges` | aresta igual a outra depois da troca | fica a de melhor status (aprovada > proposta > rejeitada) |
| `work_edges` | ciclo de prerrequisitos | **cancela a junção**: juntar A e B quando existe A → X → B cria K → X → K |
| `track_items` | mesmo trilho com as duas | fica o estágio mais cedo; opcional só se as duas eram opcionais; nota vazia herda |
| `work_duplicate_candidates` | outras candidatas da removida | passam para a que fica; o par resolvido sai |
| `works` | campos vazios | completados pela removida, inclusive `openlibrary_id` |

**Ordem de trilho é avisada, não bloqueada.** Colapsar estágios pode deixar um prerrequisito no mesmo estágio do livro que depende dele. O resultado traz `trackViolations` para o curador ajustar o trilho; bloquear a junção por isso seria pior, porque a duplicata continuaria lá.

**Links antigos continuam funcionando.** O slug da obra removida vai para `work_slug_redirects`. Redirecionamentos que apontavam para a removida (de junções anteriores) são atualizados, então cadeias A → B → C levam direto a C. `resolveWorkSlug` resolve os dois casos.

**Histórico em `work_merges`.** A obra removida some e, com ela, as linhas que apontavam para ela. O histórico guarda id, slug e título da removida, sem FK, mais um resumo do que foi movido e resolvido.

**Sugestão de qual manter:** curada (está em trilho ou tem aresta aprovada) > mais leitores > mais edições > mais antiga. O revisor pode escolher a outra.

**Descartar é definitivo.** Status `dismissed`; o par não volta para a fila.

## Fora do escopo

- Desfazer uma junção. O histórico permite reconstruir o que aconteceu, mas não há operação automática.
- Fila na interface. Por enquanto, `npm run review`.
