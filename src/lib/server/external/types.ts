/** Edição vinda de fonte externa, já normalizada. Ainda não tem relação com o banco. */
export type ExternalEdition = {
  /** Título limpo: sem autor colado, sem nota de edição, caixa alta corrigida. */
  title: string;
  /** Título como veio da fonte, para auditoria. */
  rawTitle: string;
  subtitle: string | null;
  /** "Edição Bilíngue", "Ed. Bolso", "Spanish Edition"... */
  editionNote: string | null;
  authors: string[];
  publisher: string | null;
  year: number | null;
  /** ISO 639-1 (ou "grc"). */
  lang: string | null;
  /** true quando o idioma foi corrigido pelo texto, ignorando o que a fonte informou. */
  langGuessed: boolean;
  isbn13: string;
  pageCount: number | null;
  coverUrl: string | null;
  description: string | null;
  refs: {
    googleBooks?: string;
    openLibraryEdition?: string;
    openLibraryWork?: string;
  };
};

/** Edições que provavelmente são da mesma obra, agrupadas para exibição. */
export type ExternalWorkGroup = {
  /** Chave de agrupamento (título-base normalizado). */
  key: string;
  title: string;
  authors: string[];
  /** Ano da edição mais antiga encontrada (não é o ano da obra). */
  earliestEditionYear: number | null;
  /** Melhor edição no idioma preferido, se houver; senão a mais completa. */
  primary: ExternalEdition;
  editions: ExternalEdition[];
  /** Resumo, guia de estudo ou análise de outro livro. Fica no fim do ranking. */
  derivative: boolean;
  score: number;
};

export type ExternalSearchResult = {
  groups: ExternalWorkGroup[];
  /** Falhas parciais (uma fonte fora do ar, sem chave, cota estourada). */
  warnings: string[];
};

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;
