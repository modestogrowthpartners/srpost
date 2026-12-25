// Loop de navegacao do painel: passos aleatorios (menu, marca, cliente, voltar, avancar, recarregar, tentar de novo)
// com a API falhando de varias formas no meio do caminho. Depois de cada passo, as regras de sempre:
// a tela mostra algo, ha caminho para o inicio, erro tem saida, o endereco bate com a tela e nada trava.
// Uso: node nav_loop.test.mjs [passos] [semente]
import puppeteer from "puppeteer-core";
import assert from "node:assert/strict";
import { startMock } from "./mock.mjs";

const STEPS = Number(process.argv[2] || 100), SEED = Number(process.argv[3] || 20261225);
let seed = SEED >>> 0;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(rnd() * list.length)], chance = (p) => rnd() < p;

const DIR = new URL(".", import.meta.url).pathname.replace(/\/$/, "");
const { server, state, base, CLIENT } = await startMock();
state.links.push({ id: "l0", label: "Celular", created_at: new Date().toISOString(), last_used_at: null, expires_at: null, revoked_at: null });
state.keys.push({ id: "k1", name: "n8n", role: "ingest", client_id: null, created_at: new Date().toISOString(), last_used_at: null, revoked_at: null });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const KEY = "srp_adm_chave_de_teste_local_0000";
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 800 });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });

