-- Run as the schema owner after checking the upgraded database.
SELECT count(*)::text || ':' ||
  encode(sha256(convert_to(string_agg(name || ':' || checksum, E'\n' ORDER BY name COLLATE "C"), 'UTF8')), 'hex') AS receipt
FROM mingle_release.migrations;
