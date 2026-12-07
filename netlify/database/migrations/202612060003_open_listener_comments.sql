-- Enable the public comment form for the current station when it is first deployed.
UPDATE settings
SET value = jsonb_set(value, '{commentsOpen}', 'true'::jsonb),
    updated_at = to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
WHERE key = 'station' AND value->'commentsOpen' = 'false'::jsonb;
