-- Limiar do operador <% (word_similarity). O padrão 0.6 recusa erros comuns
-- como "epiteto" (0.55 contra "epicteto"); falsos positivos medidos no seed
-- ficaram em 0.38 ou menos. Vale para conexões abertas depois da migration.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET pg_trgm.word_similarity_threshold = 0.45', current_database());
END
$$;
