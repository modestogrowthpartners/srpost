// Relatorio de tendencias por cliente, sem IA. Junta o que a plataforma ja sabe e devolve numeros e proximos passos:
//   desempenho dos proprios posts e comparacao com o periodo anterior, formatos, horarios e hashtags que renderam mais,
//   musicas em alta no Instagram (Audio API), fila de aprovacao, caixa de entrada e o que fazer na proxima semana.
// `buildReport` e puro (recebe os dados e o relogio) para ser testado sem banco. `loadReport` busca os dados.
// O que fica de fora, e por que, vai escrito no proprio relatorio (campo `limits`).
import { db, HttpError, must, one } from "./core.ts";
import { audioSearch } from "./audio.ts";
import type { AudioTrack } from "./instagram.ts";

export type Metrics = { views: number | null; reach: number | null; likes: number | null; comments: number | null; saved: number | null; shares: number | null; total_interactions: number | null };
export type ReportPost = {
  id: string; platform: string; status: string; published_at: string | null; scheduled_for: string | null; permalink: string | null;
  last_error: string | null; metrics: Metrics | null;
  creative: { id: string; title: string | null; caption: string | null; hashtags: string | null; kind: string; format: string; thumb_url: string | null; media_url: string | null; story_of: string | null };
};
export type ReportInput = {
  client: { id: string; name: string; timezone: string; is_demo: boolean };
  agent: { posts_per_week: number | null; platforms: string[] | null } | null;
  days: number; to: Date; now: Date; snapshot?: boolean;
  posts: ReportPost[];
  queue: { pending: number; pending_old: number; scheduled: number };
  inbox: { received: number; auto: number; manual: number; open: number } | null;
  music: { tracks: AudioTrack[]; simulated: boolean } | { error: string } | null;
  accounts: { platform: string; username: string | null; followers: number | null; connected: boolean; simulated: boolean }[];
};

const FORMAT_LABEL: Record<string, string> = { reel: "Reels", feed: "Fotos no feed", carousel: "Carrosséis", story: "Stories" };
const FORMAT_ONE: Record<string, string> = { reel: "Reel", feed: "Foto no feed", carousel: "Carrossel", story: "Story" };
const WEEKDAY = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const NET: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok" };
const nf = new Intl.NumberFormat("pt-BR");
const num = (v: number) => nf.format(Math.round(v));
const times = (v: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v);

export function formatKey(c: { kind: string; format: string; story_of: string | null }): string {
  if (c.story_of || c.format === "story") return "story";
  if (c.kind === "carousel") return "carousel";
  return c.format === "reel" ? "reel" : "feed";
}
const interactions = (m: Metrics | null): number | null => {
  if (!m) return null;
  if (typeof m.total_interactions === "number") return m.total_interactions;
  const parts = [m.likes, m.comments, m.saved, m.shares].filter((v): v is number => typeof v === "number");
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
};
// Publico do post: alcance quando a rede informa; senao, visualizacoes (o TikTok nao informa alcance).
const audience = (m: Metrics | null): number | null => (m ? (typeof m.reach === "number" ? m.reach : typeof m.views === "number" ? m.views : null) : null);
const avg = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const sum = (list: (number | null | undefined)[]) => list.reduce<number>((a, b) => a + (typeof b === "number" ? b : 0), 0);
const pct = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

// Dia da semana e hora no fuso do cliente.
function localSlot(iso: string, tz: string): { weekday: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  return { weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd), hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0) };
}
export function hashtagsOf(c: { caption: string | null; hashtags: string | null }): string[] {
  const found = `${c.hashtags ?? ""} ${c.caption ?? ""}`.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return [...new Set(found.map((t) => t.toLowerCase()))];
}

