/* MXNestSpirit — hôte Illustrator.
 * Il ne calcule rien : il lit les pièces et il les repose. Le calcul est fait par le panneau.
 */
#target illustrator

var MM = 2.834645669291339;
var TAG = 'MXNEST:';
var CUTTAG = 'MXNCUT:';

    /* --- identification du contour de coupe --- */
  function colorKey(c) {
    if (!c) return '';
    var t = c.typename;
    if (t === 'SpotColor' && c.spot) return 'spot:' + String(c.spot.name).replace(/^\s+|\s+$/g, '').toLowerCase();
    if (t === 'RGBColor') return 'rgb:' + Math.round(c.red) + ',' + Math.round(c.green) + ',' + Math.round(c.blue);
    if (t === 'CMYKColor') return 'cmyk:' + Math.round(c.cyan) + ',' + Math.round(c.magenta) + ',' +
                                   Math.round(c.yellow) + ',' + Math.round(c.black);
    if (t === 'GrayColor') return 'gray:' + Math.round(c.gray);
    return '';
  }

  function pathOf(item) {
    if (!item) return null;
    if (item.typename === 'CompoundPathItem') return item.pathItems.length ? item.pathItems[0] : null;
    return item.typename === 'PathItem' ? item : null;
  }

  function keysOf(item) {
    var p = pathOf(item), out = [];
    if (!p) return out;
    try { if (p.stroked) out.push(colorKey(p.strokeColor)); } catch (e) { }
    try { if (p.filled) out.push(colorKey(p.fillColor)); } catch (e2) { }
    return out;
  }

  function isCut(item, M) {
    var keys = keysOf(item), i, j;
    if (!keys.length) return false;
    if (M.mode === 'color') {
      for (i = 0; i < keys.length; i++) if (keys[i] && keys[i] === M.key) return true;
      return false;
    }
    for (i = 0; i < keys.length; i++) {
      if (!keys[i] || keys[i].indexOf('spot:') !== 0) continue;
      var n = keys[i].substring(5);
      for (j = 0; j < M.names.length; j++) if (n === M.names[j]) return true;
    }
    return false;
  }

  /* --- aplatissement des courbes : 0,08 mm, aucune simplification --- */
  function flatten(path, tol) {
    var pts = path.pathPoints, n = pts.length, out = [];
    if (n < 2) return out;
    var last = (path.closed || isClosedish(path)) ? n : n - 1;
    var budget = Math.floor(6000 / n);
    if (budget > 48) budget = 48;
    if (budget < 1) budget = 1;
    for (var i = 0; i < last; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      var p0 = a.anchor, c1 = a.rightDirection, c2 = b.leftDirection, p3 = b.anchor;
      var chord = Math.abs(p3[0] - p0[0]) + Math.abs(p3[1] - p0[1]);
      var hnd = Math.abs(c1[0] - p0[0]) + Math.abs(c1[1] - p0[1]) +
                Math.abs(c2[0] - p3[0]) + Math.abs(c2[1] - p3[1]);
      var steps = 1;
      if (hnd > 0.01) {
        steps = Math.ceil((chord + hnd) / (tol * MM));
        if (steps < 6) steps = 6;
        if (steps > budget) steps = budget;      // budget de points : évite l'explosion sur les tracés très détaillés
      }
      for (var s = 0; s < steps; s++) {
        var t = s / steps, u = 1 - t;
        var x = u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0];
        var y = u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1];
        out.push([x / MM, -y / MM]);
      }
    }
    return out;
  }

  function decimate(ring, maxPts) {      // sécurité : un tracé énorme est échantillonné, jamais lissé
    if (ring.length <= maxPts) return ring;
    var step = Math.ceil(ring.length / maxPts), out = [];
    for (var i = 0; i < ring.length; i += step) out.push(ring[i]);
    return out;
  }

  /* --- objets éteints (œil coupé), verrouillés, repères : on n'y touche jamais --- */
  function isOff(item) {
    try { if (item.hidden) return true; } catch (e) { }
    try { if (item.typename === 'PathItem' && item.guides) return true; } catch (e2) { }
    return false;
  }

  // l'objet et TOUS ses parents (groupes, calques, sous-calques) sont allumés et déverrouillés
  function isLive(item) {
    var p = item, guard = 0;
    while (p && guard++ < 40) {
      var tn = '';
      try { tn = p.typename; } catch (e) { return false; }
      if (tn === 'Document') return true;
      if (tn === 'Layer') {
        try { if (!p.visible || p.locked) return false; } catch (e2) { return false; }
      } else {
        if (isOff(p)) return false;
        try { if (p.locked) return false; } catch (e3) { }
      }
      try { p = p.parent; } catch (e4) { return true; }
    }
    return true;
  }

  // tracé rectangulaire (4 points en angle droit, côtés parallèles aux axes) : cadre de recadrage
  function isRectPath(p) {
    try {
      if (p.typename !== 'PathItem' || !p.closed) return false;
      var pts = p.pathPoints;
      if (pts.length !== 4) return false;
      for (var i = 0; i < 4; i++) {
        var a = pts[i].anchor, b = pts[(i + 1) % 4].anchor;
        var l = pts[i].leftDirection, r = pts[i].rightDirection;
        if (Math.abs(l[0] - a[0]) + Math.abs(l[1] - a[1]) + Math.abs(r[0] - a[0]) + Math.abs(r[1] - a[1]) > 0.01) return false;
        if (Math.abs(a[0] - b[0]) > 0.01 && Math.abs(a[1] - b[1]) > 0.01) return false;
      }
      return true;
    } catch (e) { return false; }
  }

  /* Fermé « en pratique » : les PDF de découpe livrent souvent des contours
     dont le drapeau closed est faux alors que le dernier point retombe sur le
     premier. Pris pour des traits ouverts, ils finissaient en rectangles. */
  function isClosedish(p) {
    try {
      if (p.closed) return true;
      var pts = p.pathPoints, n = pts.length;
      if (n < 3) return false;
      var a = pts[0].anchor, b = pts[n - 1].anchor;
      return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 2;        // < 0,7 mm
    } catch (e) { return false; }
  }

  function collect(item, bag) {
    var tn = item.typename, i;
    if (isOff(item)) return bag;
    if (tn === 'PathItem') { bag.push(item); return bag; }
    if (tn === 'CompoundPathItem') {
      for (i = 0; i < item.pathItems.length; i++) bag.push(item.pathItems[i]);
      return bag;
    }
    if (tn === 'GroupItem') {
      for (i = 0; i < item.pageItems.length; i++) collect(item.pageItems[i], bag);
    }
    return bag;
  }

  // textes vivants, images, symboles, objets inconnus : ils occupent leur boîte
  function boxItems(item, bag) {
    var tn = item.typename, i;
    if (isOff(item)) return bag;
    if (tn === 'GroupItem') {
      for (i = 0; i < item.pageItems.length; i++) boxItems(item.pageItems[i], bag);
      return bag;
    }
    if (tn === 'TextFrame' || tn === 'PlacedItem' || tn === 'RasterItem' || tn === 'SymbolItem' ||
        tn === 'MeshItem' || tn === 'PluginItem' || tn === 'GraphItem' || tn === 'LegacyTextItem') bag.push(item);
    return bag;
  }

  /* --- parcours de l'arborescence --- */
  function kidsOf(container) {
    var out = [], i, it;
    if (container.typename === 'GroupItem') {
      for (i = 0; i < container.pageItems.length; i++) {
        it = container.pageItems[i];
        if (!isOff(it)) out.push(it);               // un objet éteint n'existe pas pour le nesting
      }
      return out;
    }
    for (i = 0; i < container.pageItems.length; i++) {   // calque : pageItems descend, on filtre
      it = container.pageItems[i];
      if (it.parent && it.parent.typename === 'Layer' && !isOff(it)) out.push(it);
    }
    return out;
  }

  /* Premier niveau de TOUS les calques et sous-calques, une seule fois chacun,
     en sautant ce qui est éteint ou verrouillé (objet, calque ou sous-calque parent). */
  /* 4.3.1 — premier niveau de chaque calque et sous-calque, SANS passer par
     doc.pageItems. doc.pageItems contient TOUS les objets du fichier, jusqu'au
     dernier petit tracé d'un logo importé non nettoyé (des dizaines de milliers) :
     le parcourir figeait Illustrator. Ici on ne touche que le premier niveau. */
  function topItems(doc) {
    var out = [];
    function walkLayer(ly, d) {
      var its, i, it;
      try { its = ly.pageItems; } catch (e) { its = null; }
      if (its) for (i = 0; i < its.length; i++) {
        it = its[i];
        try { if (it.parent && it.parent.typename !== 'Layer') continue; } catch (e2) { continue; }
        out.push(it);
      }
      if (d < 20) { try { for (i = 0; i < ly.layers.length; i++) walkLayer(ly.layers[i], d + 1); } catch (e3) { } }
    }
    for (var L = 0; L < doc.layers.length; L++) walkLayer(doc.layers[L], 0);
    return out;
  }

  function liveRoots(doc) {
    var out = [], all = topItems(doc), i;
    for (i = 0; i < all.length; i++) if (isLive(all[i])) out.push(all[i]);
    return out;
  }

  function countCuts(item, M) {
    var tn = item.typename;
    if (tn === 'PathItem' || tn === 'CompoundPathItem') return isCut(item, M) ? 1 : 0;
    if (tn === 'GroupItem') {
      var n = 0, kids = kidsOf(item);
      for (var i = 0; i < kids.length; i++) n += countCuts(kids[i], M);
      return n;
    }
    return 0;
  }

  function cutsIn(item, M, bag) {
    var tn = item.typename, i;
    if (tn === 'PathItem' || tn === 'CompoundPathItem') { if (isCut(item, M)) bag.push(item); return bag; }
    if (tn === 'GroupItem') {
      var kids = kidsOf(item);
      for (i = 0; i < kids.length; i++) cutsIn(kids[i], M, bag);
    }
    return bag;
  }

  /* descend jusqu'au groupe qui ne contient qu'un seul contour : c'est une pièce */
  /* Un groupe dont les contours sont tous posés à même le groupe (aucun sous-groupe
     ne porte de coupe) est UNE pièce : un mot en lettrage, une pièce percée de trous
     de vis, un gabarit laser. Avant, chaque lettre partait toute seule. */
  function isFlatCutGroup(g, M) {
    if (g.typename !== 'GroupItem') return false;
    var kids = kidsOf(g), bare = 0;
    for (var i = 0; i < kids.length; i++) {
      var tn = kids[i].typename;
      if (tn === 'GroupItem') { if (countCuts(kids[i], M) > 0) return false; }
      else if ((tn === 'PathItem' || tn === 'CompoundPathItem') && isCut(kids[i], M)) bare++;
    }
    return bare > 1;
  }

  function findPieces(kids, M, out, stat, depth) {
    for (var i = 0; i < kids.length; i++) {
      var it = kids[i];
      try { if (it.locked || it.hidden) continue; } catch (e) { }
      var n = countCuts(it, M);
      var wrapper = (depth === 0 && kids.length === 1);   // PDF importé : un seul groupe qui contient tout le kit
      if (n === 1) out.push(it);
      else if (n > 1 && !wrapper && isFlatCutGroup(it, M)) out.push(it);
      else if (n > 1 && it.typename === 'GroupItem' && M.keepGroups && !wrapper) out.push(it);
      else if (n > 1 && it.typename === 'GroupItem' && depth < 16) findPieces(kidsOf(it), M, out, stat, depth + 1);
      else if (n > 1) out.push(it);
      else stat.orphans++;
    }
  }

  function boundsArea(it) {
    var b = it.geometricBounds;
    return Math.abs((b[2] - b[0]) * (b[1] - b[3]));
  }

  /* un contour tout seul récupère les visuels qu'il contient */
  function autoGroup(pieces, M, stat) {
    var i, bare = [];
    for (i = 0; i < pieces.length; i++) {
      if (pieces[i].typename !== 'GroupItem') bare.push({ it: pieces[i], idx: i });
    }
    if (!bare.length) return;
    bare.sort(function (a, b) { return boundsArea(a.it) - boundsArea(b.it); });

    for (i = 0; i < bare.length; i++) bare[i].it.note = 'MXNCUT';
    var TAKEN = {};

    for (i = 0; i < bare.length; i++) {
      var cut = bare[i].it, parent = cut.parent;
      if (!parent) continue;
      if (parent.typename === 'GroupItem' && parent.name === 'MXNEST_PIECE') continue;  // déjà regroupé
      if (parent.typename === 'GroupItem') { try { if (parent.clipped) continue; } catch (e) { } }
      var cb = cut.geometricBounds, sibs = kidsOf(parent), taken = 0;
      var members = [cut];                       // aucun groupe créé : les objets restent où ils sont
      for (var k = sibs.length - 1; k >= 0; k--) {
        var s = sibs[k];
        if (String(s.note || '') === 'MXNCUT') continue;
        if (s.typename === 'GroupItem' && s.name === 'MXNEST_PIECE') continue;
        var sb;
        try { sb = s.geometricBounds; } catch (e3) { continue; }
        if (sb[0] >= cb[0] - 0.5 && sb[2] <= cb[2] + 0.5 && sb[1] <= cb[1] + 0.5 && sb[3] >= cb[3] - 0.5) {
          var key = s.typename + ':' + sb.join(',');
          if (!TAKEN[key]) { members.push(s); TAKEN[key] = 1; taken++; }
        }
      }
      cut.note = '';
      pieces[bare[i].idx] = { typename: 'MXNSET', members: members, name: cut.name || 'pièce', item: cut };
      stat.grouped++;
      stat.orphans -= taken;
      if (stat.orphans < 0) stat.orphans = 0;
      if (!taken) stat.noArt++;
    }
  }

  /* --- empreinte d'une pièce : coupe > masque d'écrêtage > plus grand tracé > boîte --- */
  /* Recherche du masque d'écrêtage, à tous les niveaux.
     Trois façons de le reconnaître, parce qu'Illustrator n'est pas constant :
       - le drapeau clipping sur un tracé ou un tracé transparent ;
       - le drapeau clipped sur le groupe, auquel cas le masque est son PREMIER
         enfant, même si le drapeau clipping n'est pas remonté ;
       - le drapeau clipping porté par un sous-tracé d'un tracé transparent.
     Le deuxième cas est celui qui manquait : un groupe écrêté enfoui dans un
     autre groupe ressortait sans masque, et la pièce était calculée sur la
     silhouette de ses formes au lieu de son bloc. */
  function clipOfGroup(g) {
    var kids = kidsOf(g), i, k;
    for (i = 0; i < kids.length; i++) {
      k = kids[i];
      try { if ((k.typename === 'PathItem' || k.typename === 'CompoundPathItem') && k.clipping) return k; } catch (e) { }
    }
    for (i = 0; i < kids.length; i++) {
      k = kids[i];
      if (k.typename !== 'CompoundPathItem') continue;
      try {
        for (var j = 0; j < k.pathItems.length; j++) if (k.pathItems[j].clipping) return k;
      } catch (e2) { }
    }
    var isClipped = false;
    try { isClipped = g.clipped === true; } catch (e3) { }
    if (isClipped) {
      for (i = 0; i < kids.length; i++) {
        k = kids[i];
        if (k.typename === 'PathItem' || k.typename === 'CompoundPathItem') return k;
      }
    }
    return null;
  }

  function findClip(item, depth) {
    if (!item || item.typename !== 'GroupItem' || depth > 12) return null;
    var own = clipOfGroup(item);
    if (own) return own;
    var kids = kidsOf(item), best = null, bestA = -1;
    for (var i = 0; i < kids.length; i++) {
      var deep = findClip(kids[i], depth + 1);
      if (!deep) continue;
      var A = boundsArea(deep);          // plusieurs masques imbriqués : on garde le plus grand
      if (A > bestA) { bestA = A; best = deep; }
    }
    return best;
  }

  function biggestPath(item, skipRect) {
    var bag = collect(item, []), best = null, bestA = -1;
    for (var i = 0; i < bag.length; i++) {
      try {
        if (!isClosedish(bag[i])) continue;
        if (skipRect && isRectPath(bag[i])) continue;      // on ignore les rectangles de recadrage
        if (String(bag[i].note || '') === 'MXNCLIP') continue;
        if (bag[i].parent && String(bag[i].parent.note || '') === 'MXNCLIP') continue;
        var A = boundsArea(bag[i]);
        if (A > bestA) { bestA = A; best = bag[i]; }
      } catch (e) { }
    }
    return best;
  }

  // bornes de tout ce qui est visible dans la pièce (le masque écrête, donc il borne aussi)
  function visibleBounds(item, clip) {
    var bag = boxItems(item, collect(item, [])), out = null, i;
    for (i = 0; i < bag.length; i++) {
      if (String(bag[i].note || '') === 'MXNCLIP') continue;
      if (bag[i].parent && String(bag[i].parent.note || '') === 'MXNCLIP') continue;
      var b;
      try { b = bag[i].geometricBounds; } catch (e) { continue; }
      out = out ? [Math.min(out[0], b[0]), Math.max(out[1], b[1]),
                   Math.max(out[2], b[2]), Math.min(out[3], b[3])] : [b[0], b[1], b[2], b[3]];
    }
    if (!out) { try { out = item.geometricBounds; } catch (e2) { return null; } }
    if (clip) {                                  // rien ne dépasse du masque : on recoupe
      var c = clip.geometricBounds;
      out = [Math.max(out[0], c[0]), Math.min(out[1], c[1]),
             Math.min(out[2], c[2]), Math.max(out[3], c[3])];
    }
    return out;
  }

  function covers(a, b) {                        // a englobe-t-il b, à 0,5 pt près ?
    if (!a || !b) return false;
    return a[0] <= b[0] + 0.5 && a[1] >= b[1] - 0.5 && a[2] >= b[2] - 0.5 && a[3] <= b[3] + 0.5;
  }

  function closedPaths(item) {
    var bag = collect(item, []), out = [];
    for (var i = 0; i < bag.length; i++) {
      try {
        if (!isClosedish(bag[i])) continue;
        if (String(bag[i].note || '') === 'MXNCLIP') continue;
        if (boundsArea(bag[i]) < 4) continue;           // on ignore les vraies miettes (< 0,5 mm²)
        out.push(bag[i]);
        if (out.length >= 800) break;                   // lettrage : un mot = des dizaines de tracés
      } catch (e) { }
    }
    return out;
  }

  function boxRing(item) {          // boîte englobante en mm, y vers le bas (images, textes…)
    var b = item.geometricBounds;
    return [[[b[0] / MM, -b[1] / MM], [b[2] / MM, -b[1] / MM], [b[2] / MM, -b[3] / MM], [b[0] / MM, -b[3] / MM]]];
  }

  /* ce que les tracés fermés ne décrivent pas : textes vivants, images, symboles,
     traits ouverts (gravure laser) — ils prennent leur boîte, pour ne jamais déborder */
  /* 4.3.1 — un logo non nettoyé (PDF, lien non incorporé, vectorisation) =
     des milliers de traits ouverts. Avant : un rectangle PAR trait envoyé au
     calcul -> des milliers de formes, Illustrator figé. Au-delà de quelques
     dizaines, la pièce entière compte comme une seule boîte. */
  var EXTRAS_MAX = 40;
  function extrasOf(item, clip) {
    var bag = boxItems(item, []), paths = collect(item, []), out = [], i;
    if (paths.length > 400 || bag.length > EXTRAS_MAX) return clip ? [] : [item];
    for (i = 0; i < paths.length; i++) {
      try {
        if (isClosedish(paths[i])) continue;
        if (String(paths[i].note || '') === 'MXNCLIP') continue;
        out.push(paths[i]);
      } catch (e) { }
    }
    for (i = 0; i < bag.length; i++) out.push(bag[i]);
    if (out.length > EXTRAS_MAX) return clip ? [] : [item];
    if (!clip) return out;
    var cb = clip.geometricBounds, keep = [];
    for (i = 0; i < out.length; i++) {
      var b = out[i].geometricBounds;
      if (b[2] < cb[0] || b[0] > cb[2] || b[3] > cb[1] || b[1] < cb[3]) continue;   // hors masque : pas imprimé
      keep.push(out[i]);
    }
    return keep;
  }

  function clipBox(b, cb) {
    if (!cb) return b;
    return [Math.max(b[0], cb[0]), Math.min(b[1], cb[1]), Math.min(b[2], cb[2]), Math.max(b[3], cb[3])];
  }

  function footprint(item, M, tol) {
    var cuts = (M.mode === 'auto' && !M.key && !M.names.length) ? [] : cutsIn(item, M, []);
    var src = 'coupe', union = false, clipTo = null;
    if (!cuts.length && M.mode === 'auto') {
      var clip = findClip(item, 0);
      if (clip) clip.note = 'MXNCLIP';
      /* 4.3.1 — pièce avec masque, sans « serrer au dessin » : le masque fait foi,
         inutile de mesurer chaque tracé du visuel (25 s par pièce sur un logo
         importé non nettoyé). */
      var fast = !!clip && !M.tight;
      var big = fast ? null : biggestPath(item, true);     // plus grande forme hors masque et hors cadres
      var vis = fast ? null : visibleBounds(item, clip);   // tout ce que la pièce contient réellement
      var extras = (clip && !M.tight) ? [] : extrasOf(item, clip);
      if (clip) clip.note = '';

      // par défaut : le masque d'écrêtage fait foi — il borne tout ce qui est visible,
      // donc aucune pièce ne peut déborder sur sa voisine.
      // Option "serrer au dessin" : on prend la silhouette interne quand elle couvre tout.
      if (M.tight) {
        /* Serrage : silhouette de TOUTES les formes de la pièce, MAIS bornée par
           le masque — ce qui dépasse du masque n'est pas imprimé, donc ne doit
           pas gonfler la pièce. Une forme entièrement hors masque est ignorée. */
        var artAll = closedPaths(item), keep = [];
        var cb = clip ? clip.geometricBounds : null;
        for (var ai = 0; ai < artAll.length; ai++) {
          if (!cb) { keep.push(artAll[ai]); continue; }
          var ab = artAll[ai].geometricBounds;
          if (ab[2] < cb[0] || ab[0] > cb[2] || ab[3] > cb[1] || ab[1] < cb[3]) continue;  // hors masque
          keep.push(artAll[ai]);
        }
        if (keep.length) { cuts = keep; src = 'silhouette'; union = true; clipTo = clip; }
        else if (big) { cuts = [big]; src = 'tracé'; }
      }
      if (cuts.length) { /* déjà décidé */ }
      else if (M.tight && big && covers(big.geometricBounds, vis)) { cuts = [big]; src = 'tracé'; }
      else if (clip) { cuts = [clip]; src = 'masque'; }
      else if (big && covers(big.geometricBounds, vis)) { cuts = [big]; src = 'tracé'; }
      else if (big && !vis) { cuts = [big]; src = 'tracé'; }
      else {
        var all = closedPaths(item);            // silhouette complète : toutes les formes réunies
        if (all.length || extras.length) { cuts = all; src = 'silhouette'; union = true; }
        else { cuts = []; src = 'boîte'; }
      }
      if (src !== 'silhouette') extras = [];
    } else if (cuts.length > 1) {
      union = true;                 // plusieurs coupes (lettrage, trous) : une seule pièce pleine
    }
    var rings = [], subs = [], c, q;
    for (c = 0; c < cuts.length; c++) {
      if (cuts[c].typename === 'CompoundPathItem') {
        for (q = 0; q < cuts[c].pathItems.length; q++) subs.push(cuts[c].pathItems[q]);
      } else subs.push(cuts[c]);
    }
    for (var f = 0; f < subs.length; f++) {
      var poly = flatten(subs[f], tol);
      if (poly.length > 2) rings.push(poly);
    }
    if (extras && extras.length) {
      var ccb = clipTo ? clipTo.geometricBounds : null;
      for (var x = 0; x < extras.length; x++) {
        try {
          var eb = clipBox(extras[x].geometricBounds, ccb);
          if (eb[2] - eb[0] < 0.01 && eb[1] - eb[3] < 0.01) continue;
          if (eb[2] - eb[0] < 0.3) { eb[0] -= 0.15; eb[2] += 0.15; }   // trait vertical : épaisseur mini
          if (eb[1] - eb[3] < 0.3) { eb[1] += 0.15; eb[3] -= 0.15; }
          rings.push([[eb[0] / MM, -eb[1] / MM], [eb[2] / MM, -eb[1] / MM],
                      [eb[2] / MM, -eb[3] / MM], [eb[0] / MM, -eb[3] / MM]]);
          cuts.push(extras[x]);       // ils comptent aussi pour recaler la pièce à la pose
        } catch (eX) { }
      }
    }
    if ((!rings.length || src === 'boîte') && M.mode === 'auto') {
      try {
        var vb = visibleBounds(item, findClip(item, 0)) || item.geometricBounds;
        rings = [[[vb[0] / MM, -vb[1] / MM], [vb[2] / MM, -vb[1] / MM],
                  [vb[2] / MM, -vb[3] / MM], [vb[0] / MM, -vb[3] / MM]]];
        cuts = []; src = 'boîte';
      } catch (e) { }
    }
    return { rings: rings, cuts: cuts, src: src, union: union };
  }

  // un PDF importé n'a souvent qu'un seul gros groupe : on descend dedans
  /* Un groupe qui ne contient que des formes à plat (aucun sous-groupe) n'est pas un
     kit emballé : c'est un mot vectorisé, un logo, une pièce. On ne le casse pas —
     avant, un texte vectorisé partait en autant de pièces que de lettres. */
  function explode(roots, keepGroups) {
    var guard = 0;
    while (roots.length === 1 && roots[0].typename === 'GroupItem' && guard++ < 8) {
      var clipped = false;
      try { clipped = roots[0].clipped; } catch (e) { }
      if (clipped) break;
      var kids = kidsOf(roots[0]);
      if (kids.length < 2) break;
      var subGroups = 0;
      for (var k = 0; k < kids.length; k++) if (kids[k].typename === 'GroupItem') subGroups++;
      if (!subGroups) break;                     // que des formes : c'est UNE pièce
      if (keepGroups && subGroups < kids.length) break;
      roots = kids;
    }
    return roots;
  }

  /* --- diagnostic : ce qu'il y a réellement dans le fichier --- */
  function diagnose(doc) {
    var spots = {}, strokes = {}, total = 0;
    function walk(item, depth) {
      var tn = item.typename, i;
      if (tn === 'PathItem' || tn === 'CompoundPathItem') {
        total++;
        var keys = keysOf(item);
        for (i = 0; i < keys.length; i++) {
          if (!keys[i]) continue;
          if (keys[i].indexOf('spot:') === 0) spots[keys[i].substring(5)] = 1;
          else strokes[keys[i]] = (strokes[keys[i]] || 0) + 1;
        }
        return;
      }
      if (tn === 'GroupItem' && depth < 16) {
        var kids = kidsOf(item);
        for (i = 0; i < kids.length; i++) walk(kids[i], depth + 1);
      }
    }
    for (var L = 0; L < doc.layers.length; L++) {
      var kids = kidsOf(doc.layers[L]);
      for (var i = 0; i < kids.length; i++) walk(kids[i], 0);
    }
    var names = [], k;
    for (k in spots) if (spots.hasOwnProperty(k)) names.push(k);
    var cols = [];
    for (k in strokes) if (strokes.hasOwnProperty(k)) cols.push([k, strokes[k]]);
    cols.sort(function (a, b) { return b[1] - a[1]; });
    return { total: total, spots: names, colors: cols };
  }

  /* --- fichiers rangés par TYPE (SVG d'autres logiciels) ---
     Un groupe « Cutting Layer » / « Cut » / « Découpe » porte TOUS les contours de
     coupe du kit, un groupe « Logos » tous les logos, un groupe « Text » tous les
     textes. Pris tels quels, chacun ferait une seule pièce de plusieurs mètres.
     On reconstruit les pièces : un contour de coupe = une pièce, et chaque visuel
     rejoint le contour qui le contient. */
  var CUTNAME = /(^|[^a-z])(cut|cutting|cutcontour|contour|coupe|d[ée]coupe|thru)([^a-z]|$)/i;

  function bctr(b) { return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
  function inBox(pt, b, pad) { return pt[0] >= b[0] - pad && pt[0] <= b[2] + pad && pt[1] <= b[1] + pad && pt[1] >= b[3] - pad; }
  function overlapArea(a, b) {
    var w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[1], b[1]) - Math.max(a[3], b[3]);
    return (w > 0 && h > 0) ? w * h : 0;
  }

  var ALPHANAME = /^\s*alpha\s*$/i;
  function findCutContainer(roots, re) {
    re = re || CUTNAME;
    for (var i = 0; i < roots.length; i++) {
      var it = roots[i];
      if (it.typename !== 'GroupItem' && it.typename !== 'Layer') continue;
      if (!re.test(String(it.name || ''))) continue;
      var kids = kidsOf(it), n = 0;
      for (var k = 0; k < kids.length; k++) {
        var tn = kids[k].typename;
        if (tn === 'PathItem' || tn === 'CompoundPathItem' || tn === 'GroupItem') n++;
      }
      if (n >= 2) return it;
    }
    return null;
  }

  // combien de contours de coupe un objet touche : plus d'un = groupe fourre-tout à éclater
  /* Bornes VISIBLES : Illustrator compte dans les bornes d'un groupe écrêté tout
     ce que le masque cache. Un visuel débordant était donc rattaché à la
     mauvaise pièce. On prend le masque pour un groupe écrêté. */
  // masque d'un groupe : drapeau clipped du groupe OU tracé « clipping » parmi ses enfants
  function maskOf(g) {
    if (!g || g.typename !== 'GroupItem') return null;
    var kids = kidsOf(g), i;
    for (i = 0; i < kids.length; i++) {
      try { if ((kids[i].typename === 'PathItem' || kids[i].typename === 'CompoundPathItem') && kids[i].clipping) return kids[i]; } catch (e) { }
      try {
        if (kids[i].typename === 'CompoundPathItem')
          for (var j = 0; j < kids[i].pathItems.length; j++) if (kids[i].pathItems[j].clipping) return kids[i];
      } catch (e2) { }
    }
    var c = false;
    try { c = g.clipped === true; } catch (e3) { }
    if (c) for (i = 0; i < kids.length; i++) if (kids[i].typename === 'PathItem' || kids[i].typename === 'CompoundPathItem') return kids[i];
    return null;
  }

  function visBox(it, d) {
    d = d || 0;
    var tn = it.typename;
    if (tn === 'GroupItem') {
      var cp = maskOf(it);
      if (cp) { try { return cp.geometricBounds; } catch (eCp) { } }
      var nk = 0;
      try { nk = it.pageItems.length; } catch (eNk) { }
      if (d < 8 && nk <= 40) {          // logo importé = des centaines de tracés : sa boîte suffit
        var kids = kidsOf(it), out = null;
        for (var i = 0; i < kids.length; i++) {
          var b = visBox(kids[i], d + 1);
          if (!b) continue;
          out = out ? [Math.min(out[0], b[0]), Math.max(out[1], b[1]), Math.max(out[2], b[2]), Math.min(out[3], b[3])] : b;
        }
        if (out) return out;
      }
    }
    try { return it.geometricBounds; } catch (e2) { return null; }
  }

  function cutsCovered(b, cutBoxes) {
    var n = 0;
    for (var c = 0; c < cutBoxes.length; c++) if (overlapArea(b, cutBoxes[c]) > 0) n++;
    return n;
  }

  function unlockAll(it) {
    try { if (it.locked) it.locked = false; } catch (e) { }
    if (it.typename === 'GroupItem') for (var i = 0; i < it.pageItems.length; i++) unlockAll(it.pageItems[i]);
  }

  /* Structure des kits MX Spirit (SVG du configurateur) : Alpha = une forme par
     pièce, Graphic = visuels en masques, Logos, Text, Cutting Layer = coupes.
     Ces groupes peuvent être verrouillés ou éteints : on les cherche parmi TOUS
     les objets du premier niveau, pas seulement les objets actifs. */
  var REBUILT = [], REBUILT_BOX = [];
  function rebuildFromCutLayer(doc, roots, stat) {
    REBUILT = []; REBUILT_BOX = [];
    var top = [], dp = topItems(doc), t;
    for (t = 0; t < dp.length; t++) {
      try {
        if (isOff(dp[t])) continue;                     // décoché = on n'en veut pas : ni nesté, ni rallumé
        var ly = dp[t].layer; if (ly && !ly.visible) continue;
        top.push(dp[t]);
      } catch (eT) { }
    }
    var holder = findCutContainer(top) || findCutContainer(top, ALPHANAME);
    if (!holder) return null;
    var lockedOrOff = false;
    try { lockedOrOff = holder.locked || holder.hidden; } catch (eH) { }
    roots = [];
    for (t = 0; t < top.length; t++) {
      var off = false;
      try { off = top[t].hidden; } catch (eO) { }
      roots.push(top[t]);       // verrouillés compris : le verrou est levé le temps de la pose, puis remis
    }

    var cuts = kidsOf(holder), cutBoxes = [], i, c;
    for (i = 0; i < cuts.length; i++) cutBoxes.push(cuts[i].geometricBounds);

    // les visuels : on éclate les groupes « fourre-tout » (Logos, Text…) qui couvrent plusieurs pièces
    /* parcours en profondeur dans l'ordre d'empilement (du dessus vers le dessous) :
       chaque pièce garde l'ordre d'origine — visuel sur le fond Alpha, logos et
       textes par-dessus. */
    var art = [];
    function walkArt(it, d) {
      var b = visBox(it);
      if (!b) return;
      // un groupe qui porte un masque ne s'éclate JAMAIS : on casserait l'écrêtage
      if (it.typename === 'GroupItem' && !maskOf(it) && d < 6 && cutsCovered(b, cutBoxes) > 1) {
        var kk = kidsOf(it);
        for (var q = 0; q < kk.length; q++) walkArt(kk[q], d + 1);
        return;
      }
      art.push(it);
    }
    for (i = 0; i < roots.length; i++) if (roots[i] !== holder) walkArt(roots[i], 0);

    // chaque visuel va au contour qui contient son centre (le plus petit), sinon au plus recouvert
    var groups = [];
    for (c = 0; c < cuts.length; c++) groups.push([]);
    var lost = 0;
    for (i = 0; i < art.length; i++) {
      var ab = visBox(art[i]) || art[i].geometricBounds, ctr = bctr(ab), best = -1, bestA = 0;
      for (c = 0; c < cuts.length; c++) {
        if (!inBox(ctr, cutBoxes[c], 0)) continue;
        var A = boundsArea(cuts[c]);
        if (best < 0 || A < bestA) { best = c; bestA = A; }
      }
      if (best < 0) {
        for (c = 0; c < cuts.length; c++) {
          var ov = overlapArea(ab, cutBoxes[c]);
          if (ov > bestA) { bestA = ov; best = c; }
        }
      }
      if (best < 0) { lost++; continue; }
      groups[best].push(art[i]);
    }

    /* RIEN n'est regroupé ni recréé : la structure du fichier reste telle quelle.
       Une pièce est un ENSEMBLE d'objets (coupe, forme Alpha, visuel, logos…)
       que la pose déplacera et fera tourner d'un seul bloc. */
    var pieces = [];
    for (c = 0; c < cuts.length; c++) {
      var members = [cuts[c]].concat(groups[c]);
      var outline = [cuts[c]], extrasBox = [];
      /* Empreinte = tout ce qui s'IMPRIME : la coupe, la forme Alpha, et le
         dessin visible de chaque visuel (son masque s'il en a un, sinon ses
         formes fermées). Un visuel qui déborde de la coupe (pointes, fond
         perdu) ne doit jamais mordre sur la pièce voisine. */
      for (i = 0; i < groups[c].length; i++) {
        var m = groups[c][i], mt = m.typename;
        if (mt === 'PathItem' || mt === 'CompoundPathItem') {
          try { if (mt === 'PathItem' && !isClosedish(m)) continue; } catch (eCl) { }
          outline.push(m); continue;
        }
        if (mt === 'GroupItem') {
          var mk = maskOf(m);
          if (mk) { outline.push(mk); continue; }
          var cp = closedPaths(m);
          for (var cq = 0; cq < cp.length; cq++) outline.push(cp[cq]);
          continue;
        }
        extrasBox.push(m);                       // texte vivant, image… : sa boîte
      }
      REBUILT[pieces.length] = outline;
      REBUILT_BOX[pieces.length] = extrasBox;
      pieces.push({ typename: 'MXNSET', members: members, name: 'pièce ' + (c + 1), item: cuts[c] });
    }
    stat.rebuilt = pieces.length;
    stat.orphans += lost;
    return pieces;
  }

  /* 4.4.1 — garde seulement les contours qui ont une vraie surface :
     au moins 3 sommets distincts et plus de 0,001 mm². Les coordonnées sont
     arrondies au 1/100 mm comme dans l'envoi au panneau, pour juger ce que
     le moteur recevra réellement. */
  function solidRings(rings) {
    var out = [], r, i;
    for (r = 0; r < rings.length; r++) {
      var ring = rings[r], pts = [], seen = {};
      if (!ring || ring.length < 3) continue;
      for (i = 0; i < ring.length; i++) {
        var x = Math.round(ring[i][0] * 100) / 100, y = Math.round(ring[i][1] * 100) / 100, k = x + ',' + y;
        if (!seen[k]) { seen[k] = 1; pts.push([x, y]); }
      }
      if (pts.length < 3) continue;
      var a = 0;
      for (i = 0; i < pts.length; i++) {
        var p = pts[i], q = pts[(i + 1) % pts.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      if (Math.abs(a / 2) < 0.001) continue;
      out.push(ring);
    }
    return out;
  }

  /* --- lecture des pièces --- */
  function scan(doc, M, selOnly, regroup, tol) {
    var stat = { orphans: 0, grouped: 0, noArt: 0, byBox: 0, byMask: 0, bySil: 0, off: 0, rebuilt: 0 }, roots = [], i;
    if (doc.selection && doc.selection.length > 1) {
      for (i = 0; i < doc.selection.length; i++) roots.push(doc.selection[i]);
    } else if (!selOnly) {
      roots = liveRoots(doc);       // calques, sous-calques ; tout ce qui est éteint ou verrouillé est sauté
    } else if (doc.selection && doc.selection.length) {
      roots.push(doc.selection[0]);
    }

    var pieces = [];
    var hasMatcher = (M.mode === 'color' && M.key) || (M.mode === 'spot' && M.names.length);
    var rebuilt = null;
    var live = [];
    for (i = 0; i < roots.length; i++) { if (isLive(roots[i])) live.push(roots[i]); else stat.off++; }
    roots = live;
    if (hasMatcher) {
      findPieces(roots, M, pieces, stat, 0);
      if (regroup) autoGroup(pieces, M, stat);
    } else {
      rebuilt = rebuildFromCutLayer(doc, explode(roots, false).length > 1 ? explode(roots, false) : roots, stat);
      pieces = rebuilt || explode(roots, M.keepGroups);   // mode automatique : 1 objet de premier niveau = 1 pièce
    }

    var parts = [];
    for (i = 0; i < pieces.length; i++) {
      var it = pieces[i];
      try { if (it.locked || it.hidden) continue; } catch (e) { }
      var fp;
      if (rebuilt && REBUILT[i]) {                 // pièce reconstruite : empreinte = coupe + forme Alpha
        var subsR = [], ringsR = [], o2, q2;
        for (o2 = 0; o2 < REBUILT[i].length; o2++) {
          var oi = REBUILT[i][o2];
          if (oi.typename === 'CompoundPathItem') { for (q2 = 0; q2 < oi.pathItems.length; q2++) subsR.push(oi.pathItems[q2]); }
          else subsR.push(oi);
        }
        for (o2 = 0; o2 < subsR.length; o2++) { var pr = flatten(subsR[o2], tol); if (pr.length > 2) ringsR.push(pr); }
        var cutsR = REBUILT[i].slice(0), bx = REBUILT_BOX[i] || [];
        for (o2 = 0; o2 < bx.length; o2++) {
          try { var bb = visBox(bx[o2]); ringsR.push([[bb[0] / MM, -bb[1] / MM], [bb[2] / MM, -bb[1] / MM], [bb[2] / MM, -bb[3] / MM], [bb[0] / MM, -bb[3] / MM]]); cutsR.push(bx[o2]); } catch (eBx) { }
        }
        fp = { rings: ringsR, cuts: cutsR, src: 'coupe', union: true };
      } else if (it.typename === 'MXNSET') fp = footprint(it.item, M, tol);
      else fp = footprint(it, M, tol);
      /* 4.4.1 — un point d'ancrage isolé (ou tout objet sans surface : tracé
         vide, groupe vide) donnait une pièce de taille zéro. Sparrow l'écartait,
         puis le contrôle final voyait une pièce manquante et TOUT le nesting
         partait en erreur. Un contour sans surface n'est pas une pièce : on
         l'enlève, et s'il ne reste rien, l'objet est simplement ignoré. */
      fp.rings = solidRings(fp.rings);
      if (!fp.rings.length) { stat.orphans++; continue; }
      if (fp.src === 'boîte') stat.byBox++;
      if (fp.src === 'silhouette') stat.bySil++;
      if (fp.src === 'masque') stat.byMask++;
      parts.push({ item: it, cuts: fp.cuts, rings: fp.rings, src: fp.src, union: fp.union,
                   name: it.name || it.typename, set: it.typename === 'MXNSET' ? it.members : null });
    }
    return { parts: parts, stat: stat };
  }

  /* --- application dans le document --- */
  function applyResult(doc, res, fitArtboard, sheetWidth) {
    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()];
    var rect = ab.artboardRect, originX = rect[0], originY = rect[1], done = 0;

    for (var i = 0; i < res.placements.length; i++) {
      var P = res.placements[i], item = P.part.item;
      if (P.angle) item.rotate(-P.angle, true, true, true, true, Transformation.CENTER);  // 6 arguments : le 6e est la constante de rotation

      var cuts = P.part.cuts, L = null, T = null;
      if (!cuts.length) cuts = [item];                 // pièce calée sur sa boîte (image, texte…)
      for (var k = 0; k < cuts.length; k++) {
        var gb = cuts[k].geometricBounds;
        if (L === null || gb[0] < L) L = gb[0];
        if (T === null || gb[1] > T) T = gb[1];
      }
      if (L === null) { var g2 = item.geometricBounds; L = g2[0]; T = g2[1]; }

      item.translate(originX + P.x * MM - L, originY - P.y * MM - T, true, true, true, true);
      done++;
    }

    if (fitArtboard && res.length > 0) {
      ab.artboardRect = [originX, originY, originX + sheetWidth * MM, originY - res.length * MM];
    }
    return done;
  }

  // tracé servant de modèle : un tracé de la sélection, de préférence non rempli
  function pickReference(doc) {
    if (!doc.selection || !doc.selection.length) return null;
    var bag = [], i;
    for (i = 0; i < doc.selection.length; i++) collect(doc.selection[i], bag);
    for (i = 0; i < bag.length; i++) {
      try { if (bag[i].stroked && !bag[i].filled) return bag[i]; } catch (e) { }
    }
    return bag.length ? bag[0] : null;
  }

/* ================= points d'entrée appelés par le panneau ================= */

function mxnsPing() {
  try {
    return 'OK\t' + app.name + '\t' + app.version + '\t' +
           (app.documents.length ? app.activeDocument.name : '-');
  } catch (e) { return 'ERR\t' + e; }
}

function mxnsDiag() {
  try {
    var d = diagnose(app.activeDocument), out = ['OK', 'TOTAL\t' + d.total];
    for (var i = 0; i < d.spots.length; i++) out.push('SPOT\t' + d.spots[i]);
    for (var j = 0; j < d.colors.length && j < 8; j++) out.push('COL\t' + d.colors[j][0] + '\t' + d.colors[j][1]);
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e; }
}

/* 4.3.1 — aucune boîte de dialogue cachée (lien manquant, police absente…) :
   derrière le panneau elle bloquait Illustrator comme un plantage. */
function mxnsScan(mode, namesCsv, selOnly, regroup, tight, keepGroups) {
  var ui = null;
  try { ui = app.userInteractionLevel; app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS; } catch (eUI) { }
  var r = _mxnsScan(mode, namesCsv, selOnly, regroup, tight, keepGroups);
  try { if (ui !== null) app.userInteractionLevel = ui; } catch (eUI2) { }
  return r;
}
function _mxnsScan(mode, namesCsv, selOnly, regroup, tight, keepGroups) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, i;
    var names = String(namesCsv).toLowerCase().split(',');
    for (i = 0; i < names.length; i++) names[i] = names[i].replace(/^\s+|\s+$/g, '');
    var M = { mode: String(mode), names: (String(mode) === 'spot' ? names : []), key: '',
              tight: String(tight) === 'true', keepGroups: String(keepGroups) === 'true' };
    if (M.mode === 'color') {
      var ref = pickReference(doc);
      if (!ref) return 'ERR\tSélectionne un contour de coupe avant de lancer';
      var k = keysOf(ref);
      if (!k.length) return 'ERR\tLe tracé sélectionné n\'a ni fond ni contour reconnaissable';
      M.key = k[0];
    }
    var s = scan(doc, M, String(selOnly) === 'true', String(regroup) === 'true', 0.08);
    /* Références directes conservées d'un appel à l'autre : le panneau et
       Illustrator partagent le même moteur ExtendScript pendant la session.
       L'étiquette dans la note reste en secours si ces références sont perdues. */
    $.global.MXNS_ITEMS = [null];
    $.global.MXNS_CUTS = [null];
    $.global.MXNS_SESSION = String(new Date().getTime());
    /* On retient le document analysé. Les références d'objets gardées ci-dessus
       n'ont de sens que dans CELUI-LÀ : si l'utilisateur passe sur un autre
       fichier sans relancer l'analyse, les poser reviendrait à déplacer des
       objets d'un document qui n'est plus à l'écran — ou à n'en retrouver
       aucun. C'est très exactement le scénario des « pièces oubliées ». */
    $.global.MXNS_DOC = String(doc.name) + '|' + String(doc.fullName || '');
    var out = ['OK', 'SESSION\t' + $.global.MXNS_SESSION];
    for (var p = 0; p < s.parts.length; p++) {
      var part = s.parts[p], uid = p + 1;
      $.global.MXNS_ITEMS[uid] = part.item;
      $.global.MXNS_CUTS[uid] = part.cuts;
      part.item.note = TAG + uid;
      for (var c = 0; c < part.cuts.length; c++) {
        try { part.cuts[c].note = CUTTAG + uid; } catch (eC) {}
      }
      out.push('P\t' + uid + '\t' + (part.name || 'piece') + '\t' + part.src + '\t' + (part.union ? 1 : 0));
      for (var r = 0; r < part.rings.length; r++) {
        var ring = part.rings[r], buf = [];
        for (var q = 0; q < ring.length; q++) {
          buf.push((Math.round(ring[q][0] * 100) / 100) + ',' + (Math.round(ring[q][1] * 100) / 100));
        }
        out.push('R\t' + buf.join(' '));
      }
    }
    out.push('END\t' + s.parts.length + '\t' + s.stat.orphans + '\t' + s.stat.grouped + '\t' +
             s.stat.byMask + '\t' + s.stat.bySil + '\t' + s.stat.byBox + '\t' + s.stat.off + '\t' + s.stat.rebuilt);
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* payload : "uid,angle,xmm,ymm;..."  — x,y = coin haut-gauche visé */
/* 4.3.1 — aucune boîte de dialogue cachée (lien manquant, police absente…) :
   derrière le panneau elle bloquait Illustrator comme un plantage. */
function mxnsApply(payload, sheetWidth, lengthMm, fitArtboard, session) {
  var ui = null;
  try { ui = app.userInteractionLevel; app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS; } catch (eUI) { }
  var r = _mxnsApply(payload, sheetWidth, lengthMm, fitArtboard, session);
  try { if (ui !== null) app.userInteractionLevel = ui; } catch (eUI2) { }
  return r;
}
function _mxnsApply(payload, sheetWidth, lengthMm, fitArtboard, session) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    /* Le plan doit venir de l'analyse EN COURS : sinon on pose des pièces d'un
       autre relevé et la moitié devient introuvable. */
    var cur = '';
    try { cur = String($.global.MXNS_SESSION || ''); } catch (eS) {}
    if (String(session) && cur && String(session) !== cur) {
      return 'ERR\tCe plan vient d\'une analyse précédente. Relance Analyser, puis Imbriquer.';
    }
    var curDoc = '';
    try { curDoc = String(app.activeDocument.name) + '|' + String(app.activeDocument.fullName || ''); } catch (eD) {}
    var scanDoc = '';
    try { scanDoc = String($.global.MXNS_DOC || ''); } catch (eD2) {}
    if (scanDoc && curDoc && scanDoc !== curDoc) {
      return 'ERR\tCe plan a été calculé sur un autre document. Relance Analyser sur celui-ci.';
    }
    var doc = app.activeDocument, i, j;

    /* recherche RECURSIVE : une pièce peut être enfouie dans un groupe parent
       (PDF importé), elle n'est pas forcément au premier niveau du calque. */
    /* index par étiquette : construit seulement si une référence directe est perdue,
       et sans descendre dans une pièce déjà trouvée (avant : TOUT le fichier à chaque pose) */
    var index = null;
    function buildIndex() {
      index = {};
      function w(it, d) {
        var nt = '';
        try { nt = String(it.note || ''); } catch (eN) { }
        if (nt.indexOf(TAG) === 0) { index[nt.substring(TAG.length)] = it; return; }
        try { if (it.typename === 'GroupItem' && d < 16) for (var k = 0; k < it.pageItems.length; k++) w(it.pageItems[k], d + 1); } catch (eW) { }
      }
      var tp = topItems(doc);
      for (var t = 0; t < tp.length; t++) w(tp[t], 0);
    }

    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()];
    var lowestB = null, pulledIn = 0;
    var rect = ab.artboardRect, originX = rect[0], originY = rect[1];
    var rows = String(payload).split(';'), done = 0, miss = 0;

    for (var r = 0; r < rows.length; r++) {
      if (!rows[r]) continue;
      var f = rows[r].split(',');
      var item = null;
      try { if ($.global.MXNS_ITEMS && $.global.MXNS_ITEMS[f[0]]) item = $.global.MXNS_ITEMS[f[0]]; } catch (eG) {}
      try { if (item) { var probe = item.typename; } } catch (eDead) { item = null; }   // objet supprimé entre-temps
      if (!item) { if (!index) buildIndex(); item = index[f[0]]; }
      if (!item) { miss++; continue; }
      var ang = parseFloat(f[1]), tx = parseFloat(f[2]), ty = parseFloat(f[3]);
      /* une pièce qu'on ne peut pas bouger (calque verrouillé ou éteint entre l'analyse
         et la pose) ne doit plus faire échouer TOUT le plan : on la compte et on continue */
      var st = { rotated: false }, held = [];
      var placeOne = function (deepU) {
      var locks = unlockFor(item.typename === 'MXNSET' ? item.members : [item], deepU);   // verrous rendus juste après la pose
      for (var hk = 0; hk < locks.length; hk++) held.push(locks[hk]);
      if (ang && !st.rotated) {
        if (item.typename === 'MXNSET') rotateSet(item.members, -ang);
        else item.rotate(-ang, true, true, true, true, Transformation.CENTER);
        st.rotated = true;
      }

      /* on se recale sur les tracés qui ont servi au calcul, pas sur l'objet entier */
      var Lb = null, Tb = null, want = CUTTAG + f[0], cuts = null, gb;
      try { if ($.global.MXNS_CUTS) cuts = $.global.MXNS_CUTS[f[0]]; } catch (eC) {}
      if (cuts && cuts.length) {
        for (j = 0; j < cuts.length; j++) {
          try {
            gb = cuts[j].geometricBounds;
            if (Lb === null || gb[0] < Lb) Lb = gb[0];
            if (Tb === null || gb[1] > Tb) Tb = gb[1];
          } catch (eB) {}
        }
      } else {
        var bag = collect(item, []);
        for (j = 0; j < bag.length; j++) {
          if (String(bag[j].note || '') !== want) continue;
          gb = bag[j].geometricBounds;
          if (Lb === null || gb[0] < Lb) Lb = gb[0];
          if (Tb === null || gb[1] > Tb) Tb = gb[1];
        }
      }
      if (Lb === null) { var gi = item.typename === 'MXNSET' ? item.item.geometricBounds : item.geometricBounds; Lb = gi[0]; Tb = gi[1]; }

      var dxA = originX + tx * MM - Lb, dyA = originY - ty * MM - Tb;
      if (item.typename === 'MXNSET') { for (var mI = 0; mI < item.members.length; mI++) item.members[mI].translate(dxA, dyA, true, true, true, true); }
      else item.translate(dxA, dyA, true, true, true, true);
      /* 4.4 — une pièce ne doit jamais sortir de la laize : avec un bord à 0, l'arrondi
         du calcul (1 px = la précision choisie) pouvait la faire dépasser d'1 mm à droite
         ou à gauche. On la rentre du dépassement mesuré sur ses tracés de coupe. */
      try {
        var refsX = (cuts && cuts.length) ? cuts : [item.typename === 'MXNSET' ? item.item : item];
        var minL = null, maxR = null;
        for (var rX = 0; rX < refsX.length; rX++) {
          var gX = refsX[rX].geometricBounds;
          if (minL === null || gX[0] < minL) minL = gX[0];
          if (maxR === null || gX[2] > maxR) maxR = gX[2];
        }
        var rightEdge = originX + parseFloat(sheetWidth) * MM, shiftX = 0;
        if (maxR !== null && maxR > rightEdge) shiftX = rightEdge - maxR;
        if (minL !== null && minL + shiftX < originX) shiftX = originX - minL;
        if (shiftX && Math.abs(shiftX) <= 5 * MM) {
          if (item.typename === 'MXNSET') { for (var mJ = 0; mJ < item.members.length; mJ++) item.members[mJ].translate(shiftX, 0, true, true, true, true); }
          else item.translate(shiftX, 0, true, true, true, true);
          pulledIn++;
        }
      } catch (eEdge) {}
      /* 4.4 — on note où finit réellement la pièce (sur ses tracés de coupe) */
      try {
        var refs = (cuts && cuts.length) ? cuts : [item.typename === 'MXNSET' ? item.item : item];
        for (var rB = 0; rB < refs.length; rB++) {
          var gB = refs[rB].geometricBounds;
          if (lowestB === null || gB[3] < lowestB) lowestB = gB[3];
        }
      } catch (eLow) {}
      };
      try { placeOne(false); done++; }
      catch (eMove) {
        try { placeOne(true); done++; } catch (eMove2) { miss++; }   // un objet verrouillé À L'INTÉRIEUR de la pièce
      }
      relock(held);
    }

    if (String(fitArtboard) === 'true' && parseFloat(lengthMm) > 0) {
      /* 4.4 — le plan de travail descend au moins jusqu'au bas réel des pièces :
         il était taillé sur la longueur annoncée par le calcul, parfois quelques
         mm trop court, et les pièces du bas (puis les logos) en dépassaient. */
      var bottom = originY - parseFloat(lengthMm) * MM;
      if (lowestB !== null && lowestB < bottom) bottom = lowestB;
      ab.artboardRect = [originX, originY,
                         originX + parseFloat(sheetWidth) * MM,
                         bottom];
    }
    try { $.global.MXNS_SHEET_ORIGIN = [originX, originY]; } catch (eO) {}
    app.redraw();
    return 'OK\t' + done + '\t' + miss;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

