// Envio em lote do painel: abre um ZIP no proprio navegador (sem biblioteca e sem servidor), junta cada midia
// com a legenda (arquivo .txt de mesmo nome ou planilha CSV dentro do ZIP) e monta a agenda em sequencia.
// Nada aqui chama a API: o painel usa o resultado para preencher os criativos antes do envio.
//   Arquivos soltos no ZIP        um criativo por arquivo (imagem vira post no feed, video vira Reel)
//   Subpasta com 2 a 10 midias    um carrossel
//   nome.txt ao lado de nome.jpg  legenda daquele criativo (hashtags na ultima linha viram o campo de hashtags)
//   planilha .csv                 colunas arquivo, legenda, hashtags, link, data, hora, formato, redes, titulo
(function (root) {
  "use strict";

  var MEDIA = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", mov: "video/quicktime" };
  var MAX_CAROUSEL = 10;

  // ---------- texto ----------
  // UTF-8; se os bytes nao forem UTF-8 validos, Windows-1252 (CSV e TXT salvos pelo Excel e pelo Bloco de Notas antigos).
  function decodeText(bytes) {
    var t;
    try { t = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch (e) { t = new TextDecoder("windows-1252").decode(bytes); }
    return t.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  }
  function plain(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  // Chaves de comparacao de nomes. A exata tira acento, espaco e pontuacao: "Promoção 1.jpg" casa com "promocao-1.txt".
  // A frouxa joga fora tudo que nao e letra simples ou numero: serve para o nome que o ZIP do Windows gravou com o
  // acento trocado, que so assim casa com o que foi digitado na planilha.
  function keyOf(name) {
    var k = plain(name).replace(/[^a-z0-9]+/g, "");
    return k || String(name == null ? "" : name).toLowerCase().trim();
  }
  function looseKey(name) {
    var s = String(name == null ? "" : name).toLowerCase();
    return s.replace(/[^a-z0-9]+/g, "") || s.trim();
  }
  function sameName(a, b) { return keyOf(a) === keyOf(b) || looseKey(a) === looseKey(b); }
  function stem(name) { return String(name).replace(/\.[^.\/]+$/, ""); }
  function extOf(name) { var m = /\.([^.\/]+)$/.exec(String(name)); return m ? m[1].toLowerCase() : ""; }
  function natural(a, b) { return String(a).localeCompare(String(b), "pt-BR", { numeric: true, sensitivity: "base" }); }
  function cleanTitle(text) { return String(text).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80); }
  function titleFrom(name) { return cleanTitle(stem(name)); }

  // Legenda de um .txt: o texto inteiro. Se as ultimas linhas so tiverem hashtags, elas vao para o campo de hashtags.
  function splitCaption(text) {
    var lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n"), tags = [];
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    while (lines.length) {
      var last = lines[lines.length - 1].trim();
      if (!last) { lines.pop(); continue; }
      var parts = last.split(/\s+/);
      if (!parts.every(function (p) { return /^#[^\s#]+$/.test(p); })) break;
      tags = parts.concat(tags); lines.pop();
    }
    while (lines.length && !lines[0].trim()) lines.shift();
    return { caption: lines.join("\n").trim(), hashtags: tags.join(" ") };
  }

  // ---------- CSV ----------
  function parseCsv(text) {
    var src = String(text == null ? "" : text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    var firstLine = src.split("\n")[0] || "", counts = { ";": 0, ",": 0, "\t": 0 }, inQ = false, i, ch;
    for (i = 0; i < firstLine.length; i++) { ch = firstLine[i]; if (ch === '"') inQ = !inQ; else if (!inQ && ch in counts) counts[ch]++; }
    var sep = counts[";"] >= counts[","] && counts[";"] >= counts["\t"] && counts[";"] > 0 ? ";" : counts["\t"] > counts[","] ? "\t" : ",";
    var rows = [], row = [], cell = "", quoted = false;
    for (i = 0; i < src.length; i++) {
      ch = src[i];
      if (quoted) {
        if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (c) { return c.trim() !== ""; }); });
    return { separator: sep, header: rows.length ? rows[0].map(function (h) { return h.trim(); }) : [], rows: rows.slice(1) };
  }

  var COLUMNS = {
    file: ["arquivo", "arquivos", "file", "filename", "nomedoarquivo", "midia", "pasta"],
    caption: ["legenda", "caption", "texto", "copy"],
    hashtags: ["hashtags", "hashtag", "tags"],
    link: ["link", "url", "linkdopost"],
    title: ["titulo", "title", "titulointerno"],
    date: ["data", "date", "dia"],
    time: ["hora", "horario", "time"],
    when: ["datahora", "dataehora", "datetime", "quando", "agendamento", "publicacao"],
    format: ["formato", "format", "tipo"],
    nets: ["redes", "rede", "plataformas", "plataforma", "platforms"],
    story: ["story", "stories", "subirnostory"],
    locationId: ["localid", "locationid", "iddolocal", "idlocal"],
    locationName: ["local", "localnome", "nomedolocal", "locationname", "localizacao"],
    ai: ["ia", "ai", "geradoporia"],
  };
  function columnMap(header) {
    var map = {}, used = {};
    header.forEach(function (h, idx) {
      var k = plain(h).replace(/[^a-z0-9]+/g, "");
      Object.keys(COLUMNS).some(function (field) {
        if (map[field] != null || used[idx] || COLUMNS[field].indexOf(k) < 0) return false;
        map[field] = idx; used[idx] = true; return true;
      });
    });
    return map;
  }
  function parseBool(v) {
    var s = plain(v).trim();
    if (!s) return null;
    if (["sim", "s", "yes", "y", "true", "1", "x", "verdadeiro"].indexOf(s) >= 0) return true;
    if (["nao", "n", "no", "false", "0", "falso"].indexOf(s) >= 0) return false;
    return null;
  }
  function parseNets(v) {
    var s = plain(v);
    if (!s.trim()) return null;
    if (/ambos|ambas|todas|todos|duas|both|all/.test(s)) return ["instagram", "tiktok"];
    var out = [];
    if (/instagram|insta|\big\b/.test(s)) out.push("instagram");
    if (/tiktok|tik tok|\btt\b/.test(s)) out.push("tiktok");
    return out.length ? out : null;
  }
  function parseFormat(v) {
    var s = plain(v).trim();
    if (!s) return null;
    if (/story|stories/.test(s)) return "story";
    if (/reel|video/.test(s)) return "reel";
    if (/feed|post|foto|imagem|carrossel|carousel/.test(s)) return "feed";
    return null;
  }

  // ---------- datas ----------
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function localStamp(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function parseTime(v) {
    var m = /^(\d{1,2})(?:\s*[:h.]\s*(\d{2}))?(?::\d{2})?\s*h?$/i.exec(String(v == null ? "" : v).trim());
    if (!m) return null;
    var h = Number(m[1]), mi = m[2] ? Number(m[2]) : 0;
    return h > 23 || mi > 59 ? null : pad(h) + ":" + pad(mi);
  }
  function parseDate(v, now) {
    var s = String(v == null ? "" : v).trim(), m, y, mo, d;
    now = now || new Date();
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{4}|\d{2}))?$/.exec(s))) {
      d = +m[1]; mo = +m[2];
      if (m[3]) y = m[3].length === 2 ? 2000 + Number(m[3]) : +m[3];
      else { y = now.getFullYear(); if (new Date(y, mo - 1, d, 23, 59).getTime() < now.getTime() - 86400000) y++; } // sem ano: a proxima vez que essa data chega
    } else return null;
    var t = new Date(y, mo - 1, d);
    if (t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d) return null;
    return y + "-" + pad(mo) + "-" + pad(d);
  }
  // Aceita "28/12/2026" + "18:30", "28/12/2026 18:30", "2026-12-28T18:30" e variacoes. Devolve o valor de um
  // campo datetime-local (horario do computador de quem envia) ou { error }.
  function parseWhen(dateText, timeText, defaultTime, now) {
    var ds = String(dateText == null ? "" : dateText).trim(), ts = String(timeText == null ? "" : timeText).trim();
    if (!ds && !ts) return { value: "" };
    if (ds && !ts) {
      var parts = ds.split(/[T\s]+/);
      if (parts.length >= 2) { ds = parts[0]; ts = parts.slice(1).join(" "); }
    }
    if (!ds) return { error: "hora sem data" };
    var date = parseDate(ds, now);
    if (!date) return { error: "data inválida: " + ds };
    var time = ts ? parseTime(ts) : (parseTime(defaultTime) || "12:00");
    if (!time) return { error: "hora inválida: " + ts };
    return { value: date + "T" + time };
  }
  // Agenda em sequencia: a partir do primeiro dia, um criativo em cada horario, dia apos dia. Pula o que ja passou.
  function sequence(startDate, times, count, now) {
    now = now || new Date();
    var list = (times || []).map(parseTime).filter(Boolean).filter(function (t, i, a) { return a.indexOf(t) === i; }).sort();
    if (!list.length) list = ["12:00"];
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startDate || "")), out = [];
    var base = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
    for (var day = 0; out.length < count && day < 3660; day++) {
      for (var j = 0; j < list.length && out.length < count; j++) {
        var hm = list[j].split(":");
        var slot = new Date(base.getFullYear(), base.getMonth(), base.getDate() + day, +hm[0], +hm[1]);
        if (slot.getTime() < now.getTime() + 10 * 60000) continue;
        out.push(localStamp(slot));
      }
    }
    return out;
  }

  // ---------- ZIP ----------
  function u16(v, o) { return v.getUint16(o, true); }
  function u32(v, o) { return v.getUint32(o, true); }
  function u64(v, o) { return Number(v.getBigUint64(o, true)); }
  function bytesOf(file, start, end) { return file.slice(start, end).arrayBuffer(); }
  function decodeName(bytes, utf8) {
    if (utf8) return new TextDecoder("utf-8").decode(bytes);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch (e) { return new TextDecoder("windows-1252").decode(bytes); }
  }

  // Le o indice do ZIP (diretorio central) sem carregar o arquivo inteiro na memoria. Cada entrada sabe
  // extrair o proprio conteudo depois, sob demanda.
  function readZip(file) {
    if (!file || !file.size) return Promise.reject(new Error("O arquivo está vazio."));
    var tail = Math.min(file.size, 65535 + 22 + 20);
    return bytesOf(file, file.size - tail, file.size).then(function (buf) {
      var v = new DataView(buf), eocd = -1, i;
      for (i = buf.byteLength - 22; i >= 0; i--) if (u32(v, i) === 0x06054b50) { eocd = i; break; }
      if (eocd < 0) throw new Error("Este arquivo não é um ZIP válido.");
      var dir = { count: u16(v, eocd + 10), size: u32(v, eocd + 12), offset: u32(v, eocd + 16) };
      if (dir.count !== 0xFFFF && dir.size !== 0xFFFFFFFF && dir.offset !== 0xFFFFFFFF) return dir;
      var loc = eocd - 20;
      if (loc < 0 || u32(v, loc) !== 0x07064b50) throw new Error("ZIP grande demais ou com índice inválido.");
      var at = u64(v, loc + 8);
      return bytesOf(file, at, at + 56).then(function (b2) {
        var r = new DataView(b2);
        if (b2.byteLength < 56 || u32(r, 0) !== 0x06064b50) throw new Error("ZIP grande demais ou com índice inválido.");
        return { count: u64(r, 32), size: u64(r, 40), offset: u64(r, 48) };
      });
    }).then(function (dir) {
      if (dir.offset + dir.size > file.size) throw new Error("ZIP incompleto: o arquivo parece ter sido cortado.");
      return bytesOf(file, dir.offset, dir.offset + dir.size);
    }).then(function (buf) {
      var v = new DataView(buf), all = new Uint8Array(buf), p = 0, out = [];
      while (p + 46 <= buf.byteLength && u32(v, p) === 0x02014b50) {
        var flags = u16(v, p + 8), method = u16(v, p + 10), csize = u32(v, p + 20), usize = u32(v, p + 24);
        var nlen = u16(v, p + 28), xlen = u16(v, p + 30), clen = u16(v, p + 32), offset = u32(v, p + 42);
        var x = p + 46 + nlen, xend = x + xlen;
        while (x + 4 <= xend) {
          var id = u16(v, x), len = u16(v, x + 2), q = x + 4;
          if (id === 1) { // campos ZIP64, na ordem em que faltam
            if (usize === 0xFFFFFFFF && q + 8 <= xend) { usize = u64(v, q); q += 8; }
            if (csize === 0xFFFFFFFF && q + 8 <= xend) { csize = u64(v, q); q += 8; }
            if (offset === 0xFFFFFFFF && q + 8 <= xend) { offset = u64(v, q); q += 8; }
          }
          x += 4 + len;
        }
        out.push(entry(file, { name: decodeName(all.subarray(p + 46, p + 46 + nlen), (flags & 0x800) !== 0), flags: flags, method: method, csize: csize, size: usize, offset: offset }));
        p += 46 + nlen + xlen + clen;
      }
      return out;
    });
  }
  function entry(file, e) {
    var cache = {};
    e.dir = /\/$/.test(e.name);
    // Conteudo da entrada como Blob do tipo pedido. Guarda o resultado: a previa e o envio usam a mesma extracao.
    e.blob = function (type) {
      type = type || "application/octet-stream";
      if (cache[type]) return cache[type];
      if (e.flags & 1) return Promise.reject(new Error("O ZIP tem senha. Envie um ZIP sem senha."));
      cache[type] = bytesOf(file, e.offset, e.offset + 30).then(function (buf) {
        var v = new DataView(buf);
        if (buf.byteLength < 30 || u32(v, 0) !== 0x04034b50) throw new Error("ZIP corrompido em " + e.name + ".");
        var start = e.offset + 30 + u16(v, 26) + u16(v, 28), raw = file.slice(start, start + e.csize);
        if (e.method === 0) return raw.slice(0, raw.size, type);
        if (e.method !== 8) throw new Error("Compactação não aceita em " + e.name + ". Gere o ZIP de novo pelo próprio sistema (Windows: Enviar para > Pasta compactada).");
        if (typeof DecompressionStream === "undefined") throw new Error("Este navegador não abre ZIP compactado. Atualize o Chrome, o Edge, o Firefox ou o Safari.");
        return new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob().then(function (b) { return b.slice(0, b.size, type); });
      });
      cache[type].catch(function () { delete cache[type]; });
      return cache[type];
    };
    e.release = function () { cache = {}; }; // solta o conteudo extraido depois do envio
    e.text = function () { return e.blob("text/plain").then(function (b) { return b.arrayBuffer(); }).then(function (buf) { return decodeText(new Uint8Array(buf)); }); };
    return e;
  }

  // ---------- montagem do lote ----------
  // Recebe as entradas do ZIP (so precisa de `name`) e devolve os criativos na ordem dos nomes:
  //   items: [{ name, title, ref, carousel, media: [entry], captionEntry }]   (ref: nome sem extensao, ou o nome da pasta)
  //   csv: entrada da planilha (ou null), ignored: nomes fora dos formatos aceitos, warnings: avisos para o time
  function planBatch(entries) {
    var files = (entries || []).filter(function (e) { return e && e.name && !/\/$/.test(e.name); }).map(function (e) {
      return { e: e, path: String(e.name).replace(/\\/g, "/").replace(/^\/+/, "") };
    }).filter(function (f) {
      var segs = f.path.split("/"), base = segs[segs.length - 1];
      return segs.indexOf("__MACOSX") < 0 && base.charAt(0) !== "." && !/^(thumbs\.db|desktop\.ini)$/i.test(base);
    });
    // ZIP de uma pasta inteira: tudo fica dentro de uma pasta so. Ela nao conta como carrossel (o caso comum e a
    // pasta com os posts do mes). O nome dela vai em `wrapper`, para o painel oferecer juntar tudo em um carrossel
    // quando a pasta tiver so de 2 a 10 midias.
    var wrapper = null;
    if (files.length && files.every(function (f) { return f.path.indexOf("/") > 0; })) {
      var top = files[0].path.split("/")[0];
      if (files.every(function (f) { return f.path.split("/")[0] === top; })) { files.forEach(function (f) { f.path = f.path.slice(top.length + 1); }); wrapper = top; }
    }
    var singles = [], folders = {}, texts = [], csvs = [], ignored = [], warnings = [];
    files.forEach(function (f) {
      var segs = f.path.split("/"), base = segs[segs.length - 1], dir = segs.length > 1 ? segs[0] : "", ext = extOf(base);
      var rec = { e: f.e, base: base, dir: dir, ext: ext, path: f.path };
      if (MEDIA[ext]) { rec.e.mediaType = MEDIA[ext]; rec.e.baseName = base; if (dir) (folders[dir] = folders[dir] || []).push(rec); else singles.push(rec); }
      else if (ext === "txt") texts.push(rec);
      else if (ext === "csv") csvs.push(rec);
      else ignored.push(f.path);
    });
    csvs.sort(function (a, b) { return (a.dir ? 1 : 0) - (b.dir ? 1 : 0) || natural(a.path, b.path); });
    if (csvs.length > 1) warnings.push("O ZIP tem mais de uma planilha CSV. Usei " + csvs[0].path + ".");
    var textAt = function (dir, name) {
      var here = texts.filter(function (t) { return t.dir === dir; });
      return here.filter(function (t) { return keyOf(stem(t.base)) === keyOf(name); })[0] || here.filter(function (t) { return looseKey(stem(t.base)) === looseKey(name); })[0] || null;
    };
    var items = [];
    singles.forEach(function (m) {
      var t = textAt("", stem(m.base));
      items.push({ name: m.base, title: titleFrom(m.base), ref: stem(m.base), carousel: false, media: [m.e], captionEntry: t ? t.e : null });
    });
    Object.keys(folders).forEach(function (dir) {
      var media = folders[dir].sort(function (a, b) { return natural(a.path, b.path); });
      var inside = texts.filter(function (t) { return t.dir === dir; });
      var t = inside.filter(function (x) { return /^legenda\.txt$/i.test(x.base); })[0] || inside.filter(function (x) { return sameName(stem(x.base), dir); })[0]
        || (inside.length === 1 ? inside[0] : null) || textAt("", dir);
      if (media.length > MAX_CAROUSEL) {
        warnings.push("A pasta " + dir + " tem " + media.length + " mídias. O carrossel aceita até " + MAX_CAROUSEL + ": usei as " + MAX_CAROUSEL + " primeiras.");
        media = media.slice(0, MAX_CAROUSEL);
      }
      items.push({ name: dir, title: cleanTitle(dir), ref: dir, carousel: media.length > 1, media: media.map(function (m) { return m.e; }), captionEntry: t ? t.e : null });
    });
    items.sort(function (a, b) { return natural(a.name, b.name); });
    var paired = {};
    items.forEach(function (it) { if (it.captionEntry) paired[it.captionEntry.name] = true; });
    var loose = texts.filter(function (t) { return !paired[t.e.name]; }).map(function (t) { return t.path; });
    if (loose.length) warnings.push("Legenda sem mídia de mesmo nome: " + loose.slice(0, 6).join(", ") + (loose.length > 6 ? " e mais " + (loose.length - 6) : "") + ".");
    // Pasta unica com 2 a 10 midias soltas e mais nada: pode ser um carrossel. Quem decide e o time, na tela.
    var merge = null;
    if (wrapper && !csvs.length && items.length >= 2 && items.length <= MAX_CAROUSEL && items.every(function (it) { return !it.carousel && it.media.length === 1 && !it.captionEntry; })) {
      var own = texts.filter(function (t) { return !t.dir && (/^legenda\.txt$/i.test(t.base) || sameName(stem(t.base), wrapper)); })[0] || (texts.length === 1 && !texts[0].dir ? texts[0] : null);
      merge = { name: wrapper, title: cleanTitle(wrapper), media: items.map(function (it) { return it.media[0]; }), captionEntry: own ? own.e : null };
    }
    return { items: items, csv: csvs.length ? csvs[0].e : null, ignored: ignored, warnings: warnings, wrapper: wrapper, merge: merge };
  }

  // Aplica a planilha aos criativos. A coluna "arquivo" casa com o nome da midia (com ou sem extensao) ou com o
  // nome da pasta do carrossel. Com planilha, a ordem das linhas vira a ordem dos criativos.
  function applyCsv(items, csvText, opts) {
    opts = opts || {};
    var csv = parseCsv(csvText), map = columnMap(csv.header), warnings = [];
    if (map.file == null) return { items: items, warnings: ["A planilha CSV não tem a coluna arquivo. Ela foi ignorada. Colunas lidas: " + (csv.header.join(", ") || "nenhuma") + "."] };
    var cell = function (row, field) { return map[field] == null ? "" : String(row[map[field]] == null ? "" : row[map[field]]).trim(); };
    var ordered = [], seen = [], missing = [];
    csv.rows.forEach(function (row, idx) {
      var ref = cell(row, "file");
      if (!ref) return;
      var base = ref.replace(/\\/g, "/").split("/").filter(Boolean).pop() || ref;
      // Do mais exato para o mais frouxo: nome completo, nome sem extensao, e por fim as mesmas comparacoes sem acento.
      var free = items.filter(function (x) { return seen.indexOf(x) < 0; });
      var it = [[keyOf, function (x) { return x.name; }, base], [keyOf, function (x) { return x.ref; }, stem(base)], [keyOf, function (x) { return x.ref; }, base],
        [looseKey, function (x) { return x.name; }, base], [looseKey, function (x) { return x.ref; }, stem(base)], [looseKey, function (x) { return x.ref; }, base]]
        .reduce(function (found, rule) { return found || free.filter(function (x) { return rule[0](rule[1](x)) === rule[0](rule[2]); })[0] || null; }, null);
      if (!it) { missing.push(ref); return; }
      seen.push(it); ordered.push(it);
      var p = it.preset = it.preset || {}, line = "Linha " + (idx + 2) + " da planilha (" + ref + "): ";
      if (map.caption != null) p.caption = cell(row, "caption").replace(/\\n/g, "\n");
      if (map.hashtags != null) p.hashtags = cell(row, "hashtags");
      if (cell(row, "link")) p.link = cell(row, "link");
      if (cell(row, "title")) p.title = cell(row, "title").slice(0, 120);
      var when = map.when != null && cell(row, "when") ? parseWhen(cell(row, "when"), "", opts.defaultTime, opts.now)
        : parseWhen(cell(row, "date"), cell(row, "time"), opts.defaultTime, opts.now);
      if (when.error) warnings.push(line + when.error + ". Ficou sem data.");
      else if (when.value) p.when = when.value;
      var fmt = parseFormat(cell(row, "format"));
      if (fmt) p.format = fmt; else if (cell(row, "format")) warnings.push(line + "formato não reconhecido (" + cell(row, "format") + "). Use feed, reel ou story.");
      var nets = parseNets(cell(row, "nets"));
      if (nets) p.platforms = nets; else if (cell(row, "nets")) warnings.push(line + "rede não reconhecida (" + cell(row, "nets") + "). Use instagram, tiktok ou ambos.");
      var story = parseBool(cell(row, "story")); if (story != null) p.story = story;
      var ai = parseBool(cell(row, "ai")); if (ai != null) p.ai = ai;
      var loc = cell(row, "locationId");
      if (loc) { if (/^\d+$/.test(loc)) p.locId = loc; else warnings.push(line + "o ID do local precisa ter só números."); }
      if (cell(row, "locationName")) p.locName = cell(row, "locationName");
    });
    if (missing.length) warnings.push("A planilha cita arquivos que não estão no ZIP: " + missing.slice(0, 6).join(", ") + (missing.length > 6 ? " e mais " + (missing.length - 6) : "") + ".");
    var rest = items.filter(function (x) { return seen.indexOf(x) < 0; });
    return { items: ordered.concat(rest), warnings: warnings, matched: ordered.length };
  }

  // Modelo de planilha para o time preencher. Ponto e virgula e BOM: abre certo no Excel em portugues.
  function csvTemplate() {
    return "\uFEFFarquivo;legenda;hashtags;link;data;hora;formato;redes;titulo\n"
      + "post-01.jpg;Legenda do primeiro post.;#exemplo #marca;https://exemplo.com.br;28/12/2026;12:00;feed;instagram;Post de abertura\n"
      + "video-02.mp4;Legenda do vídeo.;#exemplo;;28/12/2026;18:30;reel;ambos;Reel da semana\n"
      + "carrossel-03;Legenda do carrossel (o nome é o da pasta).;#exemplo;;29/12/2026;12:00;feed;instagram;Carrossel\n";
  }

  var api = {
    MEDIA: MEDIA, MAX_CAROUSEL: MAX_CAROUSEL, decodeText: decodeText, keyOf: keyOf, looseKey: looseKey, splitCaption: splitCaption, parseCsv: parseCsv, columnMap: columnMap,
    parseWhen: parseWhen, parseTime: parseTime, sequence: sequence, readZip: readZip, planBatch: planBatch, applyCsv: applyCsv, csvTemplate: csvTemplate, titleFrom: titleFrom,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SRPOST_LOTE = api;
})(typeof window !== "undefined" ? window : globalThis);