export function buildReport(input: ReportInput) {
  const { days, to } = input, tz = input.client.timezone || "America/Sao_Paulo";
  const from = new Date(to.getTime() - days * 86_400_000), prevFrom = new Date(from.getTime() - days * 86_400_000);
  const inRange = (iso: string | null, a: Date, b: Date) => Boolean(iso) && new Date(iso!).getTime() >= a.getTime() && new Date(iso!).getTime() < b.getTime();
  const published = input.posts.filter((p) => p.status === "published");
  const cur = published.filter((p) => inRange(p.published_at, from, to));
  const prev = published.filter((p) => inRange(p.published_at, prevFrom, from));
  const failed = input.posts.filter((p) => p.status === "failed" && inRange(p.scheduled_for, from, to));

  const totalsOf = (list: ReportPost[]) => {
    const withMetrics = list.filter((p) => p.metrics);
    const reach = sum(withMetrics.map((p) => audience(p.metrics))), inter = sum(withMetrics.map((p) => interactions(p.metrics)));
    return {
      posts: list.length, with_metrics: withMetrics.length, reach, views: sum(withMetrics.map((p) => p.metrics!.views)), interactions: inter,
      likes: sum(withMetrics.map((p) => p.metrics!.likes)), comments: sum(withMetrics.map((p) => p.metrics!.comments)),
      saved: sum(withMetrics.map((p) => p.metrics!.saved)), shares: sum(withMetrics.map((p) => p.metrics!.shares)),
      engagement_rate: reach > 0 ? Math.round((inter / reach) * 1000) / 10 : null,
    };
  };
  const totals = totalsOf(cur), previous = totalsOf(prev);
  const change = { posts: pct(totals.posts, previous.posts), reach: pct(totals.reach, previous.reach), interactions: pct(totals.interactions, previous.interactions) };

  // Por formato: so entra na comparacao quem tem metrica.
  const formats = ["reel", "carousel", "feed", "story"].map((key) => {
    const list = cur.filter((p) => formatKey(p.creative) === key);
    const reach = list.map((p) => audience(p.metrics)).filter((v): v is number => v !== null);
    const inter = list.map((p) => interactions(p.metrics)).filter((v): v is number => v !== null);
    const r = avg(reach), i = avg(inter);
    return { key, label: FORMAT_LABEL[key], posts: list.length, with_metrics: reach.length, reach_avg: r === null ? null : Math.round(r), interactions_avg: i === null ? null : Math.round(i),
      engagement_rate: r && i !== null ? Math.round((i / r) * 1000) / 10 : null };
  }).filter((f) => f.posts > 0);

  const networks = ["instagram", "tiktok"].map((platform) => {
    const t = totalsOf(cur.filter((p) => p.platform === platform));
    return { platform, label: NET[platform], posts: t.posts, reach: t.reach, views: t.views, interactions: t.interactions };
  }).filter((n) => n.posts > 0);

  // Horarios: posts do feed (story fica de fora), agrupados por dia da semana e hora no fuso do cliente.
  const slots = new Map<string, { weekday: number; hour: number; reach: number[]; posts: number }>();
  for (const p of cur) {
    if (formatKey(p.creative) === "story" || !p.published_at) continue;
    const s = localSlot(p.published_at, tz), k = `${s.weekday}-${s.hour}`;
    const slot = slots.get(k) ?? { ...s, reach: [], posts: 0 };
    slot.posts++; const a = audience(p.metrics); if (a !== null) slot.reach.push(a);
    slots.set(k, slot);
  }
  const best_times = [...slots.values()].filter((s) => s.reach.length).map((s) => ({ weekday: s.weekday, weekday_label: WEEKDAY[s.weekday], hour: s.hour, posts: s.posts, reach_avg: Math.round(avg(s.reach)!) }))
    .sort((a, b) => b.reach_avg - a.reach_avg).slice(0, 3);

  const tags = new Map<string, { posts: number; reach: number[] }>();
  for (const p of cur) {
    if (formatKey(p.creative) === "story") continue;
    for (const t of hashtagsOf(p.creative)) {
      const e = tags.get(t) ?? { posts: 0, reach: [] };
      e.posts++; const a = audience(p.metrics); if (a !== null) e.reach.push(a);
      tags.set(t, e);
    }
  }
  const hashtags = [...tags.entries()].map(([tag, e]) => ({ tag, posts: e.posts, reach_avg: e.reach.length ? Math.round(avg(e.reach)!) : null }))
    .sort((a, b) => (b.reach_avg ?? -1) - (a.reach_avg ?? -1) || b.posts - a.posts).slice(0, 8);

  const title = (p: ReportPost) => (p.creative.title || (p.creative.caption ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "Sem título");
  // Ranking so com posts do feed: o story some em 24 horas e, em geral, e a copia de um post que ja esta na lista.
  const top_posts = cur.filter((p) => formatKey(p.creative) !== "story" && p.metrics && audience(p.metrics) !== null)
    .sort((a, b) => audience(b.metrics)! - audience(a.metrics)! || (interactions(b.metrics) ?? 0) - (interactions(a.metrics) ?? 0)).slice(0, 5)
    .map((p) => {
      const r = audience(p.metrics)!, i = interactions(p.metrics);
      return { title: title(p), format: formatKey(p.creative), format_label: FORMAT_ONE[formatKey(p.creative)], platform: p.platform, published_at: p.published_at, permalink: p.permalink,
        thumb: p.creative.thumb_url || (p.creative.kind === "video" ? null : p.creative.media_url), reach: r, views: p.metrics!.views, interactions: i,
        engagement_rate: r > 0 && i !== null ? Math.round((i / r) * 1000) / 10 : null };
    });

  const planned = input.agent?.posts_per_week ? Math.round((input.agent.posts_per_week * days) / 7) : null;
  const mainPosts = cur.filter((p) => formatKey(p.creative) !== "story");
  // Um criativo que saiu no Instagram e no TikTok conta como um post planejado.
  const distinct = new Set(mainPosts.map((p) => p.creative.id)).size;

  const music = !input.music ? { available: false, simulated: false, reason: "Conecte o Instagram para ver as músicas em alta.", tracks: [] as AudioTrack[] }
    : "error" in input.music ? { available: false, simulated: false, reason: input.music.error, tracks: [] as AudioTrack[] }
    : { available: input.music.tracks.length > 0, simulated: input.music.simulated, reason: input.music.tracks.length ? null : "O Instagram não devolveu músicas em alta agora.", tracks: input.music.tracks.slice(0, 8) };

  // ---------- o que fazer: regras fixas, sempre com o numero que sustenta a frase ----------
  const insights: { kind: string; text: string }[] = [];
  const say = (kind: string, text: string) => insights.push({ kind, text });
  // O relatorio ao vivo fala dos ultimos dias. A foto semanal fica guardada e e lida depois: fala "na semana".
  const periodo = input.snapshot ? "na semana" : days === 7 ? "nos últimos 7 dias" : `nos últimos ${days} dias`;
  if (!totals.posts) {
    say("alerta", `Nenhum post publicado ${periodo}.${planned ? ` A frequência combinada é de ${input.agent!.posts_per_week} por semana.` : ""}`);
  } else if (planned && distinct < planned) {
    say("alerta", `Saíram ${distinct} de ${planned} posts planejados ${periodo}.`);
  } else if (planned) {
    say("ok", `A frequência combinada foi cumprida: ${distinct} posts ${periodo} (meta de ${planned}).`);
  }
  if (input.queue.pending_old > 0) say("alerta", `${input.queue.pending_old} ${input.queue.pending_old === 1 ? "criativo espera" : "criativos esperam"} aprovação há mais de 3 dias. Sem aprovação, nada é publicado.`);
  else if (input.queue.pending > 0) say("info", `${input.queue.pending} ${input.queue.pending === 1 ? "criativo está" : "criativos estão"} na fila de aprovação.`);
  if (failed.length) say("alerta", `${failed.length} ${failed.length === 1 ? "post falhou" : "posts falharam"} no período. O motivo está em Posts, em Andamento.`);
  if (change.reach !== null && totals.with_metrics && previous.with_metrics) {
    if (change.reach >= 10) say("ok", `O alcance subiu ${change.reach}% em relação aos ${days} dias anteriores (${num(totals.reach)} contra ${num(previous.reach)}).`);
    else if (change.reach <= -10) say("alerta", `O alcance caiu ${Math.abs(change.reach)}% em relação aos ${days} dias anteriores (${num(totals.reach)} contra ${num(previous.reach)}).`);
    else say("info", `O alcance ficou estável em relação aos ${days} dias anteriores (${num(totals.reach)} contra ${num(previous.reach)}).`);
  }
  const ranked = formats.filter((f) => f.key !== "story" && f.reach_avg !== null).sort((a, b) => b.reach_avg! - a.reach_avg!);
  if (ranked.length >= 2 && ranked[1].reach_avg! > 0 && ranked[0].reach_avg! / ranked[1].reach_avg! >= 1.2) {
    say("acao", `${ranked[0].label} alcançaram em média ${num(ranked[0].reach_avg!)} contas por post, ${times(ranked[0].reach_avg! / ranked[1].reach_avg!)} vezes o resultado de ${ranked[1].label.toLowerCase()} (${num(ranked[1].reach_avg!)}). Vale priorizar ${ranked[0].label.toLowerCase()} na próxima semana.`);
  } else if (ranked.length === 1 && totals.posts >= 3) {
    say("acao", `Todos os posts do período foram ${ranked[0].label.toLowerCase()}. Teste outro formato para ter comparação.`);
  }
  if (best_times.length >= 2 && mainPosts.length >= 3) {
    say("acao", `O melhor horário do período foi ${best_times[0].weekday_label} às ${best_times[0].hour}h (alcance médio de ${num(best_times[0].reach_avg)}).`);
  }
  if (top_posts.length) say("info", `O post com mais alcance foi "${top_posts[0].title}" (${top_posts[0].format_label}, ${num(top_posts[0].reach)} contas).`);
  const strongTags = hashtags.filter((h) => h.reach_avg !== null && h.posts >= 2).slice(0, 3);
  if (strongTags.length) say("acao", `Hashtags com mais alcance médio no período: ${strongTags.map((h) => h.tag).join(", ")}.`);
  if (music.available) {
    const names = music.tracks.slice(0, 3).map((t) => (t.artist ? `${t.title}, de ${t.artist}` : t.title)).join("; ");
    say("acao", `Músicas em alta no Instagram agora: ${names}. Dá para usar em um Reel pela opção Música, na aprovação.${music.simulated ? " (Faixas de exemplo da conta simulada.)" : ""}`);
  }
  if (input.inbox && input.inbox.received) {
    say(input.inbox.open ? "alerta" : "info", `Chegaram ${input.inbox.received} comentários e mensagens: ${input.inbox.auto} respondidos pelas regras, ${input.inbox.manual} por uma pessoa e ${input.inbox.open} ${input.inbox.open === 1 ? "espera" : "esperam"} resposta.`);
  }
  const noMetrics = totals.posts - totals.with_metrics;
  if (noMetrics > 0) say("info", `${noMetrics} ${noMetrics === 1 ? "post ainda está" : "posts ainda estão"} sem métricas. Elas chegam cerca de 1 hora depois da publicação.`);

  const limits = [
    "Tendências do TikTok (Creative Center) não entram: o TikTok não oferece API pública para elas.",
    "Hashtags em alta e perfis de referência do Instagram dependem de um recurso da Meta que o app ainda não tem (Instagram Public Content Access).",
    "As músicas em alta são as que a Meta libera para aplicativos. A lista pode ser menor que a do Instagram.",
    "Quando a rede não informa alcance (TikTok), o relatório usa as visualizações no lugar.",
  ];

  return {
    client: { name: input.client.name, timezone: tz, is_demo: input.client.is_demo },
    period: { days, from: from.toISOString(), to: to.toISOString(), previous_from: prevFrom.toISOString() },
    generated_at: input.now.toISOString(),
    accounts: input.accounts,
    totals, previous, change,
    cadence: { planned, published: distinct },
    formats, networks, best_times, hashtags, top_posts,
    failed: failed.length,
    queue: input.queue, inbox: input.inbox, music,
    insights, limits,
  };
}
export type Report = ReturnType<typeof buildReport>;

// ---------- dados ----------
const list = <T>(v: T | T[] | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);

export async function loadReport(clientId: string, days: number, to = new Date(), opts: { music?: boolean; snapshot?: boolean } = {}): Promise<Report> {
  const { data: client } = await db.from("clients").select("id, name, timezone, is_demo").eq("id", clientId).maybeSingle();
  if (!client) throw new HttpError(404, "not_found", "Cliente não encontrado.");
  const since = new Date(to.getTime() - 2 * days * 86_400_000).toISOString(), until = to.toISOString();
  const old = new Date(to.getTime() - 3 * 86_400_000).toISOString();
  const POST_FIELDS = `id, platform, status, published_at, scheduled_for, permalink, last_error,
      post_metrics ( views, reach, likes, comments, saved, shares, total_interactions ),
      creatives!posts_creative_id_fkey ( id, title, caption, hashtags, kind, format, thumb_url, media_url, story_of )`;
  const [agent, posts, failedPosts, pending, pendingOld, scheduled, accounts, inbox] = await Promise.all([
    db.from("agents").select("posts_per_week, platforms").eq("client_id", clientId).maybeSingle(),
    db.from("posts").select(POST_FIELDS).eq("client_id", clientId).eq("is_example", false).eq("status", "published").gte("published_at", since).lt("published_at", until).limit(1000),
    db.from("posts").select(POST_FIELDS).eq("client_id", clientId).eq("is_example", false).eq("status", "failed").gte("scheduled_for", since).lt("scheduled_for", until).limit(200),
    db.from("creatives").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("status", "pending").is("story_of", null),
    db.from("creatives").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("status", "pending").is("story_of", null).lt("created_at", old),
    db.from("posts").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("status", "scheduled").eq("is_example", false),
    db.from("social_accounts").select("platform, username, followers_count, status, simulated").eq("client_id", clientId),
    db.from("inbox_items").select("status, replied_by").eq("client_id", clientId).gte("created_at", new Date(to.getTime() - days * 86_400_000).toISOString()).lt("created_at", until).limit(5000),
  ]);
  const rows = [...(must(posts) ?? []), ...(must(failedPosts) ?? [])].map((p: any) => ({ ...p, metrics: one<any>(p.post_metrics), creative: one<any>(p.creatives) })).filter((p: any) => p.creative);
  const accs = (accounts.data ?? []).map((a: any) => ({ platform: a.platform, username: a.username, followers: a.followers_count ?? null, connected: a.status === "connected", simulated: a.simulated === true }));
  const items = inbox.error ? null : (inbox.data ?? []);
  let music: ReportInput["music"] = null;
  if (opts.music !== false && accs.some((a) => a.platform === "instagram" && a.connected)) {
    try { const r = await audioSearch(clientId, "", "music"); music = { tracks: r.tracks, simulated: r.simulated }; }
    catch (e) { music = { error: e instanceof HttpError ? e.message : "Não foi possível consultar as músicas em alta agora." }; }
  }
  return buildReport({
    client, agent: agent.data ?? null, days, to, now: new Date(), snapshot: opts.snapshot === true, posts: rows as ReportPost[],
    queue: { pending: pending.count ?? 0, pending_old: pendingOld.count ?? 0, scheduled: scheduled.count ?? 0 },
    inbox: items ? {
      received: items.length, auto: items.filter((i: any) => i.status === "auto_replied").length,
      manual: items.filter((i: any) => i.status === "replied").length, open: items.filter((i: any) => i.status === "pending").length,
    } : null,
    music, accounts: accs,
  });
}

// ---------- fotos semanais ----------
// Ultima semana completa (segunda a domingo) no fuso do cliente: devolve o instante em que ela terminou.
export function lastWeekEnd(tz: string, now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  // Tempo decorrido desde a segunda-feira 00:00 local.
  const elapsed = ((wd < 0 ? 0 : wd) * 24 + Number(get("hour"))) * 3_600_000 + Number(get("minute")) * 60_000 + Number(get("second")) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - elapsed);
}