function mxnsSelect(uid) {
  try {
    var it = $.global.MXNS_ITEMS ? $.global.MXNS_ITEMS[uid] : null;
    if (!it) return 'ERR\tpièce introuvable';
    app.activeDocument.selection = null;
    it.selected = true;
    try { app.activeDocument.views[0].centerPoint = bctr(it.geometricBounds); } catch (eV) { }
    app.redraw();
    return 'OK';
  } catch (e) { return 'ERR\t' + e; }
}

/* Fait tourner un ensemble d'objets d'un seul bloc, autour du centre commun,
   sans les regrouper : chacun tourne sur lui-même puis glisse là où la
   rotation de l'ensemble l'amène. */
/* Un objet verrouillé ne se déplace pas : on lève le verrou le temps de la pose,
   puis on le remet. Rien n'est rallumé, rien ne change d'état. */
/* 4.3.1 — par défaut on ne regarde que la pièce et ses parents. Avant, on
   lisait le verrou de CHAQUE tracé de la pièce (des milliers sur un logo
   importé) : la pose était bien plus lente qu'en 4.2. La descente complète
   n'est faite que si la pose a échoué (deep = true). */
function unlockFor(members, deep) {
  var list = [];
  function walk(it, d) {
    try { if (it.locked) { it.locked = false; list.push(it); } } catch (e) { }
    if (deep && it.typename === 'GroupItem') for (var i = 0; i < it.pageItems.length; i++) walk(it.pageItems[i], d + 1);
  }
  for (var m = 0; m < members.length; m++) {
    walk(members[m], 0);
    var p = members[m].parent, g = 0;          // un parent verrouillé bloque aussi
    while (p && p.typename === 'GroupItem' && g++ < 20) {
      try { if (p.locked) { p.locked = false; list.push(p); } } catch (e2) { }
      p = p.parent;
    }
  }
  return list;
}
function relock(list) {
  if (!list) return;
  for (var i = list.length - 1; i >= 0; i--) { try { list[i].locked = true; } catch (e) { } }
}

