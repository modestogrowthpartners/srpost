// Instagram API com Facebook Login for Business (graph.facebook.com).
// O cliente entra pelo Facebook, concede acesso a Pagina vinculada ao Instagram profissional e
// usamos o token da Pagina para publicar e ler metricas.
// Referencia: developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login
const VERSION = Deno.env.get("IG_API_VERSION") ?? "v27.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;

// Permissoes que a configuracao de login (config_id) precisa conceder.
export const REQUIRED_PERMISSIONS = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"];
export const OPTIONAL_PERMISSIONS = ["instagram_manage_insights"];

export class IgError extends Error {
  // `info` guarda o erro como a Meta devolveu (tipo, mensagem tecnica, fbtrace_id), para o historico de tentativas.
  constructor(message: string, public status: number, public code?: number, public subcode?: number, public info: Record<string, unknown> = {}) {
    super(message);
  }
  // 190: token invalido, expirado ou revogado. 102: sessao invalida.
  get tokenInvalid() { return this.code === 190 || this.code === 102; }
}

async function parse(res: Response) {
  const text = await res.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch (_) { /* resposta nao JSON */ }
  if (!res.ok || body?.error) {
    const e = body?.error ?? {};
    const msg = e.error_user_msg || e.message || text.slice(0, 300) || `HTTP ${res.status}`;
    throw new IgError(String(msg), res.status, e.code, e.error_subcode, {
      http: res.status, type: e.type, message: e.message, user_title: e.error_user_title, user_msg: e.error_user_msg,
      is_transient: e.is_transient, fbtrace_id: e.fbtrace_id,
    });
  }
  return body;
}

async function get(path: string, params: Record<string, string>, token: string) {
  const qs = new URLSearchParams({ ...params, access_token: token });
  return parse(await fetch(`${GRAPH}${path}?${qs}`));
}

async function post(path: string, params: Record<string, string>, token: string) {
  const body = new URLSearchParams({ ...params, access_token: token });
  return parse(await fetch(`${GRAPH}${path}`, { method: "POST", body }));
}