// Guarda o relatorio da ultima semana completa de cada cliente ativo, uma vez. Chamado pelo worker; faz poucos por
// ciclo para nao atrasar a publicacao.
export async function snapshotReports(limit = 2): Promise<number> {
  const { data: clients } = await db.from("clients").select("id, timezone").eq("status", "active").limit(500);
  let done = 0;
  for (const c of clients ?? []) {
    if (done >= limit) break;
    const end = lastWeekEnd(c.timezone || "America/Sao_Paulo", new Date());
    const week = new Date(end.getTime() - 7 * 86_400_000).toISOString();
    const { data: has } = await db.from("reports").select("id").eq("client_id", c.id).eq("period_start", week).eq("period_days", 7).maybeSingle();
    if (has) continue;
    try {
      // A foto guarda os numeros da semana. A lista de musicas em alta e do momento e fica so no relatorio ao vivo.
      const report = await loadReport(c.id, 7, end, { music: false, snapshot: true });
      await db.from("reports").upsert({ client_id: c.id, period_start: week, period_days: 7, data: report }, { onConflict: "client_id,period_start,period_days", ignoreDuplicates: true });
      done++;
    } catch (e) {
      console.error(JSON.stringify({ event: "report_snapshot_failed", client_id: c.id, error: e instanceof Error ? e.message : String(e) }));
    }
  }
  return done;
}

