// Testes do relatorio de tendencias (lib/report.ts). Tudo com dados em memoria: nada aqui chama banco ou rede.
// Rodar em supabase/functions/api:  deno test --allow-env --allow-read --allow-net=127.0.0.1 tests/report_test.ts
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:9");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test");

const R = await import("../lib/report.ts");
type ReportPost = import("../lib/report.ts").ReportPost;
type ReportInput = import("../lib/report.ts").ReportInput;

function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(`Falhou: ${msg}`); }
function eq(got: unknown, want: unknown, msg: string) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a !== b) throw new Error(`Falhou: ${msg}\n  obtido:   ${a}\n  esperado: ${b}`);
}

// Quinta-feira, 24/12/2026, 14:00 em Sao Paulo (17:00 UTC).
const NOW = new Date("2026-12-24T17:00:00Z");
let seq = 0;
function post(daysAgo: number, hourLocal: number, o: Partial<{ kind: string; format: string; platform: string; reach: number | null; views: number | null; inter: number | null; tags: string; title: string; status: string; story_of: string | null; creative: string }> = {}): ReportPost {
  const at = new Date(Date.UTC(2026, 11, 24 - daysAgo, hourLocal + 3, 0, 0)).toISOString();
  const n = ++seq, noMetrics = o.reach === null && o.views === null;
  return {
    id: `p${n}`, platform: o.platform ?? "instagram", status: o.status ?? "published", published_at: (o.status ?? "published") === "published" ? at : null, scheduled_for: at, permalink: `https://ig.test/p${n}`, last_error: null,
    metrics: noMetrics ? null : { views: o.views ?? (o.reach ?? 100) * 2, reach: o.reach === undefined ? 100 : o.reach, likes: null, comments: null, saved: null, shares: null, total_interactions: o.inter === undefined ? 10 : o.inter },
    creative: { id: o.creative ?? `c${n}`, title: o.title ?? `Post ${n}`, caption: "Legenda", hashtags: o.tags ?? "", kind: o.kind ?? "image", format: o.format ?? "feed", thumb_url: null, media_url: "https://x.test/m.jpg", story_of: o.story_of ?? null },
  };
}
const input = (posts: ReportPost[], extra: Partial<ReportInput> = {}): ReportInput => ({
  client: { id: "c", name: "Cliente", timezone: "America/Sao_Paulo", is_demo: false }, agent: { posts_per_week: 3, platforms: ["instagram"] },
  days: 7, to: NOW, now: NOW, posts, queue: { pending: 0, pending_old: 0, scheduled: 0 }, inbox: null, music: null,
  accounts: [{ platform: "instagram", username: "cliente", followers: 1200, connected: true, simulated: false }], ...extra,
});
const texts = (r: { insights: { kind: string; text: string }[] }) => r.insights.map((i) => i.text).join("\n");

Deno.test("relatorio: totais, comparacao com o periodo anterior e taxa de engajamento", () => {
  const r = R.buildReport(input([
    post(1, 18, { kind: "video", format: "reel", reach: 900, inter: 90, title: "Reel A" }),
    post(2, 12, { reach: 300, inter: 15, title: "Foto B" }),
    post(3, 18, { kind: "video", format: "reel", reach: 600, inter: 30 }),
    post(9, 12, { reach: 500, inter: 20 }), post(10, 12, { reach: 500, inter: 20 }),      // periodo anterior
    post(20, 12, { reach: 9999 }),                                                          // fora das duas janelas
  ]));
  eq([r.totals.posts, r.totals.reach, r.totals.interactions, r.totals.engagement_rate], [3, 1800, 135, 7.5], "totais do periodo");
  eq([r.previous.posts, r.previous.reach], [2, 1000], "periodo anterior");
  eq(r.change, { posts: 50, reach: 80, interactions: 238 }, "variacao");
  eq(r.cadence, { planned: 3, published: 3 }, "frequencia");
  assert(texts(r).includes("A frequência combinada foi cumprida: 3 posts nos últimos 7 dias (meta de 3)."), "frequencia cumprida");
  assert(texts(r).includes("O alcance subiu 80% em relação aos 7 dias anteriores (1.800 contra 1.000)."), "alcance subiu, com os dois numeros");
  eq(r.period, { days: 7, from: "2026-12-17T17:00:00.000Z", to: "2026-12-24T17:00:00.000Z", previous_from: "2026-12-10T17:00:00.000Z" }, "janelas");
});

