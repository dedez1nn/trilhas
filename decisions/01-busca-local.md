# 01. Busca local de obras

## Contexto

A busca precisa achar obras por título ou autor em português, ignorando acentos e tolerando erros de digitação. Esta é a parte local, sobre o que já está no banco. O fallback para APIs externas e a deduplicação entram depois.

## Decisões

**pg_trgm em vez de full-text search.** Trigramas cobrem os casos que importam numa busca por título: erro de digitação ("epiteto"), palavra parcial ("estoic") e nomes próprios, que o stemming do dicionário `portuguese` trataria mal. Um `tsvector` pode entrar depois se a busca por descrição for necessária.

**`works.search_text` desnormalizado e mantido por triggers.** Junta título canônico, títulos de todas as edições (qualquer idioma) e nomes dos autores, já sem acento e em minúsculas via `normalize_search()`. Não pode ser coluna gerada porque depende de outras tabelas. Os triggers ficam no banco para que nenhum caminho de escrita (seed, importador, Drizzle Studio) deixe o campo desatualizado. São por linha: numa importação em massa de milhares de obras, vale trocar por triggers por statement ou desligar e rodar o refresh no final.

**`normalize_search()` declarada IMMUTABLE.** `unaccent()` é STABLE porque o dicionário poderia mudar. Fixar o dicionário permite marcar o wrapper como IMMUTABLE e usá-lo em índices de expressão se for preciso.

**Limiar de 0,45 no banco.** O padrão do `<%` é 0,6, que recusa "epiteto" (0,55). No seed, os falsos positivos mais altos ficaram em 0,38 ("brevidade vida" contra "boa vida"). Configurado com `ALTER DATABASE` na migration 0004, então vale para qualquer conexão nova. Rever quando o catálogo crescer.

**Ranking.** `greatest(similaridade no título, similaridade no título local, 0,8 × similaridade no texto todo)`, mais 0,05 se a obra tem edição no idioma preferido. Casar no título pesa mais que casar só no autor; o bônus de idioma só desempata.

**Curingas escapados.** `%` e `_` da consulta são escapados antes do `LIKE`, senão "%%" devolveria o catálogo inteiro.
