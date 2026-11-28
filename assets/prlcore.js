/* NSPriceIn (byof-pricelist, 28 Nov 2026): an item list someone already keeps -> items for the price list maker. Pure, no screen; the
   price list page and Node tests use it.
   - Excel / CSV / Busy / Marg / Vyapar item exports: any sheet with a heading row, read with NSTpl's 'pricelist' field set (heading
     names and other words people use: "Sale Price", "Purch. Price", "M.R.P", "Stock Group", "HSN/SAC"...). fromRows(rows, opts).
   - Tally: Export > Masters (XML, UTF-16 or UTF-8) read by NSTallyIn; every STOCKITEM becomes an item with its stock group, HSN, GST rate,
     unit, MRP, standard selling price, price levels (a level named wholesale / dealer / distributor = the wholesale price) and stock.
   Out: { items: [{ id, desc, code, cat, unit, hsn, gst, mrp, rate, wrate, prate, stock, img, note, kind, _r }], skipped: [{ row, msg }],
          layout, rows (rows read), dup (names seen twice) }. Nothing is saved here.
   Designed & Developed by: Nivesh Sahayak (https://www.niveshsahayak.in/) */
(function (G) {
  'use strict';
  var TP = G.NSTpl || (typeof require !== 'undefined' ? require('./tplcore.js') : null);
  function t(s) { return String(s == null ? '' : s).trim(); }
  function key(s) { return t(s).toLowerCase().replace(/\s+/g, ' '); }
  function r2(n) { return Math.round((+n + Number.EPSILON) * 100) / 100; }
  /* an amount cell: "1,23,456.50", "Rs 95", "₹ 95/-", "95.00/Nos"; '' when empty or not a number */
  function money(s) {
    s = t(s); if (!s || /^[-–—]+$/.test(s)) return '';
    var m = s.replace(/,/g, '').replace(/\/-\s*$/, '').match(/-?\d+(\.\d+)?|-?\.\d+/);
    return m ? r2(parseFloat(m[0])) : null;   /* null = something typed that is not a number */
  }
  /* a key that matches a picture file to an item: "MS Pipe 1 inch" = "ms-pipe-1-inch.jpg" = "MSPipe1Inch.PNG" */
  function pkey(s) { return t(s).toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[^a-z0-9ऀ-෿]+/g, ''); }
  var RATES = (TP && TP.RATES) || [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28, 40];

  function fields() { return TP.EXTRA.filter(function (s) { return s.k === 'pricelist'; })[0].cols; }

  /* rows = [[cells]] of one sheet. opts: { saved: remembered layouts { sig: { kind, map } }, map: { field: column } chosen on the screen } */
  function fromRows(rows, opts) {
    opts = opts || {};
    var L = TP.layoutOf('pricelist', rows || [], opts.saved);
    if (opts.map && L) L = Object.assign({}, L, { map: opts.map, remembered: false, chosen: true });
    else if (opts.map) L = { kind: 'pricelist', row: opts.row || 0, map: opts.map, sig: TP.sig(rows[opts.row || 0] || []), heads: rows[opts.row || 0] || [], chosen: true };
    var out = { items: [], skipped: [], layout: L, rows: 0, dup: 0 };
    if (!L) { out.none = 1; return out; }
    if (!('name' in L.map)) { out.noName = 1; return out; }
    var objs = TP.objects(rows, L), seen = {};
    out.rows = objs.length;
    objs.forEach(function (o) {
      var name = t(o.name);
      if (!name) { if (Object.keys(o).some(function (k) { return k !== '_r' && o[k]; })) out.skipped.push({ row: o._r, msg: 'noname' }); return; }
      if (/^(total|grand total|sub ?total|closing balance)\b/i.test(name)) { out.skipped.push({ row: o._r, msg: 'total', v: name }); return; }
      var k = key(name) + '|' + key(o.code);
      if (seen[k]) { out.skipped.push({ row: o._r, msg: 'dup', v: name, first: seen[k] }); out.dup++; return; }
      seen[k] = o._r;
      var it = { id: 'f' + o._r, desc: name, code: t(o.code), cat: t(o.cat), unit: t(o.unit), hsn: t(o.hsn).replace(/\s+/g, ''), note: t(o.desc), img: t(o.img),
        kind: /serv/i.test(o.kind) || /^99/.test(t(o.hsn)) ? 'service' : 'goods', _r: o._r, probs: [] };
      ['mrp', 'rate', 'wrate', 'prate'].forEach(function (f) {
        var v = money(o[f]); if (v === null) { it.probs.push({ f: f, v: o[f] }); v = ''; }
        if (v !== '' && v < 0) { it.probs.push({ f: f, v: o[f] }); v = ''; }
        it[f] = v;
      });
      var st = money(o.stock); it.stock = st === null ? '' : st;
      if (t(o.gst)) {
        var g = TP.rate(o.gst);
        if (/exempt|nil/i.test(o.gst)) g = 0;
        if (RATES.indexOf(g) < 0) { it.probs.push({ f: 'gst', v: o.gst }); it.gst = ''; } else it.gst = g;
      } else it.gst = '';
      out.items.push(it);
    });
    return out;
  }

  /* Tally: texts / bytes of the export files, or a collected result (NSTallyIn.collect / collector().M) */
  function fromTally(M) {
    var TI = G.NSTallyIn || (typeof require !== 'undefined' ? require('./tallyin.js') : null);
    if (!M || !M._m) M = TI.collect(M);
    var out = { items: [], skipped: [], rows: 0, dup: 0, tally: 1, company: M.company || '' };
    Object.keys(M.items).sort().forEach(function (k, i) {
      var n = M.items[k]; out.rows++;
      var lv = n.levels || {}, w = '', r = n.sp || '';
      Object.keys(lv).forEach(function (l) {
        if (/whole|dealer|distrib|trade|bulk|b2b/i.test(l)) { if (!w) w = lv[l]; }
        else if (/retail|mrp|counter|customer/i.test(l)) { if (!r) r = lv[l]; }
      });
      var q = /^(-?[\d.,]+)/.exec(t(n.cb || n.ob)), stock = q ? Math.abs(parseFloat(q[1].replace(/,/g, ''))) : '';
      out.items.push({ id: 't' + i, desc: n.name, code: n.alias || '', cat: n.group && !/^primary$/i.test(n.group) ? n.group : (n.cat && !/not applicable/i.test(n.cat) ? n.cat : ''),
        unit: n.unit || '', hsn: n.hsn || '', gst: n.gst || n.gst === 0 ? n.gst : '', mrp: n.mrp || '', rate: r, wrate: w, prate: n.cost || '', stock: stock, img: '', note: '',
        kind: /^99/.test(n.hsn || '') ? 'service' : 'goods', _r: i + 1, probs: [], levels: Object.keys(lv) });
    });
    if (!out.items.length) out.none = 1;
    return out;
  }

  /* simple checks a price list should pass (the screen shows them in the "needs a look" column) */
  function issues(it) {
    var o = [], m = it.mrp === '' ? null : +it.mrp, r = it.rate === '' ? null : +it.rate, w = it.wrate === '' ? null : +it.wrate, p = it.prate === '' ? null : +it.prate;
    (it.probs || []).forEach(function (x) { o.push(x.f === 'gst' ? 'badgst' : 'badnum'); });
    if (r == null && w == null && m == null) o.push('noprice');
    if (m != null && r != null && r > m) o.push('overmrp');
    if (m != null && w != null && w > m) o.push('wovermrp');
    if (p != null && r != null && r < p) o.push('loss');
    return o;
  }

  /* a price with GST added or taken out (rounded to paise) */
  function withGst(v, g) { return v === '' || v == null ? '' : r2(+v * (1 + (+g || 0) / 100)); }
  function exGst(v, g) { return v === '' || v == null ? '' : r2(+v / (1 + (+g || 0) / 100)); }

  /* the sample shop (made up): 5 categories, every kind of column, a few rows with problems so the check step has something to show */
  var SAMPLE = [
    ['Pipes', 'MS Pipe 1 inch', 'MSP-1', 'Mtr', '7306', 18, 130, 115, 100, 88, 240],
    ['Pipes', 'MS Pipe 1.5 inch', 'MSP-15', 'Mtr', '7306', 18, 175, 160, 142, 125, 180],
    ['Pipes', 'GI Pipe 1 inch', 'GIP-1', 'Mtr', '7306', 18, 190, 172, 155, 138, 95],
    ['Pipes', 'PVC Pipe 4 inch (6 m)', 'PVC-4', 'Nos', '3917', 18, 980, 890, 820, 720, 60],
    ['Pipes', 'CPVC Pipe 0.5 inch (3 m)', 'CPV-05', 'Nos', '3917', 18, 260, 235, 210, 182, 120],
    ['Fittings', 'Elbow 1 inch', 'ELB-1', 'Nos', '7307', 18, 45, 38, 32, 26, 500],
    ['Fittings', 'Tee 1 inch', 'TEE-1', 'Nos', '7307', 18, 55, 48, 41, 34, 420],
    ['Fittings', 'Socket 1 inch', 'SOC-1', 'Nos', '7307', 18, 30, 26, 22, 18, 650],
    ['Fittings', 'Ball valve 1 inch', 'BV-1', 'Nos', '8481', 18, 420, 375, 330, 290, 75],
    ['Fittings', 'Gate valve 2 inch', 'GV-2', 'Nos', '8481', 18, 1450, 1320, 1180, 1040, 18],
    ['Paints', 'Enamel paint white 1 L', 'EP-W1', 'Ltr', '3208', 18, 420, 395, 360, 318, 48],
    ['Paints', 'Enamel paint black 1 L', 'EP-B1', 'Ltr', '3208', 18, 410, 385, 352, 310, 36],
    ['Paints', 'Red oxide primer 4 L', 'RO-4', 'Can', '3208', 18, 980, 920, 850, 760, 22],
    ['Paints', 'Wall putty 20 kg', 'WP-20', 'Bag', '3214', 18, 950, 880, 810, 720, 30],
    ['Paints', 'Paint brush 2 inch', 'PB-2', 'Nos', '9603', 18, 85, 70, 60, 48, 140],
    ['Hardware', 'Hex bolt M10 x 50', 'HB-1050', 'Pkt', '7318', 18, 260, 230, 205, 175, 85],
    ['Hardware', 'Wood screw 1 inch (100)', 'WS-1', 'Pkt', '7318', 18, 120, 105, 92, 78, 110],
    ['Hardware', 'Door hinge 4 inch', 'DH-4', 'Pair', '8302', 18, 180, 160, 140, 118, 64],
    ['Hardware', 'Padlock 50 mm', 'PL-50', 'Nos', '8301', 18, 450, 410, 365, 320, 40],
    ['Hardware', 'Measuring tape 5 m', 'MT-5', 'Nos', '9017', 18, 240, 260, 190, 165, 26],   /* retail above MRP: the check step shows it */
    ['Electricals', 'LED bulb 9 W', 'LB-9', 'Nos', '8539', 18, 120, 99, 82, 68, 300],
    ['Electricals', 'Copper wire 1.5 sq mm (90 m)', 'CW-15', 'Coil', '8544', 18, 1650, 1540, 1420, 1280, 25],
    ['Electricals', 'Switch 6 A', 'SW-6', 'Nos', '8536', 18, 45, 38, 33, 27, 400],
    ['Electricals', 'Extension board 4 way', 'EB-4', 'Nos', '8537', 18, 520, 465, 410, 355, 34],
    ['Electricals', 'Ceiling fan 1200 mm', 'CF-12', 'Nos', '8414', 18, 2890, 2650, 2420, 2180, 12],
    ['Services', 'Pipe cutting and threading', 'SRV-CUT', 'Job', '998729', 18, '', 50, 40, '', '']
  ];
  var HEAD = ['Category', 'Item name', 'Item code', 'Unit', 'HSN or SAC', 'GST %', 'MRP', 'Retail price', 'Wholesale price', 'Purchase price', 'Stock'];
  /* the sample as a sheet: an export with odd headings, Indian number style and two bad rows, the way real files come */
  function sampleRows() {
    var rows = [['Sample Hardware Store (sample data)'], ['Stock and price list as on 28-11-2026'], [], ['Stock Group', 'Particulars', 'Alias', 'UOM', 'HSN/SAC', 'GST Rate', 'M.R.P.', 'Sale Price', 'Dealer Price', 'Purch. Price', 'Closing Qty']];
    SAMPLE.forEach(function (r) { rows.push([r[0], r[1], r[2], r[3], r[4], r[5] + '%', fmt(r[6]), fmt(r[7]), fmt(r[8]), fmt(r[9]), r[10] === '' ? '' : String(r[10])]); });
    rows.push(['', 'Brass tap', 'BT-1', 'Nos', '8481', '18%', '650', 'six hundred', '', '', '15']);   /* a price that is not a number */
    rows.push(['', '', '', '', '', '', '', '', '', '', '']);
    rows.push(['', 'Total', '', '', '', '', '', '', '', '', '3,816']);
    return rows;
    function fmt(v) { if (v === '' || v == null) return ''; var s = String(v), x = s.length > 3 ? s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3) : s; return x; }
  }
  /* the blank sheet to fill: headings + 2 example rows */
  function blankRows() {
    var c = fields();
    return [c.map(function (x) { return x.h; }), c.map(function (x) { return x.ex; }), ['ISI elbow 1 inch', 'ELB-1', 'Fittings', 'Nos', '7307', '18', '45', '38', '32', '26', '500', '', '', 'Goods']];
  }

  var API = { fromRows: fromRows, fromTally: fromTally, issues: issues, withGst: withGst, exGst: exGst, pkey: pkey, money: money, sampleRows: sampleRows, blankRows: blankRows, fields: fields, HEAD: HEAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else G.NSPriceIn = API;
})(typeof window !== 'undefined' ? window : this);
