// Testes do envio em lote (portal/lote.js). Rodar com: node portal/tests/lote.test.mjs
// O ZIP de teste e montado aqui mesmo, com entradas compactadas e sem compactar, para exercitar o leitor de verdade.
import { createRequire } from "node:module";
import { deflateRawSync } from "node:zlib";
import assert from "node:assert/strict";

const L = createRequire(import.meta.url)("../lote.js");
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// files: [{ name, data (Buffer|string), store?: boolean, nameBytes?: Buffer, utf8?: boolean }]
function makeZip(files, comment = "") {
  const locals = [], central = [];
  let offset = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? "", "utf8");
    const name = f.nameBytes ?? Buffer.from(f.name, "utf8");
    const body = f.store ? data : deflateRawSync(data);
    const flags = f.utf8 === false ? 0 : 0x800, method = f.store ? 0 : 8, crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22), cm = Buffer.from(comment, "utf8");
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(cm.length, 20);
  return new Blob([Buffer.concat([...locals, cd, end, cm])]);
}
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const MP4 = Buffer.concat([Buffer.from("....ftypisom"), Buffer.alloc(4000, 7)]);
const NOW = new Date(2026, 11, 24, 14, 0); // 24/12/2026 14:00, horario local

await test("legenda: hashtags das ultimas linhas viram o campo de hashtags", () => {
  assert.deepEqual(L.splitCaption("Linha um.\n\nLinha dois com #tag no meio.\n\n#a #b\n#c\n\n"), { caption: "Linha um.\n\nLinha dois com #tag no meio.", hashtags: "#a #b #c" });
  assert.deepEqual(L.splitCaption("Só texto"), { caption: "Só texto", hashtags: "" });
  assert.deepEqual(L.splitCaption("#so #tags"), { caption: "", hashtags: "#so #tags" });
  assert.deepEqual(L.splitCaption(""), { caption: "", hashtags: "" });
});

await test("CSV: ponto e virgula, virgula, aspas, quebra de linha dentro da celula e BOM", () => {
  const a = L.parseCsv("\uFEFFarquivo;legenda;data\r\na.jpg;\"Oi; tudo \"\"bem\"\"?\nsegunda linha\";28/12/2026\r\n\r\nb.jpg;;\r\n");
  assert.equal(a.separator, ";");
  assert.deepEqual(a.header, ["arquivo", "legenda", "data"]);
  assert.deepEqual(a.rows, [["a.jpg", "Oi; tudo \"bem\"?\nsegunda linha", "28/12/2026"], ["b.jpg", "", ""]]);
  const b = L.parseCsv("file,caption\nx.png,\"a, b\"\n");
  assert.equal(b.separator, ",");
  assert.deepEqual(b.rows, [["x.png", "a, b"]]);
  assert.deepEqual(L.columnMap(["Arquivo", "Legenda", "Data", "Horário", "Redes", "Título", "coluna qualquer"]), { file: 0, caption: 1, date: 2, time: 3, nets: 4, title: 5 });
});

await test("datas: formatos brasileiros, ISO, hora com h, sem ano e invalidas", () => {
  assert.deepEqual(L.parseWhen("28/12/2026", "18:30", "12:00", NOW), { value: "2026-12-28T18:30" });
  assert.deepEqual(L.parseWhen("28/12/26", "18h30", "12:00", NOW), { value: "2026-12-28T18:30" });
  assert.deepEqual(L.parseWhen("2026-12-28", "9h", "12:00", NOW), { value: "2026-12-28T09:00" });
  assert.deepEqual(L.parseWhen("28/12/2026 18:30:00", "", "12:00", NOW), { value: "2026-12-28T18:30" });
  assert.deepEqual(L.parseWhen("2026-12-28T07:05", "", "12:00", NOW), { value: "2026-12-28T07:05" });
  assert.deepEqual(L.parseWhen("28/12/2026", "", "18:30", NOW), { value: "2026-12-28T18:30" });
  assert.deepEqual(L.parseWhen("28/12/2026", "", "", NOW), { value: "2026-12-28T12:00" });
  assert.deepEqual(L.parseWhen("05/01", "10:00", "", NOW), { value: "2027-01-05T10:00" }, "sem ano: proxima ocorrencia");
  assert.deepEqual(L.parseWhen("26/12", "10:00", "", NOW), { value: "2026-12-26T10:00" });
  assert.deepEqual(L.parseWhen("", "", "", NOW), { value: "" });
  assert.ok(L.parseWhen("31/02/2027", "10:00", "", NOW).error);
  assert.ok(L.parseWhen("28/12/2026", "25:00", "", NOW).error);
  assert.ok(L.parseWhen("", "10:00", "", NOW).error);
  assert.ok(L.parseWhen("amanhã", "", "", NOW).error);
});

