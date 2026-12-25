// Marca do Sr. Post no portal: o robo em pixel art, o mesmo do site (srpost.com.br).
// O desenho e montado por codigo, sem arquivo de imagem. Qualquer elemento com data-bot="<humor>" recebe o robo;
// com data-crop="head", so a cabeca (usada na marca do topo). Humores: feliz, pensando, postando, piscando, dormindo.
(function () {
  "use strict";
  /* ---------- Robô pixel (cores fixas da marca) ---------- */
  var DEF = { shell: "#668EC2", screen: "#13243B", body: "#4A678C", glow: "#FFA070", eye: "#FCD7C5", accent: "#F9905C", cream: "#E4EAF1", line: "#0B0F14" };
  var hx = function (c) { return [1, 3, 5].map(function (i) { return parseInt(c.slice(i, i + 2), 16); }); };
  var mix = function (c, t, a) { var A = hx(c), B = hx(t); return "#" + A.map(function (v, k) { return Math.round(v + (B[k] - v) * a).toString(16).padStart(2, "0"); }).join(""); };

  function build(o, crop) {
    var P = DEF, W = 48, H = 64, mood = o.mood || "feliz", sL = o.sL || 0, sR = o.sR || 0, wave = o.wave || 0;
    var g = []; for (var j = 0; j < H; j++) { g.push([]); for (var i = 0; i < W; i++) g[j].push("."); }
    var circ = function (cx, cy, r) { return function (i, j) { var dx = i + .5 - cx, dy = j + .5 - cy; return dx * dx + dy * dy <= r * r; }; };
    var rr = function (x0, y0, x1, y1, r) { return function (i, j) { if (i < x0 || i > x1 || j < y0 || j > y1) return false; var a = i + .5, b = j + .5; var dx = Math.max(x0 + r - a, 0, a - (x1 + 1 - r)), dy = Math.max(y0 + r - b, 0, b - (y1 + 1 - r)); return dx * dx + dy * dy <= r * r; }; };
    var seg = function (x0, y0, x1, y1, r) { var n = 24, cs = []; for (var k = 0; k <= n; k++) cs.push(circ(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, r)); return function (i, j) { return cs.some(function (f) { return f(i, j); }); }; };
    var ellM = function (cx, cy, rx, ry) { return function (i, j) { var dx = (i + .5 - cx) / rx, dy = (j + .5 - cy) / ry; return dx * dx + dy * dy <= 1; }; };
    var shade = function (m, hi, base, lo) { return function (i, j) { return (!m(i - 1, j - 1) ? hi : !m(i + 1, j + 1) ? lo : base); }; };
    var part = function (mf, cf, outline) {
      var m = []; for (var j = 0; j < H; j++) { m.push([]); for (var i = 0; i < W; i++) m[j].push(mf(i, j)); }
      for (var j2 = 0; j2 < H; j2++) for (var i2 = 0; i2 < W; i2++) if (m[j2][i2]) g[j2][i2] = cf(i2, j2);
      if (outline === false) return;
      for (var j3 = 0; j3 < H; j3++) for (var i3 = 0; i3 < W; i3++) {
        if (m[j3][i3]) continue;
        if ((i3 > 0 && m[j3][i3 - 1]) || (i3 < W - 1 && m[j3][i3 + 1]) || (j3 > 0 && m[j3 - 1][i3]) || (j3 < H - 1 && m[j3 + 1][i3])) g[j3][i3] = "K";
      }
    };
    var put = function (i, j, c) { if (g[j] && g[j][i] !== undefined) g[j][i] = c; };
    var get = function (i, j) { return g[j] ? g[j][i] : undefined; };
    var mir = function (i) { return 47 - i; }, both = function (i, j, c) { put(i, j, c); put(mir(i), j, c); };

    part(ellM(24, 62.2, 14, 1.4), function () { return "Z"; }, false);
    if (!crop) {
    var legL = rr(18, 52, 21, 58 - sL, 1), legR = rr(26, 52, 29, 58 - sR, 1);
    part(legL, shade(legL, "b", "B", "d")); part(legR, shade(legR, "b", "B", "d"));
    var shoeL = rr(13, 56 - sL, 22, 60 - sL, 2), shoeR = rr(25, 56 - sR, 34, 60 - sR, 2);
    part(shoeL, function (i, j) { return j === 60 - sL ? "o" : j === 56 - sL ? "h" : "O"; });
    part(shoeR, function (i, j) { return j === 60 - sR ? "o" : j === 56 - sR ? "h" : "O"; });
    [14, 15, 16].forEach(function (i) { put(i, 58 - sL, "A"); }); [31, 32, 33].forEach(function (i) { put(i, 58 - sR, "A"); });
    var armL = seg(14, 42, 10, 49, 2.2); part(armL, shade(armL, "b", "B", "d"));
    var handL = circ(9.5, 51.5, 2.6); part(handL, shade(handL, "b", "B", "d"));
    var torso = rr(14, 38, 33, 54, 5); part(torso, shade(torso, "b", "B", "d"));
    part(rr(19, 42, 28, 48, 1), function (i, j) { return j === 48 ? "a" : "A"; }, false);
    for (var i = 20; i <= 27; i++) put(i, 45, "a");
    for (var i4 = 18; i4 <= 29; i4++) { put(i4, 41, "K"); put(i4, 49, "K"); }
    for (var j4 = 41; j4 <= 49; j4++) { put(18, j4, "K"); put(29, j4, "K"); }
    [[18, 41], [29, 41], [18, 49], [29, 49]].forEach(function (p) { put(p[0], p[1], "B"); });
    }
    var earL = circ(5.2, 24, 3.6), earR = circ(42.8, 24, 3.6);
    part(earL, shade(earL, "C", "A", "a")); part(earR, shade(earR, "C", "A", "a"));
    if (!crop) {
    var armR, handR;
    if (wave === 1) { armR = seg(33, 43, 41, 36, 2.2); handR = circ(43, 33.5, 2.8); }
    else if (wave === 2) { armR = seg(33, 43, 43, 38, 2.2); handR = circ(45, 35.5, 2.8); }
    else { armR = seg(33, 43, 42, 42, 2.2); handR = circ(44.5, 40, 2.8); }
    part(armR, shade(armR, "b", "B", "d")); part(handR, shade(handR, "b", "B", "d"));
    }
    part(function (i, j) { return (i === 23 || i === 24) && j >= 5 && j <= 11; }, function () { return "B"; });
    var ball = circ(24, 3.2, 2.4); part(ball, shade(ball, "h", "O", "o"));
    var head = rr(6, 11, 41, 36, 6); part(head, shade(head, "h", "O", "o"));
    part(rr(10, 15, 37, 32, 3), function () { return "S"; });
    [[11, 16], [12, 16], [11, 17]].forEach(function (p) { if (get(p[0], p[1]) === "S") put(p[0], p[1], "q"); });
    for (var j5 = 16; j5 <= 31; j5 += 2) for (var i5 = 11; i5 <= 36; i5 += 2) if (get(i5, j5) === "S") put(i5, j5, "q");
    var pill = [".XX.", "XXXX", "XXXX", "XXXX", "XXXX", ".XX."], arc = ["..XX..", ".XXXX.", "XX..XX"];
    var eyeAt = function (rows, x0, y0, m) { rows.forEach(function (row, r) { for (var k = 0; k < row.length; k++) if (row[k] === "X") { if (m) both(x0 + k, y0 + r, "E"); else put(x0 + k, y0 + r, "E"); } }); };
    var eyeMir = function (rows, x0, y0) { rows.forEach(function (row, r) { for (var k = 0; k < row.length; k++) if (row[k] === "X") put(mir(x0 + k), y0 + r, "E"); }); };
    if (mood === "postando") eyeAt(arc, 14, 20, true);
    else if (mood === "pensando") { eyeAt(pill, 15, 17, false); eyeMir(["XXXX", "XXXX"], 15, 21); }
    else if (mood === "dormindo") eyeAt(["XXXXX", "XXXXX"], 14, 21, true);
    else if (mood === "piscando") { eyeAt(pill, 15, 17, false); eyeMir(arc, 14, 20); }
    else eyeAt(pill, 15, 17, true);
    var half = ["XX........XXXX", "XXX..XXXXXXXXX", ".XXXXXXXXXXXXX", "..XXXXXXXXXXXX", ".....XXXXXX..."];
    half.forEach(function (row, r) { for (var k = 0; k < row.length; k++) if (row[k] === "X") both(11 + k, 25 + r, "G"); });
    part(function (i, j) { var k = i <= 23 ? i : mir(i); return k >= 19 && k <= 22 && j >= 37 && j <= 39 && (k >= 21 || j === 38); }, function () { return "O"; });
    put(23, 38, "o"); put(24, 38, "o");

    var acc = {};
    for (var jj = 0; jj < H; jj++) for (var ii = 0; ii < W; ii++) { var c = g[jj][ii]; if (c === ".") continue; acc[c] = (acc[c] || "") + "M" + ii + " " + jj + "h1v1h-1z"; }
    var col = { K: P.line, O: P.shell, h: mix(P.shell, "#FFFFFF", .45), o: mix(P.shell, "#000000", .3), B: P.body, b: mix(P.body, "#FFFFFF", .2), d: mix(P.body, "#000000", .3),
      C: P.cream, A: P.accent, a: mix(P.accent, "#000000", .28), S: P.screen, q: mix(P.screen, P.glow, .14), E: P.eye, G: P.glow };
    var s = '<svg viewBox="' + (crop ? "1 -4 46 46" : "0 0 48 64") + '" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' + (crop ? "" : '<path d="' + acc.Z + '" fill="#000" opacity=".16"/>');
    Object.keys(col).forEach(function (k) { if (acc[k]) s += '<path d="' + acc[k] + '" fill="' + col[k] + '"/>'; });
    return s + "</svg>";
  }
  var cache = {};
  function sprite(o, head) {
    var k = [o.mood || "feliz", o.sL || 0, o.sR || 0, o.wave || 0, head ? 1 : 0].join("|");
    return cache[k] || (cache[k] = build(o, head));
  }
  function fill(root) {
    var list = (root || document).querySelectorAll ? (root || document).querySelectorAll("[data-bot]") : [];
    Array.prototype.forEach.call(list, function (el) {
      var key = (el.getAttribute("data-bot") || "feliz") + "|" + (el.getAttribute("data-crop") || "");
      if (el.getAttribute("data-bot-done") === key) return;
      el.innerHTML = sprite({ mood: el.getAttribute("data-bot") || "feliz" }, el.getAttribute("data-crop") === "head");
      el.setAttribute("data-bot-done", key);
    });
  }
  window.SrPostBot = { sprite: sprite, fill: fill };
  // As telas do portal sao montadas por script: o robo aparece tambem no que entra na pagina depois.
  function start() {
    fill(document);
    if (!("MutationObserver" in window)) return;
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) if (muts[i].addedNodes.length || muts[i].type === "attributes") { fill(document); return; }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-bot"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