function rotateSet(members, deg) {
  var L = null, T = null, R = null, B = null, i, b;
  for (i = 0; i < members.length; i++) {
    b = members[i].geometricBounds;
    L = L === null ? b[0] : Math.min(L, b[0]); T = T === null ? b[1] : Math.max(T, b[1]);
    R = R === null ? b[2] : Math.max(R, b[2]); B = B === null ? b[3] : Math.min(B, b[3]);
  }
  var px = (L + R) / 2, py = (T + B) / 2, a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  for (i = 0; i < members.length; i++) {
    var m = members[i];
    b = m.geometricBounds;
    var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    m.rotate(deg, true, true, true, true, Transformation.CENTER);
    var nx = px + (cx - px) * ca - (cy - py) * sa, ny = py + (cx - px) * sa + (cy - py) * ca;
    m.translate(nx - cx, ny - cy, true, true, true, true);   // le centre de rotation de l'objet ne bouge pas : on le déplace là où il doit aller
  }
}

function mxnsUndo() { try { app.undo(); app.redraw(); return 'OK'; } catch (e) { return 'ERR\t' + e; } }


/* ================= repères de découpe ================= */
/* Quatre ronds noirs pleins aux coins du plan de travail, sur un calque à part.
   Posés APRES l'imbrication : ils ne mangent pas de place dans le calcul.
   Diamètre et retrait réglables ; par défaut 10 mm de diamètre, 10 mm du bord,
   les valeurs relevées sur les planches de l'atelier. */