await test("agenda em sequencia: um por horario, dia apos dia, pulando o que ja passou", () => {
  assert.deepEqual(L.sequence("2026-12-24", ["18:30", "12:00"], 5, NOW), ["2026-12-24T18:30", "2026-12-25T12:00", "2026-12-25T18:30", "2026-12-26T12:00", "2026-12-26T18:30"]);
  assert.deepEqual(L.sequence("2026-12-30", ["9h"], 3, NOW), ["2026-12-30T09:00", "2026-12-31T09:00", "2027-01-01T09:00"]);
  assert.deepEqual(L.sequence("", ["xx"], 1, NOW), ["2026-12-25T12:00"], "sem data e sem horario valido: hoje ao meio-dia ja passou, vai para amanha");
  assert.deepEqual(L.sequence("2026-12-24", ["14:05"], 1, NOW), ["2026-12-25T14:05"], "menos de 10 minutos a frente nao vale");
  assert.equal(L.sequence("2026-12-24", ["12:00", "12:00", "18:30"], 4, NOW).length, 4);
});

await test("ZIP: le entradas compactadas e sem compactar, com comentario no fim", async () => {
  const zip = makeZip([
    { name: "a.jpg", data: JPG, store: true },
    { name: "b.mp4", data: MP4 },
    { name: "a.txt", data: "Legenda do A.\n\n#um #dois" },
    { name: "pasta/", data: "", store: true },
  ], "comentario do zip");
  const entries = await L.readZip(zip);
  assert.deepEqual(entries.map((e) => e.name), ["a.jpg", "b.mp4", "a.txt", "pasta/"]);
  const a = await entries[0].blob("image/jpeg"), b = await entries[1].blob("video/mp4");
  assert.equal(a.type, "image/jpeg"); assert.deepEqual(Buffer.from(await a.arrayBuffer()), JPG);
  assert.equal(b.size, MP4.length); assert.deepEqual(Buffer.from(await b.arrayBuffer()), MP4);
  assert.equal(await entries[2].text(), "Legenda do A.\n\n#um #dois");
  assert.equal(entries[1].size, MP4.length);
  assert.equal(await entries[0].blob("image/jpeg"), await entries[0].blob("image/jpeg"), "a extracao e guardada");
});

await test("ZIP: arquivo que nao e ZIP, vazio ou com senha devolve mensagem clara", async () => {
  await assert.rejects(L.readZip(new Blob([Buffer.from("isto nao e um zip, e so um texto qualquer bem comprido")])), /não é um ZIP válido/);
  await assert.rejects(L.readZip(new Blob([])), /vazio/);
  const enc = Buffer.from(await makeZip([{ name: "a.jpg", data: JPG, store: true }]).arrayBuffer());
  enc.writeUInt16LE(0x801, enc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8); // marca a entrada como criptografada
  const [e] = await L.readZip(new Blob([enc]));
  await assert.rejects(e.blob("image/jpeg"), /senha/);
});

