// Rodadas aleatorias das regras que nao dependem de rede nem de banco: opcoes do post, conteiner do Instagram,
// link do local, recusa de musica ou local e relatorio. Cada rodada monta um caso diferente e confere propriedades
// que precisam valer sempre. A semente e fixa: uma falha mostra a rodada, para repetir o mesmo caso.
// Rodar em supabase/functions/api:  deno test --allow-env --allow-read --allow-net=127.0.0.1 tests/fuzz_test.ts
// Mais rodadas: FUZZ_ROUNDS=1000 deno test ...   Outra semente: FUZZ_SEED=7 deno test ...
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:9");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test");

const O = await import("../lib/options.ts");
const IG = await import("../lib/instagram.ts");
const P = await import("../lib/publishers.ts");
const R = await import("../lib/report.ts");
const portal = await import("../lib/portal.ts");

const ROUNDS = Number(Deno.env.get("FUZZ_ROUNDS") ?? 100), SEED = Number(Deno.env.get("FUZZ_SEED") ?? 20261224);
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function tools(n: number, salt: number) {
  const r = rng(SEED + n * 7919 + salt);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  return { r, int, pick: <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)], chance: (p: number) => r() < p };
}
function each(name: string, salt: number, fn: (t: ReturnType<typeof tools>, n: number) => void) {
  Deno.test(`${name} (${ROUNDS} rodadas)`, () => {
    for (let n = 1; n <= ROUNDS; n++) {
      try { fn(tools(n, salt), n); }
      catch (e) { throw new Error(`rodada ${n}, semente ${SEED}: ${e instanceof Error ? e.message : e}`); }
    }
  });
}
function ok(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
const same = (a: unknown, b: unknown, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}\n  obtido:   ${JSON.stringify(a)}\n  esperado: ${JSON.stringify(b)}`);
const KEYS = ["story", "caption", "music", "location"] as const;

function creative(t: ReturnType<typeof tools>) {
  const kind = t.pick(["video", "image", "carousel"] as const);
  const format = kind === "video" ? t.pick(["reel", "story"]) : kind === "image" ? t.pick(["feed", "story"]) : "feed";
  return {
    kind, format, platforms: t.pick([["instagram"], ["tiktok"], ["instagram", "tiktok"], null, []]) as string[] | null,
    caption: t.pick(["Legenda", "", null]), hashtags: t.pick(["#a #b", "", null]), link_url: t.pick(["https://x.test", null]),
    location_id: t.pick(["123456789", null, ""]), location_name: t.pick(["Loja", null]),
    auto_music: t.pick([true, false, null]), opt_story: t.pick([true, false, null]), opt_caption: t.pick([true, false, null]), opt_location: t.pick([true, false, null]),
    audio_id: t.pick(["587784541076604", null, "", "  "]), audio_title: t.pick(["Faixa", null]), audio_artist: t.pick(["Artista", null]),
  };
}

each("opcoes do post: o que esta travado nunca liga, e o que foi gravado e o que volta", 1, (t) => {
  const c = creative(t), st = O.creativeOptions(c);
  // O TikTok nao recebe story: criativo que ja e story so vale para o Instagram.
  const nets = c.platforms?.length ? c.platforms : ["instagram"], ig = nets.includes("instagram"), tt = nets.includes("tiktok") && c.format !== "story", video = c.kind === "video";
  for (const k of KEYS) {
    const s = st[k];
    ok(typeof s.on === "boolean" && typeof s.allowed === "boolean", `${k}: estado completo`);
    // Travada fica desligada e diz o motivo. A unica travada ligada e "story" no criativo que ja e um story.
    if (!s.allowed) ok(s.on === (k === "story" && c.format === "story") && typeof s.reason === "string" && s.reason.length > 10, `${k}: travada precisa estar desligada e dizer o motivo`);
    else ok(s.reason === null, `${k}: liberada nao tem motivo de trava`);
    ok(!/undefined|null|NaN/.test(`${s.reason ?? ""} ${s.note ?? ""}`), `${k}: texto sem lixo (${s.reason} / ${s.note})`);
  }
  same(st.story.allowed, ig && c.format !== "story", "story: so Instagram e so quando o criativo nao e story");
  same(Boolean(st.music.pick), ig && video && c.format === "reel", "escolha de musica: so Reel do Instagram");
  if (st.music.allowed) ok((ig && video && c.format === "reel" && (c.audio_id ?? "").trim() !== "") || (tt && !video), "musica liberada so com faixa em Reel do Instagram ou em foto no TikTok");
  if (st.location.allowed) ok(ig && Boolean(c.location_id) && c.format !== "story", "local liberado so no Instagram, com local, fora do story");

  const wanted: Record<string, unknown> = {};
  for (const k of KEYS) if (t.chance(0.6)) wanted[k] = t.pick([true, false, "sim", 1, null]);
  // O que esta gravado no criativo. Opcao travada mantem o valor gravado (a tela mostra desligada e o publicador
  // nao usa); o pedido de quem aprova so vale para o que esta liberado.
  const kept = { story: c.opt_story === true, caption: c.opt_caption !== false, music: c.auto_music === true, location: c.opt_location !== false };
  const ask = t.chance(0.1) ? null : wanted, v = O.normalizeOptions(c, ask);
  for (const k of KEYS) {
    if (!st[k].allowed) same(v[k], kept[k], `${k}: pedido sobre o que esta travado e ignorado`);
    else if (ask && typeof wanted[k] === "boolean") same(v[k], wanted[k], `${k}: respeita o pedido`);
    else same(v[k], st[k].on, `${k}: sem pedido valido, fica como estava`);
  }
  const back = O.creativeOptions({ ...c, ...O.optionColumns(v) });
  for (const k of KEYS) if (back[k].allowed) same(back[k].on, v[k], `${k}: gravar e ler de novo devolve o mesmo`);
});

each("conteiner do Instagram: musica so em Reel, story sem legenda e sem local", 2, (t) => {
  const kind = t.pick(["video", "image"] as const), format = t.pick(["reel", "feed", "story"] as const);
  const audio = t.pick([null, { id: "" }, { id: "587784541076604" }, { id: "587784541076604", audioVolume: t.int(-5, 120), videoVolume: t.pick([null, 0, 1, 50, 100, 101, 33.3]) }]);
  const p = IG.containerParams({ kind, format, mediaUrl: "https://x.test/m", items: [], caption: t.pick(["", "Oi"]), aiGenerated: t.chance(0.5), locationId: t.pick([null, "123456"]), audioName: t.pick([null, "Som"]), audio });
  const reel = format !== "story" && kind === "video";
  same("audio_configuration" in p, reel && Boolean(audio?.id), "audio_configuration so em Reel com faixa");
  if (p.audio_configuration) {
    const cfg = JSON.parse(p.audio_configuration);
    same(cfg.audio_id, "587784541076604", "faixa");
    for (const key of ["audio_volume", "video_volume"]) if (key in cfg) ok(Number.isInteger(cfg[key]) && cfg[key] >= 1 && cfg[key] <= 100, `${key} entre 1 e 100`);
    ok(!("audio_name" in p), "com faixa, nao renomeia o audio original");
  }
  if (format === "story") { same(p.media_type, "STORIES", "story"); ok(!("caption" in p) && !("location_id" in p) && !("audio_name" in p), "story sem legenda, local e audio"); }
  else if (kind === "video") same(p.media_type, "REELS", "video fora do story e Reel");
  else ok(!("media_type" in p) && p.image_url === "https://x.test/m", "foto no feed");
  for (const value of Object.values(p)) ok(typeof value === "string", "todos os parametros sao texto");
});

each("link do local: nunca quebra e so devolve numero ou nome de Pagina validos", 3, (t) => {
  const id = String(t.int(10000, 999999999)) + String(t.int(0, 99999));
  const slug = t.pick(["padariacentral", "padaria.central", "Loja-Bonita", "abc"]);
  const host = t.pick(["https://www.facebook.com", "http://facebook.com", "facebook.com", "https://m.facebook.com", "https://pt-br.facebook.com", "https://fb.com", "https://www.instagram.com", "https://maps.google.com", "https://facebook.com.golpe.test"]);
  const path = t.pick([`/profile.php?id=${id}`, `/pages/Nome-Do-Local/${id}`, `/p/Nome-${id}/`, `/people/Nome/${id}/?sk=about`, `/${id}`, `/${slug}`, `/${slug}/about?ref=x`, `/Nome-Do-Local-${id}`, "/share/1AbCdEf/", "/groups/", "/", "", "/%E0%A4%A", "/events/x y"]);
  const input = t.pick([id, ` ${id} `, host + path, host + path + "#frag", `  ${host}${path}  `, "texto solto", "", "123", "https://", "://x", String(t.r()), "a".repeat(400)]);
  const out = IG.parsePlaceRef(input);
  if (out === null) return;
  ok(Object.keys(out).length === 1, `uma resposta so: ${JSON.stringify(out)}`);
  if (out.id !== undefined) ok(/^\d{5,25}$/.test(out.id), `ID so com numeros: ${out.id} (${input})`);
  else ok(/^[A-Za-z0-9._-]{3,80}$/.test(out.slug!), `nome de Pagina valido: ${out.slug} (${input})`);
  const official = /^(https?:\/\/)?([a-z-]+\.)?(facebook|fb)\.com(\/|$|\?|#)/i.test(input.trim());
  if (!/^\s*\d{5,25}\s*$/.test(input)) ok(official, `so aceita endereco do Facebook: ${input}`);
});

each("recusa de musica ou local: so vira falha definitiva quando o post levava o item recusado", 4, (t) => {
  const c = { kind: t.pick(["video", "image"] as const), format: t.pick(["reel", "feed", "story"] as const), media_url: "", media: null, title: null, caption: "", hashtags: "", link_url: null, ai_generated: false,
    location_id: t.pick(["123456", null]), audio_name: null, auto_music: t.chance(0.5), opt_caption: true, opt_location: t.pick([true, false]), audio_id: t.pick(["587784541076604", null]) };
  const message = t.pick(["The audio asset is not available.", "Invalid location_id.", "Media upload failed.", "Unsupported format", "música indisponível", "Algo deu errado"]);
  const f = { kind: t.pick(["retry", "fatal", "reconnect"] as const), minutes: 10, maxAttempts: 3, code: t.pick(["100", "recusado", "190", "2207051"]), message,
    detail: { classe: t.pick(["erro da Meta", "falha temporaria da Meta", "limite de chamadas", ""]), message }, cooldown: t.chance(0.15) };
  const out = P.refineFailure(f, t.chance(0.1) ? null : c);
  if (out.code === "musica_recusada") ok(out.kind === "fatal" && c.format === "reel" && c.auto_music && Boolean(c.audio_id) && f.kind === "retry" && !f.cooldown, "musica recusada: so Reel com faixa ligada");
  else if (out.code === "local_recusado") ok(out.kind === "fatal" && c.format !== "story" && c.opt_location && Boolean(c.location_id) && f.kind === "retry" && !f.cooldown, "local recusado: so post com local ligado");
  else same(out, f, "os outros casos ficam como estavam");
  const friendly = portal.friendlyError(out.code, out.message);
  ok(friendly !== null && friendly.message.length > 10 && !/undefined|null/.test(friendly.message), "mensagem para o cliente sempre existe");
  if (out.code === "musica_recusada") same(friendly.fix, "music", "oferece publicar sem a musica");
  if (out.code === "local_recusado") same(friendly.fix, "location", "oferece publicar sem o local");
});

each("relatorio: contas fecham e nenhuma frase sai com lixo, em qualquer combinacao de dados", 5, (t, n) => {
  const now = new Date(Date.UTC(2026, t.int(0, 11), t.int(1, 28), t.int(0, 23), t.int(0, 59))), days = t.pick([7, 30]);
  const to = t.chance(0.3) ? R.lastWeekEnd("America/Sao_Paulo", now) : now;
  const posts = Array.from({ length: t.int(0, 40) }, (_, i) => {
    const at = new Date(to.getTime() - t.r() * days * 2.4 * 86_400_000 + (t.chance(0.05) ? 3 * 86_400_000 : 0)).toISOString();
    const status = t.chance(0.85) ? "published" : "failed", kind = t.pick(["video", "image", "carousel"]);
    const reach = t.pick([null, 0, t.int(1, 50000)]), views = t.pick([null, 0, t.int(1, 90000)]);
    return {
      id: `p${i}`, platform: t.pick(["instagram", "instagram", "tiktok"]), status, published_at: status === "published" ? at : null, scheduled_for: at, permalink: t.pick([null, "https://ig.test/p"]), last_error: null,
      metrics: t.chance(0.25) ? null : { views, reach, likes: t.pick([null, t.int(0, 900)]), comments: t.pick([null, t.int(0, 90)]), saved: t.pick([null, 0, t.int(0, 90)]), shares: t.pick([null, t.int(0, 90)]), total_interactions: t.pick([null, 0, t.int(0, 5000)]) },
      creative: { id: `c${t.int(0, 30)}`, title: t.pick([null, "", "Título do post", "Post \"com aspas\""]), caption: t.pick([null, "", "Legenda #tag #Outra", "   "]), hashtags: t.pick([null, "", "#utm #rastreamento", "#utm"]),
        kind, format: kind === "video" ? t.pick(["reel", "story"]) : kind === "image" ? t.pick(["feed", "story"]) : "feed", thumb_url: t.pick([null, "https://x.test/t.jpg"]), media_url: t.pick([null, "https://x.test/m.jpg"]), story_of: t.chance(0.1) ? "x" : null },
    };
  });
  const tracks = Array.from({ length: t.int(0, 12) }, (_, i) => ({ id: String(i), title: `Faixa ${i}`, artist: t.pick([null, "Artista"]), duration_ms: t.pick([null, 90000]), cover: null, preview: null, type: "music" as const, username: null }));
  const input = {
    client: { id: "c", name: "Cliente", timezone: t.pick(["America/Sao_Paulo", "America/Manaus", "Europe/Lisbon", ""]), is_demo: t.chance(0.5) },
    agent: t.pick([null, { posts_per_week: t.pick([null, 0, 1, 3, 7, 28]), platforms: ["instagram"] }]), days, to, now, snapshot: t.chance(0.3), posts,
    queue: { pending: t.int(0, 20), pending_old: t.int(0, 5), scheduled: t.int(0, 9) },
    inbox: t.pick([null, { received: 0, auto: 0, manual: 0, open: 0 }, { received: t.int(1, 50), auto: t.int(0, 20), manual: t.int(0, 9), open: t.int(0, 9) }]),
    music: t.pick([null, { error: "O Instagram não devolveu a lista." }, { tracks, simulated: t.chance(0.5) }]),
    accounts: [],
  };
  // deno-lint-ignore no-explicit-any
  const r = R.buildReport(input as any);
  const from = new Date(to.getTime() - days * 86_400_000);
  const inWindow = (iso: string | null) => iso !== null && new Date(iso) >= from && new Date(iso) < to;
  const cur = posts.filter((p) => p.status === "published" && inWindow(p.published_at));
  same(r.totals.posts, cur.length, "posts do periodo");
  same(r.failed, posts.filter((p) => p.status === "failed" && inWindow(p.scheduled_for)).length, "falhas do periodo");
  same(r.formats.reduce((a, f) => a + f.posts, 0), cur.length, "a soma por formato fecha com o total");
  same(r.networks.reduce((a, x) => a + x.posts, 0), cur.length, "a soma por rede fecha com o total");
  same(r.networks.reduce((a, x) => a + x.reach, 0), r.totals.reach, "o alcance por rede fecha com o total");
  ok(r.totals.with_metrics <= r.totals.posts && r.cadence.published <= r.totals.posts, "subtotais nao passam do total");
  ok(r.top_posts.length <= 5 && r.top_posts.every((p) => p.format !== "story"), "ranking: ate 5, sem story");
  ok(r.top_posts.every((p, i) => i === 0 || r.top_posts[i - 1].reach >= p.reach), "ranking em ordem de alcance");
  ok(r.best_times.length <= 3 && r.best_times.every((s, i) => s.hour >= 0 && s.hour <= 23 && s.weekday >= 0 && s.weekday <= 6 && (i === 0 || r.best_times[i - 1].reach_avg >= s.reach_avg)), "horarios validos e em ordem");
  ok(r.hashtags.length <= 8 && r.music.tracks.length <= 8, "listas curtas");
  const walk = (v: unknown, path: string) => {
    if (typeof v === "number") ok(Number.isFinite(v), `numero invalido em ${path}: ${v}`);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(r, "relatorio");
  for (const key of ["posts", "reach", "interactions"] as const) ok(r.change[key] === null || Number.isInteger(r.change[key]), `variacao inteira ou vazia: ${key}`);
  ok(r.totals.engagement_rate === null || r.totals.engagement_rate >= 0, "engajamento nao negativo");
  for (const i of r.insights) {
    ok(["alerta", "acao", "ok", "info"].includes(i.kind), `tipo de frase: ${i.kind}`);
    ok(i.text.length > 15 && /[.)]$/.test(i.text), `frase completa: ${i.text}`);
    ok(!/undefined|NaN|Infinity|\bnull\b|\u2014|\[object/.test(i.text), `frase sem lixo (rodada ${n}): ${i.text}`);
    ok(!/\b0 de 0\b|-\d+ (post|criativo)/.test(i.text), `frase sem conta sem sentido: ${i.text}`);
  }
  ok(input.snapshot ? !r.insights.some((i) => /nos últimos \d+ dias/.test(i.text) && /publicado|planejados|cumprida/.test(i.text)) : true, "foto semanal fala da semana");
  JSON.stringify(r);
});

each("ultima semana completa: sempre termina em uma segunda-feira a meia-noite, no fuso do cliente", 6, (t) => {
  const tz = t.pick(["America/Sao_Paulo", "America/Manaus", "America/Noronha", "Europe/Lisbon", "Asia/Tokyo", "America/New_York"]);
  const now = new Date(Date.UTC(t.int(2026, 2027), t.int(0, 11), t.int(1, 28), t.int(0, 23), t.int(0, 59), t.int(0, 59)));
  const end = R.lastWeekEnd(tz, now);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(end);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  ok(end.getTime() <= now.getTime() && now.getTime() - end.getTime() < 7 * 86_400_000 + 3_700_000, `dentro dos ultimos 7 dias: ${tz} ${now.toISOString()} -> ${end.toISOString()}`);
  // Na semana em que o relogio muda (horario de verao), a virada pode cair uma hora para o lado.
  ok(get("weekday") === "Mon" && get("minute") === "00" && ["00", "01", "23"].includes(get("hour") ?? "") || (get("weekday") === "Sun" && get("hour") === "23"), `segunda a meia-noite local: ${tz} ${now.toISOString()} -> ${end.toISOString()} (${get("weekday")} ${get("hour")}:${get("minute")})`);
});