export async function reportHistory(clientId: string) {
  const { data } = await db.from("reports").select("period_start, period_days, created_at, data").eq("client_id", clientId).order("period_start", { ascending: false }).limit(26);
  return (data ?? []).map((r: any) => ({
    week: r.period_start, days: r.period_days, created_at: r.created_at,
    posts: r.data?.totals?.posts ?? 0, reach: r.data?.totals?.reach ?? 0, interactions: r.data?.totals?.interactions ?? 0,
  }));
}

// Relatorio ao vivo (ultimos 7 ou 30 dias) ou a foto de uma semana guardada (`week` = inicio da semana em ISO).
export async function reportFor(clientId: string, params: URLSearchParams) {
  const week = params.get("week");
  if (week) {
    const at = new Date(week);
    if (isNaN(at.getTime())) throw new HttpError(400, "bad_week", "Semana inválida.");
    const { data } = await db.from("reports").select("data, created_at").eq("client_id", clientId).eq("period_start", at.toISOString()).eq("period_days", 7).maybeSingle();
    if (!data) throw new HttpError(404, "not_found", "Não há relatório guardado para essa semana.");
    return { report: data.data, stored: true, history: await reportHistory(clientId) };
  }
  const days = params.get("days") === "30" ? 30 : 7;
  return { report: await loadReport(clientId, days), stored: false, history: await reportHistory(clientId) };
}
