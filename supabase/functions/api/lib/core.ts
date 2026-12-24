// Base compartilhada: cliente do banco, respostas HTTP, hash e autenticacao.
import { createClient } from "npm:@supabase/supabase-js@2";
import { composeCaption, normalizeOptions, optionColumns } from "./options.ts";
import { parsePlaceRef } from "./instagram.ts";

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

export const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const FUNCTIONS_BASE = `${SUPABASE_URL}/functions/v1/api`;
export const BUCKET = "creatives";

export const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,x-portal-token,x-admin-key,x-api-key",
  "access-control-max-age": "86400",
};

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function redirect(url: string): Response {
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch (_) { /* cai no erro abaixo */ }
  throw new HttpError(400, "invalid_json", "Corpo da requisição inválido.");
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new HttpError(500, "db_error", res.error.message);
  return res.data as T;
}

export async function getSetting(key: string): Promise<string | null> {
  const { data } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}

export async function portalUrl(): Promise<string> {
  return (await getSetting("portal_url")) ?? "https://modestogrowthpartners.github.io/srpost/portal/";
}

export const igConfigured = () => Boolean(Deno.env.get("IG_APP_ID") && Deno.env.get("IG_APP_SECRET"));

export const PLATFORMS = ["instagram", "tiktok"] as const;
export type Platform = typeof PLATFORMS[number];

// Volta para o portal com o resultado de uma conexao (ex.: ?ig=ok, ?tt=erro&motivo=...).
export async function backToPortal(params: Record<string, string>): Promise<Response> {
  const url = new URL(await portalUrl());
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return redirect(url.toString());
}

export const str = (v: unknown, max = 5000): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function publicUrl(path: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

// ---------- Autenticacao ----------
export type ClientRow = {
  id: string; name: string; slug: string; segment: string | null; timezone: string; is_demo: boolean; status: string;
};

export async function authPortal(req: Request): Promise<ClientRow> {
  const token = req.headers.get("x-portal-token") ?? "";
  if (token.length < 20) throw new HttpError(401, "missing_token", "Link de acesso ausente.");
  const hash = await sha256Hex(token);
  const { data: link } = await db.from("portal_links")
    .select("id, client_id, expires_at, revoked_at, last_used_at")
    .eq("token_hash", hash).maybeSingle();
  if (!link || link.revoked_at || (link.expires_at && new Date(link.expires_at) < new Date())) {
    throw new HttpError(401, "invalid_token", "Este link de acesso não é mais válido. Peça um novo ao Sr. Post.");
  }
  const { data: client } = await db.from("clients")
    .select("id, name, slug, segment, timezone, is_demo, status").eq("id", link.client_id).maybeSingle();
  if (!client) throw new HttpError(401, "invalid_token", "Cliente não encontrado.");
  if (!link.last_used_at || Date.now() - new Date(link.last_used_at).getTime() > 5 * 60_000) {
    await db.from("portal_links").update({ last_used_at: new Date().toISOString() }).eq("id", link.id);
  }
  return client as ClientRow;
}

// Chaves de ingestao podem ser presas a um cliente (client_id): so enviam criativos para ele.
export async function authKey(req: Request, roles: string[]): Promise<{ id: string; role: string; name: string; client_id: string | null }> {
  const key = req.headers.get("x-admin-key") ?? req.headers.get("x-api-key") ?? "";
  if (key.length < 20) throw new HttpError(401, "missing_key", "Chave de acesso ausente.");
  const hash = await sha256Hex(key);
  const { data } = await db.from("api_keys").select("id, role, name, client_id, revoked_at, last_used_at")
    .eq("key_hash", hash).maybeSingle();
  if (!data || data.revoked_at || !roles.includes(data.role)) {
    throw new HttpError(401, "invalid_key", "Chave de acesso inválida.");
  }
  if (!data.last_used_at || Date.now() - new Date(data.last_used_at).getTime() > 5 * 60_000) {
    await db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  }
  return { id: data.id, role: data.role, name: data.name, client_id: data.client_id ?? null };
}

// ---------- Criativos (usado pelo painel e pela ingestao) ----------
// Colunas da faixa escolhida. `raw` vem da busca: { id, title, artist } e, se quiser, audio_volume e video_volume (1 a 100).
// Sem faixa (null, vazio ou sem id), limpa tudo.
export function audioColumns(raw: unknown, isReel: boolean, label = ""): { audio_id: string | null; audio_title: string | null; audio_artist: string | null; audio_volume: number | null; video_volume: number | null } {
  const empty = { audio_id: null, audio_title: null, audio_artist: null, audio_volume: null, video_volume: null };
  if (!raw || typeof raw !== "object") return empty;
  const a = raw as Record<string, unknown>;
  const id = str(a.id ?? a.audio_id, 40);
  if (!id) return empty;
  if (!/^\d{5,25}$/.test(id)) throw new HttpError(400, "bad_audio", `${label}música inválida. Escolha a faixa pela busca.`);
  if (!isReel) throw new HttpError(400, "audio_not_reel", `${label}a música da biblioteca do Instagram só entra em Reel (vídeo).`);
  const vol = (v: unknown, what: string) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 100) throw new HttpError(400, "bad_volume", `${label}${what} deve ficar entre 1 e 100.`);
    return n;
  };
  return {
    audio_id: id, audio_title: str(a.title ?? a.audio_title, 160) || null, audio_artist: str(a.artist ?? a.audio_artist, 120) || null,
    audio_volume: vol(a.audio_volume ?? a.volume, "o volume da música"), video_volume: vol(a.video_volume, "o volume do vídeo"),
  };
}