await test("lote: pasta raiz ignorada, subpasta vira carrossel, lixo do sistema fora, ordem natural", async () => {
  const zip = makeZip([
    { name: "Posts Janeiro/post 10.jpg", data: JPG }, { name: "Posts Janeiro/post 2.jpg", data: JPG }, { name: "Posts Janeiro/post 2.txt", data: "Dois" },
    { name: "Posts Janeiro/Promoção.mp4", data: MP4 }, { name: "Posts Janeiro/promocao.txt", data: "Legenda da promoção\n#promo" },
    { name: "Posts Janeiro/carrossel natal/2.png", data: JPG }, { name: "Posts Janeiro/carrossel natal/1.png", data: JPG }, { name: "Posts Janeiro/carrossel natal/legenda.txt", data: "Carrossel" },
    { name: "Posts Janeiro/unico/foto.webp", data: JPG },
    { name: "Posts Janeiro/.DS_Store", data: "x" }, { name: "__MACOSX/Posts Janeiro/._post 2.jpg", data: "x" }, { name: "Posts Janeiro/Thumbs.db", data: "x" },
    { name: "Posts Janeiro/arte.psd", data: "x" }, { name: "Posts Janeiro/solta.txt", data: "sem par" }, { name: "Posts Janeiro/agenda.csv", data: "arquivo;legenda\n" },
  ]);
  const plan = L.planBatch(await L.readZip(zip));
  assert.deepEqual(plan.items.map((i) => [i.name, i.carousel, i.media.length, i.captionEntry ? i.captionEntry.name.split("/").pop() : null]), [
    ["carrossel natal", true, 2, "legenda.txt"], ["post 2.jpg", false, 1, "post 2.txt"], ["post 10.jpg", false, 1, null], ["Promoção.mp4", false, 1, "promocao.txt"], ["unico", false, 1, null],
  ]);
  assert.deepEqual(plan.items[0].media.map((m) => m.baseName), ["1.png", "2.png"]);
  assert.equal(plan.items[3].media[0].mediaType, "video/mp4");
  assert.equal(plan.csv.name, "Posts Janeiro/agenda.csv");
  assert.deepEqual(plan.ignored, ["arte.psd"]);
  assert.equal(plan.warnings.length, 1); assert.match(plan.warnings[0], /solta\.txt/);
  assert.equal(plan.items[1].title, "post 2");
});

await test("lote: carrossel com mais de 10 midias usa as 10 primeiras e avisa", () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({ name: `serie/${i + 1}.jpg` })).concat([{ name: "solto.jpg" }]);
  const plan = L.planBatch(entries);
  const serie = plan.items.find((i) => i.name === "serie");
  assert.equal(serie.media.length, 10); assert.deepEqual(serie.media.map((m) => m.baseName).slice(0, 3), ["1.jpg", "2.jpg", "3.jpg"]);
  assert.match(plan.warnings[0], /12 mídias/);
});

await test("lote: ZIP de uma pasta so com 2 a 10 midias oferece juntar em carrossel, sem decidir sozinho", async () => {
  const one = L.planBatch([{ name: "carrossel natal/2.jpg" }, { name: "carrossel natal/1.jpg" }, { name: "carrossel natal/10.png" }, { name: "carrossel natal/legenda.txt" }, { name: "__MACOSX/carrossel natal/._1.jpg" }]);
  assert.deepEqual(one.items.map((i) => [i.name, i.carousel]), [["1.jpg", false], ["2.jpg", false], ["10.png", false]], "por padrao, cada midia e um post");
  assert.equal(one.wrapper, "carrossel natal");
  assert.deepEqual([one.merge.name, one.merge.title, one.merge.media.map((m) => m.baseName), one.merge.captionEntry.name], ["carrossel natal", "carrossel natal", ["1.jpg", "2.jpg", "10.png"], "carrossel natal/legenda.txt"]);
  assert.equal(L.planBatch(Array.from({ length: 11 }, (_, i) => ({ name: `mes/${i + 1}.jpg` }))).merge, null, "mais de 10 midias nao cabe em um carrossel");
  assert.equal(L.planBatch([{ name: "mes/1.jpg" }]).merge, null, "uma midia so nao e carrossel");
  assert.equal(L.planBatch([{ name: "mes/1.jpg" }, { name: "mes/2.jpg" }, { name: "mes/1.txt" }]).merge, null, "legenda por arquivo indica posts separados");
  assert.equal(L.planBatch([{ name: "mes/1.jpg" }, { name: "mes/2.jpg" }, { name: "mes/agenda.csv" }]).merge, null, "planilha indica posts separados");
  assert.equal(L.planBatch([{ name: "mes/1.jpg" }, { name: "mes/serie/1.jpg" }, { name: "mes/serie/2.jpg" }]).merge, null, "com subpasta, a estrutura ja diz o que e carrossel");
  const loose = L.planBatch([{ name: "1.jpg" }, { name: "2.jpg" }]);
  assert.deepEqual([loose.wrapper, loose.merge], [null, null], "midias soltas na raiz: nada a oferecer");
});