Deno.test("relatorio: formato que rende mais, melhor horario e post campeao", () => {
  const r = R.buildReport(input([
    post(1, 18, { kind: "video", format: "reel", reach: 900, title: "Reel campeão" }),
    post(3, 18, { kind: "video", format: "reel", reach: 700 }),
    post(2, 12, { reach: 200 }), post(4, 12, { reach: 200 }),
    post(5, 9, { kind: "carousel", reach: 400 }),
    post(1, 19, { format: "story", reach: 5000 }),            // story nao entra em formato campeao nem em horario
  ]));
  eq(r.formats.map((f) => [f.key, f.posts, f.reach_avg]), [["reel", 2, 800], ["carousel", 1, 400], ["feed", 2, 200], ["story", 1, 5000]], "media por formato");
  assert(texts(r).includes("Reels alcançaram em média 800 contas por post, 2 vezes o resultado de carrosséis (400). Vale priorizar reels na próxima semana."), "recomenda o formato com o numero");
  eq(r.best_times[0], { weekday: 3, weekday_label: "quarta", hour: 18, posts: 1, reach_avg: 900 }, "melhor horario no fuso do cliente");
  assert(texts(r).includes("O melhor horário do período foi quarta às 18h (alcance médio de 900)."), "frase do horario");
  eq([r.top_posts[0].title, r.top_posts[0].format_label, r.top_posts[0].reach], ["Reel campeão", "Reel", 900], "o ranking e so do feed: o story com mais alcance nao entra");
});

Deno.test("relatorio: o mesmo criativo em duas redes conta como um post planejado; TikTok usa visualizacoes", () => {
  const r = R.buildReport(input([
    post(1, 18, { creative: "x", kind: "video", format: "reel", reach: 400 }),
    post(1, 18, { creative: "x", kind: "video", format: "reel", platform: "tiktok", reach: null, views: 1000 }),
  ]));
  eq(r.cadence, { planned: 3, published: 1 }, "um criativo, duas redes");
  eq(r.networks.map((n) => [n.platform, n.posts, n.reach]), [["instagram", 1, 400], ["tiktok", 1, 1000]], "por rede");
  assert(texts(r).includes("Saíram 1 de 3 posts planejados nos últimos 7 dias."), "frequencia nao cumprida");
});

Deno.test("relatorio: hashtags, fila parada, falhas, caixa de entrada e musicas em alta", () => {
  const tracks = [1, 2, 3, 4].map((n) => ({ id: String(n), title: `Faixa ${n}`, artist: n === 2 ? null : `Artista ${n}`, duration_ms: 1000, cover: null, preview: null, type: "music" as const, username: null }));
  const r = R.buildReport(input([
    post(1, 12, { reach: 800, tags: "#utm #Rastreamento" }), post(2, 12, { reach: 600, tags: "#utm #marketing" }), post(3, 12, { reach: 100, tags: "#marketing" }),
    post(2, 15, { status: "failed" }),
  ], { queue: { pending: 4, pending_old: 2, scheduled: 1 }, inbox: { received: 10, auto: 6, manual: 3, open: 1 }, music: { tracks, simulated: false } }));
  eq(r.hashtags.slice(0, 3), [{ tag: "#rastreamento", posts: 1, reach_avg: 800 }, { tag: "#utm", posts: 2, reach_avg: 700 }, { tag: "#marketing", posts: 2, reach_avg: 350 }], "hashtags por alcance medio");
  const t = texts(r);
  assert(t.includes("Hashtags com mais alcance médio no período: #utm, #marketing."), "so recomenda hashtag usada em 2 posts ou mais");
  assert(t.includes("2 criativos esperam aprovação há mais de 3 dias. Sem aprovação, nada é publicado."), "fila parada");
  assert(t.includes("1 post falhou no período."), "falha");
  assert(t.includes("Chegaram 10 comentários e mensagens: 6 respondidos pelas regras, 3 por uma pessoa e 1 espera resposta."), "caixa de entrada");
  assert(t.includes("Músicas em alta no Instagram agora: Faixa 1, de Artista 1; Faixa 2; Faixa 3, de Artista 3."), "musicas em alta");
  eq([r.music.available, r.music.tracks.length, r.failed], [true, 4, 1], "musica e falhas no corpo do relatorio");
});

