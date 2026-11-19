# 03. Importação sob demanda e deduplicação

## Contexto

A busca externa devolve grupos de edições. Quando o usuário escolhe um, ele precisa virar dado no banco sem criar obras duplicadas. O mesmo livro chega com ids diferentes de cada fonte, títulos diferentes por edição e autores com grafias diferentes.

## Decisões

**Importação só quando o usuário escolhe.** Gravar tudo que a busca devolve encheria o catálogo de ruído. `searchCatalog` consulta o banco primeiro e só vai às APIs quando não há resultado local bom (score ≥ 0,6) ou quando o usuário pede ("não achei meu livro").

**Ordem de decisão em `importGroup`** (a primeira que casar vence):

1. Algum ISBN do grupo já está cadastrado.
2. Alguma edição cadastrada tem a mesma "obra" do Open Library.
3. Título-base idêntico e autor em comum.
4. Nada disso: obra nova.

**ISBN não é prova sozinho.** Nas regras 1 e 2, a obra encontrada só é aceita se for compatível com o grupo (autor em comum, ou título parecido quando um lado não tem autor). Sem isso, um único ISBN cadastrado na obra errada arrastava o grupo inteiro para lá (o teste que pegou isso: 13 edições de *Meditações* indo para *Sobre a Ira*). O ISBN incompatível vira conflito e não é movido.

**Similaridade nunca junta obras.** Título parecido (≥ 0,5) com autor em comum cria a obra nova e registra a outra em `work_duplicate_candidates` com status `pending`, no máximo 3 por obra. A comparação ignora stopwords nos dois sentidos: "Sobre a Ira" e "Sobre a Brevidade da Vida" (ambos de Sêneca) dão 0,02; "Meditaciones" e "Meditações" dão 0,5; "Cartas Morales a Lucilio" e "Cartas a Lucílio" dão 0,83.

**Obra existente não tem autores alterados.** Autores vindos das APIs só são gravados em obras novas. Em obras existentes (curadas), tradutores listados como autores entrariam no cadastro.

**Autor reaproveitado só com o mesmo nome.** Igual sem acento e caixa ("Marco Aurelio" = "Marco Aurélio") ou mesmas palavras em outra ordem ("Aurélio Marco"). Nome parcial ("Sêneca" e "Lucius Annaeus Seneca") cria autor novo, porque sem uma obra em comum não dá para saber se é a mesma pessoa.

**Ids externos ficam na edição.** `google_books_id`, `openlibrary_edition_id` e `openlibrary_work_id` ficam em `editions`. A "obra" do Open Library de uma edição brasileira costuma ser um fragmento, então não vai para `works.openlibrary_id`, que fica reservado para a obra canônica, preenchida por curadoria.

**Importações serializadas.** Advisory lock global dentro da transação. Importar é ação rara de usuário; o lock evita que dois cliques simultâneos criem a mesma obra duas vezes. Testado com três importações concorrentes.

**Ano da obra e idioma original ficam vazios.** As APIs dão o ano da edição, não da obra (*Meditações* "de 2020"). Melhor vazio que errado.

## Próximos passos

- Fila de revisão de duplicatas, com a operação de juntar obras (mover edições, leituras, arestas e itens de trilho para a obra que fica).
- Na listagem externa, indicar quando um grupo vai cair numa obra já cadastrada, em vez de oferecê-lo como livro novo.
- Ao importar, oferecer a criação do título em português de obras canônicas (hoje a obra nova recebe o título da edição principal).