const settle = () => page.waitForFunction(() => !document.querySelector("main[aria-busy]") && document.querySelector("#app h1"), { polling: 40, timeout: 20000 });
const look = () => page.evaluate(() => {
  const vis = (n) => { if (!n) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !n.closest("[hidden]"); };
  const main = document.querySelector("main"), h1 = document.querySelector("#app h1");
  const btn = (t) => [...document.querySelectorAll("#app button, #app a")].some((n) => vis(n) && n.textContent.trim() === t);
  return { hash: location.hash, h1: h1 ? h1.textContent : "", text: main.innerText.trim().length, inert: !!main.inert, busy: main.hasAttribute("aria-busy"),
    gate: vis(document.querySelector("#adminKey")), retry: btn("Tentar de novo"), back: btn("Voltar para Clientes"), other: btn("Sair e usar outra chave"),
    brand: vis(document.querySelector("#brand")), nav: !document.querySelector("#navbar").hidden, rows: document.querySelectorAll("button.row").length, crumbs: vis(document.querySelector(".crumbs a")),
    pos: history.state && history.state.i, current: [...document.querySelectorAll('#navbar [aria-current="page"]')].map((a) => a.textContent), title: document.title,
    path: location.pathname, dialog: !!document.querySelector("dialog[open]") };
});
const stats = { steps: 0, errorsSeen: 0, retries: 0, logins: 0, backs: 0, reloads: 0, byMode: {} };
const trail = [];
try {
  await page.goto(base + "/portal/admin.html");
  await page.evaluate((k) => localStorage.setItem("srpost.admin.key", k), KEY);
  await page.reload(); await settle();
  for (let n = 1; n <= STEPS; n++) {
    // estado da API neste passo
    state.mode = chance(0.72) ? "ok" : pick(["500", "drop", "html", "500", "drop", "401"]);
    state.delay = chance(0.3) ? pick([40, 120, 300]) : 0;
    stats.byMode[state.mode] = (stats.byMode[state.mode] || 0) + 1;
    const s = await look();
    const options = ["brand", "clientes", "config", "recarregar"];
    if (s.gate) options.length = 0, options.push("entrar");
    else {
      if (s.rows) options.push("cliente", "cliente", "cliente");
      if (s.crumbs) options.push("trilha");
      if (s.retry) options.push("tentar", "tentar", "tentar");
      if (s.back) options.push("voltarClientes");
      if (s.pos > 1) options.push("voltar", "voltar");
      options.push("avancar", "endereco");
    }
    const act = pick(options); trail.push(`${n}:${act}@${state.mode}`); if (trail.length > 12) trail.shift();
    if (act === "brand") await page.click("#brand");
    else if (act === "clientes") await page.click("#navClients");
    else if (act === "config") await page.click("#navConfig");
    else if (act === "cliente") await page.click("button.row");
    else if (act === "trilha") await page.click(".crumbs a");
    else if (act === "tentar") { stats.retries++; await page.evaluate(() => [...document.querySelectorAll("#app button")].find((b) => b.textContent.trim() === "Tentar de novo").click()); }
    else if (act === "voltarClientes") await page.evaluate(() => [...document.querySelectorAll("#app a")].find((b) => b.textContent.trim() === "Voltar para Clientes").click());
    else if (act === "voltar") { stats.backs++; await page.evaluate(() => history.back()); }
    else if (act === "avancar") await page.evaluate(() => history.forward());
    else if (act === "recarregar") { stats.reloads++; await page.reload(); }
    else if (act === "endereco") await page.evaluate((h) => { location.hash = h; }, pick(["#clientes", "#config", "#cliente/" + CLIENT, "#cliente/00000000-0000-4000-8000-000000000000", "#nada"]));
    else if (act === "entrar") {
      stats.logins++; state.mode = "ok";
      await page.$eval("#adminKey", (i) => { i.value = ""; }); await page.type("#adminKey", KEY); await page.click(".gate button[type=submit]");
    }
    await new Promise((r) => setTimeout(r, 60));
    await page.waitForFunction(() => !document.querySelector("main[aria-busy]") && document.querySelector("#app h1"), { polling: 40, timeout: 20000 });
    const v = await look(), where = `passo ${n} (${act}, API ${state.mode}, semente ${SEED})`;
    assert.ok(v.path.endsWith("/portal/admin.html"), where + ": saiu do painel para " + v.path);
    assert.ok(v.text >= 20, where + ": tela em branco");
    assert.ok(!v.inert && !v.busy, where + ": a tela ficou travada");
    assert.ok(v.brand, where + ": sem a marca que leva ao inicio");
    assert.ok(!v.dialog, where + ": dialogo aberto sem motivo");
    if (v.gate) { assert.ok(!v.nav, where + ": menu aparece na entrada"); }
    else {
      assert.ok(v.nav, where + ": menu sumiu");
      const failed = /^Não foi possível abrir/.test(v.h1), gone = v.h1 === "Esta tela não existe mais";
      if (failed) { stats.errorsSeen++; assert.ok(v.retry, where + ": erro sem Tentar de novo"); assert.ok(v.back || v.other || v.hash === "#clientes", where + ": erro sem volta"); }
      else if (gone) assert.ok(v.back, where + ": tela inexistente sem volta");
      else {
        const expected = v.hash === "#config" ? "Configuração" : v.hash.startsWith("#cliente/") ? "Cliente de Teste" : "Clientes";
        assert.equal(v.h1, expected, where + `: endereco ${v.hash} mostra a tela errada`);
        assert.deepEqual(v.current, [v.hash === "#config" ? "Configuração" : "Clientes"], where + ": menu marca a tela errada");
        assert.ok(v.title.startsWith(expected), where + ": titulo da aba nao acompanha a tela (" + v.title + ")");
      }
      assert.ok(["#clientes", "#config"].includes(v.hash) || v.hash.startsWith("#cliente/"), where + ": endereco fora do padrao: " + v.hash);
    }
    assert.deepEqual(errors, [], where + ": erro de script");
    stats.steps++;
  }
  console.log(`\n${stats.steps} passos de navegacao (semente ${SEED}): ${stats.errorsSeen} telas de erro, todas com saida; ${stats.retries} "Tentar de novo"; ${stats.backs} voltar do navegador; ${stats.reloads} recarregamentos; ${stats.logins} entradas depois de chave recusada. API por passo: ${JSON.stringify(stats.byMode)}.`);
} catch (e) {
  await page.screenshot({ path: DIR + "/shot-falha-navloop.png" }).catch(() => {});
  console.error("\nFALHOU:", e.message, "\nultimos passos:", trail.join("  "), "\nerros da pagina:", errors.slice(0, 5), "\nultimas chamadas:", state.calls.slice(-6));
  process.exitCode = 1;
} finally { await browser.close(); server.close(); }