Deno.test("relatorio: periodo sem posts, sem metricas e sem musica nao inventa nada", () => {
  const empty = R.buildReport(input([], { queue: { pending: 2, pending_old: 0, scheduled: 0 }, music: { error: "O Instagram não devolveu a lista de músicas: erro" } }));
  eq([empty.totals.posts, empty.totals.engagement_rate, empty.change.reach, empty.formats.length, empty.top_posts.length], [0, null, null, 0, 0], "tudo vazio");
  eq(texts(empty), "Nenhum post publicado nos últimos 7 dias. A frequência combinada é de 3 por semana.\n2 criativos estão na fila de aprovação.", "so o que da para afirmar");
  eq([empty.music.available, empty.music.reason], [false, "O Instagram não devolveu a lista de músicas: erro"], "erro da musica aparece como motivo");
  const fresh = R.buildReport(input([post(0, 10, { reach: null, views: null })], { agent: null }));
  eq([fresh.totals.posts, fresh.totals.with_metrics, fresh.cadence.planned], [1, 0, null], "post recem-publicado, sem metricas");
  assert(texts(fresh).includes("1 post ainda está sem métricas. Elas chegam cerca de 1 hora depois da publicação."), "avisa das metricas");
  assert(!texts(fresh).includes("alcance subiu") && !texts(fresh).includes("O post com mais alcance"), "sem metricas, sem ranking");
  assert(fresh.limits.some((l) => l.includes("Creative Center")), "limites sempre escritos");
});

Deno.test("relatorio: a foto de uma semana fechada fala da semana, nao dos ultimos dias", () => {
  const weekEnd = new Date("2026-12-21T03:00:00Z");
  const stored = R.buildReport(input([post(5, 12, { reach: 300 })], { to: weekEnd, now: new Date("2026-12-21T03:07:00Z"), snapshot: true }));
  eq(texts(stored).split("\n")[0], "Saíram 1 de 3 posts planejados na semana.", "a foto e lida depois: fala da semana");
  const live = R.buildReport(input([post(5, 12, { reach: 300 })], { to: weekEnd, now: new Date("2026-12-21T03:07:00Z") }));
  eq(texts(live).split("\n")[0], "Saíram 1 de 3 posts planejados nos últimos 7 dias.", "sem a marca de foto, continua falando dos ultimos dias");
});

Deno.test("relatorio: janela de 30 dias e utilitarios", () => {
  const r = R.buildReport(input([post(20, 12, { reach: 100 }), post(40, 12, { reach: 50 })], { days: 30 }));
  eq([r.totals.posts, r.previous.posts, r.cadence.planned], [1, 1, 13], "30 dias: 3 por semana vira 13 no periodo");
  eq(R.hashtagsOf({ caption: "Olá #Promoção e #utm_2026!", hashtags: "#UTM_2026 #ação" }), ["#utm_2026", "#ação", "#promoção"], "hashtags com acento, sem repetir");
  eq(R.formatKey({ kind: "image", format: "feed", story_of: "x" }), "story", "story gerado na aprovacao");
  // Quinta 24/12 14:00 em Sao Paulo: a ultima semana completa terminou na segunda 21/12 00:00 local (03:00 UTC).
  eq(R.lastWeekEnd("America/Sao_Paulo", NOW).toISOString(), "2026-12-21T03:00:00.000Z", "fim da ultima semana completa");
  eq(R.lastWeekEnd("America/Sao_Paulo", new Date("2026-12-21T03:00:00Z")).toISOString(), "2026-12-21T03:00:00.000Z", "na virada da segunda");
  eq(R.lastWeekEnd("America/Sao_Paulo", new Date("2026-12-21T02:59:00Z")).toISOString(), "2026-12-14T03:00:00.000Z", "um minuto antes ainda e a semana anterior");
});
