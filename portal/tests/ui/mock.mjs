// Servidor local para testar as telas do painel sem tocar na producao: serve portal/ do repositorio e
// imita as rotas da API que a tela de cliente usa. Guarda o que recebeu para o teste conferir.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const REPO = process.env.REPO || new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json" };
const CLIENT = "11111111-1111-4111-8111-111111111111";
const REEL = "22222222-2222-4222-8222-222222222222", POST = "33333333-3333-4333-8333-333333333333";
const REPORT = JSON.parse(await readFile(new URL("./report.json", import.meta.url), "utf8"));
const OPTS = JSON.parse(await readFile(new URL("./opts.json", import.meta.url), "utf8"));
const TRACKS = [["900000000000001", "Manhã de Sol", 152000], ["900000000000002", "Passo Leve", 118000], ["900000000000003", "Café na Varanda", 134000]]
  .map(([id, title, ms]) => ({ id, title, artist: "Trilha de exemplo", duration_ms: ms, cover: null, preview: null, type: "music", username: null }));
const fold = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const tracksFor = (q) => ({ tracks: q ? TRACKS.filter((t) => fold(t.title).includes(fold(q))) : TRACKS, trending: !q, simulated: true, note: "Conta simulada: faixas de exemplo, só para demonstração." });

export function startMock(port = 0) {
  // fail: falhas programadas pelo teste. Cada chave guarda quantas chamadas daquele tipo ainda passam antes de uma falhar
  // (0 = a proxima falha, uma vez). delay: atraso em ms em toda resposta da API.
  const state = { mode: "ok", slow: 0, slowRoute: {}, keys: [], links: [], creatives: [], uploads: [], putBytes: {}, calls: [], bodies: [], failTitle: null, reel: { audio: null, music: false }, patches: [], fail: {}, delay: 0, report: null, counts: { creatives: 0, uploadUrl: 0, put: 0 } };
  const trip = (key) => { if (!(key in state.fail)) return false; if (state.fail[key] > 0) { state.fail[key]--; return false; } delete state.fail[key]; return true; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "access-control-allow-headers": "content-type,x-portal-token,x-admin-key,x-api-key,x-upsert" };
  const send = (res, status, body, type = "application/json; charset=utf-8") => { res.writeHead(status, { ...cors, "content-type": type, "cache-control": "no-store" }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  const bodyOf = (req) => new Promise((ok) => { const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => ok(Buffer.concat(chunks))); });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x"), p = url.pathname, base = `http://127.0.0.1:${server.address().port}`;
    if (req.method === "OPTIONS") return send(res, 204, "");
    if (p === "/portal/config.js") {
      const src = await readFile(path.join(REPO, "portal/config.js"), "utf8");
      return send(res, 200, src.replaceAll("https://qmmhqhebxynycjxqxber.supabase.co/functions/v1", base + "/fn"), TYPES[".js"]);
    }
    if (p.startsWith("/portal/")) {
      try { return send(res, 200, await readFile(path.join(REPO, decodeURIComponent(p))), TYPES[path.extname(p)] || "application/octet-stream"); }
      catch (_) { return send(res, 404, "nao encontrado", "text/plain"); }
    }
    if (p.startsWith("/media/")) { return send(res, 200, await readFile(new URL("./fixtures/" + path.basename(p), import.meta.url)), p.endsWith(".mp4") ? "video/mp4" : "image/jpeg"); }
    if (p.startsWith("/put/")) { state.counts.put++; if (trip("put")) { await bodyOf(req); return send(res, 500, { message: "falha simulada no envio do arquivo" }); } const b = await bodyOf(req); state.putBytes[p.slice(5)] = { size: b.length, type: req.headers["content-type"], head: b.subarray(0, 4).toString("hex") }; return send(res, 200, { Key: p }); }
    const m = /^\/fn\/(api|agents|chat|inbox)(\/.*)$/.exec(p);
    if (!m) return send(res, 404, { message: "fora do mock" });
    const route = m[2], raw = await bodyOf(req), body = raw.length ? JSON.parse(raw.toString("utf8")) : {};
    state.calls.push(`${req.method} ${m[1]}${route}`);
    if (state.calls.length > 400) state.calls.splice(0, 200);
    if (req.method !== "GET") { state.bodies.push({ route: `${req.method} ${route}`, body }); if (state.bodies.length > 200) state.bodies.splice(0, 100); }
    if (state.delay) await sleep(Math.random() * state.delay);
    // modo: "drop" derruba a conexao (como internet fora), "500" e "401" respondem erro em toda rota, "html" imita o erro 502 do provedor.
    if (state.mode === "drop") { req.socket.destroy(); return; }
    if (state.mode === "500") return send(res, 500, { error: "internal", message: "Erro interno. Tente de novo em instantes." });
    if (state.mode === "401") return send(res, 401, { error: "invalid_key", message: "Chave de acesso inválida ou revogada." });
    if (state.mode === "html") return send(res, 502, "<html><body>Bad gateway</body></html>", "text/html");
    if (state.slow) await sleep(state.slow);
    // atraso por rota (ms): { "/admin/overview": 600 } deixa so a lista de clientes lenta, para testar resposta que chega fora de ordem.
    for (const k in state.slowRoute) if (route === k) await sleep(state.slowRoute[k]);
    // ---------- portal do cliente ----------
    if (route.startsWith("/portal/")) {
      if ((req.headers["x-portal-token"] || "").length < 20) return send(res, 401, { error: "missing_token", message: "Link de acesso ausente." });
      const r = route.slice(7), now = new Date().toISOString();
      const account = (sim) => ({ available: true, connected: true, waiting: 0, account: { platform: "x", username: "conta_simulada", status: "connected", simulated: sim } });
      const accounts = { instagram: account(true), tiktok: account(true) };
      const options = () => (!state.reel.audio ? OPTS.none : state.reel.music ? OPTS.on : OPTS.off);
      const reel = () => ({ id: REEL, kind: "video", format: "reel", media_url: base + "/media/video-03.mp4", thumb_url: null, media: [], title: "Reel de teste", caption: "Legenda do Reel", hashtags: "#reel", link_url: null,
        platforms: ["instagram", "tiktok"], location_name: "Loja Centro", audio_name: null, auto_music: state.reel.music, opt_story: false, opt_caption: true, opt_location: true, suggested_at: null, created_at: now, revision_of: null,
        has_location: true, audio: state.reel.audio, options: options() });
      if (req.method === "GET" && r === "/bootstrap") return send(res, 200, { client: { name: "Cliente de Teste", segment: "Teste", timezone: "America/Sao_Paulo", is_demo: true },
        agent: { name: "Agente", role_line: "", bio: "", tone: "", pillars: [], posts_per_week: 3, post_times: ["12:00"], platforms: ["instagram", "tiktok"], status: "ativo" },
        accounts, instagram: accounts.instagram, queue: [reel()], counts: { pending: 1, approved: 0, rejected: 0, adjust: 0, scheduled: 0, published: 0, failed: 1 }, pacing: { min_gap_minutes: 15, daily_cap: 12 } });
      if (req.method === "GET" && r === "/audio") return send(res, 200, tracksFor(url.searchParams.get("q")));
      if (req.method === "GET" && r === "/report") { state.reportQuery = url.search; return send(res, 200, state.report || (url.searchParams.get("week") ? { ...REPORT, stored: true } : REPORT)); }
      if (req.method === "POST" && r === "/options") {
        if ("audio" in body) { state.reel.audio = body.audio ? { id: body.audio.id, title: body.audio.title, artist: body.audio.artist } : null; state.reel.music = !!body.audio; }
        if (body.options && typeof body.options.music === "boolean" && state.reel.audio) state.reel.music = body.options.music;
        return send(res, 200, { ok: true, options: options(), audio: state.reel.audio });
      }
      if (req.method === "GET" && r === "/library") return send(res, 200, { items: [], totals: { published: 0, views: 0, reach: 0, interactions: 0, with_metrics: 0 } });
      if (req.method === "GET" && r === "/progress") return send(res, 200, { now, pacing: { min_gap_minutes: 15, daily_cap: 12 }, accounts, items: state.retried ? [] : [{ id: POST, creative_id: REEL, title: "Reel com música recusada", kind: "video", format: "reel",
        thumb: null, media_url: base + "/media/video-03.mp4", platform: "instagram", placement: "main", state: "falhou", scheduled_for: now, eta: null, wait: null, published_at: null, permalink: null, attempts: 1,
        error: { message: "O Instagram não aceitou a música escolhida para este Reel. Você pode publicar sem a música.", detail: "The audio asset is not available.", fix: "music" }, can_retry: true }] });
      if (req.method === "GET" && r.startsWith("/items")) return send(res, 200, { client: "Cliente de Teste", clients: [{ id: CLIENT, name: "Cliente de Teste" }], summary: { pending: 0, auto_replied_7d: 0, accounts: [{ platform: "instagram", username: "conta_simulada", missing: null }], last_runs: [] }, webhook: null, items: [] });
      if (req.method === "POST" && r === "/retry") { state.retried = body; return send(res, 200, { ok: true }); }
      return send(res, 404, { error: "not_found", message: "Rota não encontrada." });
    }
    if ((req.headers["x-admin-key"] || "").length < 20) return send(res, 401, { error: "missing_key", message: "Chave de acesso ausente." });
    if (req.method === "GET" && route === `/admin/clients/${CLIENT}/report`) { state.reportQuery = "admin" + url.search; return send(res, 200, REPORT); }
    if (req.method === "GET" && route === `/admin/clients/${CLIENT}/audio`) return send(res, 200, tracksFor(url.searchParams.get("q")));
    if (req.method === "GET" && route === `/admin/clients/${CLIENT}/place`) {
      const ref = url.searchParams.get("ref") || "", id = (/(\d{5,25})/.exec(ref) || [])[1];
      if (!id) return send(res, 422, { error: "location_needs_id", message: "Este link só traz o nome da Página e a Meta ainda não deixa este app consultar Páginas públicas pelo nome. Use o ID numérico: na Página do local, abra Sobre > Transparência da Página e copie o ID da Página." });
      return send(res, 200, { place: { id, name: null, address: null, verified: false }, note: "A Meta ainda não deixa este app conferir Páginas públicas. O ID foi aceito como está e o Instagram valida na hora de publicar." });
    }
    const pm = /^\/admin\/creatives\/c(\d+)$/.exec(route);
    if (req.method === "PATCH" && pm) {
      const c = state.creatives[Number(pm[1])]; state.patches.push({ id: pm[1], body });
      if ("audio" in body) { c.audio = body.audio || undefined; c.options = { ...(c.options || {}), music: !!body.audio }; }
      return send(res, 200, { ok: true });
    }
    const client = { id: CLIENT, name: "Cliente de Teste", slug: "cliente-teste", segment: "Teste", status: "active", timezone: "America/Sao_Paulo", is_demo: true,
      agent: { name: "Agente", role_line: "", bio: "", tone: "", pillars: [], posts_per_week: 7, post_times: ["09:00", "19:00"], platforms: ["instagram"], status: "ativo" }, accounts: [], instagram: null };
    if (req.method === "GET" && route === "/admin/overview") return send(res, 200, { clients: [{ ...client, counts: { pending: state.creatives.length, post_scheduled: 4, post_published: 12 }, accounts: [{ platform: "instagram", status: "connected", username: "clientedeteste", simulated: false }] },
      { id: "44444444-4444-4444-8444-444444444444", name: "Café Aurora", slug: "cafe-aurora", segment: "Cafeteria de bairro", is_demo: true, counts: { pending: 3, adjust: 1, post_scheduled: 2, post_published: 5, post_failed: 1 }, accounts: [{ platform: "instagram", status: "connected", simulated: true }, { platform: "tiktok", status: "connected", simulated: true }] },
      { id: "55555555-5555-4555-8555-555555555555", name: "Studio Pilates Norte", slug: "studio-pilates", segment: "Estúdio de pilates", is_demo: false, counts: { pending: 0, post_scheduled: 0, post_published: 0 }, accounts: [] }], config: { ig_configured: true, ig_login_config_id: "123", tiktok_configured: true, portal_url: base + "/portal/", ingest_base: base + "/fn/api/ingest", oauth_redirect_uri: base + "/fn/api/ig/callback", deauthorize_url: base + "/fn/api/ig/deauthorize", data_deletion_url: base + "/fn/api/ig/data-deletion", worker_last_run: null, pacing: { min_gap_minutes: 15, daily_cap: 12 } } });
    if (req.method === "GET" && route === `/admin/clients/${CLIENT}` && trip("client")) return send(res, 500, { error: "internal", message: "Erro interno. Tente de novo em instantes." });
    if (req.method === "POST" && route === `/admin/clients/${CLIENT}/links`) { await sleep(120); state.links.push({ id: "l" + state.links.length, label: body.label || "", created_at: new Date().toISOString(), last_used_at: null, expires_at: null, revoked_at: null }); return send(res, 201, { url: base + "/portal/#" + "t".repeat(40) }); }
    const lm = /^\/admin\/links\/(l\d+)\/revoke$/.exec(route);
    if (req.method === "POST" && lm) { const l = state.links.find((x) => x.id === lm[1]); if (l) l.revoked_at = new Date().toISOString(); return send(res, 200, { ok: true }); }
    const km = /^\/admin\/keys\/(k\d+)\/revoke$/.exec(route);
    if (req.method === "POST" && km) { const k = state.keys.find((x) => x.id === km[1]); if (k) k.revoked_at = new Date().toISOString(); return send(res, 200, { ok: true }); }
    const dm = /^\/admin\/creatives\/c(\d+)$/.exec(route);
    if (req.method === "DELETE" && dm) { state.creatives.splice(Number(dm[1]), 1); return send(res, 200, { ok: true }); }
    if (req.method === "GET" && route === `/admin/clients/${CLIENT}`) return send(res, 200, { client, links: state.links, keys: [], creatives: state.creatives.map((c, i) => ({ id: `c${i}`, kind: c.media ? "carousel" : c.kind, format: c.format, media_url: base + "/portal/x.jpg", thumb_url: null, media: c.media || [], title: c.title, caption: c.caption, hashtags: c.hashtags, link_url: c.link || null, platforms: c.platforms, suggested_at: c.suggested_at, status: "pending", created_at: new Date().toISOString(), posts: [], options: null,
      location_id: c.location_id || null, location_name: c.location_name || null, audio_id: c.audio ? c.audio.id : null, audio_title: c.audio ? c.audio.title : null, audio_artist: c.audio ? c.audio.artist : null, auto_music: !!(c.options && c.options.music) })) });
    if (req.method === "GET" && route === `/admin/clients/${CLIENT}/publishing`) return send(res, 200, { pacing: { min_gap_minutes: 15, daily_cap: 12 }, networks: {} });
    if (req.method === "POST" && route === "/admin/upload-url") {
      state.counts.uploadUrl++;
      if (trip("uploadUrl")) return send(res, 500, { error: "internal", message: "Erro interno. Tente de novo em instantes." });
      const n = String(state.uploads.length + 1), ext = { "image/jpeg": "jpg", "video/mp4": "mp4", "video/quicktime": "mov" }[body.content_type];
      if (!ext) return send(res, 400, { message: "Tipo de arquivo não aceito. Use MP4, MOV, JPG, PNG ou WEBP." });
      state.uploads.push({ n, ...body });
      return send(res, 200, { path: `${CLIENT}/${n}-${body.filename}`, signed_url: `${base}/put/${n}`, content_type: body.content_type });
    }
    if (req.method === "POST" && route === "/admin/creatives") {
      state.counts.creatives++;
      if (body.client_id !== CLIENT || !Array.isArray(body.items) || !body.items.length) return send(res, 400, { message: "Envie ao menos um criativo em items." });
      if (trip("creatives")) return send(res, 400, { error: "caption_too_long", message: "Item 1: legenda + link + hashtags passam de 2.200 caracteres." });
      if (trip("creatives500")) return send(res, 500, { error: "internal", message: "Erro interno. Tente de novo em instantes." });
      if (state.failTitle && body.items.some((i) => i.title === state.failTitle)) return send(res, 400, { error: "caption_too_long", message: "Item 1: legenda + link + hashtags passam de 2.200 caracteres." });
      state.creatives.push(...body.items);
      return send(res, 201, { created: body.items.map((_, i) => ({ id: `n${i}` })), skipped_duplicates: 0 });
    }
    if (req.method === "GET" && route.startsWith("/admin/items")) return send(res, 200, { client: "Cliente de Teste", clients: [{ id: CLIENT, name: "Cliente de Teste" }], summary: { pending: 0, auto_replied_7d: 0, accounts: [{ platform: "instagram", username: "conta_simulada", missing: null }], last_runs: [] }, webhook: null, items: [] });
    if (req.method === "GET" && route === "/admin/integrations") return send(res, 200, { items: [] });
    if (req.method === "GET" && route === "/admin/keys") return send(res, 200, { keys: state.keys, current: "x" });
    return send(res, 404, { error: "not_found", message: "Rota não encontrada." });
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ server, state, base: `http://127.0.0.1:${server.address().port}`, CLIENT })));
}
