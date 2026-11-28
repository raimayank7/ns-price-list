/* price-list.niveshsahayak.in: printable price lists and catalogues.
   Two sources (byof-pricelist, 28 Nov 2026):
   - a file the visitor already keeps: Excel (.xlsx/.xls), CSV, Busy/Marg/Vyapar item exports, or Tally's Export > Masters (XML). Read in the
     browser (engine/prlcore.js NSPriceIn on NSTpl / NSTallyIn); nothing leaves the device. The list read is kept in localStorage ns-prl-file
     (pictures from dropped files only for this visit). "Save these items to NSBiz" puts them into the NSBiz items only when pressed.
   - the items saved in NSBiz (NSStore 'item'): prices are edited here and saved back, so every bill uses them.
   Item price fields: mrp (MRP), prate (purchase price), wrate (wholesale), rate (retail = the selling rate the document makers use).
   The printed list is always English (owner rule) and is cut into real pages here (table or catalogue cards, A4 / A5 / Letter), so print and
   the one-tap PDF break the same clean way for 2,000 items; an optional cover page lists the categories with their page numbers.
   Screens use NS.t('prl.*'). Settings in localStorage ns-prl, remembered column choices in ns-prl-lay. */
(function () {
  'use strict';
  var NS = window.NS, $ = NS.$, esc = NS.esc, t = function (k, v) { return NS.t(k, v); };
  var P = window.NSPriceIn, TI = window.NSTallyIn;
  var KEY = 'ns-prl', FKEY = 'ns-prl-file', LKEY = 'ns-prl-lay', XLJS = '/assets/vendor/xlsx-0.20.3.full.min.js';
  var COLS = ['code', 'hsn', 'unit', 'mrp', 'prate', 'wrate', 'rate', 'gst', 'stock'], PRICES = ['mrp', 'prate', 'wrate', 'rate'];
  var EN = { title: 'Price list', item: 'Item', code: 'Code', hsn: 'HSN/SAC', unit: 'Unit', mrp: 'MRP', prate: 'Purchase price', wrate: 'Wholesale', rate: 'Retail', gst: 'GST %', stock: 'Stock',
    incl: 'Prices include GST.', plus: 'GST extra as applicable.', ex: 'Prices are before GST; GST is extra at the rate shown.', from: 'Prices valid from', till: 'till', inr: 'All prices in ₹.',
    wg: '(with GST)', xg: '(before GST)', page: 'Page', of: 'of', contents: 'Contents', items: 'items', goods: 'Goods', services: 'Services', other: 'Other items', cont: 'continued' };
  var DEF = { title: '', biz: '', from: '', till: '', gstNote: 'plus', sort: 'name', group: 'cat', design: 'table', paper: 'a4', pics: true, cover: false, gstShow: 'asis', srcInc: false,
    me: { name: '', addr: '', phone: '', gstin: '' }, cols: { code: true, hsn: false, unit: true, mrp: true, prate: false, wrate: false, rate: true, gst: false, stock: false }, skip: {}, fskip: {} };
  var PG = { a4: [210, 297, 10], a5: [148, 210, 8], letter: [215.9, 279.4, 10] }, CARDN = { a4: 3, a5: 2, letter: 3 };

  var root, saved = [], bizs = [], docs = [], S, dirty = {}, src = 'saved', F = null, pics = {}, linkPics = {}, shown = 100, drawT = 0, pagesNow = [], linkFailed = 0;
  /* F = { name, items, skipped, rows, layout, heads, tally, book, sheet } : the file read */

  function load() { var s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {} S = Object.assign({}, DEF, s); S.cols = Object.assign({}, DEF.cols, s.cols); S.me = Object.assign({}, DEF.me, s.me); S.skip = s.skip || {}; S.fskip = s.fskip || {}; if (S.group === true) S.group = 'kind'; if (S.group === false) S.group = 'none'; if (!PG[S.paper]) S.paper = 'a4'; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function saveFile() { if (!F) { try { localStorage.removeItem(FKEY); } catch (e) {} return; } try { localStorage.setItem(FKEY, JSON.stringify({ name: F.name, items: F.items, skipped: F.skipped, rows: F.rows, tally: F.tally, heads: F.heads, layout: F.layout, at: Date.now() })); } catch (e) {} }
  function loadFile() { try { var x = JSON.parse(localStorage.getItem(FKEY) || 'null'); if (x && x.items && x.items.length) { F = x; return true; } } catch (e) {} return false; }
  function layouts() { try { return JSON.parse(localStorage.getItem(LKEY) || '{}'); } catch (e) { return {}; } }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : null; }
  function money(v) { var n = num(v); return n == null ? '' : NS.money(n, false); }
  function items() { return src === 'file' && F ? F.items : saved; }
  function skipOf() { return src === 'file' ? S.fskip : S.skip; }
  function biz() {
    if (S.biz === '_own' || !bizs.length) return S.me.name ? S.me : null;
    return bizs.filter(function (b) { return b.id === S.biz; })[0] || bizs[0] || null;
  }
  function picOf(it) {
    var k = [P.pkey(it.code), P.pkey(it.desc), P.pkey(it.img)].filter(Boolean);
    for (var i = 0; i < k.length; i++) if (pics[k[i]]) return pics[k[i]];
    if (it.img && /^(https?:|data:image\/)/i.test(it.img)) return linkPics[it.img] || it.img;
    return '';
  }

  /* margin of the retail price over the purchase price, in % of the selling price (not markup, F4-14) */
  function margin(it) { var p = num(it.prate), r = num(it.rate); return p && r ? Math.round((r - p) / r * 1000) / 10 : null; }
  function issues(it) {
    return P.issues(it).map(function (k) { return t({ noprice: 'prl.e.norate', overmrp: 'prl.e.overmrp', wovermrp: 'prl.e.wovermrp', loss: 'prl.e.loss', badnum: 'prl.e.badnum', badgst: 'prl.e.badgst' }[k]); });
  }

  /* the newest purchase bill line with the same item name gives its cost (rate after discount, without GST) */
  function lastCost(it) {
    var name = String(it.desc || '').trim().toLowerCase(), best = null;
    if (!name) return null;
    docs.forEach(function (d) {
      if (d.type !== 'pbill' || d.kind === 'return' || !d.items) return;
      d.items.forEach(function (l) {
        if (String(l.desc || '').trim().toLowerCase() !== name || num(l.rate) == null) return;
        if (!best || String(d.date) > String(best.date)) best = { date: d.date, cost: Math.round((num(l.rate) - num(l.rate) * (num(l.disc) || 0) / 100) * 100) / 100 };
      });
    });
    return best;
  }

  function groupOf(it) {
    if (S.group === 'kind') return it.kind === 'service' ? EN.services : EN.goods;
    if (S.group === 'cat') return String(it.cat || '').trim() || EN.other;
    return '';
  }
  var COLL = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  function chosen() {
    var sk = skipOf(), list = items().filter(function (it) { return !sk[it.id]; });
    var by = S.sort === 'code' ? function (it) { return String(it.code || it.hsn || '~') + ' ' + it.desc; } : S.sort === 'rate' ? null : function (it) { return String(it.desc); };
    if (by) list.sort(function (a, b) { return COLL.compare(by(a), by(b)); });
    else list.sort(function (a, b) { return (num(a.rate) || 0) - (num(b.rate) || 0); });
    if (S.group !== 'none') {
      var other = EN.other;
      list.sort(function (a, b) { var x = groupOf(a), y = groupOf(b); if (x === y) return 0; if (x === other) return 1; if (y === other) return -1; return S.group === 'kind' ? (a.kind === 'service') - (b.kind === 'service') : COLL.compare(x, y); });
    }
    return list;
  }
  /* the price columns on the paper, after the GST choice: { k, h, v(it) } */
  function priceCols() {
    var out = [], inc = S.srcInc;
    PRICES.forEach(function (c) {
      if (!S.cols[c]) return;
      if (c === 'mrp' || c === 'prate' || S.gstShow === 'asis') { out.push({ k: c, h: EN[c], v: function (it) { return it[c]; } }); return; }
      var ex = function (it) { return inc ? P.exGst(it[c], it.gst) : it[c]; }, wi = function (it) { return inc ? it[c] : P.withGst(it[c], it.gst); };
      if (S.gstShow === 'ex' || S.gstShow === 'both') out.push({ k: c, h: EN[c] + ' ' + EN.xg, v: ex });
      if (S.gstShow === 'inc' || S.gstShow === 'both') out.push({ k: c + 'i', h: EN[c] + ' ' + EN.wg, v: wi });
    });
    return out;
  }
  function otherCols() { return ['code', 'hsn', 'unit', 'gst', 'stock'].filter(function (c) { return S.cols[c]; }); }
  function gstLine() { return S.gstShow === 'inc' ? EN.incl : S.gstShow === 'ex' ? EN.ex : S.gstShow === 'both' ? '' : S.gstNote === 'incl' ? EN.incl : S.gstNote === 'plus' ? EN.plus : ''; }
  function valid() { return S.from ? EN.from + ' ' + NS.fmtDate(S.from) + (S.till ? ' ' + EN.till + ' ' + NS.fmtDate(S.till) : '') : (S.till ? 'Valid till ' + NS.fmtDate(S.till) : ''); }

  /* ---------- the paper: blocks measured once, then cut into pages ---------- */
  function headHtml() {
    var b = biz(), title = S.title || EN.title;
    return '<div class="prl-head">' + (b ? '<div>' + (b.logo ? '<img class="prl-logo" src="' + esc(b.logo) + '" alt="">' : '') + '<b class="prl-biz">' + esc(b.name || '') + '</b><br>' + esc([b.addr, b.city, b.pin].filter(Boolean).join(', ')) +
      (b.phone ? '<br>' + esc(b.phone) : '') + (b.gstin ? '<br>GSTIN ' + esc(b.gstin) : '') + '</div>' : '<div></div>') +
      '<div class="prl-ttl"><p class="dt">' + esc(title) + '</p>' + (valid() ? '<span>' + esc(valid()) + '</span>' : '') + '</div></div>';
  }
  function runHead() { var b = biz(); return '<div class="prl-run"><b>' + esc((b && b.name) || '') + '</b><span>' + esc(S.title || EN.title) + (valid() ? ' · ' + esc(valid()) : '') + '</span></div>'; }
  function thumb(it, cls) {
    var u = S.pics ? picOf(it) : '';
    if (u) return '<img class="' + cls + '" src="' + esc(u) + '" alt="" decoding="async">';
    return cls === 'prl-cimg' ? '<span class="prl-cimg prl-noimg" aria-hidden="true">' + esc(String(it.desc || '?').replace(/[^A-Za-z0-9ऀ-෿]/g, '').slice(0, 2).toUpperCase()) + '</span>' : '';
  }
  function cellOther(it, c) { return c === 'gst' ? (it.gst !== '' && it.gst != null ? esc(it.gst) + '%' : '') : c === 'stock' ? (it.stock !== '' && it.stock != null ? esc(it.stock) : '') : esc(it[c] || ''); }
  function tableHead(pc, oc, withPic) {
    var W = { code: 22, hsn: 16, unit: 13, gst: 11, stock: 14 }, cg = '<colgroup><col style="width:8mm">' + (withPic ? '<col style="width:12mm">' : '') + '<col>' + oc.map(function (c) { return '<col style="width:' + (W[c] || 14) + 'mm">'; }).join('') + pc.map(function () { return '<col style="width:21mm">'; }).join('') + '</colgroup>';
    return cg + '<thead><tr><th class="n">#</th>' + (withPic ? '<th class="pi"></th>' : '') + '<th>' + EN.item + '</th>' + oc.map(function (c) { return '<th' + (c === 'gst' || c === 'stock' ? ' class="r"' : '') + '>' + EN[c] + '</th>'; }).join('') +
      pc.map(function (c) { return '<th class="r">' + esc(c.h) + '</th>'; }).join('') + '</tr></thead>';
  }
  /* blocks: { h: html, g: group heading?, grp: name } in order */
  function blocks(list, pc, oc, withPic) {
    var out = [], last = null, ncol = oc.length + pc.length + 2 + (withPic ? 1 : 0), i = 0;
    if (S.design === 'cards') {
      var n = CARDN[S.paper] || 3, row = [], anyPic = S.pics && list.some(function (it) { return picOf(it); });   /* no picture boxes at all when no item has a picture */
      var flush = function () { if (row.length) { out.push({ h: '<div class="prl-crow" style="--n:' + n + '">' + row.join('') + '</div>', grp: last }); row = []; } };
      list.forEach(function (it) {
        var g = groupOf(it);
        if (g && g !== last) { flush(); last = g; out.push({ h: '<h3 class="prl-gh">' + esc(g) + '</h3>', g: 1, grp: g }); }
        var meta = oc.filter(function (c) { return c !== 'gst' && c !== 'stock'; }).map(function (c) { return it[c] ? (c === 'unit' ? 'per ' : EN[c] + ' ') + esc(it[c]) : ''; }).filter(Boolean);
        if (S.cols.gst && it.gst !== '' && it.gst != null) meta.push('GST ' + esc(it.gst) + '%');
        if (S.cols.stock && it.stock !== '' && it.stock != null) meta.push('Stock ' + esc(it.stock));
        row.push('<div class="prl-card">' + (anyPic ? thumb(it, 'prl-cimg') : '') + '<b class="prl-cn">' + esc(it.desc) + '</b>' + (it.note ? '<small class="prl-cd">' + esc(it.note) + '</small>' : '') +
          (meta.length ? '<span class="prl-cm">' + meta.join(' · ') + '</span>' : '') +
          pc.map(function (c) { var v = money(c.v(it)); return v ? '<span class="prl-cp"><i>' + esc(c.h) + '</i><b>₹' + v + '</b></span>' : ''; }).join('') + '</div>');
        if (row.length === n) flush();
      });
      flush();
      return out;
    }
    list.forEach(function (it) {
      var g = groupOf(it);
      if (g && g !== last) { last = g; out.push({ h: '<tr class="prl-grp"><td colspan="' + ncol + '">' + esc(g) + '</td></tr>', g: 1, grp: g }); }
      i++;
      out.push({ h: '<tr><td class="n">' + i + '</td>' + (withPic ? '<td class="pi">' + thumb(it, 'prl-timg') + '</td>' : '') + '<td>' + esc(it.desc || '') + (it.note ? '<small class="prl-cd">' + esc(it.note) + '</small>' : '') + '</td>' +
        oc.map(function (c) { return '<td' + (c === 'gst' || c === 'stock' ? ' class="r"' : '') + '>' + cellOther(it, c) + '</td>'; }).join('') +
        pc.map(function (c) { return '<td class="r">' + money(c.v(it)) + '</td>'; }).join('') + '</tr>', grp: last });
    });
    return out;
  }
  function pageBox(inner, k, n, last) {
    var g = PG[S.paper] || PG.a4, note = esc([EN.inr, gstLine()].filter(Boolean).join(' '));
    return '<div class="prl-pg prl-pp-' + S.paper + '" style="width:' + g[0] + 'mm;height:' + g[1] + 'mm;padding:' + g[2] + 'mm"><div class="prl-pin">' + inner + '</div>' +
      (last ? NS.creditLine('st-ft prl-cl') : '') + '<div class="prl-pfoot"><span>' + note + '</span><span>' + EN.page + ' ' + k + ' ' + EN.of + ' ' + n + '</span></div></div>';
  }
  /* measure the blocks in a hidden page-wide box, a slice at a time (the page stays responsive for 2,000 items), then cut them into pages.
     Tables use fixed column widths (tableHead's colgroup), so a row is as tall in its page as when measured on its own. Heights are kept
     (HC) for blocks seen before, so changing the title or dates measures nothing again. -> Promise of the pages' html, or null when a newer
     drawing started meanwhile. */
  var HC = {}, HCK = '', gen = 0;
  function paginate() {
    var my = ++gen, list = chosen(), pc = priceCols(), oc = otherCols(), withPic = S.pics && S.design !== 'cards' && list.some(function (it) { return picOf(it); });
    var B = blocks(list, pc, oc, withPic), g = PG[S.paper] || PG.a4, cards = S.design === 'cards', TH = tableHead(pc, oc, withPic);
    var ck = S.paper + '|' + S.design + '|' + TH; if (ck !== HCK) { HC = {}; HCK = ck; }
    var box = document.createElement('div'); box.className = 'prl-measure prl-paper';
    box.style.cssText = 'position:absolute;left:-30000px;top:0;visibility:hidden;width:' + (g[0] - 2 * g[2]) + 'mm';
    box.innerHTML = '<div class="prl-pp-' + S.paper + '"><div class="prl-m-head">' + headHtml() + '</div><div class="prl-m-run">' + runHead() + '</div><div class="prl-m-foot"><div class="prl-pfoot"><span>x</span></div></div><div class="prl-m-cl">' + NS.creditLine('st-ft prl-cl') + '</div>' +
      '<div class="prl-m-mm" style="height:100mm"></div>' + (cards ? '<div class="prl-m-b"></div>' : '<table class="prl-tbl">' + TH + '<tbody class="prl-m-b"></tbody></table>') + '</div>';
    document.body.appendChild(box);
    var H = function (sel) { var e = box.querySelector(sel); if (!e) return 0; var r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.height + (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0); };
    var mm = box.querySelector('.prl-m-mm').getBoundingClientRect().height / 100;
    var hH = H('.prl-m-head'), rH = H('.prl-m-run'), fH = H('.prl-m-foot'), cH = H('.prl-m-cl'), thH = cards ? 0 : H('thead'), body = box.querySelector('.prl-m-b');
    var hs = new Array(B.length), at = 0, SLICE = 250;
    function slice() {
      if (my !== gen) { box.remove(); return Promise.resolve(null); }
      var todo = [];
      for (var k = at; k < Math.min(B.length, at + SLICE); k++) if (HC[B[k].h] != null) hs[k] = HC[B[k].h]; else todo.push(k);
      if (todo.length) {
        body.innerHTML = todo.map(function (k) { return B[k].h; }).join('');
        var els = body.children;
        for (var i = 0; i < els.length; i++) { var r = els[i].getBoundingClientRect(), st = cards ? getComputedStyle(els[i]) : null; hs[todo[i]] = HC[B[todo[i]].h] = r.height + (st ? (parseFloat(st.marginTop) || 0) + (parseFloat(st.marginBottom) || 0) : 0); }
      }
      at += SLICE;
      if (at < B.length) return new Promise(function (res) { setTimeout(res, 0); }).then(slice);
      box.remove();
      return Promise.resolve(cut());
    }
    function cut() {
      var ghH = 0; for (var q = 0; q < B.length; q++) if (B[q].g) { ghH = hs[q]; break; }
      var avail = (g[1] - 2 * g[2]) * mm - fH - 14, pages = [], cur = [], used = 0, first = true;
      var cap = function () { return avail - (first && !S.cover ? hH : rH) - thH; };
      for (var k = 0; k < B.length; k++) {
        var h = hs[k], need = B[k].g && k + 1 < B.length ? h + hs[k + 1] : h;   /* a group heading never sits alone at the bottom of a page */
        if (cur.length && used + need > cap()) {
          pages.push(cur); cur = []; used = 0; first = false;
          if (!B[k].g && B[k].grp) { cur.push({ h: cards ? '<h3 class="prl-gh">' + esc(B[k].grp) + ' <small>(' + EN.cont + ')</small></h3>' : '<tr class="prl-grp"><td colspan="99">' + esc(B[k].grp) + ' <small>(' + EN.cont + ')</small></td></tr>', hh: ghH + 4 }); used += ghH + 4; }
        }
        cur.push({ h: B[k].h, g: B[k].g, grp: B[k].grp, hh: h }); used += h;
      }
      pages.push(cur);
      /* the credit line must fit on the last page too */
      var lp = pages[pages.length - 1], lu = lp.reduce(function (a, b) { return a + (b.hh || 0); }, 0);
      if (lu + cH > (pages.length === 1 && !S.cover ? avail - hH - thH : avail - rH - thH) && lp.length > 1) pages.push(lp.splice(Math.max(1, lp.length - 2)));
      /* which page each group starts on, for the cover's contents */
      var starts = [], seenG = {}, off = S.cover ? 1 : 0, n = pages.length + off, out = [];
      pages.forEach(function (p, pi) { p.forEach(function (b) { if (b.g && b.grp && !seenG[b.grp]) { seenG[b.grp] = 1; starts.push([b.grp, pi + 1 + off]); } }); });
      if (S.cover) out.push(pageBox(coverHtml(list, starts), 1, n, false));
      pages.forEach(function (p, pi) {
        var inner = !list.length ? '<p class="prl-empty">-</p>' : cards ? p.map(function (b) { return b.h; }).join('') : '<table class="prl-tbl">' + TH + '<tbody>' + p.map(function (b) { return b.h; }).join('') + '</tbody></table>';
        out.push(pageBox((pi === 0 && !S.cover ? headHtml() : runHead()) + inner, pi + 1 + off, n, pi === pages.length - 1));
      });
      out.items = list.length;
      return out;
    }
    return slice();
  }
  function coverHtml(list, starts) {
    var b = biz();
    return '<div class="prl-cover">' + (b && b.logo ? '<img class="prl-clogo" src="' + esc(b.logo) + '" alt="">' : '') +
      '<p class="prl-cbiz">' + esc((b && b.name) || '') + '</p>' + (b ? '<p class="prl-caddr">' + esc([b.addr, b.city, b.pin].filter(Boolean).join(', ')) + (b.phone ? '<br>' + esc(b.phone) : '') + (b.email ? '<br>' + esc(b.email) : '') + (b.gstin ? '<br>GSTIN ' + esc(b.gstin) : '') + '</p>' : '') +
      '<p class="dt prl-ctitle">' + esc(S.title || EN.title) + '</p>' + (valid() ? '<p class="prl-cvalid">' + esc(valid()) + '</p>' : '') + '<p class="prl-ccount">' + list.length + ' ' + (list.length === 1 ? 'item' : EN.items) + '</p>' +
      (starts.length > 1 ? '<div class="prl-toc' + (starts.length > 8 ? ' prl-toc2' : '') + (starts.length > 24 ? ' prl-toc3' : '') + '"><b>' + EN.contents + '</b>' + starts.slice(0, 90).map(function (s) { return '<span><i>' + esc(s[0]) + '</i><em>' + s[1] + '</em></span>'; }).join('') + (starts.length > 90 ? '<span><i>…</i></span>' : '') + '</div>' : '') + '</div>';
  }
  /* printed / PDF pages, drawn a moment after the last change. Only the pages near the screen are filled in; the others wait as blank
     sheets of the right size and fill when scrolled to, or all at once before print and PDF (fillAll). */
  var io = null, ready = Promise.resolve();
  function drawSheet(now) {
    clearTimeout(drawT); drawT = 0;
    var go = function () {
      var s = $('[data-prl-sheet]', root); if (!s) return Promise.resolve();
      var w = $('[data-prl-warn]', root); if (w) w.hidden = !S.cols.prate;
      return paginate().then(function (out) {
        if (!out) return;
        pagesNow = out;
        var g = PG[S.paper] || PG.a4, blank = function (i) { return '<div class="prl-pg prl-ph" data-pg="' + i + '" style="width:' + g[0] + 'mm;height:' + g[1] + 'mm"></div>'; };
        s.innerHTML = '<div class="prl-pages">' + out.map(function (h, i) { return i < 3 ? h : blank(i); }).join('') + '</div>';
        var cnt = $('[data-prl-pcount]', root); if (cnt) cnt.textContent = t('prl.pages', { n: out.length, i: out.items });
        fit();
        if (io) io.disconnect();
        if (window.IntersectionObserver) {
          io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) fillOne(e.target); }); }, { rootMargin: '1200px 0px' });
          [].forEach.call(s.querySelectorAll('.prl-ph'), function (el) { io.observe(el); });
        } else fillAll();
      });
    };
    if (now) { ready = go(); return ready; }
    ready = new Promise(function (res) { drawT = setTimeout(function () { drawT = 0; go().then(res, res); }, 180); });
    return ready;
  }
  function fillOne(el) {
    var i = +el.getAttribute('data-pg'); if (!pagesNow[i] || !el.parentNode) return;
    if (io) io.unobserve(el);
    var d = document.createElement('div'); d.innerHTML = pagesNow[i]; el.parentNode.replaceChild(d.firstChild, el);
  }
  function fillAll() { [].forEach.call(root.querySelectorAll('.prl-ph'), fillOne); }

  function fit() {
    var s = $('[data-prl-sheet]', root), pp = s && $('.prl-pages', s), pg = pp && $('.prl-pg', pp); if (!pg) return;
    pp.style.zoom = '';
    var z = Math.min(1, (s.clientWidth - 2) / pg.getBoundingClientRect().width);
    pp.style.zoom = z < 1 ? z.toFixed(3) : '';
  }

  /* ---------- step 1 and 2: the file ---------- */
  function readBook(f) {
    return NS.loadJs(XLJS, '').then(function () { return f.arrayBuffer(); }).then(function (buf) {
      var csv = /\.(csv|txt)$/i.test(f.name), X = window.XLSX;
      var wb = csv ? X.read(new TextDecoder().decode(buf), { type: 'string', raw: true }) : X.read(buf, { type: 'array', cellDates: false });
      return wb.SheetNames.map(function (n) {
        var rows = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
        return { name: n, rows: rows.map(function (r) { return r.map(function (c) { return c == null ? '' : String(c).trim(); }); }) };
      });
    });
  }
  function readTally(f) {
    var c = TI.collector(), PART = 8 << 20, at = 0;
    function next() {
      if (at >= f.size) { c.end(); return Promise.resolve(c.M); }
      var part = f.slice(at, at + PART); at += PART;
      return part.arrayBuffer().then(function (b) { c.feed(new Uint8Array(b)); busy(t('prl.reading', { p: Math.round(Math.min(at, f.size) / f.size * 100) })); return new Promise(function (r) { setTimeout(r, 0); }).then(next); });
    }
    return next();
  }
  function busy(msg) { var b = $('[data-prl-busy]', root); if (b) { b.hidden = !msg; b.textContent = msg || ''; } }
  function chooseFiles(files) {
    var list = [].slice.call(files || []), imgs = list.filter(function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif)$/i.test(f.name); }), data = list.filter(function (f) { return imgs.indexOf(f) < 0; });
    var p = Promise.resolve();
    if (data.length) p = readData(data[0]);
    p.then(function () { if (imgs.length) return addPics(imgs); }).catch(function (e) { busy(''); NS.toast(t('prl.f.bad'), 'bad'); try { console.warn(e); } catch (x) {} });
  }
  var SAMPLEBIZ = 'Sample Hardware Store';
  function readData(f) {
    busy(t('prl.reading', { p: 0 }));
    if (S.me.name === SAMPLEBIZ) S.me = { name: '', addr: '', phone: '', gstin: '' };   /* the sample's made-up shop never goes on a real list */
    if (/\.xml$/i.test(f.name)) {
      return readTally(f).then(function (M) {
        var R = P.fromTally(M); busy('');
        if (R.none) { NS.toast(t('prl.f.notally'), 'bad'); return; }
        F = { name: f.name, items: R.items, skipped: R.skipped, rows: R.rows, tally: 1 }; S.fskip = {};
        if (R.company && !S.me.name) S.me.name = R.company;
        afterRead();
      });
    }
    return readBook(f).then(function (book) {
      busy('');
      var sv = layouts(), best = null;
      book.forEach(function (sh, i) { var R = P.fromRows(sh.rows, { saved: sv }); if (!R.none && !R.noName && (!best || R.items.length > best.R.items.length)) best = { R: R, i: i }; });
      var pick = best ? best.i : 0, R = best ? best.R : P.fromRows(book[0] ? book[0].rows : []);
      F = { name: f.name, book: book, sheet: pick, items: R.items, skipped: R.skipped, rows: R.rows, layout: R.layout, heads: R.layout ? R.layout.heads : (book[0] && book[0].rows[0]) || [], none: !best }; S.fskip = {};
      if (!F.layout) F.layout = { row: 0, map: {}, heads: F.heads };
      if (!best) NS.toast(t('prl.f.nohead'), 'bad');
      afterRead();
    });
  }
  function rereadSheet(map) {
    var sh = F.book && F.book[F.sheet]; if (!sh) return;
    var row = F.layout ? F.layout.row || 0 : 0, R = map ? P.fromRows(sh.rows, { map: map, row: row }) : P.fromRows(sh.rows, { saved: layouts() });
    F.none = !map && (R.none || R.noName);
    F.items = R.items; F.skipped = R.skipped; F.rows = R.rows; F.layout = R.layout || { row: 0, map: {}, heads: sh.rows[0] || [] }; F.heads = F.layout.heads || sh.rows[0] || [];
    if (map && R.layout && R.layout.sig) { var L = layouts(); L[R.layout.sig] = { kind: 'pricelist', map: map }; try { localStorage.setItem(LKEY, JSON.stringify(L)); } catch (e) {} }
    afterRead();
  }
  function afterRead() {
    src = 'file'; shown = 100;
    if (F.items.some(function (it) { return it.cat; }) && S.group === 'none') S.group = 'cat';
    save(); saveFile(); render(); loadLinkPics();
    var c = $('#prl-h2c', root); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start', behavior: 'smooth' });
    NS.toast(t('prl.f.read', { n: F.items.length }));
  }
  /* dropped pictures: made small (longest side 480 px) so 2,000 of them stay light, matched by file name to the item code or name */
  function addPics(files) {
    var known = {}; items().forEach(function (it) { [P.pkey(it.code), P.pkey(it.desc), P.pkey(it.img)].forEach(function (k) { if (k) known[k] = 1; }); });
    var hit = 0;
    return NS.eachSeq(files, function (f) {
      var k = P.pkey(f.name); if (!known[k]) return;
      return shrink(f).then(function (u) { if (pics[k]) URL.revokeObjectURL(pics[k]); pics[k] = u; hit++; });
    }, { label: t('prl.pic.work') }).then(function () {
      NS.toast(t('prl.pic.done', { n: hit, all: files.length }), hit ? '' : 'bad'); S.pics = true; save(); render();
    });
  }
  function shrink(blob) {
    if (!window.createImageBitmap) return Promise.resolve(URL.createObjectURL(blob));
    return createImageBitmap(blob).then(function (bm) {
      var m = 480, sc = Math.min(1, m / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bm.width * sc)); c.height = Math.max(1, Math.round(bm.height * sc));
      var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(function (b) { res(URL.createObjectURL(b || blob)); }, 'image/jpeg', 0.82); });
    }).catch(function () { return URL.createObjectURL(blob); });
  }
  /* picture links: a copy is fetched when the picture's website allows it, so it is in the PDF too (others still print) */
  function loadLinkPics() {
    var urls = {}; items().forEach(function (it) { if (it.img && /^https?:/i.test(it.img) && !linkPics[it.img]) urls[it.img] = 1; });
    var list = Object.keys(urls).slice(0, 3000); if (!list.length) return;
    linkFailed = 0;
    var i = 0, run = 0;
    function done() { run--; if (i >= list.length && !run) drawSheet(); else go(); }
    function go() {
      while (run < 4 && i < list.length) {
        var u = list[i++]; run++;
        (function (u) { fetch(u, { mode: 'cors', credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('no'); return r.blob(); }).then(shrink).then(function (b) { linkPics[u] = b; }, function () { linkFailed++; }).then(done); })(u);
      }
    }
    go();
  }

  function checkHtml() {
    if (src !== 'file' || !F) return '';
    var bad = F.items.filter(function (it) { return P.issues(it).length; }).length, withPic = F.items.filter(function (it) { return picOf(it); }).length;
    var fields = P.fields(), map = (F.layout && F.layout.map) || {};
    var opts = function (k) { return (F.heads || []).map(function (h, i) { return '<option value="' + i + '"' + (map[k] === i ? ' selected' : '') + '>' + esc(h || t('prl.f.col', { n: i + 1 })) + '</option>'; }).join(''); };
    var why = { noname: 'prl.k.noname', total: 'prl.k.total', dup: 'prl.k.dup' };
    return '<section class="gt-card gt-noprint" aria-labelledby="prl-h2c"><h2 id="prl-h2c">' + esc(t('prl.f.h2')) + '</h2>' +
      '<p>' + esc(t('prl.f.sum', { f: F.name, n: F.items.length, r: F.rows, s: F.skipped.length, b: bad })) + '</p>' +
      (F.tally ? '<p class="soft">' + esc(t('prl.f.tallynote')) + '</p>' : !F.book ? '<p class="soft">' + esc(t('prl.f.again')) + '</p>' :
        (F.book.length > 1 ? '<label class="gt-lbl" for="prl-sheet">' + esc(t('prl.f.sheet')) + '</label><select id="prl-sheet">' + F.book.map(function (b, i) { return '<option value="' + i + '"' + (i === F.sheet ? ' selected' : '') + '>' + esc(b.name) + ' (' + b.rows.length + ')</option>'; }).join('') + '</select>' : '') +
        '<details class="prl-map"' + (F.none ? ' open' : '') + '><summary>' + esc(t('prl.f.cols')) + '</summary><p class="soft">' + esc(t('prl.f.colshelp')) + '</p><div class="prl-mapg">' +
        fields.map(function (c) { return '<div><label class="gt-lbl" for="prl-m-' + c.k + '">' + esc(t('prl.fd.' + c.k)) + (c.need ? ' *' : '') + '</label><select id="prl-m-' + c.k + '" data-map="' + c.k + '"><option value="">' + esc(t('prl.f.notin')) + '</option>' + opts(c.k) + '</select></div>'; }).join('') +
        '</div><div class="row"><button type="button" class="btn" data-prl-usemap>' + esc(t('prl.f.use')) + '</button></div></details>') +
      (F.skipped.length ? '<details class="prl-skip"><summary>' + esc(t('prl.f.skipped', { n: F.skipped.length })) + '</summary><ul>' + F.skipped.slice(0, 300).map(function (s) { return '<li>' + esc(t('prl.f.row', { r: s.row })) + ': ' + esc(t(why[s.msg] || 'prl.k.noname', { v: s.v || '', first: s.first || '' })) + '</li>'; }).join('') + (F.skipped.length > 300 ? '<li>…</li>' : '') + '</ul></details>' : '') +
      (bad ? '<p class="note">' + esc(t('prl.f.badnote', { n: bad })) + '</p>' : '') +
      '<p class="prl-pics">' + esc(t('prl.pic.sum', { n: withPic, all: F.items.length })) + (linkFailed ? ' ' + esc(t('prl.pic.linkfail', { n: linkFailed })) : '') + '</p>' +
      '<div class="row"><label class="btn" for="prl-picin">' + esc(t('prl.pic.add')) + '</label><input type="file" id="prl-picin" class="prl-file" accept="image/*" multiple>' +
      (window.NSStore ? '<button type="button" class="btn" data-prl-tonsbiz>' + esc(t('prl.f.save')) + '</button>' : '') + '</div>' +
      '<p class="soft">' + esc(t('prl.pic.help')) + '</p></section>';
  }

  /* ---------- the items table (edit prices, pick what goes on the list) ---------- */
  function drawItems() {
    var box = $('[data-prl-items]', root), q = ($('#prl-q', root) || {}).value || '', all = items(), sk = skipOf();
    if (!box) return;
    if (!all.length) { box.innerHTML = '<p class="soft">' + esc(t(src === 'file' ? 'prl.f.none' : 'prl.none')) + '</p>'; return; }
    var ql = q.toLowerCase(), list = all.filter(function (it) { return !ql || (String(it.desc) + ' ' + (it.code || '') + ' ' + (it.hsn || '') + ' ' + (it.cat || '')).toLowerCase().indexOf(ql) >= 0; });
    var bad = all.filter(function (it) { return P.issues(it).length; }).length, off = all.filter(function (it) { return sk[it.id]; }).length;
    box.innerHTML = '<p>' + esc(t('prl.sum', { n: all.length, on: all.length - off, bad: bad })) + '</p>' +
      '<div class="gt-scroll"><table class="gt-tbl gt-list prl-edit"><thead><tr><th>' + esc(t('prl.in')) + '</th><th>' + esc(t('hs.i.name')) + '</th>' +
      PRICES.map(function (c) { return '<th>' + esc(t('prl.c.' + c)) + '</th>'; }).join('') + '<th>' + esc(t('prl.margin')) + '</th><th>' + esc(t('gi.m.res')) + '</th></tr></thead><tbody>' +
      list.slice(0, shown).map(function (it) {
        var iss = issues(it), m = margin(it);
        return '<tr' + (iss.length ? ' class="bad"' : '') + '><td><input type="checkbox" data-pick="' + esc(it.id) + '"' + (sk[it.id] ? '' : ' checked') + ' aria-label="' + esc(t('prl.in')) + ' ' + esc(it.desc) + '"></td>' +
          '<td>' + esc(it.desc) + (it.unit ? ' <span class="soft">/ ' + esc(it.unit) + '</span>' : '') + (it.cat ? '<br><span class="soft">' + esc(it.cat) + '</span>' : '') + '</td>' +
          PRICES.map(function (c) { return '<td><input class="hs-cell prl-n" inputmode="decimal" data-id="' + esc(it.id) + '" data-f="' + c + '" value="' + esc(it[c] == null ? '' : it[c]) + '" aria-label="' + esc(t('prl.c.' + c)) + ' ' + esc(it.desc) + '"></td>'; }).join('') +
          '<td class="mono">' + (m == null ? '' : m + '%') + '</td><td>' + (iss.length ? esc(iss.join(' ')) : '✓') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (list.length > shown ? '<p><button type="button" class="btn" data-prl-more>' + esc(t('prl.more', { n: shown, all: list.length })) + '</button></p>' : '') +
      '<div class="row">' + (src === 'saved' ? '<button type="button" class="btn primary" data-prl-save' + (Object.keys(dirty).length ? '' : ' disabled') + '>' + esc(t('prl.save')) + '</button>' +
      '<button type="button" class="btn" data-prl-cost>' + esc(t('prl.cost')) + '</button>' : '') +
      '<button type="button" class="link" data-prl-all="1">' + esc(t('prl.all')) + '</button> · <button type="button" class="link" data-prl-all="0">' + esc(t('prl.nonesel')) + '</button></div>';
  }

  function render() {
    load();
    var ck = function (c) { return '<label class="chk"><input type="checkbox" data-col="' + c + '"' + (S.cols[c] ? ' checked' : '') + '> ' + esc(t('prl.c.' + c)) + '</label>'; };
    var sel = function (id, key, vals, lab) { return '<label class="gt-lbl" for="' + id + '">' + esc(t(lab)) + '</label><select id="' + id + '" data-set="' + key + '">' + vals.map(function (v) { return '<option value="' + v[0] + '"' + (String(S[key]) === String(v[0]) ? ' selected' : '') + '>' + esc(t(v[1])) + '</option>'; }).join('') + '</select>'; };
    var cur = biz(), own = S.biz === '_own' || !bizs.length;
    var bopts = bizs.map(function (b) { return '<option value="' + esc(b.id) + '"' + (!own && b.id === (cur || {}).id ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('');
    var srcLine = src === 'file' && F ? t('prl.src.file', { f: F.name, n: F.items.length }) : t('prl.src.saved', { n: saved.length });
    var other = src === 'file' ? (saved.length ? ['saved', t('prl.src.usesaved', { n: saved.length })] : null) : (F ? ['file', t('prl.src.usefile', { f: F.name })] : null);
    root.innerHTML =
      '<section class="gt-card gt-noprint prl-step1" aria-labelledby="prl-h1f"><h2 id="prl-h1f">' + esc(t('prl.f.h1')) + '</h2>' +
        '<p class="soft">' + esc(t('prl.f.lead')) + '</p>' +
        '<div class="prl-drop" data-prl-drop><b>' + esc(t('prl.f.drop')) + '</b><span>' + esc(t('prl.f.types')) + '</span>' +
        '<label class="btn primary" for="prl-filein">' + esc(t('prl.f.choose')) + '</label><input type="file" id="prl-filein" class="prl-file" accept=".xlsx,.xls,.xlsm,.csv,.txt,.xml,image/*" multiple></div>' +
        '<p class="prl-busy" data-prl-busy role="status" hidden></p>' +
        '<div class="row"><button type="button" class="btn" data-prl-sample>' + esc(t('prl.f.sample')) + '</button><button type="button" class="btn" data-prl-blank>' + esc(t('prl.f.blank')) + '</button>' +
        (other ? '<button type="button" class="btn" data-prl-src="' + other[0] + '">' + esc(other[1]) + '</button>' : '') + '</div>' +
        '<p class="prl-src"><b>' + esc(t('prl.src.now')) + '</b> ' + esc(srcLine) + '</p>' +
        '<details class="prl-how"><summary>' + esc(t('prl.f.howh')) + '</summary><ul><li>' + esc(t('prl.f.how.tally')) + '</li><li>' + esc(t('prl.f.how.busy')) + '</li><li>' + esc(t('prl.f.how.excel')) + '</li></ul></details>' +
        '<p class="soft prl-safe">' + esc(t('prl.f.safe')) + '</p></section>' +
      checkHtml() +
      '<div class="gt-grid">' +
      '<section class="gt-card gt-noprint" aria-labelledby="prl-h1"><h2 id="prl-h1">' + esc(t('prl.h.set')) + '</h2>' +
        '<label class="gt-lbl" for="prl-biz">' + esc(t('prl.biz')) + '</label><select id="prl-biz">' + bopts + '<option value="_own"' + (own ? ' selected' : '') + '>' + esc(t('prl.me.own')) + '</option></select>' +
        (own ? '<div class="fg2 prl-me">' + ['name', 'phone', 'addr', 'gstin'].map(function (k) { return '<div><label class="gt-lbl" for="prl-me-' + k + '">' + esc(t('prl.me.' + k)) + '</label><input id="prl-me-' + k + '" data-me="' + k + '" value="' + esc(S.me[k] || '') + '" maxlength="' + (k === 'addr' ? 160 : 80) + '"></div>'; }).join('') + '</div>' : '') +
        '<label class="gt-lbl" for="prl-title">' + esc(t('prl.ttl')) + '</label><input id="prl-title" value="' + esc(S.title) + '" placeholder="Price list" maxlength="80">' +
        '<div class="fg2"><div><label class="gt-lbl" for="prl-from">' + esc(t('prl.from')) + '</label><input id="prl-from" type="date" value="' + esc(S.from) + '"></div>' +
        '<div><label class="gt-lbl" for="prl-till">' + esc(t('prl.till')) + '</label><input id="prl-till" type="date" value="' + esc(S.till) + '"></div></div>' +
        '<div class="fg2"><div>' + sel('prl-design', 'design', [['table', 'prl.d.table'], ['cards', 'prl.d.cards']], 'prl.design') + '</div><div>' + sel('prl-paper', 'paper', [['a4', 'pp.a4'], ['a5', 'pp.a5'], ['letter', 'prl.pp.letter']], 'prl.paper') + '</div></div>' +
        '<p class="gt-lbl">' + esc(t('prl.cols')) + '</p><div class="prl-cols">' + COLS.map(ck).join('') + '</div>' +
        '<p class="note" data-prl-warn hidden>' + esc(t('prl.w.prate')) + '</p>' +
        sel('prl-gshow', 'gstShow', [['asis', 'prl.gs.asis'], ['ex', 'prl.gs.ex'], ['inc', 'prl.gs.inc'], ['both', 'prl.gs.both']], 'prl.gs') +
        (S.gstShow !== 'asis' ? '<label class="chk"><input type="checkbox" id="prl-srcinc"' + (S.srcInc ? ' checked' : '') + '> ' + esc(t('prl.gs.srcinc')) + '</label>' :
          sel('prl-gst', 'gstNote', [['incl', 'prl.g.incl'], ['plus', 'prl.g.plus'], ['none', 'prl.g.none']], 'prl.gst')) +
        '<div class="fg2"><div>' + sel('prl-sort', 'sort', [['name', 'prl.s.name'], ['code', 'prl.s.code'], ['rate', 'prl.s.rate']], 'prl.sort') + '</div><div>' + sel('prl-group', 'group', [['cat', 'prl.gr.cat'], ['kind', 'prl.group'], ['none', 'prl.gr.none']], 'prl.gr') + '</div></div>' +
        '<label class="chk"><input type="checkbox" id="prl-pics"' + (S.pics ? ' checked' : '') + '> ' + esc(t('prl.pic.on')) + '</label>' +
        '<label class="chk"><input type="checkbox" id="prl-cover"' + (S.cover ? ' checked' : '') + '> ' + esc(t('prl.cover')) + '</label>' +
        '<p class="soft" data-prl-pcount></p>' +
        '<div class="row gt-acts"><button type="button" class="btn primary" data-prl-pdf>' + esc(t('prl.pdf')) + '</button><button type="button" class="btn" data-prl-print>' + esc(t('prl.print')) + '</button><button type="button" class="btn" data-prl-wa>' + esc(t('prl.wa')) + '</button><button type="button" class="btn" data-prl-xl>' + esc(t('prl.xl')) + '</button></div>' +
      '</section>' +
      '<section class="gt-card prl-paper" aria-label="' + esc(t('prl.preview')) + '"><div data-prl-sheet></div></section>' +
      '</div>' +
      '<section class="gt-card gt-noprint" aria-labelledby="prl-h2"><h2 id="prl-h2">' + esc(t('prl.h.items')) + '</h2><p class="soft">' + esc(t(src === 'file' ? 'prl.f.itemshelp' : 'prl.help')) + '</p>' +
        '<label class="gt-lbl" for="prl-q">' + esc(t('prl.q')) + '</label><input id="prl-q" type="search">' +
        '<div data-prl-items><div class="shim" style="height:80px"></div></div></section>' +
      (src === 'saved' ? '<section class="gt-card gt-noprint" aria-labelledby="prl-h3"><h2 id="prl-h3">' + esc(t('prl.h.add')) + '</h2>' +
        '<div class="fg2"><div><label class="gt-lbl" for="prl-a-desc">' + esc(t('hs.i.name')) + '</label><input id="prl-a-desc" maxlength="120"></div><div><label class="gt-lbl" for="prl-a-unit">' + esc(t('prl.c.unit')) + '</label><input id="prl-a-unit" maxlength="12" placeholder="pcs"></div></div>' +
        '<div class="fg2">' + ['mrp', 'wrate', 'rate'].map(function (c) { return '<div><label class="gt-lbl" for="prl-a-' + c + '">' + esc(t('prl.c.' + c)) + '</label><input id="prl-a-' + c + '" inputmode="decimal"></div>'; }).join('') +
        '<div><label class="gt-lbl" for="prl-a-gst">' + esc(t('prl.c.gst')) + '</label><input id="prl-a-gst" inputmode="decimal"></div></div>' +
        '<div class="row"><button type="button" class="btn" data-prl-add>' + esc(t('prl.add')) + '</button></div></section>' : '');
    wire();
    drawSheet(true); drawItems();
  }

  function setPrice(id, f, v) {
    var it = items().filter(function (x) { return x.id === id; })[0]; if (!it) return;
    if (src === 'saved') { it[f] = v.trim(); dirty[id] = 1; var b = $('[data-prl-save]', root); if (b) b.disabled = false; }
    else { var n = P.money(v); it[f] = n === null ? '' : n; it.probs = (it.probs || []).filter(function (p) { return p.f !== f; }); saveFile(); }
    drawSheet();
  }

  var wired = false;
  function wire() {
    var on = function (sel, ev, fn) { var el = $(sel, root); if (el) el.addEventListener(ev, fn); };
    on('#prl-biz', 'change', function (e) { S.biz = e.target.value; save(); render(); });
    on('#prl-title', 'input', function (e) { S.title = e.target.value; save(); drawSheet(); });
    on('#prl-from', 'change', function (e) { S.from = e.target.value; save(); drawSheet(); });
    on('#prl-till', 'change', function (e) { S.till = e.target.value; save(); drawSheet(); });
    on('#prl-srcinc', 'change', function (e) { S.srcInc = e.target.checked; save(); drawSheet(); });
    on('#prl-pics', 'change', function (e) { S.pics = e.target.checked; save(); drawSheet(); });
    on('#prl-cover', 'change', function (e) { S.cover = e.target.checked; save(); drawSheet(); });
    on('#prl-q', 'input', function () { shown = 100; drawItems(); });
    on('#prl-filein', 'change', function (e) { chooseFiles(e.target.files); e.target.value = ''; });
    on('#prl-picin', 'change', function (e) { addPics([].slice.call(e.target.files || [])); e.target.value = ''; });
    on('#prl-sheet', 'change', function (e) { F.sheet = +e.target.value; F.layout = null; rereadSheet(); });
    var d = $('[data-prl-drop]', root);
    if (d) {
      ['dragenter', 'dragover'].forEach(function (ev) { d.addEventListener(ev, function (e) { e.preventDefault(); d.classList.add('on'); }); });
      ['dragleave', 'drop'].forEach(function (ev) { d.addEventListener(ev, function () { d.classList.remove('on'); }); });
      d.addEventListener('drop', function (e) { e.preventDefault(); chooseFiles(e.dataTransfer && e.dataTransfer.files); });
    }
    [].forEach.call(root.querySelectorAll('[data-me]'), function (el) { el.addEventListener('input', function () { S.me[el.getAttribute('data-me')] = el.value; save(); drawSheet(); }); });
    if (wired) return; wired = true;
    root.addEventListener('change', function (e) {
      var c = e.target.getAttribute('data-col'), p = e.target.getAttribute('data-pick'), st = e.target.getAttribute('data-set');
      if (c) { S.cols[c] = e.target.checked; save(); drawSheet(); }
      if (p) { var sk = skipOf(); if (e.target.checked) delete sk[p]; else sk[p] = 1; save(); drawSheet(); }
      if (st) { S[st] = e.target.value; save(); if (st === 'gstShow') render(); else drawSheet(); }
    });
    root.addEventListener('input', function (e) { if (e.target.classList.contains('prl-n')) setPrice(e.target.getAttribute('data-id'), e.target.getAttribute('data-f'), e.target.value); });
    root.addEventListener('focusout', function (e) { if (e.target.classList.contains('prl-n')) drawItemsKeepFocus(); });
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-prl-print')) printIt();
      else if (b.hasAttribute('data-prl-pdf')) pdf();
      else if (b.hasAttribute('data-prl-save')) saveAll();
      else if (b.hasAttribute('data-prl-cost')) fillCost();
      else if (b.hasAttribute('data-prl-xl')) excel();
      else if (b.hasAttribute('data-prl-wa')) wa();
      else if (b.hasAttribute('data-prl-add')) add();
      else if (b.hasAttribute('data-prl-sample')) sample();
      else if (b.hasAttribute('data-prl-blank')) blank();
      else if (b.hasAttribute('data-prl-tonsbiz')) toNsbiz();
      else if (b.hasAttribute('data-prl-more')) { shown += 200; drawItems(); }
      else if (b.hasAttribute('data-prl-src')) { src = b.getAttribute('data-prl-src'); if (src === 'file' && !F) src = 'saved'; shown = 100; render(); }
      else if (b.hasAttribute('data-prl-usemap')) { var m = {}; [].forEach.call(root.querySelectorAll('[data-map]'), function (s) { if (s.value !== '') m[s.getAttribute('data-map')] = +s.value; }); if (!('name' in m)) { NS.toast(t('prl.f.needname'), 'bad'); return; } rereadSheet(m); }
      else if (b.hasAttribute('data-prl-all')) { var all = b.getAttribute('data-prl-all') === '1', sk = {}; if (!all) items().forEach(function (it) { sk[it.id] = 1; }); if (src === 'file') S.fskip = sk; else S.skip = sk; save(); drawSheet(); drawItems(); }
    });
    window.addEventListener('resize', function () { clearTimeout(fit.t); fit.t = setTimeout(fit, 150); });
  }
  /* redraw issue and margin columns after a price is typed, without losing the field being typed in */
  function drawItemsKeepFocus() { setTimeout(function () { var a = document.activeElement, id = a && a.getAttribute && a.getAttribute('data-id'), f = a && a.getAttribute && a.getAttribute('data-f'); drawItems(); if (id) { var n = $('.prl-n[data-id="' + id + '"][data-f="' + f + '"]', root); if (n) n.focus(); } }, 0); }

  function saveAll() {
    var ids = Object.keys(dirty); if (!ids.length) return;
    Promise.all(ids.map(function (id) { return NSStore.put('item', saved.filter(function (x) { return x.id === id; })[0]); })).then(function () {
      dirty = {}; NS.toast(t('prl.saved', { n: ids.length })); drawItems();
    }, function (e) { NS.toast(t('nosave', { e: e.message }), 'bad'); });
  }
  /* the file's items into NSBiz (only when pressed): same name = its prices and details are updated, others are added */
  function toNsbiz() {
    if (!F || !window.NSStore) return;
    var list = F.items.filter(function (it) { return !S.fskip[it.id]; });
    if (!confirm(t('prl.f.saveq', { n: list.length }))) return;
    var byName = {}; saved.forEach(function (x) { byName[String(x.desc || '').trim().toLowerCase()] = x; });
    var na = 0, nu = 0;
    NS.eachSeq(list, function (it) {
      var k = String(it.desc).trim().toLowerCase(), x = byName[k], rec = x ? Object.assign({}, x) : { desc: it.desc, kind: it.kind || 'goods' };
      ['code', 'cat', 'unit', 'hsn', 'gst', 'mrp', 'rate', 'wrate', 'prate'].forEach(function (f) { if (it[f] !== '' && it[f] != null) rec[f] = typeof it[f] === 'number' ? String(it[f]) : it[f]; });
      if (it.img && /^https?:/i.test(it.img)) rec.img = it.img;
      if (x) nu++; else na++;
      return NSStore.put('item', rec).then(function (r) { if (!x) byName[k] = r && r.id ? r : rec; });
    }, { label: t('prl.f.saving') }).then(function () { NS.toast(t('prl.f.saved', { a: na, u: nu })); return NSStore.list('item'); })
      .then(function (r) { if (r) saved = r.filter(function (it) { return it.desc; }); render(); }, function (e) { NS.toast(t('nosave', { e: e && e.message }), 'bad'); });
  }

  function fillCost() {
    var n = 0;
    saved.forEach(function (it) { if (num(it.prate) != null) return; var c = lastCost(it); if (c) { it.prate = String(c.cost); dirty[it.id] = 1; n++; } });
    NS.toast(n ? t('prl.costed', { n: n }) : t('prl.nocost'));
    drawSheet(); drawItems();
  }

  function fileName(ext) { var b = biz(); return ((S.title || EN.title) + (b && b.name ? ' - ' + b.name : '') + ' ' + NS.today()).replace(/[\\\/:*?"<>|]+/g, '-') + '.' + ext; }
  function download(blob, name) { var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }
  /* Excel back out: the list as printed (chosen items, groups, prices after the GST choice) with every column */
  function excel() {
    var pc = priceCols(), head = ['Category', 'Item name', 'Item code', 'Unit', 'HSN or SAC', 'GST %'].concat(pc.map(function (c) { return c.h; }), ['Stock', 'Picture link', 'Details']);
    var v = function (x) { return x === '' || x == null || !isFinite(+x) ? (x == null ? '' : x) : +x; };
    var rows = [head].concat(chosen().map(function (it) {
      return [groupOf(it) || it.cat || '', it.desc, it.code || '', it.unit || '', it.hsn || '', v(it.gst)].concat(pc.map(function (c) { return v(c.v(it)); }), [v(it.stock), /^https?:/i.test(it.img || '') ? it.img : '', it.note || '']);
    }));
    download(NS.xlsx.write([['Price list', rows, [16, 34, 12, 8, 10, 7].concat(pc.map(function () { return 14; }), [8, 30, 24])]]), fileName('xlsx'));
  }
  function blank() { download(NS.xlsx.write([['Price list', P.blankRows()], ['Sample', P.sampleRows(), null, false]]), 'Price list - blank sheet.xlsx'); }
  function sample() {
    var rows = P.sampleRows(), R = P.fromRows(rows);
    F = { name: t('prl.f.samplename'), book: [{ name: 'Sample', rows: rows }], sheet: 0, items: R.items, skipped: R.skipped, rows: R.rows, layout: R.layout, heads: R.layout.heads, sample: 1 };
    S.fskip = {};
    if (!bizs.length && !S.me.name) S.me = { name: SAMPLEBIZ, addr: '12 Main Bazaar, Ludhiana 141001', phone: '98765 43210', gstin: '03AAACS1234B1ZA' };
    S.group = 'cat'; S.cols.wrate = true;
    save(); afterRead();
  }

  /* print and PDF wait for the newest drawing and fill every page first */
  function whenDrawn() { return (drawT ? drawSheet(true) : ready).then(function () { fillAll(); var pp = $('.prl-pages', root); if (pp) pp.style.zoom = ''; }); }
  function printIt() {
    var st = document.getElementById('prl-page-css');
    if (!st) { st = document.createElement('style'); st.id = 'prl-page-css'; document.head.appendChild(st); }
    st.textContent = '@media print{@page{' + NS.paperCss(S.paper) + '}}';
    whenDrawn().then(function () { setTimeout(function () { window.print(); fit(); }, 60); });
  }
  /* PDF: each page is drawn on its own inside a small hidden frame (html2canvas copies the whole document for every picture it takes, so
     drawing from this busy page took seconds a sheet), one page after another with a progress bar and Cancel; then shared (phone) or saved
     (computer, with the WhatsApp bar). Same libraries and versions as NS.makePdf in core.js. */
  var LIBS = [['https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H'],
    ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk']];
  var making = false;
  function pdfBlob(pages) {
    var g = PG[S.paper] || PG.a4, fr, d, pdf = null;
    return Promise.all(LIBS.map(function (l) { return NS.loadJs(l[0], l[1]); })).then(function () {
      fr = document.createElement('iframe'); fr.setAttribute('aria-hidden', 'true'); fr.tabIndex = -1;
      fr.style.cssText = 'position:fixed;left:-30000px;top:0;width:1000px;height:1400px;border:0';
      document.body.appendChild(fr);
      d = fr.contentDocument;
      var css = [].map.call(document.querySelectorAll('link[rel="stylesheet"],style'), function (x) { return x.outerHTML; }).join('');
      d.open(); d.write('<!doctype html><html lang="en"><head><meta charset="utf-8">' + css + '</head><body style="margin:0;background:#fff"><div class="prl-paper"></div></body></html>'); d.close();
      return new Promise(function (res) { var n = 0; (function w() { var ok = [].every.call(d.querySelectorAll('link[rel="stylesheet"]'), function (l) { return l.sheet; }); if (ok || n++ > 60) (d.fonts && d.fonts.ready ? d.fonts.ready : Promise.resolve()).then(res); else setTimeout(w, 50); })(); });
    }).then(function () {
      var box = d.body.firstChild;
      return NS.eachSeq(pages, function (html) {
        box.innerHTML = html;
        var pg = box.firstChild, imgs = [].slice.call(pg.querySelectorAll('img'));
        return Promise.all(imgs.map(function (im) { return im.complete ? 0 : new Promise(function (r) { im.onload = im.onerror = r; setTimeout(r, 4000); }); })).then(function () {
          return window.html2canvas(pg, { scale: 1.4, backgroundColor: '#ffffff', logging: false, useCORS: true, windowWidth: 1000 });
        }).then(function (cv) {
          var fmt = [g[0], g[1]];
          if (!pdf) pdf = new window.jspdf.jsPDF({ unit: 'mm', format: fmt, orientation: 'portrait', compress: true }); else pdf.addPage(fmt, 'portrait');
          pdf.addImage(cv.toDataURL('image/jpeg', 0.74), 'JPEG', 0, 0, g[0], g[1], undefined, 'FAST');
          /* the page's words as an invisible layer, so the PDF can be searched (item names, codes) */
          try { var tx = String(pg.innerText || '').replace(/₹/g, 'Rs ').replace(/[^\x20-\x7E\n]/g, ' ').replace(/[ \t]+/g, ' ').trim(); pdf.setFontSize(6); pdf.text(pdf.splitTextToSize(tx, g[0] - 10).slice(0, 300), 5, 5, { renderingMode: 'invisible' }); } catch (e) {}
          cv.width = cv.height = 0;
        });
      }, { label: t('pdf.making') });
    }).then(function (r) {
      if (fr) fr.remove();
      return r && r.cancelled ? null : pdf.output('blob');
    }, function (e) { if (fr) fr.remove(); throw e; });
  }
  function pdf() {
    if (making) return Promise.resolve();
    making = true; NS.toast(t('pdf.making'));
    return (drawT ? drawSheet(true) : ready).then(function () { return pdfBlob(pagesNow.slice()); }).then(function (blob) {
      making = false; if (!blob) return;
      var b = biz(), fname = fileName('pdf'), text = (S.title || EN.title) + (b && b.name ? ' - ' + b.name : '') + (valid() ? '\n' + valid() : '');
      var file = new File([blob], fname, { type: 'application/pdf' });
      var saveIt = function () { download(blob, fname); NS.toast(t('pdf.saved', { file: fname })); if (NS.waBar) NS.waBar(fname, text); };
      if (!(navigator.canShare && navigator.canShare({ files: [file] }))) { saveIt(); return; }
      var go = function () { return navigator.share({ files: [file], title: S.title || EN.title, text: text }); };
      return go().catch(function (e) {
        if (e && e.name === 'AbortError') return;
        /* making a long PDF outlasts the tap: one more tap shares it */
        var btn = NS.el('button', { type: 'button', 'class': 'btn primary pdf-again' }, esc(t('pdf.tap')));
        btn.addEventListener('click', function () { btn.remove(); go().catch(saveIt); });
        document.body.appendChild(btn); setTimeout(function () { btn.remove(); }, 30000);
      });
    }).catch(function (e) {
      making = false; try { console.warn('PDF could not be made', e); } catch (x) {}
      NS.toast(t('pdf.failp'), 'bad'); setTimeout(printIt, 400);
    });
  }
  window.addEventListener('beforeprint', function () { if (root) { fillAll(); var pp = $('.prl-pages', root); if (pp) pp.style.zoom = ''; } });
  window.addEventListener('afterprint', function () { if (root) fit(); });

  /* a short text list for WhatsApp: name, retail (or wholesale) price and MRP; never the purchase price. Long lists are cut (WhatsApp links
     carry a few thousand letters): the PDF button shares everything. */
  function wa() {
    var b = biz(), price = S.cols.rate ? 'rate' : S.cols.wrate ? 'wrate' : 'rate', last = null, lines = [], len = 0, cut = 0;
    chosen().forEach(function (it) {
      if (cut) { cut++; return; }
      var g = groupOf(it), p = money(it[price]), m = S.cols.mrp && num(it.mrp) != null && num(it.mrp) !== num(it[price]) ? ' (MRP ₹' + money(it.mrp) + ')' : '';
      var l = (g && g !== last ? '\n*' + g + '*\n' : '') + '• ' + it.desc + (p ? ': ₹' + p + (it.unit ? '/' + it.unit : '') : '') + m;
      if (len + l.length > 3200) { cut = 1; return; }
      last = g; lines.push(l); len += l.length + 1;
    });
    var gl = gstLine();
    var msg = (S.title || EN.title) + (b && b.name ? ' - ' + b.name : '') + (valid() ? '\n' + valid() : '') + '\n\n' + lines.join('\n') +
      (cut ? '\n\n…and ' + cut + ' more items. Ask us for the full price list (PDF).' : '') + (gl ? '\n\n' + gl : '');
    if (cut) NS.toast(t('prl.wa.cut', { n: cut }));
    window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  }

  function add() {
    var v = function (id) { return ($('#prl-a-' + id, root).value || '').trim(); };
    if (!v('desc')) { NS.toast(t('prl.e.name'), 'bad'); return; }
    var it = { desc: v('desc'), unit: v('unit'), mrp: v('mrp'), wrate: v('wrate'), rate: v('rate'), gst: v('gst'), kind: 'goods' };
    if (saved.some(function (x) { return String(x.desc).toLowerCase() === it.desc.toLowerCase(); })) { NS.toast(t('prl.e.dup'), 'bad'); return; }
    NSStore.put('item', it).then(function () { NS.toast(t('prl.added', { n: it.desc })); saved.push(it); render(); }, function (e) { NS.toast(t('nosave', { e: e.message }), 'bad'); });
  }

  function loadAll() {
    var hasFile = loadFile();
    var go = function () { src = hasFile && (!saved.length || (F && F.at && Date.now() - F.at < 864e5)) ? 'file' : (saved.length || !hasFile ? 'saved' : 'file'); load(); render(); loadLinkPics(); };
    if (!window.NSStore) { go(); return; }
    return NSStore.ready().then(function () { return Promise.all([NSStore.list('item'), NSStore.list('biz'), NSStore.list('doc')]); }).then(function (r) {
      saved = r[0].filter(function (it) { return it.desc; }); bizs = r[1]; docs = r[2]; dirty = {};
      go();
    }).catch(function () { saved = []; go(); });
  }

  function start() { root = $('#price-list-tool'); if (root) loadAll(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  document.addEventListener('ns-lang', function () { if (root && S) render(); });
  /* a file dropped anywhere on the page goes to the drop zone (the browser does not open it instead) */
  document.addEventListener('dragover', function (e) { if (root && e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) e.preventDefault(); });
  document.addEventListener('drop', function (e) { if (!root || !e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length || (e.target.closest && e.target.closest('[data-prl-drop]'))) return; e.preventDefault(); chooseFiles(e.dataTransfer.files); });
  NS.priceListSheet = function () { return paginate().then(function (o) { return o ? o.join('') : ''; }); };
})();
