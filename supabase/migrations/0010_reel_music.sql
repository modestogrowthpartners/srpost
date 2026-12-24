-- Musica nos Reels do Instagram (Audio API da Meta, so para apps com Facebook Login).
-- A faixa escolhida fica no criativo; a opcao "Com musica" (auto_music) liga ou desliga o uso dela na publicacao.
-- Migracao so aditiva.
alter table public.creatives
  add column if not exists audio_id text,
  add column if not exists audio_title text,
  add column if not exists audio_artist text,
  add column if not exists audio_volume integer,
  add column if not exists video_volume integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'creatives_audio_volume_range') then
    alter table public.creatives add constraint creatives_audio_volume_range
      check ((audio_volume is null or audio_volume between 1 and 100) and (video_volume is null or video_volume between 1 and 100));
  end if;
end $$;

comment on column public.creatives.audio_id is 'ID da faixa na biblioteca do Instagram (GET /ig_audio). So vale para Reels.';
comment on column public.creatives.audio_volume is 'Volume da musica, de 1 a 100. Nulo: padrao da Meta (100).';
comment on column public.creatives.video_volume is 'Volume do audio original do video, de 1 a 100. Nulo: padrao da Meta (100).';
