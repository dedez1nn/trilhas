-- Busca textual: unaccent remove acentos, pg_trgm dá similaridade por trigramas
-- (tolera erro de digitação e casa trechos de palavras).
CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint

-- unaccent() é STABLE porque o dicionário poderia mudar. Fixando o dicionário
-- explicitamente dá pra declarar IMMUTABLE e usar em índices e colunas geradas.
CREATE OR REPLACE FUNCTION normalize_search(input text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, input))
$$;
