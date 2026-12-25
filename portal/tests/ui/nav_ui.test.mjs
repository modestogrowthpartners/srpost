// Teste de tela da navegacao do painel (portal/admin.html): endereco por tela, voltar e recarregar, marca que leva ao
// inicio, erro com saida, resposta fora de ordem, rascunhos protegidos, acoes sem volta com segundo clique.
import puppeteer from "puppeteer-core";
import assert from "node:assert/strict";
import { startMock } from "./mock.mjs";

const DIR = new URL(".", import.meta.url).pathname.replace(/\/$/, "");
const { server, state, base, CLIENT } = await startMock();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const KEY = "srp_adm_chave_de_teste_local_0000";
const errors = [];
const step = (name) => console.log("ok  " + name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function newPage(key = KEY) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  if (key) await page.evaluateOnNewDocument((k) => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("srpost.admin.key", k); sessionStorage.setItem("seeded", "1"); } } catch (e) {} }, key);
  return page;
}
const h1 = (page) => page.$eval("#app h1", (h) => h.textContent).catch(() => "");
const hash = (page) => page.evaluate(() => location.hash);
const settled = (page) => page.waitForFunction(() => !document.querySelector("main[aria-busy]") && document.querySelector("#app h1"), { polling: 50, timeout: 15000 });
const screen = async (page, title) => { await page.waitForFunction((t) => !document.querySelector("main[aria-busy]") && document.querySelector("#app h1")?.textContent === t, { polling: 50, timeout: 15000 }, title); };
const current = (page) => page.$$eval('#navbar [aria-current="page"]', (l) => l.map((a) => a.textContent));
const click = (page, text) => page.evaluate((t) => { const b = [...document.querySelectorAll("#app button, #app a, dialog[open] button")].find((n) => n.textContent.trim() === t); if (!b) throw new Error("sem botao: " + t); b.click(); }, text);

