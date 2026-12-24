// Testes das regras de publicacao que nao dependem de rede: opcao de musica, conteiner do Reel com faixa da
// biblioteca, leitura do link do local e tratamento da recusa de musica ou local. Nada aqui chama a Meta nem o banco.
// Rodar em supabase/functions/api:  deno test --allow-env --allow-read --allow-net=127.0.0.1 tests/publish_test.ts
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:9");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test");

const O = await import("../lib/options.ts");
const IG = await import("../lib/instagram.ts");
const P = await import("../lib/publishers.ts");
const core = await import("../lib/core.ts");
const portal = await import("../lib/portal.ts");

function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(`Falhou: ${msg}`); }
function eq(got: unknown, want: unknown, msg: string) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a !== b) throw new Error(`Falhou: ${msg}\n  obtido:   ${a}\n  esperado: ${b}`);
}
function throws(fn: () => unknown, code: string, msg: string) {
  try { fn(); } catch (e) { eq((e as { code?: string }).code, code, msg); return; }
  throw new Error(`Falhou: ${msg} (deveria recusar)`);
}

const base = {
  kind: "video", format: "reel", platforms: ["instagram"], caption: "Legenda", hashtags: "#a", link_url: null, location_id: null, location_name: null,
  auto_music: false, opt_story: false, opt_caption: true, opt_location: true, audio_id: null, audio_title: null, audio_artist: null,
};

Deno.test("opcao de musica: Reel do Instagram depende de uma faixa escolhida", () => {
  const none = O.creativeOptions(base).music;
  eq([none.allowed, none.on, none.pick], [false, false, true], "sem faixa: travada, mas da para escolher");
  assert(none.reason!.includes("Nenhuma música escolhida"), "motivo fala da escolha");
  const chosen = O.creativeOptions({ ...base, audio_id: "587784541076604", audio_title: "Manhã", audio_artist: "Fulano", auto_music: true }).music;
  eq([chosen.allowed, chosen.on, chosen.pick], [true, true, true], "com faixa e opcao ligada");
  assert(chosen.note!.includes("Manhã, de Fulano"), "mostra a faixa");
  const off = O.creativeOptions({ ...base, audio_id: "587784541076604", auto_music: false }).music;
  eq([off.allowed, off.on], [true, false], "com faixa e opcao desligada: pode religar");
  // Escolher a faixa liga; pedir desligado respeita; sem faixa, pedir ligado nao liga.
  eq(O.normalizeOptions({ ...base, audio_id: "587784541076604" }, { music: true }).music, true, "liga com faixa");
  eq(O.normalizeOptions({ ...base, audio_id: "587784541076604", auto_music: true }, { music: false }).music, false, "desliga");
  eq(O.normalizeOptions(base, { music: true }).music, false, "sem faixa nao liga");
});

Deno.test("opcao de musica: foto, carrossel, story e TikTok seguem as regras de cada rede", () => {
  const photo = O.creativeOptions({ ...base, kind: "image", format: "feed" }).music;
  eq([photo.allowed, photo.pick ?? false], [false, false], "foto no Instagram: sem musica e sem escolha");
  assert(photo.reason!.includes("só aceita música em Reels"), "motivo da foto");
  const storyVideo = O.creativeOptions({ ...base, format: "story", audio_id: "587784541076604", auto_music: true }).music;
  eq([storyVideo.allowed, storyVideo.on], [false, false], "story em video: sem musica mesmo com faixa gravada");
  const carousel = O.creativeOptions({ ...base, kind: "carousel", format: "feed" }).music;
  eq(carousel.allowed, false, "carrossel no Instagram: sem musica");
  const ttPhoto = O.creativeOptions({ ...base, kind: "image", format: "feed", platforms: ["instagram", "tiktok"], auto_music: true }).music;
  eq([ttPhoto.allowed, ttPhoto.on], [true, true], "foto com TikTok: musica automatica do provedor");
  const both = O.creativeOptions({ ...base, platforms: ["instagram", "tiktok"], audio_id: "587784541076604", auto_music: true }).music;
  assert(both.allowed && both.note!.includes("No TikTok o vídeo sai com o áudio do próprio arquivo"), "Reel nas duas redes: musica so no Instagram");
  const ttOnly = O.creativeOptions({ ...base, platforms: ["tiktok"], audio_id: "587784541076604", auto_music: true }).music;
  eq([ttOnly.allowed, ttOnly.pick ?? false], [false, false], "video so no TikTok: sem faixa da biblioteca do Instagram");
});

