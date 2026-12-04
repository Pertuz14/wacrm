-- ============================================================
-- 078_rumbo_pieza_anuncio.sql — Rumbo (RUMBO.md, cambio 22): la pieza del anuncio en el origen del contacto
--
--   Los anuncios de Meta que llevan a la web traen ?utm_content=<pieza> (p. ej. «prope-reel»). La web la
--   guarda con el código de visita y el CRM la pide al recibir el primer mensaje (src/lib/meta/visit-data.ts).
--   lead_sources.ad_piece la guarda para contar llegadas y ventas por pieza (informe de origen).
--   Columna opcional: sin pieza queda vacía; el formato es el mismo que valida la plataforma.
-- ============================================================

alter table public.lead_sources
  add column if not exists ad_piece text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lead_sources_ad_piece_formato') then
    alter table public.lead_sources
      add constraint lead_sources_ad_piece_formato check (ad_piece is null or ad_piece ~ '^[a-z0-9-]{2,40}$');
  end if;
end $$;

comment on column public.lead_sources.ad_piece is
  'Rumbo: pieza del anuncio de Meta (utm_content del enlace a la web), pedida a la plataforma por el código de visita.';
