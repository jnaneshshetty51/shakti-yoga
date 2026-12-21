-- Store precomputed article reading time so /blog listings never fetch full
-- Markdown bodies from D1. Additive nullable column + backfill for existing rows.
ALTER TABLE Content ADD COLUMN readMinutes INTEGER;

UPDATE Content
SET readMinutes = MAX(
    1,
    CAST(
        ROUND(
            (
                LENGTH(TRIM(COALESCE(body, '')))
                - LENGTH(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(body, '')), char(10), ' '), char(13), ' '), ' ', ''))
                + CASE WHEN LENGTH(TRIM(COALESCE(body, ''))) > 0 THEN 1 ELSE 0 END
            ) / 200.0
        ) AS INTEGER
    )
)
WHERE type IN ('ARTICLE', 'FOUNDER_MESSAGE')
  AND readMinutes IS NULL;

CREATE INDEX IF NOT EXISTS Content_journal_listing_idx
    ON Content(type, status, access, publishedAt DESC, createdAt DESC, id DESC);