Deno.test("conteiner do Reel: audio_configuration so com faixa, volumes de 1 a 100", () => {
  const input = { kind: "video" as const, format: "reel" as const, mediaUrl: "https://x.test/v.mp4", items: [], caption: "Oi", aiGenerated: false, locationId: "123456", audioName: "Som original" };
  eq(IG.containerParams(input), { media_type: "REELS", video_url: "https://x.test/v.mp4", share_to_feed: "true", caption: "Oi", audio_name: "Som original", location_id: "123456" }, "sem faixa: so renomeia o audio original");
  const withTrack = IG.containerParams({ ...input, audio: { id: "587784541076604", audioVolume: 80, videoVolume: 50 } });
  eq(withTrack.audio_configuration, '{"audio_id":"587784541076604","audio_volume":80,"video_volume":50}', "faixa e volumes como a Meta documenta");
  eq(withTrack.audio_name, undefined, "com faixa da biblioteca nao manda audio_name");
  eq(IG.containerParams({ ...input, audio: { id: "587784541076604", audioVolume: 0, videoVolume: 101 } }).audio_configuration, '{"audio_id":"587784541076604"}', "volume fora da faixa fica de fora");
  eq(IG.containerParams({ ...input, format: "story", audio: { id: "587784541076604" } }), { media_type: "STORIES", video_url: "https://x.test/v.mp4" }, "story nao leva musica, legenda nem local");
  eq(IG.containerParams({ ...input, kind: "image", format: "feed", mediaUrl: "https://x.test/i.jpg", audio: { id: "587784541076604" }, aiGenerated: true }),
    { image_url: "https://x.test/i.jpg", caption: "Oi", location_id: "123456", is_ai_generated: "true" }, "foto nao leva musica");
});

Deno.test("faixas da busca: campos da Audio API viram o formato do painel", () => {
  eq(IG.toAudioTrack({ audio_id: 587784541076604, title: " Samba ", display_artist: "Fulano", duration_in_ms: 152300.4, cover_artwork_thumbnail_uri: "https://x.test/c.jpg", download_url: "https://x.test/p.mp3" }, "music"),
    { id: "587784541076604", title: "Samba", artist: "Fulano", duration_ms: 152300, cover: "https://x.test/c.jpg", preview: "https://x.test/p.mp3", type: "music", username: null }, "musica");
  eq(IG.toAudioTrack({ audio_id: "1", ig_username: "perfil", profile_picture_url: "https://x.test/f.jpg" }, "original_sound"),
    { id: "1", title: "Áudio original", artist: "@perfil", duration_ms: null, cover: "https://x.test/f.jpg", preview: null, type: "original_sound", username: "perfil" }, "audio original");
  eq(IG.toAudioTrack({ title: "sem id" }, "music"), null, "sem id nao entra");
});

Deno.test("local: ID numerico e links do Facebook", () => {
  const cases: [string, unknown][] = [
    ["123456789012345", { id: "123456789012345" }],
    [" https://www.facebook.com/profile.php?id=100064532111222 ", { id: "100064532111222" }],
    ["facebook.com/pages/Padaria-Central/118899776655", { id: "118899776655" }],
    ["https://www.facebook.com/p/Padaria-Central-100064532111222/", { id: "100064532111222" }],
    ["https://m.facebook.com/people/Padaria-Central/100064532111222/?sk=about", { id: "100064532111222" }],
    ["https://facebook.com/100064532111222", { id: "100064532111222" }],
    ["https://www.facebook.com/Padaria-Central-118899776655443", { id: "118899776655443" }],
    ["https://www.facebook.com/padariacentral", { slug: "padariacentral" }],
    ["https://www.facebook.com/padaria.central/about", { slug: "padaria.central" }],
    ["https://www.facebook.com/share/1AbCdEfGh/", null],
    ["https://www.facebook.com/groups/123456789", { id: "123456789" }],
    ["https://www.instagram.com/padariacentral", null],
    ["https://maps.google.com/?cid=123456789", null],
    ["Padaria Central", null],
    ["1234", null],
    ["", null],
  ];
  for (const [input, want] of cases) eq(IG.parsePlaceRef(input), want, `entrada: ${input}`);
});

