-- Mantém works.search_text = título + títulos de todas as edições + autores,
-- normalizado. Edições em qualquer idioma entram, pra "Meditations" achar
-- "Meditações"; a preferência por português fica no ranking da consulta.
CREATE OR REPLACE FUNCTION refresh_work_search_text(p_work_id bigint) RETURNS void
LANGUAGE sql
AS $$
  UPDATE works w
  SET search_text = normalize_search(concat_ws(' ',
    w.title,
    (SELECT string_agg(DISTINCT e.title, ' ') FROM editions e
      WHERE e.work_id = w.id AND e.title IS NOT NULL),
    (SELECT string_agg(a.name, ' ') FROM work_authors wa JOIN authors a ON a.id = wa.author_id
      WHERE wa.work_id = w.id)
  ))
  WHERE w.id = p_work_id
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_works_search_text() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM refresh_work_search_text(NEW.id);
  RETURN NULL;
END
$$;--> statement-breakpoint

-- "UPDATE OF title": o UPDATE de search_text feito pela própria função não redispara.
CREATE TRIGGER works_search_text
AFTER INSERT OR UPDATE OF title ON works
FOR EACH ROW EXECUTE FUNCTION trg_works_search_text();--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_work_ref_search_text() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM refresh_work_search_text(OLD.work_id);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND (TG_OP = 'INSERT' OR NEW.work_id <> OLD.work_id) THEN
    PERFORM refresh_work_search_text(NEW.work_id);
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint

CREATE TRIGGER editions_search_text
AFTER INSERT OR DELETE OR UPDATE OF title, work_id ON editions
FOR EACH ROW EXECUTE FUNCTION trg_work_ref_search_text();--> statement-breakpoint

CREATE TRIGGER work_authors_search_text
AFTER INSERT OR DELETE OR UPDATE ON work_authors
FOR EACH ROW EXECUTE FUNCTION trg_work_ref_search_text();--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_authors_search_text() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM refresh_work_search_text(wa.work_id) FROM work_authors wa WHERE wa.author_id = NEW.id;
  RETURN NULL;
END
$$;--> statement-breakpoint

CREATE TRIGGER authors_search_text
AFTER UPDATE OF name ON authors
FOR EACH ROW EXECUTE FUNCTION trg_authors_search_text();--> statement-breakpoint

-- Preenche o que já existe.
SELECT refresh_work_search_text(id) FROM works;