function mxnsMarks(diamMm, insetMm, layerName, dryRun, shape, lineMm) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument;
    var d = parseFloat(String(diamMm).replace(',', '.')) || 10;
    var ins = parseFloat(String(insetMm).replace(',', '.'));
    if (isNaN(ins)) ins = 10;
    var name = String(layerName || 'Regmark');
    var dry = String(dryRun) === 'true';
    var shp = String(shape || 'circle');
    var lw = parseFloat(String(lineMm).replace(',', '.')); if (isNaN(lw) || lw <= 0) lw = 1;

    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var L = ab[0], T = ab[1], R = ab[2], B = ab[3];
    var dp = d * MM, ip = ins * MM;

    /* [gauche, haut] de chaque rond, en points, y vers le haut */
    var pos = [
      [L + ip,          T - ip],
      [R - ip - dp,     T - ip],
      [L + ip,          B + ip + dp],
      [R - ip - dp,     B + ip + dp]
    ];

    /* un repère recouvert par une pièce ne sera pas lu par la caméra : on regarde
       avant de dessiner, et on le dit. */
    var covered = 0, i, j;
    var bag = [];
    for (var Lay = 0; Lay < doc.layers.length; Lay++) {
      if (doc.layers[Lay].name === name) continue;
      var kids = kidsOf(doc.layers[Lay]);
      for (i = 0; i < kids.length; i++) bag.push(kids[i]);
    }
    for (i = 0; i < pos.length; i++) {
      var mx0 = pos[i][0], my1 = pos[i][1], mx1 = mx0 + dp, my0 = my1 - dp;
      for (j = 0; j < bag.length; j++) {
        var gb;
        try { gb = bag[j].geometricBounds; } catch (eB) { continue; }
        if (gb[0] < mx1 && gb[2] > mx0 && gb[3] < my1 && gb[1] > my0) { covered++; break; }
      }
    }
    if (dry) return 'OK\t0\t' + covered;

    var layer = null;
    for (var k = 0; k < doc.layers.length; k++) {
      if (doc.layers[k].name === name) { layer = doc.layers[k]; break; }
    }
    if (!layer) { layer = doc.layers.add(); layer.name = name; }
    try { layer.locked = false; layer.visible = true; } catch (eL) {}

    /* on efface les repères précédents plutôt que de les empiler */
    for (var z = layer.pageItems.length - 1; z >= 0; z--) {
      if (String(layer.pageItems[z].name || '').indexOf('REGMARK') === 0) {
        try { layer.pageItems[z].remove(); } catch (eR) {}
      }
    }

    /* noir franc : un noir riche bouge sous la caméra, et un contour changerait
       la taille mesurée par le capteur. */
    var black;
    try {
      if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
        black = new CMYKColor();
        black.cyan = 0; black.magenta = 0; black.yellow = 0; black.black = 100;
      } else {
        black = new RGBColor();
        black.red = 0; black.green = 0; black.blue = 0;
      }
    } catch (eC) {
      black = new RGBColor(); black.red = 0; black.green = 0; black.blue = 0;
    }

    var made = 0;
    for (i = 0; i < pos.length; i++) {
      var el;
      if (shp === 'square') {
        el = layer.pathItems.rectangle(pos[i][1], pos[i][0], dp, dp);
        el.filled = true; el.fillColor = black; el.stroked = false;
      } else if (shp === 'corner') {
        /* Angle rentrant, tracé d'un seul trait — Graphtec impose une ligne
           unique : deux traits croisés donnent un angle ébréché que le capteur
           ne lit pas. Le sommet de l'angle est le point de référence. */
        var dirX = (i === 0 || i === 2) ? 1 : -1;
        var dirY = (i < 2) ? -1 : 1;
        var half = lw * MM / 2;
        var cx = (dirX > 0 ? pos[i][0] : pos[i][0] + dp) + dirX * half;
        var cy = (dirY < 0 ? pos[i][1] : pos[i][1] - dp) + dirY * half;
        el = layer.pathItems.add();
        el.setEntirePath([[cx + dirX * dp, cy], [cx, cy], [cx, cy + dirY * dp]]);
        el.filled = false;
        el.stroked = true; el.strokeColor = black; el.strokeWidth = lw * MM;
        try { el.strokeJoin = StrokeJoin.MITERENDJOIN; } catch (eJ) {}
        try { el.strokeCap = StrokeCap.BUTTENDCAP; } catch (eP) {}
      } else {
        el = layer.pathItems.ellipse(pos[i][1], pos[i][0], dp, dp);
        el.filled = true; el.fillColor = black; el.stroked = false;
      }
      el.name = 'REGMARK_' + (i + 1);
      made++;
    }
    try { layer.locked = true; } catch (eK) {}
    app.redraw();
    return 'OK\t' + made + '\t' + covered;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}