await test("lote: nome com acento gravado em outra codificacao continua casando com a legenda", async () => {
  const win = (s) => Buffer.from(s, "latin1"); // ZIP do Windows: nome fora de UTF-8 e sem o marcador
  const zip = makeZip([{ name: "", nameBytes: win("promoção.jpg"), utf8: false, data: JPG }, { name: "", nameBytes: win("promoção.txt"), utf8: false, data: win("Legenda em ANSI: ação"), store: true }]);
  const plan = L.planBatch(await L.readZip(zip));
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].name, "promoção.jpg");
  assert.equal(await plan.items[0].captionEntry.text(), "Legenda em ANSI: ação");
});

await test("planilha: casa por nome com e sem extensao, define a ordem e preenche os campos", () => {
  const plan = L.planBatch([{ name: "b.jpg" }, { name: "a.jpg" }, { name: "a.mp4" }, { name: "série/1.jpg" }, { name: "série/2.jpg" }, { name: "z.jpg" }]);
  const csv = "arquivo;legenda;hashtags;link;data;hora;formato;redes;titulo;story;local_id;local\n"
    + "serie;Carrossel\\ncom quebra;#c;;30/12/2026;;;ambos;Série;;123456;Loja Centro\n"
    + "a.mp4;Vídeo;#v;https://utmbuilder.com.br;28/12/2026;18h30;reel;tiktok;;não;;\n"
    + "b;Foto B;;;31/02/2027;10:00;banner;orkut;;sim;abc;\n"
    + "nao-existe.jpg;x;;;;;;;;;;\n";
  const r = L.applyCsv(plan.items, csv, { defaultTime: "12:00", now: NOW });
  assert.deepEqual(r.items.map((i) => i.name), ["série", "a.mp4", "b.jpg", "a.jpg", "z.jpg"]);
  assert.equal(r.matched, 3);
  assert.deepEqual(r.items[0].preset, { caption: "Carrossel\ncom quebra", hashtags: "#c", title: "Série", when: "2026-12-30T12:00", platforms: ["instagram", "tiktok"], locId: "123456", locName: "Loja Centro" });
  assert.deepEqual(r.items[1].preset, { caption: "Vídeo", hashtags: "#v", link: "https://utmbuilder.com.br", when: "2026-12-28T18:30", format: "reel", platforms: ["tiktok"], story: false });
  assert.deepEqual(r.items[2].preset, { caption: "Foto B", hashtags: "", story: true });
  assert.equal(r.items[3].preset, undefined);
  assert.equal(r.warnings.length, 5);
  assert.match(r.warnings.join("\n"), /data inválida/); assert.match(r.warnings.join("\n"), /formato não reconhecido/); assert.match(r.warnings.join("\n"), /rede não reconhecida/);
  assert.match(r.warnings.join("\n"), /só números/); assert.match(r.warnings.join("\n"), /nao-existe\.jpg/);
});

await test("planilha sem a coluna arquivo e ignorada com aviso; modelo de planilha e valido", () => {
  const items = L.planBatch([{ name: "a.jpg" }]).items;
  const r = L.applyCsv(items, "legenda;data\nOi;28/12/2026\n", {});
  assert.equal(r.items, items); assert.match(r.warnings[0], /coluna arquivo/);
  const t = L.parseCsv(L.csvTemplate());
  assert.deepEqual(L.columnMap(t.header), { file: 0, caption: 1, hashtags: 2, link: 3, date: 4, time: 5, format: 6, nets: 7, title: 8 });
  assert.equal(t.rows.length, 3);
});

console.log(`\n${passed} testes passaram.`);
