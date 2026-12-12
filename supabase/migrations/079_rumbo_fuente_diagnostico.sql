-- ============================================================
-- 079_rumbo_fuente_diagnostico.sql — Rumbo (RUMBO.md, cambio 30): el diagnóstico gratis como fuente propia
--
--   El mensaje del mini diagnóstico gratis del SIMADI («Hola, hice el mini diagnóstico del SIMADI (área …) … (vi la
--   web)») entra como fuente 'diagnostico' (antes 'web'), para contar quiénes compraron desde ahí
--   (src/lib/leads/source.ts). Esta migración solo le da su etiqueta automática «Origen: Diagnóstico gratis (web)»:
--   lead_source_label() es idéntica a la de 074 más la línea 'diagnostico' (el mismo texto de LEAD_SOURCE_LABELS).
--
--   Sin esta migración nada se rompe: la llegada se guarda igual, solo que sin etiqueta «Origen: …».
--   Al traer cambios del original que redefinan lead_source_label(), conservar las líneas 'colegio' y 'diagnostico'.
--
-- Idempotente. Revertir: volver a correr el paso 2 de 074_school_pipeline.sql.
-- ============================================================

CREATE OR REPLACE FUNCTION lead_source_label(p_source text)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_source
    WHEN 'anuncio_instagram'    THEN 'Anuncio de Instagram'
    WHEN 'anuncio_facebook'     THEN 'Anuncio de Facebook'
    WHEN 'anuncio_meta'         THEN 'Anuncio de Meta'
    WHEN 'publicacion'          THEN 'Publicación de Facebook o Instagram'
    WHEN 'web'                  THEN 'Página web'
    WHEN 'diagnostico'          THEN 'Diagnóstico gratis (web)'
    WHEN 'colegio'              THEN 'Colegio (diagnóstico)'
    WHEN 'tiktok'               THEN 'TikTok'
    WHEN 'instagram'            THEN 'Instagram'
    WHEN 'comentario_instagram' THEN 'Comentario en Instagram'
    WHEN 'facebook'             THEN 'Facebook'
    WHEN 'youtube'              THEN 'YouTube'
    WHEN 'whatsapp'             THEN 'WhatsApp directo'
    WHEN 'otro'                 THEN 'Otro'
    ELSE NULL                   -- sin_dato: no tag (as in 055)
  END
$$;