export function authorizeUrl(appId: string, configId: string, redirectUri: string, state: string): string {
  const qs = new URLSearchParams({
    client_id: appId, redirect_uri: redirectUri, config_id: configId,
    response_type: "code", override_default_response_type: "true", state,
  });
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${qs}`;
}

// Troca o code por um token e tenta estende-lo. `durable` indica que os tokens de Pagina derivados nao expiram:
// vale para token de usuario de longa duracao e para token de usuario de sistema (que ja nasce sem validade).
export async function exchangeCode(appId: string, secret: string, redirectUri: string, code: string) {
  const qs = new URLSearchParams({ client_id: appId, client_secret: secret, redirect_uri: redirectUri, code });
  const first = await parse(await fetch(`${GRAPH}/oauth/access_token?${qs}`));
  if (!first?.access_token) throw new IgError("Resposta sem access_token.", 500);
  let token = String(first.access_token);
  let expiresIn: number | null = typeof first.expires_in === "number" ? first.expires_in : null;
  let durable = expiresIn === null;
  try {
    const r = await extendToken(appId, secret, token);
    token = r.token; expiresIn = r.expiresIn; durable = true;
  } catch (_) { /* token de usuario de sistema nao passa por esta troca */ }
  return { token, expiresIn, durable };
}

export async function extendToken(appId: string, secret: string, token: string) {
  const qs = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: appId, client_secret: secret, fb_exchange_token: token });
  const r = await parse(await fetch(`${GRAPH}/oauth/access_token?${qs}`));
  if (!r?.access_token) throw new IgError("Resposta sem access_token.", 500);
  return { token: String(r.access_token), expiresIn: typeof r.expires_in === "number" ? r.expires_in as number : null };
}

// Permissoes concedidas; null quando o tipo de token nao permite consultar.
export async function grantedPermissions(token: string): Promise<string[] | null> {
  try {
    const r = await get("/me/permissions", {}, token);
    return (r?.data ?? []).filter((p: any) => p.status === "granted").map((p: any) => String(p.permission));
  } catch (_) { return null; }
}

export async function fbUserId(token: string): Promise<string | null> {
  try { return String((await get("/me", { fields: "id" }, token)).id); } catch (_) { return null; }
}

export type IgAccount = {
  igId: string; username: string | null; name: string | null; picture: string | null; followers: number | null;
  pageId: string | null; pageName: string | null; pageToken: string | null;
};

const IG_FIELDS = "id,username,name,profile_picture_url,followers_count";

function fromIgNode(ig: any, page?: any): IgAccount {
  return {
    igId: String(ig.id), username: ig.username ?? null, name: ig.name ?? null, picture: ig.profile_picture_url ?? null,
    followers: typeof ig.followers_count === "number" ? ig.followers_count : null,
    pageId: page?.id ? String(page.id) : null, pageName: page?.name ?? null, pageToken: page?.access_token ?? null,
  };
}

// Contas profissionais do Instagram que a pessoa ou a empresa liberou no login. Tenta, nesta ordem:
//   1. me/accounts                       token de usuario: Paginas com Instagram vinculado
//   2. me/assigned_pages                 token de usuario de sistema: Paginas atribuidas
//   3. me/assigned_instagram_accounts    token de usuario de sistema: contas do Instagram atribuidas, com ou sem Pagina
//   4. <portfolio>/instagram_business_accounts   contas do portfolio empresarial do cliente
// `trace` registra o que cada consulta devolveu, para diagnostico no painel.
export async function listInstagramAccounts(token: string): Promise<{ accounts: IgAccount[]; trace: string }> {
  const found = new Map<string, IgAccount>();
  const trace: string[] = [];
  const add = (a: IgAccount) => {
    const cur = found.get(a.igId);
    if (!cur || (!cur.pageToken && a.pageToken)) found.set(a.igId, { ...cur, ...a, username: a.username ?? cur?.username ?? null });
  };
  const step = async (label: string, fn: () => Promise<number>) => {
    try { trace.push(`${label}: ${await fn()}`); }
    catch (e) { trace.push(`${label}: erro (${e instanceof Error ? e.message.slice(0, 90) : e})`); }
  };
  const pageFields = `id,name,access_token,instagram_business_account{${IG_FIELDS}}`;
  const pages = (edge: string) => async () => {
    const r = await get(edge, { fields: pageFields, limit: "100" }, token);
    let n = 0;
    for (const p of r?.data ?? []) if (p.instagram_business_account?.id) { add(fromIgNode(p.instagram_business_account, p)); n++; }
    return n;
  };
  const igEdge = (edge: string) => async () => {
    let r: any;
    try { r = await get(edge, { fields: IG_FIELDS, limit: "100" }, token); }
    catch (_) { r = await get(edge, { fields: "id,username", limit: "100" }, token); }
    let n = 0;
    for (const ig of r?.data ?? []) if (ig?.id) { add(fromIgNode(ig)); n++; }
    return n;
  };
  await step("me/accounts", pages("/me/accounts"));
  await step("me/assigned_pages", pages("/me/assigned_pages"));
  await step("me/assigned_instagram_accounts", igEdge("/me/assigned_instagram_accounts"));
  if (!found.size) {
    await step("portfolio/instagram_business_accounts", async () => {
      const me = await get("/me", { fields: "client_business_id" }, token);
      if (!me?.client_business_id) return 0;
      return igEdge(`/${me.client_business_id}/instagram_business_accounts`)();
    });
  }
  return { accounts: [...found.values()], trace: trace.join("; ") };
}

export function profile(igUserId: string, token: string) {
  return get(`/${igUserId}`, { fields: "username,name,profile_picture_url,followers_count" }, token);
}

export type MediaItem = { kind: "video" | "image"; url: string };
// Musica da biblioteca do Instagram em um Reel: faixa (GET /ig_audio) e volumes de 1 a 100 (padrao da Meta: 100).
export type AudioChoice = { id: string; audioVolume?: number | null; videoVolume?: number | null };
export type PublishInput = {
  kind: "video" | "image" | "carousel"; format: "reel" | "feed" | "story";
  mediaUrl: string; items: MediaItem[]; caption: string; aiGenerated: boolean;
  locationId?: string | null; audioName?: string | null; audio?: AudioChoice | null;
};

const volume = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 100 ? v : null);

// Parametros do conteiner de midia unica. Fica separado para ser testado sem chamar a Meta.
export function containerParams(p: PublishInput): Record<string, string> {
  const params: Record<string, string> = {};
  if (p.format === "story") {
    params.media_type = "STORIES";
    params[p.kind === "video" ? "video_url" : "image_url"] = p.mediaUrl;
  } else if (p.kind === "video") {
    params.media_type = "REELS";
    params.video_url = p.mediaUrl;
    params.share_to_feed = "true";
    if (p.caption) params.caption = p.caption;
    if (p.audio?.id) {
      // Faixa da biblioteca: so existe em Reels. Com ela, o nome do audio original nao se aplica.
      const cfg: Record<string, unknown> = { audio_id: p.audio.id };
      if (volume(p.audio.audioVolume) !== null) cfg.audio_volume = volume(p.audio.audioVolume);
      if (volume(p.audio.videoVolume) !== null) cfg.video_volume = volume(p.audio.videoVolume);
      params.audio_configuration = JSON.stringify(cfg);
    } else if (p.audioName) {
      // Sem faixa da biblioteca, a API so renomeia o audio original do Reel.
      params.audio_name = p.audioName;
    }
  } else {
    params.image_url = p.mediaUrl;
    if (p.caption) params.caption = p.caption;
  }
  if (p.locationId && p.format !== "story") params.location_id = p.locationId;
  if (p.aiGenerated) params.is_ai_generated = "true";
  return params;
}

export async function createContainer(igUserId: string, token: string, p: PublishInput): Promise<string> {
  if (p.kind === "carousel") return createCarousel(igUserId, token, p);
  const r = await post(`/${igUserId}/media`, containerParams(p), token);
  return String(r.id);
}

// Carrossel: um container por item (is_carousel_item) e depois o container pai com a lista de filhos.
async function createCarousel(igUserId: string, token: string, p: PublishInput): Promise<string> {
  const ids: string[] = [];
  for (const it of p.items) {
    const params: Record<string, string> = { is_carousel_item: "true" };
    if (it.kind === "video") { params.media_type = "VIDEO"; params.video_url = it.url; } else params.image_url = it.url;
    ids.push(String((await post(`/${igUserId}/media`, params, token)).id));
  }
  // Videos sao processados de forma assincrona: espera os itens de video ficarem prontos antes de montar o pai.
  const deadline = Date.now() + 45_000;
  for (const [i, id] of ids.entries()) {
    if (p.items[i].kind !== "video") continue;
    for (;;) {
      const st = await containerStatus(id, token);
      if (st.code === "FINISHED") break;
      if (st.code === "ERROR" || st.code === "EXPIRED") throw new IgError(`Item ${i + 1} do carrossel foi recusado: ${st.detail || st.code}`, 400);
      if (Date.now() > deadline) throw new IgError("Os vídeos do carrossel ainda estão em processamento. Nova tentativa em instantes.", 503);
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  const params: Record<string, string> = { media_type: "CAROUSEL", children: ids.join(",") };
  if (p.caption) params.caption = p.caption;
  if (p.locationId) params.location_id = p.locationId;
  const r = await post(`/${igUserId}/media`, params, token);
  return String(r.id);
}

// ---------- Musica (Audio API) ----------
// Referencia: developers.facebook.com/documentation/instagram-platform/content-publishing/audio-api
// GET /ig_audio?audio_type=music|original_sound&user_id={ig}[&search_query=...]. Sem busca, devolve o que esta em alta.
// So vem audio liberado pela Meta para uso por terceiros: a lista pode ser menor que a do aplicativo.
export type AudioTrack = {
  id: string; title: string; artist: string | null; duration_ms: number | null; cover: string | null; preview: string | null;
  type: "music" | "original_sound"; username: string | null;
};
export function toAudioTrack(a: any, type: "music" | "original_sound"): AudioTrack | null {
  const id = a?.audio_id ?? a?.id;
  if (id === undefined || id === null || String(id).trim() === "") return null;
  const s = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return {
    id: String(id), title: s(a.title, 160) ?? (type === "music" ? "Faixa sem título" : "Áudio original"),
    artist: s(a.display_artist, 120) ?? (s(a.ig_username, 60) ? `@${s(a.ig_username, 60)}` : null),
    duration_ms: typeof a.duration_in_ms === "number" && a.duration_in_ms > 0 ? Math.round(a.duration_in_ms) : null,
    cover: s(a.cover_artwork_thumbnail_uri ?? a.cover_artwork_thumbnail_url ?? a.profile_picture_url, 1000),
    preview: s(a.download_url ?? a.on_platform_audio_preview_link, 1000),
    type, username: s(a.ig_username, 60),
  };
}
export async function searchAudio(igUserId: string, token: string, query: string, type: "music" | "original_sound" = "music"): Promise<AudioTrack[]> {
  const params: Record<string, string> = { audio_type: type, user_id: igUserId };
  if (query.trim()) params.search_query = query.trim().slice(0, 80);
  const r = await get("/ig_audio", params, token);
  const list = Array.isArray(r?.audio) ? r.audio : Array.isArray(r?.data) ? r.data : [];
  return list.map((a: any) => toAudioTrack(a, type)).filter((t: AudioTrack | null): t is AudioTrack => t !== null).slice(0, 30);
}

// ---------- Local ----------
// O Instagram recebe o local como o ID de uma Pagina do Facebook que tenha endereco. O time pode informar o ID
// ou colar o link da Pagina. Devolve { id } quando o proprio texto traz o numero e { slug } quando traz so o nome
// da Pagina (ai depende de consulta a Graph, que exige um recurso do app). Sem nada aproveitavel, null.
const FB_RESERVED = new Set(["pages", "p", "people", "profile.php", "groups", "events", "watch", "share", "sharer", "story.php", "photo", "photo.php", "reel", "reels",
  "marketplace", "gaming", "login", "help", "hashtag", "search", "places", "permalink.php", "media", "business", "ads", "l.php", "plugins", "dialog", "stories", "videos", "posts"]);
export function parsePlaceRef(input: string): { id?: string; slug?: string } | null {
  const s = (input ?? "").trim();
  if (!s) return null;
  if (/^\d{5,25}$/.test(s)) return { id: s };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch (_) { return null; }
  if (!/(^|\.)(facebook|fb)\.com$/i.test(u.hostname)) return null;
  const qid = u.searchParams.get("id") ?? u.searchParams.get("page_id");
  if (qid && /^\d{5,25}$/.test(qid)) return { id: qid };
  const seg = u.pathname.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch (_) { return x; } });
  if (!seg.length) return null;
  const head = seg[0].toLowerCase();
  // facebook.com/pages/Nome/123, facebook.com/people/Nome/123, facebook.com/p/Nome-123, facebook.com/123
  for (const part of [...seg].reverse()) if (/^\d{5,25}$/.test(part)) return { id: part };
  if (head === "p" && seg[1]) { const m = /-(\d{5,25})$/.exec(seg[1]); if (m) return { id: m[1] }; }
  const tail = /-(\d{9,25})$/.exec(seg[0]);
  if (tail && !FB_RESERVED.has(head)) return { id: tail[1] };
  if (FB_RESERVED.has(head) || !/^[A-Za-z0-9._-]{3,80}$/.test(seg[0])) return null;
  return { slug: seg[0] };
}

export type Place = { id: string; name: string | null; address: string | null; verified: boolean };
const placeAddress = (loc: any) => [loc?.street, loc?.city, loc?.state].filter(Boolean).join(", ") || null;
// Confere o local na Graph quando o app pode ler Paginas publicas. Sem esse recurso, um ID numerico segue sem
// conferencia (a Meta valida na publicacao) e um link so com o nome da Pagina nao pode ser resolvido.
export async function resolvePlace(ref: { id?: string; slug?: string }, tokens: string[]): Promise<Place> {
  const target = ref.id ?? ref.slug;
  if (!target) throw new IgError("Local inválido.", 400);
  let last: IgError | null = null;
  for (const token of tokens) {
    try {
      const r = await get(`/${encodeURIComponent(target)}`, { fields: "id,name,location" }, token);
      if (r?.id) return { id: String(r.id), name: r.name ?? null, address: placeAddress(r.location), verified: true };
    } catch (e) { if (e instanceof IgError) last = e; else throw e; }
  }
  if (ref.id) return { id: ref.id, name: null, address: null, verified: false };
  throw last ?? new IgError("Não foi possível consultar esta Página.", 400);
}

// Busca Paginas com dados de local para usar como location_id. Depende do tipo de token e dos recursos do app.
export async function searchPlaces(q: string, token: string) {
  const r = await get("/pages/search", { q, fields: "id,name,location,link" }, token);
  return (r?.data ?? []).filter((p: any) => p.location).slice(0, 15).map((p: any) => ({
    id: String(p.id), name: String(p.name ?? ""),
    address: [p.location?.street, p.location?.city, p.location?.state].filter(Boolean).join(", "),
  }));
}

// Uso do limite de publicacoes da conta na janela de 24 horas, como a Meta informa (hoje 50 por 24 horas).
export async function publishingLimit(igUserId: string, token: string): Promise<{ used: number; total: number; windowSeconds: number } | null> {
  const r = await get(`/${igUserId}/content_publishing_limit`, { fields: "quota_usage,config" }, token);
  const d = r?.data?.[0];
  if (!d || typeof d.quota_usage !== "number") return null;
  return {
    used: d.quota_usage,
    total: typeof d.config?.quota_total === "number" ? d.config.quota_total : 50,
    windowSeconds: typeof d.config?.quota_duration === "number" ? d.config.quota_duration : 86_400,
  };
}

export async function containerStatus(containerId: string, token: string): Promise<{ code: string; detail: string }> {
  const r = await get(`/${containerId}`, { fields: "status_code,status" }, token);
  return { code: String(r.status_code ?? ""), detail: String(r.status ?? "") };
}

export async function publishContainer(igUserId: string, token: string, containerId: string): Promise<string> {
  const r = await post(`/${igUserId}/media_publish`, { creation_id: containerId }, token);
  return String(r.id);
}

export async function mediaInfo(mediaId: string, token: string) {
  return get(`/${mediaId}`, { fields: "permalink,media_product_type,timestamp" }, token);
}

const METRICS: Record<string, string[]> = {
  reel: ["views", "reach", "likes", "comments", "saved", "shares", "total_interactions", "ig_reels_avg_watch_time"],
  feed: ["views", "reach", "likes", "comments", "saved", "shares", "total_interactions"],
  story: ["views", "reach", "shares", "total_interactions"],
};

export async function mediaInsights(mediaId: string, token: string, format: string) {
  const wanted = METRICS[format] ?? METRICS.feed;
  let r: any;
  try {
    r = await get(`/${mediaId}/insights`, { metric: wanted.join(",") }, token);
  } catch (e) {
    if (e instanceof IgError && e.tokenInvalid) throw e;
    r = await get(`/${mediaId}/insights`, { metric: "reach,total_interactions" }, token);
  }
  const out: Record<string, number> = {};
  for (const m of r?.data ?? []) {
    const v = m?.total_value?.value ?? m?.values?.[0]?.value;
    if (typeof v === "number") out[m.name] = v;
  }
  return out;
}

// signed_request da Meta (desautorizacao e exclusao de dados): "<assinatura>.<payload>" em base64url.
export async function parseSignedRequest(signed: string, secret: string): Promise<Record<string, unknown> | null> {
  const [sig, payload] = signed.split(".");
  if (!sig || !payload) return null;
  const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("HMAC", key, b64(sig), new TextEncoder().encode(payload));
  if (!ok) return null;
  try { return JSON.parse(new TextDecoder().decode(b64(payload))); } catch (_) { return null; }
}