/* ================= fond perdu =================
 * On remplace la géométrie du MASQUE d'écrêtage par le contour élargi calculé
 * dans le panneau. Le tracé de coupe n'est pas touché : la lame coupe toujours
 * au même endroit, mais le dessin déborde derrière, ce qui évite le liseré
 * blanc si la découpe dévie d'un cheveu.
 *
 * Une pièce sans masque est laissée telle quelle et comptée à part : sans
 * masque, il n'y a rien à élargir, et toucher au dessin lui-même serait le
 * déformer.
 *
 * payload : "uid|x,y x,y ...;uid|..."  en millimètres, y vers le bas
 */
function mxnsBleed(payload, session) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var cur = '';
    try { cur = String($.global.MXNS_SESSION || ''); } catch (eS) {}
    if (String(session) && cur && String(session) !== cur) {
      return 'ERR\tCe fond perdu vient d\'une analyse précédente. Relance Analyser.';
    }
    var doc = app.activeDocument;
    var curDoc = '', scanDoc = '';
    try { curDoc = String(doc.name) + '|' + String(doc.fullName || ''); } catch (eD) {}
    try { scanDoc = String($.global.MXNS_DOC || ''); } catch (eD2) {}
    if (scanDoc && curDoc && scanDoc !== curDoc) {
      return 'ERR\tAnalyse faite sur un autre document. Relance Analyser ici.';
    }

    /* SÉLECTION D'ABORD.
     * Un fond perdu ne se décide pas planche entière : sur un kit, certaines
     * pièces en veulent, d'autres non — un numéro collé bord à bord n'a rien à
     * faire déborder. Si quelque chose est sélectionné dans Illustrator, on ne
     * traite que ça ; sinon, tout le document. C'est la règle de tous les
     * outils de prépresse, et c'est celle qu'on attend.
     *
     * Une pièce compte comme sélectionnée si l'objet sélectionné est la pièce
     * elle-même, son parent (on a cliqué le groupe), ou l'un de ses enfants
     * (on a cliqué le tracé de coupe à l'intérieur). */
    var selOnly = [], si;
    try {
      if (doc.selection && doc.selection.length) {
        for (si = 0; si < doc.selection.length; si++) selOnly.push(doc.selection[si]);
      }
    } catch (eSel) { selOnly = []; }

    function sameItem(a, b) {
      if (!a || !b) return false;
      try { if (a === b) return true; } catch (e1) {}
      try {
        if (a.typename !== b.typename) return false;
        var ga = a.geometricBounds, gb = b.geometricBounds;
        if (Math.abs(ga[0] - gb[0]) > 0.001 || Math.abs(ga[1] - gb[1]) > 0.001) return false;
        if (Math.abs(ga[2] - gb[2]) > 0.001 || Math.abs(ga[3] - gb[3]) > 0.001) return false;
        return String(a.name || '') === String(b.name || '');
      } catch (e2) { return false; }
    }

    function isSelected(item) {
      if (!selOnly.length) return true;              // rien de sélectionné : tout le document
      var k;
      for (k = 0; k < selOnly.length; k++) {
        if (sameItem(item, selOnly[k])) return true;
        /* l'objet sélectionné est-il DANS la pièce ? */
        var bag = collect(item, []);
        for (var b = 0; b < bag.length; b++) if (sameItem(bag[b], selOnly[k])) return true;
        /* la pièce est-elle DANS l'objet sélectionné ? */
        if (selOnly[k].typename === 'GroupItem') {
          var bag2 = [];
          try { bag2 = kidsOf(selOnly[k]); } catch (e3) { bag2 = []; }
          for (var c = 0; c < bag2.length; c++) if (sameItem(bag2[c], item)) return true;
        }
      }
      return false;
    }

    var rows = String(payload).split(';'), done = 0, noMask = 0, skipped = 0, made = 0;
    for (var r = 0; r < rows.length; r++) {
      if (!rows[r]) continue;
      var cut = rows[r].indexOf('|');
      if (cut < 0) continue;
      var uid = rows[r].substring(0, cut);
      var pts = rows[r].substring(cut + 1).split(' ');

      var item = null;
      try { if ($.global.MXNS_ITEMS) item = $.global.MXNS_ITEMS[uid]; } catch (eG) {}
      if (!item) continue;
      try { var probe = item.typename; } catch (eDead) { continue; }

      if (!isSelected(item)) { skipped++; continue; }

      var arr = [];
      for (var i = 0; i < pts.length; i++) {
        var xy = pts[i].split(',');
        if (xy.length !== 2) continue;
        arr.push([parseFloat(xy[0]) * MM, -parseFloat(xy[1]) * MM]);
      }
      if (arr.length < 3) continue;

      var clip = findClip(item, 0);
      if (clip && clip.typename === 'PathItem') {
        /* masque déjà là : on réécrit sa géométrie, sans en ajouter un second */
        try {
          mxa_setPath(clip, arr);
          clip.closed = true;
          done++;
        } catch (eSet) { }
        continue;
      }

      /* PAS DE MASQUE : on en crée un. C'est le cas courant en déco — la pièce
       * a son tracé de coupe et son dessin, mais rien qui écrête. On pose donc
       * un nouveau tracé, copie de la coupe élargie de X mm, en tête du groupe,
       * et on le déclare masque. Le tracé de coupe d'origine n'est pas touché :
       * il reste tel quel, en CutContour, pour la machine. */
      var host = (item.typename === 'GroupItem') ? item : null;
      if (!host) { noMask++; continue; }
      try {
        var nm = host.pathItems.add();
        mxa_setPath(nm, arr);
        nm.closed = true;
        nm.filled = false;
        nm.stroked = false;
        nm.name = 'MXN_BLEED_MASK';
        nm.move(host, ElementPlacement.PLACEATBEGINNING);
        nm.clipping = true;
        host.clipped = true;
        made++;
      } catch (eNew) { noMask++; }
    }
    app.redraw();
    return 'OK\t' + (done + made) + '\t' + noMask + '\t' + skipped + '\t' +
           (selOnly.length ? '1' : '0') + '\t' + made;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}


/* ================= remise à zéro =================
 * Le panneau gardait les références d'objets, la session et les étiquettes
 * posées dans les notes des calques. Tant que ça traînait, relancer proprement
 * était impossible autrement qu'en redémarrant Illustrator.
 */
function mxnsReset() {
  try {
    var n = 0;
    try { $.global.MXNS_ITEMS = null; } catch (e1) {}
    try { $.global.MXNS_CUTS = null; } catch (e2) {}
    try { $.global.MXNS_SESSION = ''; } catch (e3) {}
    try { $.global.MXNS_DOC = ''; } catch (e4) {}
    if (app.documents.length) {
      var doc = app.activeDocument;
      function strip(it) {
        try {
          var nt = String(it.note || '');
          if (nt.indexOf(TAG) === 0 || nt.indexOf(CUTTAG) === 0 || nt === 'MXNCUT' || nt === 'MXNCLIP') {
            it.note = '';
            n++;
          }
        } catch (eN) {}
        if (it.typename === 'GroupItem') {
          var k = it.pageItems;               // tout, objets éteints compris
          for (var i = 0; i < k.length; i++) strip(k[i]);
        }
      }
      var allIt = topItems(doc);            // sous-calques et objets éteints compris
      for (var i = 0; i < allIt.length; i++) strip(allIt[i]);
      app.redraw();
    }
    return 'OK\t' + n;
  } catch (e) { return 'ERR\t' + e; }
}

/* ================= décalage du contour de coupe =================
 * C'est le vrai besoin en déco : un tracé de coupe qui suit la silhouette du
 * visuel, écarté de quelques millimètres — le liseré autour du sticker.
 * On ne touche donc PAS au dessin : on crée un nouveau tracé, dans le groupe de
 * la pièce, sous tout le reste, avec le ton direct de coupe existant s'il y en
 * a un dans le document, sinon un ton direct CutContour créé pour l'occasion.
 *
 * Si la pièce a déjà un tracé de coupe et que l'on demande le remplacement, on
 * réécrit sa géométrie au lieu d'en ajouter un second — sinon la machine
 * couperait deux fois.
 *
 * payload : "uid|x,y x,y ...;..."  millimètres, y vers le bas
 */
function mxnsCutOffset(payload, session, mode, cutNamesCsv) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var cur = '';
    try { cur = String($.global.MXNS_SESSION || ''); } catch (eS) {}
    if (String(session) && cur && String(session) !== cur) {
      return 'ERR\tCe décalage vient d\'une analyse précédente. Relance Analyser.';
    }
    var doc = app.activeDocument;
    var names = String(cutNamesCsv || 'cutcontour').toLowerCase().split(',');
    for (var k0 = 0; k0 < names.length; k0++) names[k0] = names[k0].replace(/^\s+|\s+$/g, '');
    var replace = String(mode) === 'replace';

    /* ton direct de coupe : on réutilise celui du document, sinon on le crée */
    var spotColor = null;
    try {
      for (var sI = 0; sI < doc.spots.length; sI++) {
        var nm = String(doc.spots[sI].name).replace(/^\s+|\s+$/g, '').toLowerCase();
        for (var nI = 0; nI < names.length; nI++) {
          if (nm === names[nI]) {
            spotColor = new SpotColor();
            spotColor.spot = doc.spots[sI];
            spotColor.tint = 100;
            break;
          }
        }
        if (spotColor) break;
      }
      if (!spotColor) {
        var sp = doc.spots.add();
        sp.name = 'CutContour';
        var c = new CMYKColor();
        c.cyan = 0; c.magenta = 100; c.yellow = 0; c.black = 0;
        sp.color = c;
        sp.colorType = ColorModel.SPOT;
        spotColor = new SpotColor();
        spotColor.spot = sp;
        spotColor.tint = 100;
      }
    } catch (eSpot) { spotColor = null; }

    /* sélection : même règle que le fond perdu */
    var selOnly = [];
    try {
      if (doc.selection && doc.selection.length) {
        for (var q = 0; q < doc.selection.length; q++) selOnly.push(doc.selection[q]);
      }
    } catch (eSel) { selOnly = []; }
    function same(a, b) {
      if (!a || !b) return false;
      try { if (a === b) return true; } catch (e) {}
      try {
        if (a.typename !== b.typename) return false;
        var ga = a.geometricBounds, gb = b.geometricBounds;
        return Math.abs(ga[0] - gb[0]) < 0.001 && Math.abs(ga[1] - gb[1]) < 0.001 &&
               Math.abs(ga[2] - gb[2]) < 0.001 && Math.abs(ga[3] - gb[3]) < 0.001;
      } catch (e2) { return false; }
    }
    function selected(item) {
      if (!selOnly.length) return true;
      for (var i = 0; i < selOnly.length; i++) {
        if (same(item, selOnly[i])) return true;
        var bag = collect(item, []);
        for (var b = 0; b < bag.length; b++) if (same(bag[b], selOnly[i])) return true;
      }
      return false;
    }

    var rows = String(payload).split(';'), made = 0, redone = 0, skipped = 0;
    for (var r = 0; r < rows.length; r++) {
      if (!rows[r]) continue;
      var bar = rows[r].indexOf('|');
      if (bar < 0) continue;
      var uid = rows[r].substring(0, bar);
      var pts = rows[r].substring(bar + 1).split(' ');

      var item = null;
      try { if ($.global.MXNS_ITEMS) item = $.global.MXNS_ITEMS[uid]; } catch (eG) {}
      if (!item) continue;
      try { var probe = item.typename; } catch (eDead) { continue; }
      if (!selected(item)) { skipped++; continue; }

      var arr = [];
      for (var i2 = 0; i2 < pts.length; i2++) {
        var xy = pts[i2].split(',');
        if (xy.length !== 2) continue;
        arr.push([parseFloat(xy[0]) * MM, -parseFloat(xy[1]) * MM]);
      }
      if (arr.length < 3) continue;

      var existing = null;
      try {
        var cuts = $.global.MXNS_CUTS ? $.global.MXNS_CUTS[uid] : null;
        if (cuts && cuts.length && cuts[0].typename === 'PathItem') existing = cuts[0];
      } catch (eC) {}

      if (replace && existing) {
        try {
          mxa_setPath(existing, arr);
          existing.closed = true;
          redone++;
        } catch (eR) {}
        continue;
      }

      var host = (item.typename === 'GroupItem') ? item : item.parent;
      var path;
      try { path = host.pathItems.add(); } catch (eA) { continue; }
      mxa_setPath(path, arr);
      path.closed = true;
      path.filled = false;
      path.stroked = true;
      path.strokeWidth = 0.25;
      if (spotColor) path.strokeColor = spotColor;
      path.name = 'CUT_OFFSET';
      try { path.move(host, ElementPlacement.PLACEATBEGINNING); } catch (eM) {}
      made++;
    }
    app.redraw();
    return 'OK\t' + made + '\t' + redone + '\t' + skipped + '\t' + (selOnly.length ? '1' : '0');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}


/* ================= fond perdu, chemin direct =================
 * Le fond perdu passait par l'analyse : identifiants de pièces, références
 * mémorisées, étiquettes dans les notes. Trop de maillons, et un seul qui casse
 * et rien ne se passe — ce qui arrivait sur les pièces venues d'un PDF alors
 * qu'un rectangle dessiné à la main fonctionnait.
 *
 * Ici, aucun de ces maillons. On lit ce qui est SÉLECTIONNÉ au moment où on
 * clique, on renvoie les contours, le panneau calcule le décalage, et on
 * applique dans le MÊME ordre. Rien n'est mémorisé entre les deux appels.
 */

/* Le tracé qui sert de référence pour une pièce : le ton direct de coupe s'il
   existe, sinon le masque, sinon le plus grand tracé fermé. */
function mxn_refPath(item, names) {
  var bag = collect(item, []), i;
  for (i = 0; i < bag.length; i++) {
    if (isCut(bag[i], { mode: 'spot', names: names, key: '' })) return bag[i];
  }
  var clip = findClip(item, 0);
  if (clip && clip.typename === 'PathItem') return clip;
  var best = null, bestA = -1;
  for (i = 0; i < bag.length; i++) {
    try {
      if (!bag[i].closed) continue;
      var a = boundsArea(bag[i]);
      if (a > bestA) { bestA = a; best = bag[i]; }
    } catch (e) { }
  }
  return best;
}

function mxn_targets(doc) {
  var out = [], i;
  if (doc.selection && doc.selection.length) {
    for (i = 0; i < doc.selection.length; i++) out.push(doc.selection[i]);
    return out;
  }
  out = liveRoots(doc);
  /* un seul gros groupe (PDF importé) : on descend dedans */
  var guard = 0;
  while (out.length === 1 && out[0].typename === 'GroupItem' && guard++ < 8) {
    var clipped = false;
    try { clipped = out[0].clipped; } catch (e) { }
    if (clipped) break;
    var k = kidsOf(out[0]);
    if (k.length < 2) break;
    out = k;
  }
  return out;
}

/* Renvoie les contours de référence, un par cible, dans l'ordre. */
function mxnsGetCuts(cutNamesCsv, tol) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument;
    var names = String(cutNamesCsv || '').toLowerCase().split(',');
    for (var n = 0; n < names.length; n++) names[n] = names[n].replace(/^\s+|\s+$/g, '');
    tol = parseFloat(tol) || 0.08;

    var targets = mxn_targets(doc), out = ['OK'], usable = 0;
    out.push('SEL\t' + ((doc.selection && doc.selection.length) ? '1' : '0'));
    for (var i = 0; i < targets.length; i++) {
      var ref = mxn_refPath(targets[i], names);
      if (!ref) { out.push('P\t' + i + '\t0'); continue; }
      var subs = (ref.typename === 'CompoundPathItem') ? ref.pathItems : [ref];
      var rings = [];
      for (var q = 0; q < subs.length; q++) {
        var poly = decimate(flatten(subs[q], tol), 3000);
        if (poly.length > 2) rings.push(poly);
      }
      if (!rings.length) { out.push('P\t' + i + '\t0'); continue; }
      out.push('P\t' + i + '\t' + rings.length);
      for (var r = 0; r < rings.length; r++) {
        var buf = [];
        for (var z = 0; z < rings[r].length; z++) {
          buf.push((Math.round(rings[r][z][0] * 100) / 100) + ',' + (Math.round(rings[r][z][1] * 100) / 100));
        }
        out.push('R\t' + buf.join(' '));
      }
      usable++;
    }
    out.push('END\t' + targets.length + '\t' + usable);
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* Applique les contours élargis, par INDICE de cible — même ordre qu'à la
   lecture, recalculé à l'instant, sans rien de mémorisé.
   mode : 'mask' (le tracé devient le masque) ou 'cut' (nouveau tracé de coupe) */
