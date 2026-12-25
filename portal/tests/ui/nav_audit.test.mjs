// Auditoria de saidas: abre cada pagina do portal em cada estado (normal, sem acesso, acesso recusado, API fora do ar,
// erro interno, erro do provedor) e confere que a tela nunca fica em branco nem sem saida.
// Regras: (1) a tela mostra texto; (2) em erro existe "Tentar de novo" ou um campo para entrar; (3) nas paginas do time
// sempre ha um caminho visivel para o inicio do painel; (4) nenhuma mensagem crua do navegador aparece; (5) sem erro de script.
import puppeteer from "puppeteer-core";
import { startMock } from "./mock.mjs";

const { server, state, base, CLIENT } = await startMock();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const KEY = "srp_adm_" + "k".repeat(32), TOKEN = "tok_" + "t".repeat(40);
const P = (f) => `${base}/portal/${f}`;

const PAGES = [
  { name: "painel", team: true, url: P("admin.html") },
  { name: "painel, cliente aberto", team: true, url: P(`admin.html#cliente/${CLIENT}`) },
  { name: "painel, configuracao", team: true, url: P("admin.html#config") },
  { name: "painel, endereco que nao existe", team: true, url: P("admin.html#cliente/00000000-0000-4000-8000-000000000000"), only: ["ok"], expectError: true },
  { name: "agentes", team: true, url: P("agentes.html"), skip: ["ok"] },
  { name: "caixa (time)", team: true, url: P("caixa.html?time=1") },
  { name: "relatorio (time)", team: true, url: P(`relatorio.html?time=1&cliente=${CLIENT}`) },
  { name: "relatorio (time) sem cliente", team: true, url: P("relatorio.html?time=1"), only: ["ok"], expectError: true },
  { name: "portal do cliente", team: false, url: P("index.html") },
  { name: "caixa (cliente)", team: false, url: P("caixa.html") },
  { name: "relatorio (cliente)", team: false, url: P("relatorio.html") },
];
const STATES = [
  { id: "ok", mode: "ok", access: true },
  { id: "sem acesso", mode: "ok", access: false },
  { id: "acesso recusado", mode: "401", access: true },
  { id: "API fora do ar", mode: "drop", access: true, error: true },
  { id: "erro interno", mode: "500", access: true, error: true },
  { id: "erro do provedor", mode: "html", access: true, error: true },
];

const RAW = /Failed to fetch|TypeError|NetworkError|\bundefined\b|\[object Object\]|\bNaN\b|Unexpected token|is not valid JSON/;
const findings = [], rows = [];
for (const pg of PAGES) for (const st of STATES) {
  if (pg.only && !pg.only.includes(st.id)) continue;
  if (pg.skip && pg.skip.includes(st.id)) continue;
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.evaluateOnNewDocument((key, token, team, access) => {
    try {
      if (access && team) localStorage.setItem("srpost.admin.key", key);
      if (access && !team) localStorage.setItem("srpost.portal.token", token);
    } catch (e) {}
    window.__toasts = [];
    const seen = () => { const t = document.getElementById("toast"); if (t && !t.hidden && t.textContent && window.__toasts.indexOf(t.textContent) < 0) window.__toasts.push(t.textContent); };
    setInterval(seen, 40);
  }, KEY, TOKEN, pg.team, st.access);
  state.mode = st.mode;
  await page.goto(pg.url, { waitUntil: "domcontentloaded" });
  await new Promise((r) => setTimeout(r, 1300));
  const seen = await page.evaluate(() => {
    const vis = (n) => { if (!n) return false; const r = n.getBoundingClientRect(), s = getComputedStyle(n); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !n.closest("[hidden]"); };
    const main = document.querySelector("main"), all = [...document.querySelectorAll("a, button")].filter(vis);
    const label = (n) => (n.textContent || "").trim().replace(/\s+/g, " ");
    return {
      text: main ? main.innerText.trim().replace(/\s+/g, " ") : "",
      body: document.body.innerText,
      retry: all.some((n) => /tentar de novo/i.test(label(n))),
      form: [...document.querySelectorAll("input[type=password]")].some(vis),
      home: all.filter((n) => /admin\.html(#clientes)?$/.test(n.getAttribute("href") || "") || n.getAttribute("href") === "#clientes" || n.id === "navClients").map(label),
      portal: all.filter((n) => /(^|\/)(index\.html|\.\/)(#.*)?$/.test(n.getAttribute("href") || "") || n.getAttribute("role") === "tab").map(label),
      exits: all.map(label).filter(Boolean).slice(0, 12),
      toasts: window.__toasts,
    };
  });
  const where = `${pg.name} · ${st.id}`, bad = (msg) => findings.push(`${where}: ${msg}`);
  const isError = st.error || (pg.expectError && st.id === "ok");
  if (seen.text.length < 20) bad(`tela em branco (texto: "${seen.text}")`);
  if (RAW.test(seen.body) || seen.toasts.some((t) => RAW.test(t))) bad(`mensagem crua na tela: "${(seen.toasts.find((t) => RAW.test(t)) || (RAW.exec(seen.body) || [""])[0]).slice(0, 80)}"`);
  if (st.error && !seen.retry) bad("erro sem botão Tentar de novo");
  if (isError && seen.toasts.length && seen.text.length < 20) bad(`o erro só aparece em aviso que some: "${seen.toasts[0].slice(0, 60)}"`);
  if (pg.team) {
    if (st.id === "sem acesso" || st.id === "acesso recusado") { if (!seen.form && !seen.home.length) bad("sem campo para entrar e sem caminho para o painel"); }
    else if (!seen.home.length) bad("sem caminho visível para o início do painel");
  } else {
    if (st.id === "ok" && !seen.portal.length) bad("sem caminho visível para o início do portal");
    if (st.error && !seen.retry && !seen.portal.length) bad("sem saída");
  }
  if (errors.length) bad("erro de script: " + errors[0]);
  rows.push([where, seen.text.length, seen.retry ? "sim" : "-", seen.form ? "sim" : "-", (pg.team ? seen.home : seen.portal).length, seen.toasts.length]);
  await ctx.close();
}
state.mode = "ok";
await browser.close(); server.close();
console.log("tela · estado | texto | tentar de novo | campo de entrada | caminhos para o início | avisos que somem");
for (const r of rows) console.log("  " + r.join(" | "));
console.log(`\n${rows.length} combinações de tela e estado conferidas, ${findings.length} problemas:`);
for (const f of findings) console.log("  - " + f);
process.exitCode = findings.length ? 1 : 0;
