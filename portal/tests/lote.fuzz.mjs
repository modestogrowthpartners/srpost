// Rodadas aleatorias do envio em lote (portal/lote.js): cada rodada monta um ZIP diferente, com nomes dificeis,
// pastas, legendas, planilha em varios formatos e arquivos a ignorar, e confere o resultado contra o que foi montado.
// Rodar com: node portal/tests/lote.fuzz.mjs [rodadas=100] [semente=20261224]
// Uma falha mostra a rodada e a semente, para repetir exatamente o mesmo caso.
import { createRequire } from "node:module";
import { deflateRawSync } from "node:zlib";
import assert from "node:assert/strict";

const L = createRequire(import.meta.url)("../lote.js");
const ROUNDS = Number(process.argv[2] || 100), SEED = Number(process.argv[3] || 20261224);

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function makeZip(files, comment = "") {
  const locals = [], central = [];
  let offset = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? "", "utf8"), name = Buffer.from(f.name, "utf8");
    const body = f.store ? data : deflateRawSync(data), method = f.store ? 0 : 8, crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const extra = f.extra ? Buffer.from([0x55, 0x54, 5, 0, 1, 1, 2, 3, 4]) : Buffer.alloc(0); // campo extra de data, como o zip do sistema grava
    lh.writeUInt16LE(extra.length, 28);
    locals.push(lh, name, extra, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + extra.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22), cm = Buffer.from(comment, "utf8");
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(cm.length, 20);
  return new Blob([Buffer.concat([...locals, cd, end, cm])]);
}

const WORDS = ["promoção", "post", "vídeo", "ação de natal", "Oferta Especial", "reel", "Story", "bastidores", "antes x depois", "v1.2 final", "FOTO", "capa_nova", "lançamento", "日本語", "café ☕", "100% algodão", "dia-a-dia", "São João (2026)", "a&b", "ñandú"];
const MEDIA_EXT = ["jpg", "JPG", "jpeg", "png", "PNG", "webp", "mp4", "MP4", "mov"], JUNK_EXT = ["psd", "pdf", "gif", "ai", "docx", "heic"];
const NOW = new Date(2026, 11, 24, 14, 0);
const natural = (a, b) => String(a).localeCompare(String(b), "pt-BR", { numeric: true, sensitivity: "base" });
const pad = (n) => String(n).padStart(2, "0");