function mxnsApplyOffset(payload, mode, cutNamesCsv) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument;
    var names = String(cutNamesCsv || '').toLowerCase().split(',');
    for (var n0 = 0; n0 < names.length; n0++) names[n0] = names[n0].replace(/^\s+|\s+$/g, '');
    var targets = mxn_targets(doc);
    var asMask = String(mode) === 'mask';

    var spotColor = null;
    if (!asMask) {
      try {
        for (var sI = 0; sI < doc.spots.length; sI++) {
          var nm = String(doc.spots[sI].name).replace(/^\s+|\s+$/g, '').toLowerCase();
          for (var nI = 0; nI < names.length; nI++) {
            if (nm === names[nI]) { spotColor = new SpotColor(); spotColor.spot = doc.spots[sI]; spotColor.tint = 100; break; }
          }
          if (spotColor) break;
        }
        if (!spotColor) {
          var sp = doc.spots.add();
          sp.name = 'CutContour';
          var cm = new CMYKColor();
          cm.cyan = 0; cm.magenta = 100; cm.yellow = 0; cm.black = 0;
          sp.color = cm; sp.colorType = ColorModel.SPOT;
          spotColor = new SpotColor(); spotColor.spot = sp; spotColor.tint = 100;
        }
      } catch (eSpot) { spotColor = null; }
    }

    var rows = String(payload).split(';'), made = 0, replaced = 0, failed = 0;
    for (var r = 0; r < rows.length; r++) {
      if (!rows[r]) continue;
      var bar = rows[r].indexOf('|');
      if (bar < 0) continue;
      var idx = parseInt(rows[r].substring(0, bar), 10);
      var pts = rows[r].substring(bar + 1).split(' ');
      if (isNaN(idx) || idx < 0 || idx >= targets.length) { failed++; continue; }
      var item = targets[idx];

      var arr = [];
      for (var i = 0; i < pts.length; i++) {
        var xy = pts[i].split(',');
        if (xy.length !== 2) continue;
        arr.push([parseFloat(xy[0]) * MM, -parseFloat(xy[1]) * MM]);
      }
      if (arr.length < 3) { failed++; continue; }

      /* Il faut un GROUPE pour porter un masque. Une pièce qui n'en est pas un
         est emballée dans un groupe créé à la volée, à sa place exacte dans la
         pile — sinon un tracé isolé ne pourrait jamais recevoir de fond perdu. */
      var host = item;
      if (asMask && host.typename !== 'GroupItem') {
        try {
          var g = host.parent.groupItems.add();
          g.move(host, ElementPlacement.PLACEBEFORE);
          host.move(g, ElementPlacement.PLACEATEND);
          host = g;
        } catch (eW) { failed++; continue; }
      }

      try {
        if (asMask) {
          var clip = findClip(host, 0);
          if (clip && clip.typename === 'PathItem') {
            mxa_setPath(clip, arr);
            clip.closed = true;
            replaced++;
          } else {
            var nm2 = host.pathItems.add();
            mxa_setPath(nm2, arr);
            nm2.closed = true;
            nm2.filled = false;
            nm2.stroked = false;
            nm2.name = 'MXN_BLEED_MASK';
            nm2.move(host, ElementPlacement.PLACEATBEGINNING);
            nm2.clipping = true;
            host.clipped = true;
            made++;
          }
        } else {
          var owner = (host.typename === 'GroupItem') ? host : host.parent;
          var np = owner.pathItems.add();
          mxa_setPath(np, arr);
          np.closed = true;
          np.filled = false;
          np.stroked = true;
          np.strokeWidth = 0.25;
          if (spotColor) np.strokeColor = spotColor;
          np.name = 'CUT_OFFSET';
          made++;
        }
      } catch (eApply) { failed++; }
    }
    app.redraw();
    return 'OK\t' + made + '\t' + replaced + '\t' + failed + '\t' +
           ((doc.selection && doc.selection.length) ? '1' : '0');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}


/* ================= remplissage des vides =================
 * L'utilisateur sélectionne UN objet — un logo, une pastille, un liseré — et
 * on en sème des copies dans la chute de la planche. On lit sa silhouette, le
 * panneau calcule les emplacements libres, et on duplique.
 *
 * Les copies partent sur leur propre calque, verrouillable et supprimable d'un
 * bloc : un remplissage se refait souvent deux ou trois fois avant de tomber
 * juste, et personne n'a envie de rattraper cinquante copies à la main.
 */
function mxnsGetLogo(tol) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument;
    if (!doc.selection || !doc.selection.length) return 'ERR\tSélectionne le logo à semer.';
    if (doc.selection.length > 1) return 'ERR\tSélectionne un seul objet (groupe le logo si besoin).';
    var item = doc.selection[0];
    try { $.global.MXNS_LOGO = item; } catch (eSet) {}
    tol = parseFloat(tol) || 0.08;

    /* 4.4 — même lecture que pour une pièce : le masque d'écrêtage ou le tracé
       de coupe fait foi. Avant, on prenait TOUS les tracés fermés, y compris le
       dessin caché sous le masque : une mini-plaque « pesait » bien plus que sa
       taille réelle et les copies partaient de travers. */
    var M = { mode: 'auto', names: [], key: '', tight: false, keepGroups: false };
    var fp = footprint(item, M, tol), rings = [], i;
    for (i = 0; i < fp.rings.length; i++) {
      var poly = decimate(fp.rings[i], 600);
      if (poly.length > 2) rings.push(poly);
    }
    if (!rings.length) {
      var b = item.geometricBounds;
      rings.push([[b[0] / MM, -b[1] / MM], [b[2] / MM, -b[1] / MM],
                  [b[2] / MM, -b[3] / MM], [b[0] / MM, -b[3] / MM]]);
    }
    /* les tracés de référence sont marqués : chaque copie les emporte, et on
       recale la copie sur EUX après rotation (comme pour les pièces). */
    var refs = [];
    for (i = 0; i < fp.cuts.length; i++) {
      try { refs.push({ it: fp.cuts[i], note: String(fp.cuts[i].note || '') }); fp.cuts[i].note = 'MXNLOGOREF'; } catch (eN) {}
    }
    $.global.MXNS_LOGO_REFS = refs;
    var out = ['OK', 'NAME\t' + String(item.name || item.typename)];
    for (var r = 0; r < rings.length; r++) {
      var buf = [];
      for (var z = 0; z < rings[r].length; z++) {
        buf.push((Math.round(rings[r][z][0] * 100) / 100) + ',' + (Math.round(rings[r][z][1] * 100) / 100));
      }
      out.push('R\t' + buf.join(' '));
    }
    out.push('END\t' + rings.length + '\t' + fp.src);
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

function mxa_walkNotes(it, fn, d) {
  var nt = ''; try { nt = String(it.note || ''); } catch (e) {}
  fn(it, nt);
  try {
    if (it.typename === 'GroupItem' && (d || 0) < 20) for (var i = 0; i < it.pageItems.length; i++) mxa_walkNotes(it.pageItems[i], fn, (d || 0) + 1);
  } catch (e2) {}
}
function mxa_refBounds(copy) {
  var L = null, T = null;
  mxa_walkNotes(copy, function (it, nt) {
    if (nt !== 'MXNLOGOREF') return;
    var gb = it.geometricBounds;
    if (L === null || gb[0] < L) L = gb[0];
    if (T === null || gb[1] > T) T = gb[1];
  });
  if (L === null) {
    var vb = null;
    try { vb = visibleBounds(copy, findClip(copy, 0)); } catch (e2) {}
    if (!vb) vb = copy.geometricBounds;
    L = vb[0]; T = vb[1];
  }
  return [L, T];
}

/* payload : "angle,x,y;angle,x,y;..."  x,y = coin haut-gauche visé, en mm */
function mxnsPlaceLogos(payload, layerName) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument;
    var src = null;
    try { if ($.global.MXNS_LOGO) src = $.global.MXNS_LOGO; } catch (eG) {}
    try { if (src) { var probe = src.typename; } } catch (eDead) { src = null; }
    if (!src && doc.selection && doc.selection.length) src = doc.selection[0];
    if (!src) return 'ERR\tLogo introuvable : resélectionne-le et recommence.';
    var name = String(layerName || 'MXN_REMPLISSAGE');

    var layer = null, L;
    for (L = 0; L < doc.layers.length; L++) if (doc.layers[L].name === name) { layer = doc.layers[L]; break; }
    if (!layer) { layer = doc.layers.add(); layer.name = name; }
    try { layer.locked = false; layer.visible = true; } catch (eL) {}

    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var originX = ab[0], originY = ab[1];
    /* même origine que la pose du plan, même si le plan de travail a été agrandi */
    try { if ($.global.MXNS_SHEET_ORIGIN) { originX = $.global.MXNS_SHEET_ORIGIN[0]; originY = $.global.MXNS_SHEET_ORIGIN[1]; } } catch (eSO) {}

    var rows = String(payload).split(';'), done = 0, firstError = '';
    for (var r = 0; r < rows.length; r++) {
      if (!rows[r]) continue;
      var f = rows[r].split(',');
      var ang = parseFloat(f[0]), tx = parseFloat(f[1]), ty = parseFloat(f[2]);
      var copy = null, why = '';
      try { copy = src.duplicate(layer, ElementPlacement.PLACEATEND); }
      catch (eD) { why = String(eD); }
      if (!copy) { if (!firstError) firstError = 'duplicate: ' + why; continue; }
      try { copy.hidden = false; } catch (eH) {}
      if (ang) {
        try { copy.rotate(-ang, true, true, true, true, Transformation.CENTER); } catch (eR) {}
      }
      try {
        var lt = mxa_refBounds(copy);
        copy.translate(originX + tx * MM - lt[0], originY - ty * MM - lt[1], true, true, true, true);
        copy.name = 'MXN_FILL';
        done++;
      } catch (eT) { if (!firstError) firstError = 'translate: ' + String(eT); }
    }
    /* on rend leurs notes d'origine aux tracés du logo source et on nettoie les copies */
    try {
      var refs = $.global.MXNS_LOGO_REFS || [];
      for (var q = 0; q < refs.length; q++) { try { refs[q].it.note = refs[q].note; } catch (eQ) {} }
      for (var a2 = 0; a2 < layer.pageItems.length; a2++) {
        mxa_walkNotes(layer.pageItems[a2], function (it, nt) { if (nt === 'MXNLOGOREF') { try { it.note = ''; } catch (eA) {} } });
      }
    } catch (eClean) {}
    app.redraw();
    return 'OK\t' + done + '\t' + name + '\t' + firstError;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

function mxnsClearFill(layerName) {
  try {
    var doc = app.activeDocument, name = String(layerName || 'MXN_REMPLISSAGE'), n = 0;
    for (var L = doc.layers.length - 1; L >= 0; L--) {
      if (doc.layers[L].name !== name) continue;
      try { doc.layers[L].locked = false; } catch (e1) {}
      n = doc.layers[L].pageItems.length;
      doc.layers[L].remove();
    }
    app.redraw();
    return 'OK\t' + n;
  } catch (e) { return 'ERR\t' + e; }
}


/* ================= gestionnaire d'encres =================
 * Sur le modèle de l'Ink Manager d'Esko :
 *   - on liste TOUTES les encres réellement utilisées par les objets : les
 *     quatre encres quadri (dès qu'un objet en contient) et chaque ton direct,
 *     y compris ceux cachés dans les dégradés et dans le texte ;
 *   - on sélectionne les objets qui portent une ou plusieurs encres ;
 *   - on convertit plusieurs encres EN UN SEUL PASSAGE : une table de
 *     correspondance « cette encre devient celle-là », appliquée d'un clic.
 *
 * Portée : la sélection si elle existe, sinon tout le document.
 */
var MXN_PROCESS = ['Cyan', 'Magenta', 'Jaune', 'Noir'];

function mxn_inkScope(doc) {
  var out = [], i;
  if (doc.selection && doc.selection.length) {
    for (i = 0; i < doc.selection.length; i++) {
      var bag = collect(doc.selection[i], []);
      for (var b = 0; b < bag.length; b++) out.push(bag[b]);
      mxn_addTexts(doc.selection[i], out);
    }
    return { items: out, sel: true };
  }
  for (i = 0; i < doc.pathItems.length; i++) out.push(doc.pathItems[i]);
  for (i = 0; i < doc.textFrames.length; i++) out.push(doc.textFrames[i]);
  return { items: out, sel: false };
}
function mxn_addTexts(it, out) {
  try {
    if (it.typename === 'TextFrame') { out.push(it); return; }
    if (it.typename === 'GroupItem') {
      for (var i = 0; i < it.textFrames.length; i++) out.push(it.textFrames[i]);
    }
  } catch (e) { }
}

/* Toutes les couleurs portées par un objet, sous forme de « prises » : chaque
   prise sait lire sa couleur et la remplacer. Un tracé en a deux (fond,
   contour) ; un texte en a deux par portion de style ; un dégradé en a une par
   point d'arrêt. */
function mxn_slots(it) {
  var slots = [];
  function addColorSlot(get, set) {
    var c = null;
    try { c = get(); } catch (e) { return; }
    if (!c) return;
    if (c.typename === 'GradientColor') {
      try {
        var st = c.gradient.gradientStops;
        for (var k = 0; k < st.length; k++) {
          (function (stop) {
            slots.push({ get: function () { return stop.color; },
                         set: function (v) { stop.color = v; } });
          })(st[k]);
        }
      } catch (eG) { }
      return;
    }
    slots.push({ get: get, set: set });
  }
  if (it.typename === 'TextFrame') {
    var runs = null;
    try { runs = it.textRanges; } catch (eR) { runs = null; }
    if (runs) {
      for (var r = 0; r < runs.length; r++) {
        (function (ca) {
          addColorSlot(function () { return ca.fillColor; }, function (v) { ca.fillColor = v; });
          addColorSlot(function () { return ca.strokeColor; }, function (v) { ca.strokeColor = v; });
        })(runs[r].characterAttributes);
      }
    }
    return slots;
  }
  try { if (it.filled) addColorSlot(function () { return it.fillColor; }, function (v) { it.fillColor = v; }); } catch (e1) { }
  try { if (it.stroked) addColorSlot(function () { return it.strokeColor; }, function (v) { it.strokeColor = v; }); } catch (e2) { }
  return slots;
}

/* Les encres présentes dans une couleur donnée. */
function mxn_inksOf(c) {
  var res = [];
  if (!c) return res;
  try {
    if (c.typename === 'SpotColor') { res.push(String(c.spot.name)); return res; }
    if (c.typename === 'CMYKColor') {
      if (c.cyan > 0) res.push('Cyan');
      if (c.magenta > 0) res.push('Magenta');
      if (c.yellow > 0) res.push('Jaune');
      if (c.black > 0) res.push('Noir');
      return res;
    }
    if (c.typename === 'GrayColor') { if (c.gray > 0) res.push('Noir'); return res; }
    if (c.typename === 'RGBColor') { res.push('RVB'); return res; }
  } catch (e) { }
  return res;
}