const VIDEO_EXT = /\.(mp4|mov)(\?|#|$)/i;
const MAX_CAROUSEL = 10;

function mediaRef(it: Record<string, unknown>, clientId: string, label: string) {
  const path = str(it.media_path, 500);
  if (path && !path.startsWith(`${clientId}/`)) throw new HttpError(400, "bad_path", `${label}: media_path não pertence a este cliente.`);
  const url = path ? publicUrl(path) : str(it.media_url, 2000);
  if (!/^https:\/\//i.test(url)) throw new HttpError(400, "bad_media", `${label}: informe media_path ou media_url (https).`);
  let kind = str(it.kind, 10);
  if (kind !== "video" && kind !== "image") kind = VIDEO_EXT.test(url) ? "video" : "image";
  const thumb = str(it.thumb_path, 500) ? publicUrl(str(it.thumb_path, 500)) : str(it.thumb_url, 2000);
  return { kind, url, path: path || null, thumb: thumb || null };
}

export async function createCreatives(clientId: string, rawItems: unknown, source: "upload" | "api") {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "no_items", "Envie ao menos um criativo em items.");
  }
  if (rawItems.length > 50) throw new HttpError(400, "too_many", "Máximo de 50 criativos por chamada.");
  const { data: agent } = await db.from("agents").select("platforms").eq("client_id", clientId).maybeSingle();
  const defaults = ((agent?.platforms ?? []) as string[]).filter((p) => (PLATFORMS as readonly string[]).includes(p));
  const rows = [];
  const replaced: string[] = [];
  for (const [i, raw] of rawItems.entries()) {
    const it = (raw ?? {}) as Record<string, unknown>;
    const label = `Item ${i + 1}`;
    // Carrossel: lista "media" com 2 a 10 itens. Midia unica: media_path ou media_url no proprio item.
    const list = Array.isArray(it.media) ? it.media as Record<string, unknown>[] : [];
    if (list.length === 1 || list.length > MAX_CAROUSEL) {
      throw new HttpError(400, "bad_carousel", `${label}: carrossel precisa de 2 a ${MAX_CAROUSEL} mídias.`);
    }
    const media = list.map((m, j) => mediaRef(m ?? {}, clientId, `${label}, mídia ${j + 1}`));
    const single = media.length ? null : mediaRef(it, clientId, label);
    const kind = media.length ? "carousel" : single!.kind;
    let format = str(it.format, 10) || (kind === "video" ? "reel" : "feed");
    if (!["reel", "feed", "story"].includes(format)) throw new HttpError(400, "bad_format", `${label}: format deve ser reel, feed ou story.`);
    if (kind === "carousel" && format !== "feed") throw new HttpError(400, "bad_format", `${label}: carrossel só vai para o feed.`);
    if (format === "reel" && kind !== "video") throw new HttpError(400, "bad_format", `${label}: Reel precisa ser vídeo.`);
    if (format === "feed" && kind === "video") format = "reel"; // video no feed e publicado como Reel pela API
    const caption = str(it.caption, 2200);
    const hashtags = str(it.hashtags, 600);
    const link = str(it.link ?? it.link_url, 500);
    if (link && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(link)) throw new HttpError(400, "bad_link", `${label}: link inválido (use um endereço completo, com https://).`);
    if (composeCaption({ caption, hashtags, link_url: link }).length > 2200) {
      throw new HttpError(400, "caption_too_long", `${label}: legenda + link + hashtags passam de 2.200 caracteres.`);
    }
    if ((hashtags.match(/#/g) ?? []).length > 30) {
      throw new HttpError(400, "too_many_hashtags", `${label}: o Instagram aceita no máximo 30 hashtags.`);
    }
    let suggestedAt: string | null = null;
    if (it.suggested_at) {
      const d = new Date(String(it.suggested_at));
      if (isNaN(d.getTime())) throw new HttpError(400, "bad_date", `${label}: suggested_at inválido (use ISO 8601).`);
      suggestedAt = d.toISOString();
    }
    let platforms = (Array.isArray(it.platforms) ? it.platforms.map((p) => str(p, 12)) : defaults)
      .filter((p, idx, arr) => (PLATFORMS as readonly string[]).includes(p) && arr.indexOf(p) === idx);
    if (format === "story") platforms = platforms.filter((p) => p !== "tiktok"); // o TikTok nao tem stories
    if (!platforms.length) platforms = ["instagram"];
    // Local: ID numerico da Pagina do local, ou um link do Facebook que traga esse numero.
    const locationRaw = str(it.location_id ?? it.location_url, 300);
    const locationId = locationRaw ? (parsePlaceRef(locationRaw)?.id ?? "") : "";
    if (locationRaw && !locationId) throw new HttpError(400, "bad_location", `${label}: informe o ID numérico da Página do local ou um link do Facebook que traga esse número (facebook.com/profile.php?id=...).`);
    // Musica de Reel: "audio": { id, title, artist, audio_volume, video_volume } ou os campos soltos audio_id, audio_title...
    const audio = audioColumns(
      it.audio && typeof it.audio === "object" ? it.audio : { id: it.audio_id, title: it.audio_title, artist: it.audio_artist, audio_volume: it.audio_volume, video_volume: it.video_volume },
      format === "reel" && kind === "video", `${label}: `);
    const revisionOf = isUuid(it.revision_of) ? it.revision_of : null;
    if (revisionOf) replaced.push(revisionOf);
    const cover = media[0] ?? single!;
    // Opcoes: aceita "options": { story, caption, music, location } e o campo antigo auto_music.
    // O que a rede nao aceita para este formato fica desligado, sem erro.
    // Faixa escolhida para o Reel ja liga a musica, a menos que as opcoes digam o contrario.
    const wanted = { ...(it.auto_music === true || audio.audio_id ? { music: true } : {}), ...(it.options && typeof it.options === "object" ? it.options as Record<string, unknown> : {}) };
    const opts = normalizeOptions({
      kind, format, platforms, caption, hashtags, link_url: link || null, location_id: locationId || null, location_name: null,
      auto_music: false, opt_story: false, opt_caption: true, opt_location: true, audio_id: audio.audio_id,
    }, wanted);
    rows.push({
      client_id: clientId, kind, format, media_url: cover.url, media_path: cover.path,
      thumb_url: cover.thumb, media,
      title: str(it.title, 120) || null, caption, hashtags, platforms,
      location_id: locationId || null, location_name: locationId ? (str(it.location_name, 120) || null) : null,
      audio_name: format === "reel" ? (str(it.audio_name, 80) || null) : null, ...audio,
      link_url: link || null, ...optionColumns(opts),
      ai_generated: it.ai_generated === true, suggested_at: suggestedAt, revision_of: revisionOf,
      source, external_ref: str(it.external_ref, 200) || null,
    });
  }
  const refs = rows.map((r) => r.external_ref).filter(Boolean) as string[];
  let skipped = 0;
  let toInsert = rows;
  if (refs.length) {
    const existing = must(await db.from("creatives").select("external_ref").eq("client_id", clientId).in("external_ref", refs));
    const seen = new Set((existing ?? []).map((e: { external_ref: string }) => e.external_ref));
    toInsert = rows.filter((r) => !r.external_ref || !seen.has(r.external_ref));
    skipped = rows.length - toInsert.length;
  }
  let created: unknown[] = [];
  if (toInsert.length) {
    created = must(await db.from("creatives").insert(toInsert).select("id, kind, format, media_url, platforms, status, external_ref, link_url, opt_story, opt_caption, auto_music, opt_location"));
  }
  if (replaced.length) {
    await db.from("creatives").update({ status: "replaced" })
      .eq("client_id", clientId).in("id", replaced).in("status", ["adjust", "rejected"]);
  }
  return { created, skipped_duplicates: skipped };
}

export async function signedUpload(clientId: string, filename: string, contentType: string) {
  const allowed: Record<string, string> = {
    "video/mp4": "mp4", "video/quicktime": "mov", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  };
  const ext = allowed[contentType];
  if (!ext) throw new HttpError(400, "bad_type", "Tipo de arquivo não aceito. Use MP4, MOV, JPG, PNG ou WEBP.");
  const safe = filename.replace(/\.[^.]+$/, "").normalize("NFD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "midia";
  const path = `${clientId}/${crypto.randomUUID()}-${safe}.${ext}`;
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new HttpError(500, "upload_url_failed", error?.message ?? "Falha ao gerar URL de upload.");
  return { path, token: data.token, signed_url: data.signedUrl, public_url: publicUrl(path), content_type: contentType };
}