function round(n) {
  const R = rng(SEED + n * 7919), int = (a, b) => a + Math.floor(R() * (b - a + 1)), pick = (list) => list[Math.floor(R() * list.length)], chance = (p) => R() < p;
  const used = new Set();
  const fresh = () => { // nome unico mesmo depois de tirar acento, espaco e pontuacao (senao o par certo fica ambiguo)
    for (;;) {
      const name = `${pick(WORDS)}${chance(0.7) ? pick([" ", "-", "_", ""]) + int(1, 40) : ""}`;
      const k = L.keyOf(name), lk = L.looseKey(name);
      if (used.has(k) || used.has("l:" + lk)) continue;
      used.add(k); used.add("l:" + lk); return name;
    }
  };
  const vary = (name) => pick([name, name.toUpperCase(), name.toLowerCase(), name.normalize("NFD").replace(/[\u0300-\u036f]/g, ""), name.replace(/[ _-]+/g, "-"), name.replace(/[ _-]+/g, " ")]);
  const text = () => Array.from({ length: int(1, 4) }, () => pick(["Legenda de teste.", "Olá, mundo: ação!", "Linha com #tag no meio.", "Preço: R$ 10,00; só hoje.", "\"Aspas\" e vírgulas, aqui.", ""])).join(pick(["\n", "\r\n", "\n\n"])) + (chance(0.5) ? "\n\n#um #dois" : "");
  const wrap = chance(0.5) ? pick(["Posts Janeiro", "lote", "Entrega 01 - cliente"]) + "/" : "";
  const files = [], expect = new Map(), ignored = [];
  const add = (path, data, extra = {}) => { const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8"); files.push({ name: wrap + path, data: buf, store: chance(0.4), extra: chance(0.3), ...extra }); return buf; };
  const bytes = () => Buffer.from(Array.from({ length: int(8, 2500) }, () => int(0, 255)));

  for (let i = int(0, 9); i > 0; i--) { // midias soltas
    const stem = fresh(), base = `${stem}.${pick(MEDIA_EXT)}`, item = { name: base, ref: stem, carousel: false, media: [{ base, data: add(base, bytes()) }], caption: null };
    if (chance(0.5)) { item.caption = text(); add(`${vary(stem)}.txt`, (chance(0.2) ? "\uFEFF" : "") + item.caption); }
    expect.set(base, item);
  }
  for (let f = int(0, 3); f > 0; f--) { // pastas: viram carrossel com 2 a 10 midias
    const dir = fresh(), count = int(1, 13), item = { name: dir, ref: dir, carousel: count > 1, media: [], caption: null, total: count };
    const sub = chance(0.2) ? "fotos/" : "";
    for (let m = 1; m <= count; m++) { const base = `${chance(0.5) ? m : "slide " + m}.${pick(["jpg", "png", "JPG", "mp4"])}`; item.media.push({ base, path: `${dir}/${sub}${base}`, data: add(`${dir}/${sub}${base}`, bytes()) }); }
    item.media.sort((a, b) => natural(a.path, b.path)); item.media = item.media.slice(0, 10);
    const how = int(0, 3);
    if (how === 1) { item.caption = text(); add(`${dir}/legenda.txt`, item.caption); }
    else if (how === 2) { item.caption = text(); add(`${dir}/${vary(dir)}.txt`, item.caption); }
    else if (how === 3) { item.caption = text(); add(`${vary(dir)}.txt`, item.caption); }
    expect.set(dir, item);
  }
  for (let j = int(0, 3); j > 0; j--) { const base = `${fresh()}.${pick(JUNK_EXT)}`; add(base, "x"); ignored.push(base); }
  // Uma pasta sozinha na raiz do ZIP e tratada como a pasta que embrulha o lote (caso coberto no teste fixo).
  // Aqui a estrutura precisa ser inequivoca: garante algo fora dela.
  if (!wrap && expect.size === 1 && [...expect.values()][0].total && !ignored.length) {
    const stem = fresh(), base = `${stem}.jpg`; expect.set(base, { name: base, ref: stem, carousel: false, media: [{ base, data: add(base, bytes()) }], caption: null });
  }
  if (chance(0.4)) { add(".DS_Store", "x"); files.push({ name: `__MACOSX/${wrap}._lixo.jpg`, data: Buffer.from("x"), store: true }); add("Thumbs.db", "x"); add("pasta-vazia/desktop.ini", "x"); }

  // planilha: parte dos criativos, em ordem propria, com referencias escritas de jeitos diferentes
  const names = [...expect.keys()], rows = [];
  let csvName = null;
  if (names.length && chance(0.65)) {
    const sep = pick([";", ",", "\t"]), q = (v) => (/[";,\t\n\r]/.test(v) || chance(0.2) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const chosen = names.filter(() => chance(0.6)).sort(() => R() - 0.5), header = ["arquivo", "legenda", "hashtags", "link", "data", "hora", "formato", "redes", "titulo"];
    const lines = [chance(0.5) ? header.map((h) => pick([h, h.toUpperCase(), h[0].toUpperCase() + h.slice(1)])) : header];
    chosen.forEach((name, i) => {
      const it = expect.get(name), d = int(1, 28), mo = int(1, 12), y = int(2027, 2028), h = int(0, 23), mi = pick([0, 5, 30, 45]);
      const dateText = pick([`${pad(d)}/${pad(mo)}/${y}`, `${d}/${mo}/${y}`, `${y}-${pad(mo)}-${pad(d)}`, `${pad(d)}.${pad(mo)}.${y}`]);
      const timeText = pick([`${pad(h)}:${pad(mi)}`, `${h}h${pad(mi)}`, `${pad(h)}:${pad(mi)}:00`, ""]);
      const row = { ref: pick([it.name, it.ref, vary(it.ref), `${wrap}${it.name}`, it.name.toUpperCase()]), title: `T${n}-${i}`, caption: chance(0.6) ? `Planilha ${i}; com "aspas"` : "",
        when: `${y}-${pad(mo)}-${pad(d)}T${timeText ? `${pad(h)}:${pad(mi)}` : "09:00"}`, format: pick(["feed", "reel", "story", "Reels", "STORY", ""]), nets: pick(["instagram", "tiktok", "ambos", "IG e TikTok", ""]) };
      rows.push({ name, ...row });
      lines.push([row.ref, row.caption, chance(0.3) ? "#planilha" : "", "", dateText, timeText, row.format, row.nets, row.title]);
    });
    let csv = lines.map((l) => l.map(q).join(sep)).join(chance(0.5) ? "\r\n" : "\n") + (chance(0.5) ? "\n" : "");
    const latin = !/[^\u0000-\u00ff]/.test(csv) && chance(0.4);
    csvName = pick(["agenda.csv", "Planilha de Posts.CSV", "legendas.csv"]);
    add(csvName, latin ? Buffer.from(csv, "latin1") : Buffer.from((chance(0.5) ? "\uFEFF" : "") + csv, "utf8"));
  }
  files.sort(() => R() - 0.5);
  return { files, expect, ignored, rows, csvName, wrap };
}

async function check(n) {
  const g = round(n);
  const entries = await L.readZip(makeZip(g.files, n % 5 === 0 ? "comentário no fim do zip" : ""));
  assert.equal(entries.length, g.files.length, "todas as entradas lidas");
  const plan = L.planBatch(entries);
  assert.deepEqual(plan.items.map((i) => i.name).sort(), [...g.expect.keys()].sort(), "um criativo por midia solta e um por pasta");
  assert.deepEqual(plan.items.map((i) => i.name), [...g.expect.keys()].sort(natural), "ordem natural dos nomes");
  assert.deepEqual([...plan.ignored].sort(), g.ignored.map((x) => x).sort(), "so os formatos nao aceitos ficam de fora, sem os arquivos de sistema");
  assert.equal(Boolean(plan.csv), Boolean(g.csvName), "planilha encontrada");
  for (const it of plan.items) {
    const want = g.expect.get(it.name);
    assert.equal(it.carousel, want.carousel, `carrossel: ${it.name}`);
    assert.deepEqual(it.media.map((m) => m.baseName), want.media.map((m) => m.base), `midias na ordem: ${it.name}`);
    for (let i = 0; i < it.media.length; i++) {
      const blob = await it.media[i].blob(it.media[i].mediaType);
      assert.ok(Buffer.from(await blob.arrayBuffer()).equals(want.media[i].data), `conteudo intacto: ${it.name} / ${want.media[i].base}`);
      assert.ok(/^(image|video)\//.test(blob.type), "tipo de midia definido");
    }
    if (want.caption === null) assert.equal(it.captionEntry, null, `sem legenda: ${it.name}`);
    else assert.equal(await it.captionEntry.text(), want.caption.replace(/\r\n?/g, "\n"), `legenda certa: ${it.name}`);
  }
  const big = [...g.expect.values()].filter((x) => x.total > 10);
  assert.equal(plan.warnings.filter((w) => /carrossel aceita até/.test(w)).length, big.length, "aviso para pasta com mais de 10 midias");
  if (plan.csv) {
    const r = L.applyCsv(plan.items, await plan.csv.text(), { defaultTime: "09:00", now: NOW });
    assert.deepEqual(r.warnings, [], "planilha valida nao gera aviso");
    assert.equal(r.matched, g.rows.length, "todas as linhas casaram");
    const rest = plan.items.map((i) => i.name).filter((x) => !g.rows.some((row) => row.name === x));
    assert.deepEqual(r.items.map((i) => i.name), [...g.rows.map((row) => row.name), ...rest], "ordem da planilha e, depois, o restante por nome");
    for (const row of g.rows) {
      const p = r.items.find((i) => i.name === row.name).preset;
      assert.equal(p.title, row.title, `linha no criativo certo: ${row.ref} -> ${row.name}`);
      assert.equal(p.caption, row.caption, "legenda da planilha");
      assert.equal(p.when, row.when, `data e hora: ${row.name}`);
      assert.equal(p.format, { feed: "feed", reel: "reel", reels: "reel", story: "story" }[row.format.toLowerCase()], "formato");
      assert.deepEqual(p.platforms, { instagram: ["instagram"], tiktok: ["tiktok"], ambos: ["instagram", "tiktok"], "IG e TikTok": ["instagram", "tiktok"] }[row.nets], "redes");
    }
    for (const name of rest) assert.equal(r.items.find((i) => i.name === name).preset, undefined, "quem nao esta na planilha fica sem preenchimento");
  }
  return { files: g.files.length, items: plan.items.length, csv: g.rows.length };
}

let files = 0, items = 0, rowsTotal = 0;
for (let n = 1; n <= ROUNDS; n++) {
  try { const r = await check(n); files += r.files; items += r.items; rowsTotal += r.csv; }
  catch (e) { console.error(`FALHOU na rodada ${n} (semente ${SEED}): ${e.message}\n`, e.actual !== undefined ? { obtido: e.actual, esperado: e.expected } : ""); process.exit(1); }
}
console.log(`${ROUNDS} rodadas passaram: ${files} arquivos em ZIP, ${items} criativos montados, ${rowsTotal} linhas de planilha conferidas (semente ${SEED}).`);