function mxn_spotCmyk(sp) {
  try {
    var col = sp.color;
    if (col.typename === 'CMYKColor') {
      return Math.round(col.cyan) + '/' + Math.round(col.magenta) + '/' +
             Math.round(col.yellow) + '/' + Math.round(col.black);
    }
    if (col.typename === 'RGBColor') {
      return 'rgb' + Math.round(col.red) + '/' + Math.round(col.green) + '/' + Math.round(col.blue);
    }
  } catch (e) { }
  return '';
}

function mxnsInkList() {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, counts = {}, i, S = mxn_inkScope(doc);
    for (i = 0; i < S.items.length; i++) {
      var slots = mxn_slots(S.items[i]), seen = {};
      for (var k = 0; k < slots.length; k++) {
        var names = mxn_inksOf(slots[k].get());
        for (var n = 0; n < names.length; n++) seen[names[n]] = true;
      }
      for (var nm in seen) counts[nm] = (counts[nm] || 0) + 1;   /* un objet compte une fois par encre */
    }
    var out = ['OK', 'SEL\t' + (S.sel ? '1' : '0')];
    var procCmyk = { Cyan: '100/0/0/0', Magenta: '0/100/0/0', Jaune: '0/0/100/0', Noir: '0/0/0/100' };
    for (i = 0; i < MXN_PROCESS.length; i++) {
      var p = MXN_PROCESS[i];
      if (counts[p]) out.push('INK\t' + p + '\t' + counts[p] + '\tquadri\t' + procCmyk[p] + '\t1');
    }
    if (counts['RVB']) out.push('INK\tRVB\t' + counts['RVB'] + '\trvb\t\t1');
    for (i = 0; i < doc.spots.length; i++) {
      var sp = doc.spots[i], name = String(sp.name);
      if (name === '[Registration]' || name === '[Repérage]') continue;
      out.push('INK\t' + name + '\t' + (counts[name] || 0) + '\tton direct\t' + mxn_spotCmyk(sp) +
               '\t' + (counts[name] ? '1' : '0'));
    }
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* Sélectionne tous les objets qui portent au moins une des encres données. */
function mxnsInkSelect(namesCsv) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, wanted = {}, list = String(namesCsv).split('|;|');
    for (var w = 0; w < list.length; w++) if (list[w]) wanted[list[w]] = true;
    /* on repart toujours du document entier : sélectionner DANS la sélection
       courante n'aurait pas de sens */
    var pool = [], i;
    for (i = 0; i < doc.pathItems.length; i++) pool.push(doc.pathItems[i]);
    for (i = 0; i < doc.textFrames.length; i++) pool.push(doc.textFrames[i]);
    var hit = [];
    for (i = 0; i < pool.length; i++) {
      var slots = mxn_slots(pool[i]), ok = false;
      for (var k = 0; k < slots.length && !ok; k++) {
        var names = mxn_inksOf(slots[k].get());
        for (var n = 0; n < names.length; n++) if (wanted[names[n]]) { ok = true; break; }
      }
      if (ok) {
        try { if (!pool[i].locked && !pool[i].hidden && !pool[i].layer.locked) hit.push(pool[i]); } catch (eL) { }
      }
    }
    doc.selection = null;
    for (i = 0; i < hit.length; i++) { try { hit[i].selected = true; } catch (eS) { } }
    app.redraw();
    return 'OK\t' + hit.length;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* Applique TOUTES les conversions en un seul passage.
   mapping : "source|>|cible|;|source|>|cible..."
   cible = nom d'un ton direct du document, ou le mot-clé __CMYK__ */
function mxnsInkApply(mapping) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, map = {}, pairs = String(mapping).split('|;|'), i;
    for (i = 0; i < pairs.length; i++) {
      var ab = pairs[i].split('|>|');
      if (ab.length === 2 && ab[0] && ab[1] && ab[0] !== ab[1]) map[ab[0]] = ab[1];
    }
    var spots = {};
    for (i = 0; i < doc.spots.length; i++) spots[String(doc.spots[i].name)] = doc.spots[i];
    for (var src in map) {
      if (map[src] !== '__CMYK__' && !spots[map[src]]) return 'ERR\tEncre de destination introuvable : ' + map[src];
    }

    function convert(c) {
      if (!c || c.typename !== 'SpotColor') return null;
      var name = String(c.spot.name);
      if (!map.hasOwnProperty(name)) return null;
      var tint = 100;
      try { tint = c.tint; } catch (eT) { }
      if (map[name] === '__CMYK__') {
        var base = c.spot.color;
        if (!base || base.typename !== 'CMYKColor') return null;
        var k = new CMYKColor();
        k.cyan = base.cyan * tint / 100; k.magenta = base.magenta * tint / 100;
        k.yellow = base.yellow * tint / 100; k.black = base.black * tint / 100;
        return k;
      }
      var n = new SpotColor();
      n.spot = spots[map[name]];
      n.tint = tint;
      return n;
    }

    var S = mxn_inkScope(doc), done = {}, total = 0, gradSeen = [];
    for (i = 0; i < S.items.length; i++) {
      var slots = mxn_slots(S.items[i]);
      for (var k2 = 0; k2 < slots.length; k2++) {
        var cur = null;
        try { cur = slots[k2].get(); } catch (eG) { continue; }
        var nv = convert(cur);
        if (!nv) continue;
        try {
          slots[k2].set(nv);
          var key = String(cur.spot ? cur.spot.name : '');
          done[key] = (done[key] || 0) + 1;
          total++;
        } catch (eSet) { }
      }
    }
    app.redraw();
    var out = ['OK', 'TOTAL\t' + total, 'SEL\t' + (S.sel ? '1' : '0')];
    for (var d in done) out.push('DONE\t' + d + '\t' + done[d]);
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* Renommer un ton direct : tous les objets suivent. */
function mxnsInkRename(name, newName) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, sp = null, i;
    for (i = 0; i < doc.spots.length; i++) if (String(doc.spots[i].name) === String(name)) { sp = doc.spots[i]; break; }
    if (!sp) return 'ERR\tSeul un ton direct peut être renommé.';
    newName = String(newName || '').replace(/^\s+|\s+$/g, '');
    if (!newName) return 'ERR\tNom vide.';
    for (i = 0; i < doc.spots.length; i++) {
      if (String(doc.spots[i].name) === newName) return 'ERR\tCe nom existe déjà — choisis-le comme destination pour fusionner.';
    }
    sp.name = newName;
    app.redraw();
    return 'OK\t' + newName;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}


/* ======================================================================
 * 4.4 — ATELIER : events réservoir, fond perdu + coupes en un clic
 *       (avec 2e passe pleine chair), recoloration du kit.
 * ====================================================================== */

function mxa_spot(doc, name, c, m, y, k) {
  var sp = null, i;
  for (i = 0; i < doc.spots.length; i++) {
    if (String(doc.spots[i].name).toLowerCase() === String(name).toLowerCase()) { sp = doc.spots[i]; break; }
  }
  if (!sp) {
    sp = doc.spots.add(); sp.name = name;
    var col = new CMYKColor(); col.cyan = c; col.magenta = m; col.yellow = y; col.black = k;
    sp.color = col; sp.colorType = ColorModel.SPOT;
  }
  var sc = new SpotColor(); sc.spot = sp; sc.tint = 100; return sc;
}
function mxa_layer(doc, name) {
  for (var i = 0; i < doc.layers.length; i++) if (doc.layers[i].name === name) {
    try { doc.layers[i].locked = false; doc.layers[i].visible = true; } catch (e) {}
    return doc.layers[i];
  }
  var L = doc.layers.add(); L.name = name; return L;
}
function mxa_isCutSpotName(n) { return /cut|contour|pleine|thru|perf|kiss|decoupe|découpe/i.test(String(n)); }

/* ---------- events réservoir (repris de MX_Events_Reservoir.jsx, testé YZ 2022) ---------- */
function mxa_flatPath(item, rings) {
  if (item.typename === 'PathItem') {
    var P = item.pathPoints, pts = [], n = P.length, i, k;
    if (n < 3) return;
    for (i = 0; i < n; i++) {
      var p0 = P[i], p1 = P[(i + 1) % n];
      var x0 = p0.anchor[0], y0 = p0.anchor[1], x1 = p0.rightDirection[0], y1 = p0.rightDirection[1];
      var x2 = p1.leftDirection[0], y2 = p1.leftDirection[1], x3 = p1.anchor[0], y3 = p1.anchor[1];
      var st = (x0 == x1 && y0 == y1 && x2 == x3 && y2 == y3) ? 1 : 24;
      for (k = 0; k < st; k++) {
        var t = k / st, u = 1 - t;
        pts.push([u*u*u*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t*t*t*x3, u*u*u*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t*t*t*y3]);
      }
    }
    rings.push(pts);
  } else if (item.typename === 'CompoundPathItem') {
    for (var c = 0; c < item.pathItems.length; c++) mxa_flatPath(item.pathItems[c], rings);
  }
}
function mxa_edges(rings) {
  var E = [], r, i;
  for (r = 0; r < rings.length; r++) for (i = 0; i < rings[r].length; i++) {
    var a = rings[r][i], b = rings[r][(i + 1) % rings[r].length]; E.push([a[0], a[1], b[0], b[1]]);
  }
  return E;
}
function mxa_inside(E, x, y) {
  var c = false;
  for (var i = 0; i < E.length; i++) {
    var e = E[i];
    if ((e[1] > y) != (e[3] > y)) { if (x < e[0] + (y - e[1]) * (e[2] - e[0]) / (e[3] - e[1])) c = !c; }
  }
  return c;
}
function mxa_grid(E, cell) {
  var map = {}, i;
  for (i = 0; i < E.length; i++) {
    var e = E[i];
    for (var cx = Math.floor(Math.min(e[0], e[2]) / cell); cx <= Math.floor(Math.max(e[0], e[2]) / cell); cx++)
      for (var cy = Math.floor(Math.min(e[1], e[3]) / cell); cy <= Math.floor(Math.max(e[1], e[3]) / cell); cy++) {
        var key = cx + '_' + cy; if (!map[key]) map[key] = []; map[key].push(i);
      }
  }
  return { near: function (x, y, d) {
    var d2 = d * d;
    for (var cx = Math.floor((x - d) / cell); cx <= Math.floor((x + d) / cell); cx++)
      for (var cy = Math.floor((y - d) / cell); cy <= Math.floor((y + d) / cell); cy++) {
        var L = map[cx + '_' + cy]; if (!L) continue;
        for (var k = 0; k < L.length; k++) {
          var e = E[L[k]], vx = e[2] - e[0], vy = e[3] - e[1], wx = x - e[0], wy = y - e[1];
          var ll = vx * vx + vy * vy, t = ll > 0 ? (wx * vx + wy * vy) / ll : 0;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          var dx = wx - t * vx, dy = wy - t * vy;
          if (dx * dx + dy * dy < d2) return true;
        }
      }
    return false;
  } };
}
function mxa_slits(rings, P, zoneRings) {
  var EZ = zoneRings && zoneRings.length ? mxa_edges(zoneRings) : null;
  var E = mxa_edges(rings), G = mxa_grid(E, 5 * MM), r, i, j;
  var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (r = 0; r < rings.length; r++) for (i = 0; i < rings[r].length; i++) {
    var p = rings[r][i];
    if (p[0] < minx) minx = p[0]; if (p[0] > maxx) maxx = p[0];
    if (p[1] < miny) miny = p[1]; if (p[1] > maxy) maxy = p[1];
  }
  if (EZ) {
    var zx0 = 1e9, zy0 = 1e9, zx1 = -1e9, zy1 = -1e9;
    for (i = 0; i < EZ.length; i++) { zx0 = Math.min(zx0, EZ[i][0]); zx1 = Math.max(zx1, EZ[i][0]); zy0 = Math.min(zy0, EZ[i][1]); zy1 = Math.max(zy1, EZ[i][1]); }
    minx = Math.max(minx, zx0); maxx = Math.min(maxx, zx1); miny = Math.max(miny, zy0); maxy = Math.min(maxy, zy1);
    if (minx >= maxx || miny >= maxy) return [];
  }
  var th = P.angle * Math.PI / 180, U = [Math.cos(th), Math.sin(th)], V = [-Math.sin(th), Math.cos(th)];
  var a = [P.a[0] * MM, P.a[1] * MM], b = [P.b[0] * MM, P.b[1] * MM], off = [P.off[0] * MM, P.off[1] * MM];
  var half = P.len * MM / 2, marge = P.marge * MM, fmin = P.fragMin * MM, pas = 0.1 * MM;
  var ox = (minx + maxx) / 2, oy = (miny + maxy) / 2, det = a[0] * b[1] - a[1] * b[0];
  var corners = [[minx, miny], [minx, maxy], [maxx, miny], [maxx, maxy]], imin = 1e9, imax = -1e9, jmin = 1e9, jmax = -1e9;
  for (i = 0; i < 4; i++) {
    var dx = corners[i][0] - ox, dy = corners[i][1] - oy, su = dx * U[0] + dy * U[1], sv = dx * V[0] + dy * V[1];
    var ii = (su * b[1] - sv * b[0]) / det, jj = (a[0] * sv - a[1] * su) / det;
    imin = Math.min(imin, ii); imax = Math.max(imax, ii); jmin = Math.min(jmin, jj); jmax = Math.max(jmax, jj);
  }
  imin = Math.floor(imin) - 3; imax = Math.ceil(imax) + 3; jmin = Math.floor(jmin) - 3; jmax = Math.ceil(jmax) + 3;
  var out = [];
  function keep(x, y) { return mxa_inside(E, x, y) && !G.near(x, y, marge); }
  function slit(cu, cv, dir) {
    var cx = ox + cu * U[0] + cv * V[0], cy = oy + cu * U[1] + cv * V[1];
    if (cx < minx - half || cx > maxx + half || cy < miny - half || cy > maxy + half) return;
    var D = dir === 0 ? U : V;
    if (EZ && !mxa_inside(EZ, cx, cy)) return;
    if (mxa_inside(E, cx, cy) && !G.near(cx, cy, marge + half)) {
      out.push([cx - D[0] * half, cy - D[1] * half, cx + D[0] * half, cy + D[1] * half]); return;
    }
    var n = Math.ceil(2 * half / pas), s0 = null, k;
    for (k = 0; k <= n + 1; k++) {
      var ok = false, s = -half + 2 * half * k / n;
      if (k <= n) ok = keep(cx + D[0] * s, cy + D[1] * s);
      if (ok && s0 === null) s0 = s;
      if (!ok && s0 !== null) {
        var s1 = -half + 2 * half * (k - 1) / n;
        if (s1 - s0 >= fmin) out.push([cx + D[0] * s0, cy + D[1] * s0, cx + D[0] * s1, cy + D[1] * s1]);
        s0 = null;
      }
    }
  }
  for (i = imin; i <= imax; i++) for (j = jmin; j <= jmax; j++) {
    var cu = i * a[0] + j * b[0], cv = i * a[1] + j * b[1];
    slit(cu, cv, 0); slit(cu + off[0], cv + off[1], 1);
  }
  return out;
}

/* Sélection : la pièce (groupe ou tracé de coupe) [+ un tracé grossier qui entoure la zone].
   Les coupes vont DANS le groupe de la pièce : elles suivent la pièce au nesting. */
