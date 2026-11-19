# 02. Fontes externas de livros

## Contexto

A busca local só acha o que já está no banco. Para o resto, o app consulta APIs públicas. Esta etapa cobre buscar, normalizar e agrupar os resultados. Casar com obras existentes e gravar no banco é a etapa seguinte.

## O que as amostras mostraram (novembro de 2026)

Três consultas reais em cada fonte ("meditacoes marco aurelio", "epicteto manual", "sobre a brevidade da vida seneca"), salvas em `tests/fixtures/`.

**Open Library**, em buscas em português:
- Cada edição brasileira aparece como uma "obra" separada, sem ligação com a obra canônica. A busca não chega em *Meditations* (a obra com centenas de edições).
- Tradutores e organizadores listados como autores ("Rafael Arrais", "Daniel Paz").
- Resultados sem relação ("Cristão Mudo sob a Vara de Provação" numa busca por Sêneca).

**Google Books**, com `langRestrict=pt`:
- Cerca de 1 em cada 3 edições em português vem com idioma `en`, `es` ou `la`.
- Itens sem ISBN são quase sempre ruído: digitalizações de biblioteca (dicionários do século XIX) e e-books autopublicados recentes.
- Autor colado no título ("Sobre a Brevidade da Vida - Sêneca"), caixa alta, notas de edição ("Ed. Bolso", "Edição Bilíngue").
- Autor no campo de editora ("ALDO DINUCCI"), nome invertido ("Aurélio Marco"), `pageCount` igual a 0.
- Ao vivo: datas de vida no nome do autor ("4 A.C.-65 D.C. Seneca") e resumos de terceiros quase empatados com o livro original.

## Decisões

**Google Books é a fonte principal; Open Library completa.** O Open Library não serve para descobrir a obra canônica a partir de uma busca em português. Ele entra para completar capa, páginas e ano de edições que o Google também achou (mesmo ISBN) e para trazer o id do Open Library.

**ISBN-13 obrigatório.** Edição sem ISBN válido é descartada. ISBN-10 é convertido. Perde alguns e-books legítimos, mas o ruído que sai compensa.

**Idioma pelo texto, não pelo campo da API.** `guessLang` pontua palavras e letras exclusivas de pt, es e en (ã/õ só em português, ñ só em espanhol, sufixos -ção/-ción) em título, subtítulo e descrição. Só sobrescreve o campo da API quando o sinal é claro. Sem descrição, títulos curtos continuam dependendo do campo da API.

**Filtro de relevância próprio.** O Google casa a consulta com a descrição e devolve muita coisa sem relação. Cada edição precisa ter relevância de pelo menos 0,5 (similaridade por trigramas entre a consulta e título, subtítulo e autores). Nas amostras, o ruído ficou abaixo de 0,35.

**Agrupamento por título-base e pessoas.** O título-base tira subtítulo após ":", autor citado ("Meditações de Marco Aurélio" → "meditacoes") e artigo inicial. Duas edições com o mesmo título-base só se juntam se compartilham alguma pessoa (autor ou autor citado no título) ou se uma delas não tem autor. Os autores do grupo são os que aparecem em pelo menos metade das edições, o que tira tradutores ocasionais. Edições em idiomas diferentes com o mesmo título ("Cartas a Lucilio" em pt e es) ficam juntas, e a edição principal é a do idioma preferido.

**Resumos são rebaixados, não descartados.** Títulos com "resumo", "guia de estudo", "baseado no livro" etc. ficam marcados como `derivative` e perdem 0,6 no score.

**Cache das respostas brutas no banco** (`external_cache`, 24 h). Guardar o bruto permite mudar a normalização sem gastar cota. A chave usa a consulta normalizada (acentos e maiúsculas não geram entradas novas) e nunca inclui a API key. Respostas com erro não são gravadas.

**Falha parcial não derruba a busca.** As fontes são consultadas em paralelo com timeout de 5 s. Se uma falha (cota, chave inválida, fora do ar), a outra responde e a falha vai em `warnings`.

## Limitações conhecidas

- Coletâneas ("Box Grandes Mestres do Estoicismo", "Sobre a brevidade da vida & sobre o ócio") aparecem como obras próprias. Mapear volume para várias obras fica para depois.
- Traduções com títulos diferentes ("Meditações" e "Meditaciones") ficam em grupos separados. Juntar isso é trabalho da etapa de casamento com o banco e da curadoria.
- Francês, alemão e outros idiomas não são detectados pelo texto.
