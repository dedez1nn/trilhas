# 06. Trilhas curadas

## Contexto

O seed de estoicismo foi escrito à mão, com metadados inventados (páginas, sem edições reais). Para criar trilhas em escala, cada trilha vira um arquivo de conteúdo e um carregador busca as edições reais nas APIs.

## Decisões

**Uma trilha por arquivo em `content/trilhas/`.** Obras, etapas e relações, cada relação com a justificativa que aparece em "Por que nesta ordem". `validateTrack` recusa obra desconhecida, obra em duas etapas, prerrequisito numa etapa igual ou posterior à do livro que depende dele, e ciclo.

**A curadoria manda nos metadados da obra; as APIs só trazem edições.** Título (o conhecido no Brasil), autores, ano, idioma original e descrição vêm do arquivo. As APIs erram demais nisso para serem fonte (título de outro livro no registro do Gombrich, idioma errado em edições brasileiras, tradutor como autor).

**Casamento conservador com as APIs.** A obra só recebe um grupo de edições com autor em comum e título parecido (≥ 0,6), e nunca um resumo. Sem candidato bom, a obra é criada só com os dados da curadoria e aparece como "SEM EDIÇÕES" no relatório. Resumos misturados num grupo de edições reais são descartados na importação.

**Obra fixada pelo slug.** Recarregar uma trilha não passa as obras de novo pelo casamento automático: se o slug da curadoria já existe com o mesmo autor, as edições entram nela. Isso permite trocar a busca (ex.: "Ulisses" para "Ulysses", título da tradução atual) sem criar uma obra nova.

**Correções conferidas à mão em `editionFixes`.** Título ou idioma de uma edição, por ISBN, com um comentário dizendo como foi conferido. Ficam no arquivo para sobreviver a recargas.

**Rascunho até alguém aprovar.** Relações entram como `proposed` com `source = 'llm'` (foram propostas por um modelo) e a trilha entra com `is_public = false`. A página da trilha abre pelo link com um aviso de rascunho e a lista de relações propostas; não aparece na página inicial, e as relações não aparecem nas páginas dos livros. `npm run trilhas -- publicar <slug>` aprova as relações (com checagem de ciclo), confere a ordem das etapas contra todos os prerrequisitos aprovados e só então publica.

**Testes em banco separado.** `npm test` recria `<banco>_test` (migrations e seed) a cada execução. O banco de desenvolvimento, com as trilhas carregadas, não é tocado.

## Primeira leva (novembro de 2026)

Existencialismo, romance moderno, como olhar para a arte, modernismo brasileiro, Rosa e Clarice, intérpretes do Brasil, música popular brasileira. 57 obras, 40 relações. Todas as obras ficaram com edições; 55 com edição em português e as 2 restantes corrigidas à mão.