function mxnsEvents(len, angle, marge, ech, cutNamesCsv, delZone) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, sel = doc.selection;
    if (!sel || !sel.length || sel.length > 2) return 'ERR\tSélectionne la pièce (et si tu veux un tracé grossier autour de la zone réservoir).';
    var names = String(cutNamesCsv || 'cutcontour').toLowerCase().split(',');
    for (var n = 0; n < names.length; n++) names[n] = names[n].replace(/^\s+|\s+$/g, '');
    var piece = sel[0], zone = null;
    if (sel.length === 2) {
      var A = boundsArea(sel[0]), B = boundsArea(sel[1]);
      var r0 = mxn_refPath(sel[0], names), r1 = mxn_refPath(sel[1], names);
      var c0 = r0 && isCut(r0, { mode: 'spot', names: names, key: '' }), c1 = r1 && isCut(r1, { mode: 'spot', names: names, key: '' });
      if (c0 && !c1) { piece = sel[0]; zone = sel[1]; }
      else if (c1 && !c0) { piece = sel[1]; zone = sel[0]; }
      else if (sel[0].typename === 'GroupItem' && sel[1].typename !== 'GroupItem') { piece = sel[0]; zone = sel[1]; }
      else if (sel[1].typename === 'GroupItem' && sel[0].typename !== 'GroupItem') { piece = sel[1]; zone = sel[0]; }
      else if (A >= B) { piece = sel[0]; zone = sel[1]; } else { piece = sel[1]; zone = sel[0]; }
    }
    var ref = mxn_refPath(piece, names);
    if (!ref) return 'ERR\tPas de contour fermé dans la pièce sélectionnée.';
    var rings = [], zr = [];
    mxa_flatPath(ref, rings);
    if (zone) {
      var zp = zone.typename === 'GroupItem' ? mxn_refPath(zone, []) : zone;
      if (zp) mxa_flatPath(zp, zr);
    }
    if (!rings.length) return 'ERR\tContour illisible.';
    var k = (parseFloat(ech) || 100) / 100;
    var P = { len: parseFloat(len) || 10, angle: isNaN(parseFloat(angle)) ? 135 : parseFloat(angle),
              marge: isNaN(parseFloat(marge)) ? 1.5 : parseFloat(marge), fragMin: 1,
              a: [5.75 * k, -5.75 * k], b: [10.1 * k, 10.0 * k], off: [7.5 * k, 2.5 * k] };
    var segs = mxa_slits(rings, P, zr);
    if (!segs.length) return 'ERR\tAucune coupe : la zone ne recouvre pas la pièce.';
    var cut = mxa_spot(doc, 'CutContour', 0, 100, 0, 0);
    var owner = (piece.typename === 'GroupItem') ? piece : piece.layer;
    var grp = owner.groupItems.add(); grp.name = 'Events reservoir';
    for (var s = 0; s < segs.length; s++) {
      var pi = grp.pathItems.add();
      pi.setEntirePath([[segs[s][0], segs[s][1]], [segs[s][2], segs[s][3]]]);
      pi.filled = false; pi.stroked = true; pi.strokeColor = cut; pi.strokeWidth = 0.25;
    }
    if (zone && String(delZone) === 'true') { try { zone.remove(); } catch (eZ) {} }
    try { doc.selection = null; grp.selected = true; } catch (eS) {}
    app.redraw();
    return 'OK\t' + segs.length + '\t' + (zone ? 1 : 0);
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* ---------- fond perdu + coupes en un clic ----------
   payload : "idx|bleed ring|cut ring|pc ring;..." (mm, y vers le bas ; anneaux vides permis)
   - le masque de la pièce passe à +bleed (créé s'il n'existe pas) ;
   - un aplat de sécurité (couleur de fond de la pièce) est posé tout au fond,
     à +bleed : plus jamais de liseré blanc, même si le dessin s'arrête à la coupe ;
   - la coupe CutContour (si la pièce n'en a pas) et la 2e passe PleineChair
     (+x mm, coupe traversante) vont chacune sur leur propre calque. */
function mxa_setPath(path, arr) {
  /* Deux limites d'Illustrator : setEntirePath refuse au-delà d'environ 1000
     points (« Illegal Argument »), et depuis le panneau (moteur ExtendScript
     du panneau, pile plus courte) un gros tableau fait « Dépassement de la
     pile ». On pose donc les 100 premiers points d'un coup, puis le reste un
     par un. */
  var head = arr.length <= 100 ? arr : arr.slice(0, 100);
  path.setEntirePath(head);
  for (var i = head.length; i < arr.length; i++) {
    var pp = path.pathPoints.add();
    pp.anchor = arr[i]; pp.leftDirection = arr[i]; pp.rightDirection = arr[i];
    pp.pointType = PointType.CORNER;
  }
}
function mxa_ringArr(s) {
  var arr = [], pts = String(s || '').split(' ');
  for (var i = 0; i < pts.length; i++) {
    var xy = pts[i].split(',');
    if (xy.length === 2) arr.push([parseFloat(xy[0]) * MM, -parseFloat(xy[1]) * MM]);
  }
  return arr;
}
function mxa_bgColor(item, clip) {
  var bag = collect(item, []), best = null, bestA = -1;
  for (var i = 0; i < bag.length; i++) {
    var p = bag[i];
    try {
      if (p === clip || p.clipping || !p.filled || p.hidden) continue;
      var fc = p.fillColor;
      if (!fc || fc.typename === 'NoColor' || fc.typename === 'PatternColor') continue;
      if (fc.typename === 'SpotColor' && mxa_isCutSpotName(fc.spot.name)) continue;
      var a = boundsArea(p);
      if (a > bestA) { bestA = a; best = fc; }
    } catch (e) {}
  }
  return best;
}
function mxnsAutoBleed(payload, cutNamesCsv, pcName) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument;
    var names = String(cutNamesCsv || 'cutcontour').toLowerCase().split(',');
    for (var n0 = 0; n0 < names.length; n0++) names[n0] = names[n0].replace(/^\s+|\s+$/g, '');
    var targets = mxn_targets(doc), wasSel = (doc.selection && doc.selection.length) ? 1 : 0;
    var cutCol = null, pcCol = null, cutLayer = null, pcLayer = null;
    var rows = String(payload).split(';'), masks = 0, fills = 0, cuts = 0, pcs = 0, failed = 0, why = '';
    for (var r = 0; r < rows.length; r++) {
      if (!rows[r]) continue;
      var f = rows[r].split('|');
      var idx = parseInt(f[0], 10);
      if (isNaN(idx) || idx < 0 || idx >= targets.length) { failed++; continue; }
      var host = targets[idx];
      var bleed = mxa_ringArr(f[1]), cutR = mxa_ringArr(f[2]), pcR = mxa_ringArr(f[3]);
      try {
        var hadCut = false, bag = collect(host, []);
        for (var b = 0; b < bag.length; b++) if (isCut(bag[b], { mode: 'spot', names: names, key: '' })) { hadCut = true; break; }

        if (bleed.length > 2) {
          if (host.typename !== 'GroupItem') {
            var g = host.parent.groupItems.add();
            g.move(host, ElementPlacement.PLACEBEFORE);
            host.move(g, ElementPlacement.PLACEATEND);
            host = g;
          }
          var clip = findClip(host, 0);
          var bg = mxa_bgColor(host, clip);
          if (clip && clip.typename === 'PathItem') { mxa_setPath(clip, bleed); clip.closed = true; }
          else if (clip && clip.typename === 'CompoundPathItem') {
            /* masque composé : on le remplace, à la même place, par un tracé simple
               élargi (le fond perdu n'a pas de trou) */
            var cg = clip.parent;
            var nc = cg.pathItems.add();
            mxa_setPath(nc, bleed); nc.closed = true; nc.filled = false; nc.stroked = false;
            nc.name = 'MXN_BLEED_MASK';
            nc.move(clip, ElementPlacement.PLACEBEFORE);
            clip.remove();
            nc.clipping = true;
            try { cg.clipped = true; } catch (eCg) {}
            clip = nc;
          }
          else if (host.clipped) { throw new Error('masque non modifiable (' + (clip ? clip.typename : 'introuvable') + ')'); }
          else {
            var nm = host.pathItems.add();
            mxa_setPath(nm, bleed); nm.closed = true; nm.filled = false; nm.stroked = false;
            nm.name = 'MXN_BLEED_MASK';
            nm.move(host, ElementPlacement.PLACEATBEGINNING);
            nm.clipping = true; host.clipped = true;
            clip = nm;
          }
          masks++;
          if (bg) {
            var old = null;
            for (var q = 0; q < host.pageItems.length; q++) if (host.pageItems[q].name === 'MXN_BLEED_FILL') { old = host.pageItems[q]; break; }
            if (old) old.remove();
            var bf = host.pathItems.add();
            mxa_setPath(bf, bleed); bf.closed = true; bf.stroked = false; bf.filled = true; bf.fillColor = bg;
            bf.name = 'MXN_BLEED_FILL';
            bf.move(host, ElementPlacement.PLACEATEND);
            fills++;
          }
        }
        if (cutR.length > 2 && !hadCut) {
          if (!cutCol) { cutCol = mxa_spot(doc, 'CutContour', 0, 100, 0, 0); cutLayer = mxa_layer(doc, 'CutContour'); }
          var cp = cutLayer.pathItems.add();
          mxa_setPath(cp, cutR); cp.closed = true; cp.filled = false; cp.stroked = true;
          cp.strokeWidth = 0.25; cp.strokeColor = cutCol; cp.name = 'CutContour';
          cuts++;
        }
        if (pcR.length > 2) {
          var nmPC = String(pcName || 'PleineChair');
          if (!pcCol) { pcCol = mxa_spot(doc, nmPC, 100, 0, 0, 0); pcLayer = mxa_layer(doc, nmPC); }
          var pp = pcLayer.pathItems.add();
          mxa_setPath(pp, pcR); pp.closed = true; pp.filled = false; pp.stroked = true;
          pp.strokeWidth = 0.25; pp.strokeColor = pcCol; pp.name = nmPC;
          pcs++;
        }
      } catch (eApply) { failed++; if (!why) why = String(eApply) + ' (ligne ' + eApply.line + ')'; }
    }
    app.redraw();
    return 'OK\t' + masks + '\t' + fills + '\t' + cuts + '\t' + pcs + '\t' + failed + '\t' + wasSel + '\t' + why;
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}

/* ---------- recoloration du kit ----------
   On liste chaque couleur réellement utilisée (fonds, contours, arrêts de
   dégradés, texte), les teintes quasi identiques fusionnées ; puis on remplace
   chacune partout, sans toucher à un seul point. Les couleurs de coupe sont
   ignorées : on ne recolore jamais un CutContour. */
function mxa_key(c) {
  if (!c) return '';
  try {
    var t = c.typename;
    if (t === 'CMYKColor') return 'K:' + Math.round(c.cyan) + '/' + Math.round(c.magenta) + '/' + Math.round(c.yellow) + '/' + Math.round(c.black);
    if (t === 'RGBColor') return 'R:' + Math.round(c.red) + '/' + Math.round(c.green) + '/' + Math.round(c.blue);
    if (t === 'GrayColor') return 'G:' + Math.round(c.gray);
    if (t === 'SpotColor') { if (mxa_isCutSpotName(c.spot.name)) return ''; return 'S:' + String(c.spot.name) + '@' + Math.round(c.tint); }
  } catch (e) {}
  return '';
}
function mxa_rgbOf(c) {      // aperçu écran seulement
  try {
    var t = c.typename;
    if (t === 'RGBColor') return [c.red, c.green, c.blue];
    if (t === 'GrayColor') { var v = 255 * (1 - c.gray / 100); return [v, v, v]; }
    if (t === 'SpotColor') {
      var b = mxa_rgbOf(c.spot.color), k = c.tint / 100;
      return [255 - (255 - b[0]) * k, 255 - (255 - b[1]) * k, 255 - (255 - b[2]) * k];
    }
    if (t === 'CMYKColor') {
      var K = c.black / 100;
      return [255 * (1 - c.cyan / 100) * (1 - K), 255 * (1 - c.magenta / 100) * (1 - K), 255 * (1 - c.yellow / 100) * (1 - K)];
    }
  } catch (e) {}
  return [128, 128, 128];
}
function mxa_vec(c) {          // pour fusionner les teintes quasi identiques
  try {
    if (c.typename === 'CMYKColor') return ['K', c.cyan, c.magenta, c.yellow, c.black];
    if (c.typename === 'RGBColor') return ['R', c.red / 2.55, c.green / 2.55, c.blue / 2.55, 0];
    if (c.typename === 'GrayColor') return ['K', 0, 0, 0, c.gray];
  } catch (e) {}
  return null;
}
function mxnsColorList(tolerance) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, S = mxn_inkScope(doc), tol = parseFloat(tolerance); if (isNaN(tol)) tol = 2;
    var groups = [], byKey = {}, i, k;
    for (i = 0; i < S.items.length; i++) {
      var slots = mxn_slots(S.items[i]);
      for (k = 0; k < slots.length; k++) {
        var c = null; try { c = slots[k].get(); } catch (eG) { continue; }
        var key = mxa_key(c); if (!key) continue;
        var g = byKey[key];
        if (!g) {
          var v = mxa_vec(c);
          if (v) for (var j = 0; j < groups.length; j++) {
            var w = groups[j].vec; if (!w || w[0] !== v[0]) continue;
            if (Math.abs(w[1] - v[1]) <= tol && Math.abs(w[2] - v[2]) <= tol && Math.abs(w[3] - v[3]) <= tol && Math.abs(w[4] - v[4]) <= tol) { g = groups[j]; break; }
          }
          if (!g) { g = { id: groups.length, key: key, vec: v, rgb: mxa_rgbOf(c), n: 0, keys: [] }; groups.push(g); }
          byKey[key] = g; g.keys.push(key);
        }
        g.n++;
      }
    }
    groups.sort(function (a, b) { return b.n - a.n; });
    $.global.MXA_COLORS = groups;
    var space = 'CMYK';
    try { if (doc.documentColorSpace === DocumentColorSpace.RGB) space = 'RGB'; } catch (eSp) {}
    var out = ['OK', 'SEL\t' + (S.sel ? 1 : 0), 'SPACE\t' + space];
    for (i = 0; i < groups.length; i++) {
      var G = groups[i], hx = '';
      for (k = 0; k < 3; k++) { var h = Math.max(0, Math.min(255, Math.round(G.rgb[k]))).toString(16); hx += (h.length < 2 ? '0' : '') + h; }
      out.push('C\t' + i + '\t' + G.key + '\t#' + hx + '\t' + G.n + '\t' + G.keys.length);
    }
    return out.join('\n');
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}
/* mapping : "i=K:c/m/y/k;i=R:r/g/b;i=S:NomTon" (i = rang dans la dernière liste) */
function mxnsColorApply(mapping) {
  try {
    if (!app.documents.length) return 'ERR\tAucun document ouvert';
    var doc = app.activeDocument, groups = $.global.MXA_COLORS;
    if (!groups || !groups.length) return 'ERR\tCharge d\'abord les couleurs.';
    var target = {}, pairs = String(mapping).split(';'), i;
    function make(spec) {
      var t = spec.charAt(0), v = spec.substring(2);
      if (t === 'K') { var a = v.split('/'), c = new CMYKColor(); c.cyan = +a[0]; c.magenta = +a[1]; c.yellow = +a[2]; c.black = +a[3]; return c; }
      if (t === 'R') { var b = v.split('/'), r = new RGBColor(); r.red = +b[0]; r.green = +b[1]; r.blue = +b[2]; return r; }
      if (t === 'S') { for (var s = 0; s < doc.spots.length; s++) if (String(doc.spots[s].name) === v) { var sc = new SpotColor(); sc.spot = doc.spots[s]; sc.tint = 100; return sc; } }
      return null;
    }
    for (i = 0; i < pairs.length; i++) {
      var eq = pairs[i].indexOf('='); if (eq < 0) continue;
      var gi = parseInt(pairs[i].substring(0, eq), 10), col = make(pairs[i].substring(eq + 1));
      if (isNaN(gi) || !groups[gi] || !col) continue;
      for (var k = 0; k < groups[gi].keys.length; k++) target[groups[gi].keys[k]] = col;
    }
    var S = mxn_inkScope(doc), total = 0;
    for (i = 0; i < S.items.length; i++) {
      var slots = mxn_slots(S.items[i]);
      for (var q = 0; q < slots.length; q++) {
        var cur = null; try { cur = slots[q].get(); } catch (eG) { continue; }
        var nv = target[mxa_key(cur)];
        if (!nv) continue;
        try { slots[q].set(nv); total++; } catch (eS) {}
      }
    }
    app.redraw();
    return 'OK\t' + total + '\t' + (S.sel ? 1 : 0);
  } catch (e) { return 'ERR\t' + e + ' (ligne ' + e.line + ')'; }
}
