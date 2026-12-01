/* MXNestSpirit 4.4 — Atelier : events réservoir, fond perdu + coupes en un clic
 * (2e passe pleine chair), recoloration du kit. */
(function () {
  var cs = new CSInterface();
  var $ = function (id) { return document.getElementById(id); };
  var busy = false;
  function esc(s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
  function call(fn, args, cb) {
    var a = (args || []).map(function (v) { return '"' + esc(v) + '"'; }).join(',');
    cs.evalScript(fn + '(' + a + ')', function (r) { cb(String(r)); });
  }
  /* 4.4.2 — textes en anglais quand le panneau est en EN */
  function T(key, vars, fr) { var s = (window.I18N && I18N.t(key, vars)); return s ? s : fr; }
  function say(msg, kind) {
    if (window.I18N && I18N.host) msg = I18N.host(msg);
    var h = $('athint'); if (!h) return;
    h.textContent = msg; h.className = 'hint' + (kind ? ' ' + kind : '');
    var lg = $('log'); if (lg) lg.textContent = (lg.textContent ? lg.textContent + '\n' : '') + msg;
  }
  function lockA(on) {
    busy = on;
    ['evgo', 'abgo', 'colload', 'colapply', 'colundo'].forEach(function (id) { if ($(id)) $(id).disabled = on; });
  }
  function num(id, d) { var v = parseFloat(String($(id).value).replace(',', '.')); return isNaN(v) ? d : v; }
  function cutNames() { return $('cutnames') ? $('cutnames').value : 'CutContour'; }

  /* repli */
  (function () {
    var sec = $('atelier'), head = $('atelier-head');
    if (!sec || !head) return;
    try { if (window.localStorage.getItem('mxns_atelier') === 'open') sec.classList.remove('folded'); } catch (e) { }
    head.addEventListener('click', function () {
      sec.classList.toggle('folded');
      try { window.localStorage.setItem('mxns_atelier', sec.classList.contains('folded') ? 'closed' : 'open'); } catch (e2) { }
    });
  })();

  /* ---------- events réservoir ---------- */
  $('evgo').addEventListener('click', function () {
    if (busy) return;
    lockA(true); say(T('at.m.evbusy', null, 'Pose des events réservoir…'));
    call('mxnsEvents', [num('evlen', 10), num('evang', 135), num('evmarge', 1.5), num('evech', 100), cutNames(),
                        $('evdel').checked ? 'true' : 'false'], function (t) {
      var f = t.split('\t');
      if (f[0] !== 'OK') say(f[1] || t, 'err');
      else say(T('at.m.evok', { n: f[1], where: f[2] === '1' ? T('at.m.evzone', null, '') : T('at.m.evall', null, '') }, 'Events réservoir : ' + f[1] + ' coupes posées' + (f[2] === '1' ? ' dans la zone tracée.' : ' sur toute la pièce.')));
      lockA(false);
    });
  });

  /* ---------- fond perdu + coupes ---------- */
  var S = 10000;
  function rdp(pts, eps) {           /* Douglas-Peucker sur anneau fermé */
    if (pts.length < 8) return pts;
    var keep = new Array(pts.length), stack = [[0, pts.length - 1]], i;
    keep[0] = keep[pts.length - 1] = true;
    while (stack.length) {
      var s = stack.pop(), a = pts[s[0]], b = pts[s[1]], dmax = -1, idx = -1;
      var dx = b.X - a.X, dy = b.Y - a.Y, L = Math.sqrt(dx * dx + dy * dy) || 1;
      for (i = s[0] + 1; i < s[1]; i++) {
        var d = Math.abs(dy * (pts[i].X - a.X) - dx * (pts[i].Y - a.Y)) / L;
        if (d > dmax) { dmax = d; idx = i; }
      }
      if (dmax > eps) { keep[idx] = true; stack.push([s[0], idx], [idx, s[1]]); }
    }
    var out = []; for (i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
    return out.length > 2 ? out : pts;
  }
  function offsetOuter(rings, mm) {
    var co = new ClipperLib.ClipperOffset(2, 0.25 * S), r, q;
    for (r = 0; r < rings.length; r++) {
      var path = [];
      for (q = 0; q < rings[r].length; q++) path.push({ X: Math.round(rings[r][q][0] * S), Y: Math.round(rings[r][q][1] * S) });
      co.AddPath(path, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
    }
    var sol = new ClipperLib.Paths();
    co.Execute(sol, mm * S);
    var cl = new ClipperLib.Clipper(), out = new ClipperLib.Paths();
    cl.AddPaths(sol, ClipperLib.PolyType.ptSubject, true);
    cl.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    if (!out.length) out = sol;
    if (!out.length) return '';
    var best = 0, bestA = -1, o;
    for (o = 0; o < out.length; o++) { var a = Math.abs(ClipperLib.Clipper.Area(out[o])); if (a > bestA) { bestA = a; best = o; } }
    out[best] = rdp(out[best], 0.01 * S);   // moins de points, même forme (±0,01 mm)
    var buf = [];
    for (q = 0; q < out[best].length; q++) buf.push((out[best][q].X / S).toFixed(3) + ',' + (out[best][q].Y / S).toFixed(3));
    return buf.join(' ');
  }
  function outerRing(rings) {
    var best = null, bestA = -1;
    rings.forEach(function (r) {
      var a = 0; for (var i = 0; i < r.length; i++) { var p = r[i], n = r[(i + 1) % r.length]; a += p[0] * n[1] - n[0] * p[1]; }
      a = Math.abs(a); if (a > bestA) { bestA = a; best = r; }
    });
    if (!best) return '';
    /* même allègement que pour les décalages : un tracé de 3000 points faisait
       déborder la pile d'ExtendScript (« Dépassement de la pile ») */
    var pts = rdp(best.map(function (p) { return { X: Math.round(p[0] * S), Y: Math.round(p[1] * S) }; }), 0.01 * S);
    return pts.map(function (p) { return (p.X / S).toFixed(3) + ',' + (p.Y / S).toFixed(3); }).join(' ');
  }
  $('pcon').addEventListener('change', function () { $('pcmm').disabled = !$('pcon').checked; });
  $('abgo').addEventListener('click', function () {
    if (busy) return;
    if (typeof ClipperLib === 'undefined') { say(T('at.m.noclip', null, 'Clipper absent du panneau.'), 'err'); return; }
    var bleed = 0, pc = $('pcon').checked ? num('pcmm', 0.3) : 0;
    if (bleed < 0 || pc < 0) { say(T('at.m.neg', null, 'Valeurs négatives interdites.'), 'warn'); return; }
    lockA(true); say(T('at.m.reading', null, 'Lecture des contours…'));
    call('mxnsGetCuts', [cutNames(), '0.08'], function (txt) {
      var lines = txt.split('\n');
      if (lines[0].indexOf('ERR') === 0) { say(lines[0].split('\t')[1], 'err'); lockA(false); return; }
      var items = [], cur = null, i;
      for (i = 1; i < lines.length; i++) {
        var f = lines[i].split('\t');
        if (f[0] === 'P') { cur = { idx: f[1], rings: [] }; items.push(cur); }
        else if (f[0] === 'R' && cur) {
          var ring = f[1].split(' ').map(function (s) { var xy = s.split(','); return [parseFloat(xy[0]), parseFloat(xy[1])]; });
          if (ring.length > 2) cur.rings.push(ring);
        }
      }
      var rows = [];
      items.forEach(function (it) {
        if (!it.rings.length) return;
        rows.push(it.idx + '|' + (bleed > 0 ? offsetOuter(it.rings, bleed) : '') + '|' + outerRing(it.rings) + '|' +
                  (pc > 0 ? offsetOuter(it.rings, pc) : ''));
      });
      if (!rows.length) { say(T('at.m.nocontour', null, 'Aucun contour exploitable.'), 'warn'); lockA(false); return; }
      call('mxnsAutoBleed', [rows.join(';'), cutNames(), $('pcname').value || 'PleineChair'], function (t2) {
        var g = t2.split('\t');
        try {
          if (window.cep && window.cep.fs && (g[0] !== 'OK' || +g[5])) {
            var home = (window.cep.util && 0) || '';
            cs.evalScript('Folder.myDocuments.fsName', function (docs) {
              window.cep.fs.writeFile(docs + '/MXNestSpirit/derniere-erreur-fond-perdu.txt', t2 + '\n\n' + rows.join('\n'));
            });
          }
        } catch (eW) { }
        if (g[0] !== 'OK') { say(g[1] || t2, 'err'); lockA(false); return; }
        var msg = T('at.m.parts', { n: rows.length, scope: g[6] === '1' ? T('at.m.sel', null, '') : T('at.m.doc', null, '') },
                    rows.length + ' pièce(s)' + (g[6] === '1' ? ' (sélection)' : ' (tout le document)'));
        msg += ' : ' + (+g[3] ? T('at.m.cc', { n: g[3] }, g[3] + ' coupe(s) CutContour créée(s)') : T('at.m.ccok', null, 'CutContour déjà présente'));
        if (+g[4]) msg += ', ' + T('at.m.pcok', { n: g[4], name: $('pcname').value || 'PleineChair', mm: pc }, g[4] + ' coupe(s) ' + ($('pcname').value || 'PleineChair') + ' à +' + pc + ' mm');
        if (+g[5]) msg += ', ' + T('at.m.fails', { n: g[5] }, g[5] + ' échec(s)') + (g[7] ? ' — ' + g[7] : '');
        say(msg + '.', +g[5] ? 'warn' : null);
        lockA(false);
      });
    });
  });

  /* ---------- recoloration ---------- */
  var colors = [], space = 'CMYK';
  function hexToSpec(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return null;
    var r = parseInt(m[1].substr(0, 2), 16), g = parseInt(m[1].substr(2, 2), 16), b = parseInt(m[1].substr(4, 2), 16);
    if (space === 'RGB') return 'R:' + r + '/' + g + '/' + b;
    var R = r / 255, G = g / 255, B = b / 255, K = 1 - Math.max(R, G, B);
    if (K >= 0.999) return 'K:0/0/0/100';
    return 'K:' + [Math.round((1 - R - K) / (1 - K) * 100), Math.round((1 - G - K) / (1 - K) * 100),
                   Math.round((1 - B - K) / (1 - K) * 100), Math.round(K * 100)].join('/');
  }
  function textToSpec(t) {
    t = String(t || '').trim(); if (!t) return null;
    if (t.charAt(0) === '#') return hexToSpec(t);
    var p = t.split(/[\/\s,;]+/).map(Number);
    if (p.length === 4 && p.every(function (v) { return !isNaN(v) && v >= 0 && v <= 100; })) return 'K:' + p.join('/');
    if (p.length === 3 && p.every(function (v) { return !isNaN(v) && v >= 0 && v <= 255; })) return 'R:' + p.join('/');
    if (/^[0-9a-f]{6}$/i.test(t)) return hexToSpec(t);
    return 'S:' + t;      // nom d'un ton direct du document
  }
  function label(key) {
    var t = key.charAt(0), v = key.substring(2);
    if (t === 'K') return 'CMJN ' + v; if (t === 'R') return 'RVB ' + v; if (t === 'G') return 'Gris ' + v + '%';
    return 'Ton ' + v;
  }
  function renderColors() {
    var box = $('coltable'); box.innerHTML = '';
    colors.forEach(function (c, i) {
      var row = document.createElement('div'); row.className = 'colrow';
      row.innerHTML = '<i style="background:' + c.hex + '"></i><span title="' + c.key + '">' + label(c.key) +
        (c.merged > 1 ? ' <small>(+' + (c.merged - 1) + ')</small>' : '') + '</span><em>' + c.n + '</em>' +
        '<input type="color" value="' + c.hex + '"><input type="text" placeholder="C/M/J/N, #hex ou ton">';
      var pick = row.querySelector('input[type=color]'), txt = row.querySelector('input[type=text]');
      pick.addEventListener('input', function () { txt.value = pick.value; row.classList.add('changed'); });
      txt.addEventListener('input', function () { row.classList.toggle('changed', !!txt.value.trim()); });
      c.txt = txt;
      box.appendChild(row);
    });
  }
  $('colload').addEventListener('click', function () {
    if (busy) return;
    lockA(true); say(T('at.m.colreading', null, 'Lecture des couleurs…'));
    call('mxnsColorList', [num('coltol', 2)], function (t) {
      var lines = t.split('\n');
      if (lines[0].indexOf('ERR') === 0) { say(lines[0].split('\t')[1], 'err'); lockA(false); return; }
      colors = []; var sel = false;
      lines.slice(1).forEach(function (l) {
        var f = l.split('\t');
        if (f[0] === 'SEL') sel = f[1] === '1';
        else if (f[0] === 'SPACE') space = f[1];
        else if (f[0] === 'C') colors.push({ id: f[1], key: f[2], hex: f[3], n: +f[4], merged: +f[5] });
      });
      renderColors();
      say(T('at.m.colfound', { n: colors.length, scope: sel ? T('at.m.colinsel', null, '') : T('at.m.colindoc', null, '') }, colors.length + ' couleur(s) ' + (sel ? 'dans la sélection.' : 'dans le document.') + ' Choisis les nouvelles, puis Appliquer.'));
      lockA(false);
    });
  });
  $('colapply').addEventListener('click', function () {
    if (busy) return;
    var map = [], bad = 0;
    colors.forEach(function (c) {
      if (!c.txt || !c.txt.value.trim()) return;
      var sp = textToSpec(c.txt.value); if (!sp) { bad++; return; }
      map.push(c.id + '=' + sp);
    });
    if (!map.length) { say(T('at.m.colnone', null, 'Aucune nouvelle couleur choisie.'), 'warn'); return; }
    lockA(true);
    call('mxnsColorApply', [map.join(';')], function (t) {
      var f = t.split('\t');
      if (f[0] !== 'OK') say(f[1] || t, 'err');
      else say(T('at.m.colok', { n: map.length, u: f[1], bad: bad ? T('at.m.colbad', { n: bad }, '') : '' }, map.length + ' couleur(s) remplacée(s), ' + f[1] + ' usage(s) modifié(s)' + (bad ? ', ' + bad + ' valeur(s) illisible(s)' : '') + '. Annuler pour revenir.'));
      lockA(false);
      if (f[0] === 'OK') $('colload').click();
    });
  });
  $('colundo').addEventListener('click', function () {
    if (busy) return;
    lockA(true);
    call('mxnsUndo', [], function (t) {
      say(t.indexOf('OK') === 0 ? T('at.m.colundone', null, 'Recoloration annulée.') : t, t.indexOf('OK') === 0 ? null : 'err');
      lockA(false); $('colload').click();
    });
  });
})();