Deno.test("musica do criativo: valida faixa, formato e volumes", () => {
  eq(core.audioColumns({ id: "587784541076604", title: "Samba", artist: "Fulano", audio_volume: 80, video_volume: "40" }, true),
    { audio_id: "587784541076604", audio_title: "Samba", audio_artist: "Fulano", audio_volume: 80, video_volume: 40 }, "faixa completa");
  const empty = { audio_id: null, audio_title: null, audio_artist: null, audio_volume: null, video_volume: null };
  eq(core.audioColumns(null, true), empty, "null limpa");
  eq(core.audioColumns({ id: "" }, false), empty, "sem id limpa, em qualquer formato");
  throws(() => core.audioColumns({ id: "abc" }, true), "bad_audio", "id que nao veio da busca");
  throws(() => core.audioColumns({ id: "587784541076604" }, false), "audio_not_reel", "faixa em criativo que nao e Reel");
  throws(() => core.audioColumns({ id: "587784541076604", audio_volume: 0 }, true), "bad_volume", "volume abaixo de 1");
  throws(() => core.audioColumns({ id: "587784541076604", video_volume: 100.5 }, true), "bad_volume", "volume quebrado");
});

Deno.test("recusa de musica ou local: falha definitiva com codigo proprio e oferta de publicar sem o item", () => {
  const reel = { kind: "video", format: "reel", media_url: "", media: null, title: null, caption: "", hashtags: "", link_url: null, ai_generated: false,
    location_id: "123456", audio_name: null, auto_music: true, opt_caption: true, opt_location: true, audio_id: "587784541076604" } as const;
  const meta = (message: string, classe = "erro da Meta") => ({ kind: "retry" as const, minutes: 10, maxAttempts: 3, code: "100/2207099", message, detail: { classe, message } });
  const music = P.refineFailure(meta("The audio asset is not available for this account."), reel);
  eq([music.kind, music.code, music.detail.codigo_original], ["fatal", "musica_recusada", "100/2207099"], "musica recusada");
  const place = P.refineFailure(meta("Invalid location_id provided."), reel);
  eq([place.kind, place.code], ["fatal", "local_recusado"], "local recusado");
  eq(P.refineFailure(meta("Invalid location_id provided."), { ...reel, opt_location: false }).kind, "retry", "local desligado: o erro nao e do local");
  eq(P.refineFailure(meta("The audio asset is not available."), { ...reel, auto_music: false }).kind, "retry", "musica desligada: o erro nao e da musica");
  eq(P.refineFailure(meta("The audio asset is not available.", "falha temporaria da Meta"), reel).kind, "retry", "falha temporaria continua tentando");
  eq(P.refineFailure({ ...meta("audio"), cooldown: true }, reel).kind, "retry", "suspeita de spam nao vira recusa de musica");
  eq(P.refineFailure(meta("Media upload failed."), reel).code, "100/2207099", "outro erro fica como estava");
  const polled = P.refineFailure({ kind: "retry", minutes: 10, maxAttempts: 3, code: "recusado", message: "Instagram recusou a mídia: audio is not eligible", detail: {} }, reel);
  eq(polled.code, "musica_recusada", "recusa que chega no processamento do conteiner");
  eq(P.refineFailure(meta("audio"), null), meta("audio"), "sem criativo, nao muda");

  eq(portal.friendlyError("musica_recusada", "x")?.fix, "music", "codigo proprio oferece publicar sem musica");
  eq(portal.friendlyError("local_recusado", "x")?.fix, "location", "codigo proprio oferece publicar sem local");
  eq(portal.friendlyError("100", "Invalid location_id", { location: true })?.fix, "location", "mensagem da rede com o local ligado");
  eq(portal.friendlyError("100", "Invalid location_id", { location: false })?.fix, undefined, "sem local ligado, nao oferece");
  eq(portal.friendlyError("190", "audio token expired", { music: true })?.fix, undefined, "erro de conexao continua sendo de conexao");
  eq(portal.friendlyError("recusado", "A rede não aceitou.")?.fix, undefined, "recusa comum nao oferece nada");
});
