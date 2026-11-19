# 07. Questionário de entrada e limite para visitantes

## Questionário (`/comecar`)

Cinco perguntas, todas puláveis: interesses (temas de primeiro nível que têm trilha), o que a pessoa busca num livro, como está a leitura dela, ritmo e livros que já leu (das duas primeiras etapas das trilhas dos interesses escolhidos).

**Recomendação é uma conta, não um modelo.** Cada parcela da pontuação gera uma frase do "por que esta trilha":

| Parcela | Peso | Frase |
|---|---|---|
| Tema escolhido | +3 | "Você escolheu filosofia." |
| Objetivo (fração dos livros obrigatórios que atende) | até +2 | "6 dos 8 livros principais são ensaios ou não ficção." |
| Nível (distância entre a dificuldade média e o alvo) | até +1,5 | "Começa por leituras introdutórias." |
| Já leu parte | +0,5 | "Você já leu O Estrangeiro." |
| Já leu 80% ou mais | −5 | "Você já leu quase tudo desta trilha." |
| Ritmo | (só informa) | "Cerca de 23 semanas no seu ritmo." |

A penalidade por trilha já lida pesa mais que o interesse: sem isso, uma trilha percorrida ganhava de outra só por ser do tema escolhido (um teste pegou).

**Sem login e sem JavaScript.** As respostas viajam na URL; cada pergunta é um formulário GET. Dá para voltar, pular e compartilhar o resultado. Nada vai para o banco até a pessoa, logada, clicar em "Começar esta trilha", que grava preferências (`user_preferences`), ritmo (`users.pages_per_week`), livros lidos (sem sobrescrever o que já está na estante) e segue a trilha. Visitante é levado ao cadastro e volta ao mesmo resultado.

**Depois do cadastro sem destino, a pessoa cai no questionário**, não na estante vazia.

**Rascunhos só em desenvolvimento.** `ONBOARDING_INCLUDE_DRAFTS=1` no `.env` faz o questionário considerar trilhas em rascunho. Em produção a variável fica vazia.

## Visitante vê só os 2 primeiros livros

Na página da trilha, quem não está logado vê os dois primeiros livros (na ordem da trilha). O resto **não sai do servidor**: a página recebe só quantos livros há em cada etapa e desenha blocos embaçados com um convite para criar conta. Embaçar com CSS os livros de verdade deixaria os títulos no HTML.

A mesma regra vale para as fileiras de capas da página inicial e do resultado do questionário: duas capas e o resto embaçado. As relações propostas de um rascunho também somem para visitantes, porque citam os títulos.

**Fica de fora da regra:** a pergunta "já leu algum destes?" mostra capas das duas primeiras etapas de várias trilhas, sem dizer de qual trilha cada livro é. A página de cada livro e a busca continuam abertas.