try {
  // ---------- 1. endereco por tela ----------
  let page = await newPage();
  await page.goto(base + "/portal/admin.html"); await screen(page, "Clientes");
  assert.deepEqual(await current(page), ["Clientes"]); assert.equal(await page.title(), "Clientes | Sr. Post");
  await page.click("button.row"); await screen(page, "Cliente de Teste");
  assert.equal(await hash(page), "#cliente/" + CLIENT); assert.equal(await page.title(), "Cliente de Teste | Sr. Post");
  assert.equal(await page.$eval(".crumbs a", (a) => a.getAttribute("href")), "#clientes", "o cliente mostra o caminho de volta");
  await page.click("#navConfig"); await screen(page, "Configuração");
  assert.equal(await hash(page), "#config"); assert.deepEqual(await current(page), ["Configuração"]);
  step("cada tela tem endereco, titulo da aba e item do menu marcado");

  // ---------- 2. voltar, avancar e recarregar ----------
  await page.goBack(); await screen(page, "Cliente de Teste");
  await page.goBack(); await screen(page, "Clientes");
  await page.goForward(); await screen(page, "Cliente de Teste");
  await page.reload(); await screen(page, "Cliente de Teste");
  assert.equal(await hash(page), "#cliente/" + CLIENT);
  await page.goto(base + "/portal/admin.html#config"); await page.reload(); await screen(page, "Configuração");
  step("voltar e avancar do navegador trocam de tela; recarregar fica na mesma tela");

  // ---------- 3. a marca leva ao inicio de qualquer tela ----------
  await page.click("#brand"); await screen(page, "Clientes"); assert.equal(await hash(page), "#clientes");
  await page.click("button.row"); await screen(page, "Cliente de Teste");
  await page.click("#brand"); await screen(page, "Clientes");
  await page.goto(base + "/portal/admin.html#qualquer/coisa"); await page.reload(); await screen(page, "Clientes");
  assert.equal(await hash(page), "#clientes", "endereco desconhecido vira o inicio");
  step("a marca Sr. Post volta para a lista de clientes; endereco desconhecido cai no inicio");

  // ---------- 4. resposta que chega fora de ordem nao cobre a tela aberta depois ----------
  state.slowRoute = { "/admin/overview": 700 };
  await page.click("#navClients");                       // lista lenta a caminho
  await page.evaluate((id) => { location.hash = "#cliente/" + id; }, CLIENT);
  await screen(page, "Cliente de Teste");
  await sleep(1000);                                     // a resposta lenta da lista chega agora
  assert.equal(await h1(page), "Cliente de Teste", "a lista atrasada nao pode cobrir o cliente");
  state.slowRoute = {};
  step("resposta atrasada da lista nao cobre o cliente aberto depois");

  // ---------- 5. erro ao abrir uma tela: mensagem, tentar de novo e volta ----------
  await page.click("#brand"); await screen(page, "Clientes");
  state.mode = "500";
  await page.click("button.row"); await screen(page, "Não foi possível abrir este cliente");
  assert.match(await page.$eval("#app", (a) => a.innerText), /Erro interno\. Tente de novo em instantes\./);
  assert.ok(await page.$('#app a[href="#clientes"]'), "erro traz a volta para Clientes");
  state.mode = "ok"; await click(page, "Tentar de novo"); await screen(page, "Cliente de Teste");
  state.mode = "drop"; await page.click("#navConfig"); await screen(page, "Não foi possível abrir a configuração");
  assert.match(await page.$eval("#app", (a) => a.innerText), /Sem resposta do servidor/);
  state.mode = "ok"; await click(page, "Voltar para Clientes"); await screen(page, "Clientes");
  await page.goto(base + "/portal/admin.html#cliente/00000000-0000-4000-8000-000000000000"); await page.reload(); await screen(page, "Esta tela não existe mais");
  await click(page, "Voltar para Clientes"); await screen(page, "Clientes");
  step("tela que nao abre mostra o motivo, Tentar de novo e Voltar para Clientes; cliente inexistente tambem tem saida");

  // ---------- 6. chave recusada no meio do uso ----------
  state.mode = "401"; await page.click("button.row");
  await page.waitForSelector("#adminKey");
  assert.match(await page.$eval("#gateMsg", (p) => p.textContent), /não é mais aceita/);
  assert.equal(await page.evaluate(() => localStorage.getItem("srpost.admin.key")), null, "chave recusada sai do navegador");
  assert.equal(await page.$eval("#navbar", (n) => n.hidden), true);
  state.mode = "ok";
  step("chave recusada leva para a entrada com o motivo escrito");

  // ---------- 7. entrada: chave curta, errada, sem rede e certa ----------
  await page.type("#adminKey", "curta"); await page.click(".gate button[type=submit]");
  assert.match(await page.$eval("#gateMsg", (p) => p.textContent), /pelo menos 20 caracteres/);
  await page.$eval("#adminKey", (i) => { i.value = ""; });
  state.mode = "401"; await page.type("#adminKey", "srp_adm_chave_errada_000000000"); await page.click(".gate button[type=submit]");
  await page.waitForFunction(() => /Chave inválida/.test(document.querySelector("#gateMsg").textContent) && !document.querySelector(".gate button[type=submit]").disabled, { polling: 50 });
  state.mode = "drop"; await page.click(".gate button[type=submit]");
  await page.waitForFunction(() => /Sem resposta do servidor/.test(document.querySelector("#gateMsg").textContent), { polling: 50 });
  assert.equal(await page.$eval("#adminKey", (i) => i.value), "srp_adm_chave_errada_000000000", "a chave digitada continua no campo depois do erro");
  assert.equal(await page.evaluate(() => localStorage.getItem("srpost.admin.key")), null, "chave nao aceita nao e guardada");
  state.mode = "ok"; await page.$eval("#adminKey", (i) => { i.value = ""; }); await page.type("#adminKey", KEY); await page.click(".gate button[type=submit]");
  await screen(page, "Cliente de Teste");                                             // volta para a tela em que a pessoa estava quando a chave caiu
  assert.equal(await page.evaluate(() => localStorage.getItem("srpost.admin.key")), KEY);
  await page.click("#brand"); await screen(page, "Clientes");
  step("entrada: chave curta e chave errada explicam o erro, falha de rede nao apaga o que foi digitado, chave certa entra na tela em que a pessoa estava");

  // ---------- 8. chave guardada e API fora do ar ao abrir ----------
  state.mode = "drop"; await page.reload(); await screen(page, "Não foi possível abrir o painel");
  assert.equal(await page.evaluate(() => localStorage.getItem("srpost.admin.key")), KEY, "falha de rede nao apaga a chave guardada");
  assert.equal(await page.$eval("#navbar", (n) => n.hidden), false, "o menu continua na tela");
  state.mode = "ok"; await click(page, "Tentar de novo"); await screen(page, "Clientes");
  step("API fora do ar ao abrir: a chave fica guardada e Tentar de novo abre o painel");

  // ---------- 9. rascunhos protegidos ----------
  await page.click("button.row"); await screen(page, "Cliente de Teste");
  await (await page.$("#files")).uploadFile(DIR + "/fixtures/post-01.jpg");
  await page.waitForSelector("#drafts > .upl");
  await page.$eval("#drafts > .upl input[type=text]", (i) => { i.value = "Rascunho que nao pode sumir"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.click("#navClients");
  await page.waitForSelector("dialog#guard[open]");
  assert.match(await page.$eval("#guardText", (p) => p.textContent), /Há 1 criativo/);
  assert.equal(await hash(page), "#cliente/" + CLIENT, "o endereco volta para a tela atual enquanto a pessoa decide");
  await click(page, "Ficar nesta tela");
  assert.equal(await page.$("dialog#guard[open]"), null);
  assert.equal(await page.$eval("#drafts > .upl input[type=text]", (i) => i.value), "Rascunho que nao pode sumir");
  await page.goBack(); await page.waitForSelector("dialog#guard[open]");            // voltar do navegador tambem pergunta
  await page.keyboard.press("Escape"); await sleep(150);
  assert.equal(await h1(page), "Cliente de Teste"); assert.equal((await page.$$("#drafts > .upl")).length, 1);
  step("sair da tela com criativo nao enviado pede confirmacao (menu e voltar do navegador); ficar preserva o rascunho");

  // atualizar a tela nao descarta o rascunho: aqui um link e gerado e revogado, o que recarrega o cliente
  await page.$eval("#app", () => window.scrollTo(0, 400));
  await click(page, "Gerar link"); await click(page, "Gerar link");                  // clique duplo
  await page.waitForFunction(() => /Link gerado/.test(document.querySelector("#app").textContent), { polling: 50 });
  await sleep(300);
  assert.equal(state.links.length, 1, "clique duplo em Gerar link cria um link so");
  await page.reload().catch(() => {});                                               // recarregar com rascunho: o navegador pergunta; aqui a pagina fica
  step("clique duplo nao repete a acao");
} catch (e) {
  for (const p of await browser.pages()) await p.screenshot({ path: DIR + "/shot-falha-nav.png" }).catch(() => {});
  console.error("\nFALHOU:", e.message, "\nerros da pagina:", errors.slice(0, 5), "\nultimas chamadas:", state.calls.slice(-6));
  process.exitCode = 1;
}

// ---------- 10. acoes sem volta, rascunho que sobrevive a atualizacao e falha ao atualizar ----------
if (!process.exitCode) try {
  state.mode = "ok"; state.links.length = 0; state.creatives.length = 0;
  state.links.push({ id: "l0", label: "Celular da Marina", created_at: new Date().toISOString(), last_used_at: null, expires_at: null, revoked_at: null });
  state.keys.push({ id: "k1", name: "n8n produção", role: "ingest", client_id: null, created_at: new Date().toISOString(), last_used_at: null, revoked_at: null });
  const page = await newPage();
  await page.goto(base + "/portal/admin.html#cliente/" + CLIENT); await screen(page, "Cliente de Teste");
  await (await page.$("#files")).uploadFile(DIR + "/fixtures/post-01.jpg");
  await page.waitForSelector("#drafts > .upl");
  await page.$eval("#drafts > .upl input[type=text]", (i) => { i.value = "Fica depois de atualizar"; });
  await page.evaluate(() => window.scrollTo(0, 300));
  const before = state.calls.length;
  await click(page, "Revogar");
  assert.equal(await page.evaluate(() => [...document.querySelectorAll("#app button")].some((b) => /^Confirmar: o link para de abrir$/.test(b.textContent))), true, "o primeiro clique so arma");
  assert.equal(state.calls.slice(before).filter((c) => c.startsWith("POST")).length, 0, "nada foi enviado no primeiro clique");
  await click(page, "Confirmar: o link para de abrir");
  await page.waitForFunction(() => !document.querySelector("main[aria-busy]") && /Revogado/.test(document.querySelector("#app").textContent), { polling: 50 });
  assert.ok(state.links[0].revoked_at, "o segundo clique revoga");
  assert.equal(await page.$eval("#drafts > .upl input[type=text]", (i) => i.value), "Fica depois de atualizar", "o rascunho continua depois que a tela atualiza");
  assert.ok(await page.evaluate(() => window.scrollY) > 100, "atualizar a tela nao joga a pessoa para o topo");
  step("revogar pede segundo clique; a tela atualiza sem perder o rascunho nem a posicao");

  // a atualizacao falha depois de uma acao que deu certo: a tela fica, com aviso, e o rascunho continua
  state.links.push({ id: "l1", label: "Outro", created_at: new Date().toISOString(), last_used_at: null, expires_at: null, revoked_at: null });
  await page.reload().catch(() => {});
  step("(recarregar com rascunho fica a cargo do aviso do proprio navegador)");
} catch (e) {
  for (const p of await browser.pages()) await p.screenshot({ path: DIR + "/shot-falha-nav.png" }).catch(() => {});
  console.error("\nFALHOU:", e.message, "\nerros da pagina:", errors.slice(0, 5), "\nultimas chamadas:", state.calls.slice(-6));
  process.exitCode = 1;
}

if (!process.exitCode) try {
  state.mode = "ok"; state.links.length = 0;
  state.links.push({ id: "l0", label: "Celular da Marina", created_at: new Date().toISOString(), last_used_at: null, expires_at: null, revoked_at: null });
  const page = await newPage();
  await page.goto(base + "/portal/admin.html#cliente/" + CLIENT); await screen(page, "Cliente de Teste");
  await (await page.$("#files")).uploadFile(DIR + "/fixtures/post-01.jpg");
  await page.waitForSelector("#drafts > .upl");
  state.fail.client = 0;                                                             // a proxima leitura do cliente falha
  await click(page, "Revogar"); await click(page, "Confirmar: o link para de abrir");
  await page.waitForFunction(() => { const t = document.getElementById("toast"); return t && !t.hidden && /A tela não foi atualizada/.test(t.textContent); }, { polling: 50 });
  assert.equal(await h1(page), "Cliente de Teste", "a tela continua aberta");
  assert.equal((await page.$$("#drafts > .upl")).length, 1, "o rascunho continua");
  assert.equal(await page.$eval("main", (m) => m.inert || m.hasAttribute("aria-busy")), false, "a tela volta a aceitar cliques");
  await page.evaluate(() => document.querySelector("#toast button").click());
  assert.equal(await page.$eval("#toast", (t) => t.hidden), true, "o aviso de erro fecha no botao");
  step("falha ao atualizar depois de uma acao: a tela fica como estava, com aviso que pode ser fechado");

  // sair e descartar
  await page.click("#brand"); await page.waitForSelector("dialog#guard[open]");
  await click(page, "Sair e descartar"); await screen(page, "Clientes");
  await page.click("button.row"); await screen(page, "Cliente de Teste");
  assert.equal((await page.$$("#drafts > .upl")).length, 0, "descartado de verdade");
  step("Sair e descartar leva para o inicio e limpa os rascunhos");

  // chaves: revogar com segundo clique, na configuracao
  await page.click("#navConfig"); await screen(page, "Configuração");
  await click(page, "Revogar"); await sleep(100);
  assert.equal(state.keys[0].revoked_at, null, "primeiro clique nao revoga");
  await click(page, "Confirmar: a chave para de valer");
  await page.waitForFunction(() => !document.querySelector("main[aria-busy]") && /Revogada/.test(document.querySelector("#app").textContent), { polling: 50 });
  step("revogar chave na configuracao pede segundo clique");

  // sair
  await page.click("#navOut"); await page.waitForSelector("#adminKey");
  assert.equal(await page.evaluate(() => localStorage.getItem("srpost.admin.key")), null);
  assert.deepEqual(errors, [], "sem erros de JavaScript em todo o teste");
  step("Sair apaga a chave e mostra a entrada; nenhum erro de script no caminho");
  console.log("\nTeste de tela da navegacao do painel: tudo certo.");
} catch (e) {
  for (const p of await browser.pages()) await p.screenshot({ path: DIR + "/shot-falha-nav.png" }).catch(() => {});
  console.error("\nFALHOU:", e.message, "\nerros da pagina:", errors.slice(0, 5), "\nultimas chamadas:", state.calls.slice(-6));
  process.exitCode = 1;
}
await browser.close(); server.close();
