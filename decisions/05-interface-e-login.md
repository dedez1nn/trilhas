# 05. Primeira interface e login

## Contexto

Até aqui o projeto era só banco, consultas e scripts. Esta etapa coloca uma interface web sobre isso: busca, página da obra, página de trilha, estante e conta.

## Decisões

**SvelteKit 3 com adapter-node.** A versão 3 mudou bastante em relação à 2, e a configuração foi tirada de um projeto gerado pelo CLI oficial e do guia de migração, não de memória:
- não existe `svelte.config.js`; tudo fica em `sveltekit({...})` no `vite.config.ts`;
- `$lib` virou `#lib`, via `imports` do `package.json`;
- `$app/stores` saiu; usamos `$app/state`;
- form actions continuam estáveis; remote functions ainda são experimentais e ficaram de fora;
- CSRF só é aplicado no build de produção (testado: POST de outra origem recebe 403);
- exige TypeScript 6 (o projeto usava 7).

**Código de servidor em `src/lib/server/`.** O SvelteKit impede que qualquer coisa nessa pasta seja importada por código que roda no navegador. Banco, chave do Google Books e lógica de importação ficam protegidos por construção.

**Login próprio, sem biblioteca.** A Better Auth cria sua própria tabela de usuários com ids em texto, e a nossa `users` já existe com ids numéricos e FKs de várias tabelas. O padrão seguido é o recomendado hoje pelo projeto Lucia:
- senha com scrypt (`node:crypto`, parâmetros da OWASP: N=2^17, r=8, p=1), formato com os parâmetros embutidos para poder subir o custo depois;
- sessão: token aleatório de 32 bytes no cookie, SHA-256 do token no banco; quem lê o banco não consegue se passar por ninguém;
- 30 dias de validade, renovada quando passa da metade;
- login com e-mail inexistente verifica contra um hash falso, para levar o mesmo tempo e não revelar quem tem conta;
- senha: mínimo de 8, máximo de 256, sem regras de composição (NIST 800-63B);
- `para` (para onde voltar depois do login) só aceita caminhos internos: `//site`, `https://...` e `/\site` voltam para `/`;
- sair é POST; um link ou pré-carregamento não encerra a sessão.

**Importar exige login.** Qualquer usuário logado pode adicionar um livro ao catálogo. O servidor refaz a busca externa (do cache) e importa o grupo pela chave, sem confiar em dados vindos do navegador.

**Identidade visual: trilha sinalizada.** Papel cinza-sálvia, tinta verde quase preta e um único amarelo de marcação de trilha, usado só na linha que liga as leituras e na posição atual. Literata (serifa para leitura longa) no conteúdo, Instrument Sans na interface, ambas servidas pelo próprio app. O elemento de destaque é a faixa da página da obra (leia antes, você está aqui, depois deste), que vira vertical no celular. O resto fica quieto. CSS próprio com variáveis, sem Tailwind.

## Verificado

- Rotas públicas, redirecionamento da estante para o login e volta para a página de origem.
- Login, cadastro (validação, e-mail e usuário repetidos), sair, status de leitura com nota e datas.
- Build de produção: CSRF e cookies.
- Capturas de tela em desktop e celular, logado e deslogado (Brave headless).

## Pendências

- Na busca, grupos externos que vão cair numa obra já cadastrada aparecem como livro novo ("Cartas a Lucílio" duas vezes).
- Sem limite de tentativas de login. Antes de publicar, precisa de rate limit por IP e por conta.
- Sem recuperação de senha nem confirmação de e-mail (exigem envio de e-mail).
- Sem login com Google.
- Fila de revisão de duplicatas só pelo script, sem tela.
