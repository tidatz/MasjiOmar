-- Use the public Caster.fm widget for the original station if no source has been configured.
UPDATE settings
SET value = value || jsonb_build_object(
      'streamUrl', 'https://widgets.cloud.caster.fm/player/?token=c3309a90-dd6e-4e48-830a-6126fcfff27e&frameId=52gf3&theme=light&color=9b773b',
      'streamEnabled', true
    ),
    updated_at = to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
WHERE key = 'station'
  AND value->>'name' = 'MasjiOmar'
  AND value->>'streamUrl' = ''
  AND value->'streamEnabled' = 'false'::jsonb;
