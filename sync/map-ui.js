/* Shared map UI: category checkboxes, reviewed vs not reviewed styling, Layers & Filters panel layout.
   Loaded after pmain, review_map and portal-sync. Reads grades from window.ReviewStore (shared with the portal). */
(function () {
  'use strict';
  var snapId = 0, SHOW = 'all', ready = false, idxBuilt = false, forceShow = false, removedByShow = false;
  var byKey = {}, siteByKey = {}, snapL = [], snapSites = [], revSet = {}, badgeLayer = null, badgeSig = '';
  var NAMES = ['Eligible (clean)', 'Eligible w/ flags', 'Likely ineligible', 'Eligible except possible-remnant/ROW flag'];
  var SHORT = ['Eligible', 'Eligible w/ flags', 'Likely ineligible', 'Eligible, ROW flag'];
  var DEFS = [
    'No issues found on any criterion.',
    'Passes, but has flagged issues. Check the issues listed in the popup before pursuing.',
    'Fails at least one criterion. These parcels are left off this map.',
    'No statutory fails, but it may be a leftover sliver, right-of-way or unbuildable strip.'
  ];
  var FILL = ['#1a9641', '#fdae61', '#d7191c', '#7b3294'];
  var DARK = ['#0b5a24', '#b45f06', '#555555', '#4b2063'];
  var REV_STYLE = { color: '#000000', weight: 3.5, opacity: 1, dashArray: null, fillOpacity: 0.45 };
  var OVX = {
    'CAL FIRE SRA High/Very High': 'State fire hazard zones (High and Very High) on state-responsibility land, mostly unincorporated.',
    'CAL FIRE LRA Very High (2025)': "Cal Fire's 2025 Very High fire hazard zones inside cities and other local areas.",
    'City of SD city VHFHSZ layer': "City of San Diego's own Very High Fire Hazard Severity Zones.",
    'Encinitas city VHFHSZ layer': "Encinitas's own Very High Fire Hazard Severity Zones.",
    'Escondido city VHFHSZ layer': "Escondido's own Very High Fire Hazard Severity Zones.",
    'Poway city VHFHSZ layer': "Poway's own Very High Fire Hazard Severity Zones.",
    'San Marcos city VHFHSZ layer': "San Marcos's own Very High Fire Hazard Severity Zones.",
    'FEMA 100-yr SFHA': 'FEMA flood zone with a 1% yearly chance of flooding (100-year flood).',
    'FEMA regulatory floodway': 'The channel that must stay clear to carry a 100-year flood. Building is tightly restricted.',
    'NWI wetlands': 'Mapped wetlands (National Wetlands Inventory) near parcels. Display only; the screen used the full layer.',
    'Alquist-Priolo fault zones': 'State earthquake fault zones. Special geologic study needed before building.',
    'FMMP prime/statewide farmland': 'Prime or statewide-importance farmland mapped by the state.',
    'City MHPA (MSCP preserve)': "City of San Diego's habitat preserve (Multi-Habitat Planning Area). Development is very limited.",
    'County MSCP hardline/conserved': 'County habitat preserve land set aside or already conserved.',
    'SANDAG conserved lands': 'Land already conserved or protected, per SANDAG.',
    'CCED conservation easements': 'Land under a recorded conservation easement.',
    'Coastal Zone': 'California Coastal Zone. A coastal development permit usually applies.',
    'SB 79 TOD 1/2-mile (SANDAG DRAFT)': 'Draft half-mile zones around major transit stops where SB 79 transit rules may apply.',
    'SB 79 Eligible Sites 2026 (City of San Diego, official)': "City of San Diego's official list of SB 79 transit-oriented sites.",
    'SB 79 adopted zones (San Marcos Ord. 2026-1581, digitized)': "San Marcos's adopted SB 79 zones.",
    'HCD sites inventory - lower-income sites': "Sites in each city's state-approved housing plan for lower-income housing.",
    '2020 Census urban area': 'Census-defined urban area, used for the urban-area test.',
    'Combined sites': 'Parcels grouped into one combined site (same deed, or a small multi-owner group). Gray dotted line.',
    'Sub-sites': 'Smaller pieces inside a site: same-owner holdings (blue dashed) and vacant cores (green dashed).'
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function $(id) { return document.getElementById(id); }

  /* ---------- styles ---------- */
  function css() {
    var s = document.createElement('style'); s.id = 'map-ui-css';
    s.textContent = [
      '#panel{max-height:calc(100vh - 70px);overflow-y:auto;-webkit-overflow-scrolling:touch}',
      '#filters-toggle{white-space:nowrap;min-width:0;padding:0 14px}',
      '#layersbox{display:block !important;margin:4px 0 6px}',
      '#layersbox .layers-lbl{display:none}',
      '#layersbox label{min-height:30px !important;font-size:13px !important;align-items:flex-start !important}',
      '.mu-sec{margin:8px 0;padding:6px 8px;border:1px solid #d6d6d6;border-radius:6px;background:#fafafa}',
      '.mu-sec>summary{cursor:pointer;font-weight:700;font-size:13px;min-height:28px;display:flex;align-items:center}',
      '.mu-sec .mu-h{font-weight:700;font-size:13px;margin:0 0 4px}',
      '.mu-hint{color:#555;font-size:12px;margin:0 0 4px}',
      '.mu-cat{display:flex;align-items:center;gap:8px;min-height:36px;font-size:13px;margin:0}',
      '#panel .mu-cat input{width:20px;height:20px;min-width:20px;margin:0}',
      '.mu-cat .mu-sw{display:inline-block;width:16px;height:16px;border:1px solid #333;flex:0 0 auto}',
      '.mu-cat .mu-nm{flex:1;line-height:1.25}',
      '.mu-cat .mu-n{color:#444;white-space:nowrap}',
      '.mu-cat.off{opacity:.55}',
      '.mu-i{flex:0 0 auto;width:28px;height:28px;min-height:28px !important;border-radius:14px;border:1px solid #888;background:#fff;color:#1d4ed8;font:700 14px/1 Georgia,serif;cursor:pointer;padding:0}',
      '.mu-def{display:none;margin:0 0 4px 44px;padding:4px 6px;background:#fff;border-left:3px solid #bbb;color:#333;font-size:12px;line-height:1.35}',
      '.mu-def.on{display:block}',
      '.mu-lg{display:flex;align-items:center;gap:8px;margin:4px 0;font-size:12px;line-height:1.3}',
      '.mu-lg .ex{flex:0 0 auto;width:34px;height:20px;background:#fdae61;box-sizing:border-box;position:relative}',
      '.mu-lg .ex.nr{border:1.5px dashed #b45f06}',
      '.mu-lg .ex.rv{border:3.5px solid #000}',
      '.mu-lg .ex.rv i{position:absolute;right:-9px;top:-9px;width:18px;height:18px;border-radius:9px;background:#000;color:#fff;font:700 11px/18px system-ui,sans-serif;text-align:center;border:1.5px solid #fff;box-sizing:border-box;line-height:15px}',
      '.mu-seg{display:flex;gap:0;margin:6px 0}',
      '.mu-seg button{flex:1;min-height:38px;border:1px solid #666;background:#fff;color:#111;font:600 13px system-ui,sans-serif;cursor:pointer;padding:4px 6px}',
      '#panel .mu-seg button{font-size:12.5px;padding:2px 2px;min-height:40px;line-height:1.15}',
      '.mu-seg button:first-child{border-radius:6px 0 0 6px}.mu-seg button:last-child{border-radius:0 6px 6px 0}.mu-seg button+button{border-left:0}',
      '.mu-seg button.on{background:#111;color:#fff}',
      '.mu-cl{font-size:12px;line-height:1.5;color:#222}',
      '.mu-cl b{font-weight:700}',
      '.mu-ovx{display:block;margin:0 0 0 0;color:#555;font-size:11px;line-height:1.3;font-weight:400}',
      '.mu-note{margin-top:6px;color:#444;font-size:12px;line-height:1.4}',
      '.mu-badge{min-width:26px;height:26px;padding:0 5px;box-sizing:border-box;border-radius:13px;background:#000;color:#fff;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.6);font:700 14px/22px system-ui,sans-serif;text-align:center;white-space:nowrap}',
      '.mu-badge.pass{font-size:11px;padding:0 6px}',
      '#panel #counts{margin:4px 0;font-size:12px}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------- index of layers by review key ---------- */
  function buildIdx() {
    if (idxBuilt) return;
    _allL.forEach(function (l) {
      var p = l.feature.properties, ks = [];
      [p.cs, p.os, p.vs].forEach(function (i) { if (i != null && i >= 0 && SITES[i]) ks.push(String(SITES[i][0])); });
      var a = p.a; if (a && String(a) !== 'null' && String(a).indexOf('PID') !== 0) ks.push('APN:' + a);
      l._pk = window.__rev.keyFromParcel(p);
      if (ks.indexOf(l._pk) < 0) ks.push(l._pk);
      l._rks = ks;
      ks.forEach(function (k) { (byKey[k] = byKey[k] || []).push(l); });
    });
    siteL.forEach(function (l) { siteByKey[String(SITES[l._si][0])] = l; });
    idxBuilt = true;
  }
  function reviewSet() {
    var all = {}; try { all = window.ReviewStore.loadAll() || {}; } catch (e) { }
    var s = {};
    Object.getOwnPropertyNames(all).forEach(function (k) { var r = all[k]; if (r && r.grade) s[k] = r.grade; });
    return s;
  }
  function gradeOf(l) {
    for (var i = 0; i < l._rks.length; i++) { var g = revSet[l._rks[i]]; if (g) return g; }
    return '';
  }
  function restyle(l) {
    var rv = !!gradeOf(l);
    if (!!l._mu === rv) return;
    l._mu = rv;
    var s = l.feature.properties.s;
    if (rv) { l.setStyle(REV_STYLE); try { if (l._map) l.bringToFront(); } catch (e) { } }
    else l.setStyle({ color: DARK[s], weight: 1.2, opacity: 0.9, dashArray: '3,3', fillOpacity: 0.45 });
  }

  /* ---------- show filter, counts, badges ---------- */
  function applyShow() {
    if (SHOW === 'all' && !removedByShow) return;
    snapL.forEach(function (l) {
      var g = groups[l.feature.properties.s];
      var want = SHOW === 'all' || (!!l._mu) === (SHOW === 'rev');
      var has = g.hasLayer(l);
      if (want && !has) g.addLayer(l); else if (!want && has) g.removeLayer(l);
    });
    snapSites.forEach(function (l) {
      var k = String(SITES[l._si][0]);
      var g = SITES[l._si][1] === 'C' ? siteLayers.C : siteLayers.S;
      var want = SHOW === 'all' || (!!revSet[k]) === (SHOW === 'rev');
      var has = g.hasLayer(l);
      if (want && !has) g.addLayer(l); else if (!want && has) g.removeLayer(l);
    });
    removedByShow = SHOW !== 'all';
  }
  function counts() {
    var seen = [{}, {}, {}, {}], tot = [0, 0, 0, 0], rv = [0, 0, 0, 0];
    snapL.forEach(function (l) {
      var s = l.feature.properties.s, k = l._pk;
      if (seen[s][k]) return; seen[s][k] = 1; tot[s]++;
    });
    /* reviewed = graded sites (one per grade record) that have a parcel in the current view */
    var all = {}; try { all = window.ReviewStore.loadAll() || {}; } catch (e) { }
    Object.keys(all).forEach(function (k) {
      var r = all[k]; if (!r || !r.grade) return;
      var l = (byKey[k] || []).find(function (x) { return x._snap === snapId; });
      if (l) rv[l.feature.properties.s]++;
    });
    var T = 0, R = 0, lines = [];
    [0, 1, 3].forEach(function (i) {
      T += tot[i]; R += rv[i];
      if (tot[i]) lines.push('<b>' + esc(SHORT[i]) + '</b> ' + fmt(tot[i]) + ' &middot; ' + fmt(rv[i]) + ' reviewed &middot; ' + fmt(tot[i] - rv[i]) + ' to go');
      var n = $('mu-n' + i); if (n) n.textContent = fmt(tot[i]);
    });
    var n2 = $('mu-n2'); if (n2) n2.textContent = '0';
    var cl = $('mu-cl');
    if (cl) cl.innerHTML = (lines.length ? lines.join('<br>') + '<br><b>All shown</b> ' + fmt(T) + ' &middot; ' + fmt(R) + ' reviewed &middot; ' + fmt(T - R) + ' to go' : 'Nothing shown with the current filters.') +
      '<div class="mu-hint" style="margin-top:2px">Counts are sites (a combined site or a single parcel), after the filters below.</div>';
  }
  function badges() {
    if (!badgeLayer) { badgeLayer = L.layerGroup().addTo(map); }
    var all = {}; try { all = window.ReviewStore.loadAll() || {}; } catch (e) { }
    var out = [], sig = [];
    Object.keys(all).forEach(function (k) {
      var r = all[k]; if (!r || !r.grade) return;
      var ls = byKey[k] || [];
      var vis = ls.some(function (l) { var g = groups[l.feature.properties.s]; return map.hasLayer(g) && g.hasLayer(l); });
      if (!vis) return;
      var src = siteByKey[k] || ls[0];
      if (!src || !src.getBounds) return;
      var c = src.getBounds().getCenter();
      out.push({ k: k, g: r.grade, c: c }); sig.push(k + ':' + r.grade + ':' + c.lat.toFixed(5));
    });
    var sg = sig.sort().join('|'); if (sg === badgeSig) return; badgeSig = sg;
    badgeLayer.clearLayers();
    out.forEach(function (b) {
      var cls = 'mu-badge' + (b.g === 'Pass' ? ' pass' : '');
      var ic = L.divIcon({ className: '', html: '<div class="' + cls + '">' + esc(b.g) + '</div>', iconSize: b.g === 'Pass' ? [44, 26] : [26, 26], iconAnchor: b.g === 'Pass' ? [22, 13] : [13, 13] });
      var mk = L.marker(b.c, { icon: ic, zIndexOffset: 700, keyboard: false, title: 'Grade ' + b.g });
      mk.on('click', function () { window.__rev.zoomToKey(b.k, true); });
      badgeLayer.addLayer(mk);
    });
  }
  function refresh() {
    if (!ready) return;
    var ns = reviewSet(), ch = {};
    Object.keys(ns).forEach(function (k) { if (revSet[k] !== ns[k]) ch[k] = 1; });
    Object.keys(revSet).forEach(function (k) { if (!(k in ns)) ch[k] = 1; });
    revSet = ns;
    Object.keys(ch).forEach(function (k) { (byKey[k] || []).forEach(restyle); });
    applyShow(); forceShow = false;
    counts(); badges();
  }
  function snapshot() {
    if (!ready) return;
    snapId++; snapL = []; groups.forEach(function (g) { g.eachLayer(function (l) { l._snap = snapId; snapL.push(l); }); });
    snapSites = []; ['C', 'S'].forEach(function (k) { siteLayers[k].eachLayer(function (l) { snapSites.push(l); }); });
    removedByShow = false;
    var c = $('counts');
    if (c) c.innerHTML = c.innerHTML.split('<br>').filter(function (x) { return x.indexOf('class="sw"') < 0; }).join('<br>');
  }

  /* ---------- panel layout ---------- */
  function wrap(title, open, nodes, id) {
    var d = document.createElement('details'); d.className = 'mu-sec'; if (id) d.id = id; if (open) d.open = true;
    var s = document.createElement('summary'); s.textContent = title; d.appendChild(s);
    nodes.forEach(function (n) { if (n) d.appendChild(n); });
    return d;
  }
  function build() {
    var panel = $('panel'); if (!panel || $('mu-cats')) return;
    css();
    var h3 = document.querySelector('#panel-head h3'); if (h3) h3.textContent = 'AB 1751 screening map';
    var btn = $('filters-toggle'); if (btn) { btn.title = 'Open or close the Layers & Filters panel'; if (!/Layers/.test(btn.textContent)) btn.innerHTML = 'Layers &amp; Filters'; }

    /* categories */
    var cats = document.createElement('div'); cats.id = 'mu-cats'; cats.className = 'mu-sec';
    var ch = '<div class="mu-h">Parcel categories</div><div class="mu-hint">Tick a box to show or hide that color. Tap (i) for the definition.</div>';
    [0, 1, 2, 3].forEach(function (i) {
      var none = i === 2;
      ch += '<div class="mu-cat' + (none ? ' off' : '') + '"><input type="checkbox" id="mu-c' + i + '" data-cat="' + i + '"' + (none ? ' disabled' : ' checked') + ' aria-label="' + esc(NAMES[i]) + '">' +
        '<label for="mu-c' + i + '" class="mu-nm" style="min-height:0;display:block"><span class="mu-sw" style="background:' + FILL[i] + '"></span> ' + esc(NAMES[i]) + ' <span class="mu-n" id="mu-n' + i + '"></span></label>' +
        '<button type="button" class="mu-i" data-def="' + i + '" aria-label="What does ' + esc(NAMES[i]) + ' mean?" title="' + esc(DEFS[i]) + '">i</button></div>' +
        '<div class="mu-def" id="mu-def' + i + '">' + esc(DEFS[i]) + '</div>';
    });
    cats.innerHTML = ch;

    /* reviewed vs not */
    var rv = document.createElement('div'); rv.id = 'mu-review'; rv.className = 'mu-sec';
    rv.innerHTML = '<div class="mu-h">Reviewed or not</div>' +
      '<div class="mu-lg"><span class="ex nr"></span><span><b>Not reviewed:</b> color fill with a thin dashed outline.</span></div>' +
      '<div class="mu-lg"><span class="ex rv"><i>A</i></span><span><b>Reviewed (graded):</b> same color fill with a thick black outline and a black badge showing the grade (A, B, C, D or Pass).</span></div>' +
      '<div class="mu-h" style="margin-top:6px">Show</div>' +
      '<div class="mu-seg" role="group" aria-label="Show"><button type="button" data-show="all" class="on">All</button><button type="button" data-show="new">Not reviewed</button><button type="button" data-show="rev">Reviewed</button></div>' +
      '<div class="mu-cl" id="mu-cl"></div>';

    var cntEl = $('counts');
    panel.insertBefore(cats, cntEl.nextSibling);
    panel.insertBefore(rv, cats.nextSibling);

    /* overlays */
    var lb = $('layersbox');
    var od = wrap('Map overlays (hazard, flood, habitat and more)', true, [lb], 'mu-overlays');
    panel.insertBefore(od, rv.nextSibling);

    /* filters group: jurisdiction .. APN search */
    var jsel = $('jsel'), jrow = jsel && jsel.parentNode;
    var filterNodes = [jrow, $('potbox')];
    var ab = $('acbasis'); if (ab) filterNodes.push(ab.parentNode);
    var am = $('acmin'); if (am) filterNodes.push(am.parentNode);
    var zs = $('zsel'); if (zs) filterNodes.push(zs.parentNode);
    var ap = $('apn'); if (ap) filterNodes.push(ap.parentNode);
    var fd = wrap('Filters (area, size, zoning, APN)', true, filterNodes, 'mu-filters');
    panel.insertBefore(fd, od.nextSibling);

    /* review tools collapsed */
    var rt = $('revtools');
    if (rt) { var rh = rt.querySelector('h4'); if (rh) rh.remove(); var rd = wrap('Review tools (sign out, grade filters, export)', false, [rt], 'mu-revtools'); panel.appendChild(rd); }

    /* remove old legend + long notes, add short note */
    var lg = $('legendbox'); if (lg) lg.remove();
    Array.prototype.slice.call(panel.children).forEach(function (n) {
      var t = n.textContent || '';
      if (/^Assemblages \(2026-11-15\)/.test(t) || /^Showing Eligible and Eligible-with-flags/.test(t)) n.remove();
    });
    var note = document.createElement('div'); note.className = 'mu-note';
    note.innerHTML = 'Gray dotted line = combined site. Blue dashed = same-owner holding.<br>Shows eligible, eligible-with-flags and ROW-flag sites. Data as of Nov 30, 2026.<br>Screening only, not a legal determination. Use Layers &amp; Filters (top right) to toggle.';
    panel.appendChild(note);

    /* events */
    cats.addEventListener('change', function (ev) {
      var i = ev.target.getAttribute && ev.target.getAttribute('data-cat'); if (i == null) return;
      var g = groups[+i]; if (ev.target.checked) map.addLayer(g); else map.removeLayer(g);
      badgeSig = ''; badges();
    });
    cats.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-def]'); if (!b) return;
      $('mu-def' + b.getAttribute('data-def')).classList.toggle('on');
    });
    rv.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-show]'); if (!b) return;
      SHOW = b.getAttribute('data-show');
      rv.querySelectorAll('[data-show]').forEach(function (x) { x.classList.toggle('on', x === b); });
      forceShow = true; applyShow(); counts(); badgeSig = ''; badges();
    });
  }
  function overlays() {
    /* take the four status layers out of the layer control (the category boxes replace them) */
    try { [0, 1, 2, 3].forEach(function (i) { ctl.removeLayer(groups[i]); }); } catch (e) { }
    var box = $('layersbox'); if (!box) return;
    box.querySelectorAll('.leaflet-control-layers-overlays label').forEach(function (lab) {
      if (lab.querySelector('.mu-ovx')) return;
      var outer = lab.firstElementChild || lab, nm = outer.lastElementChild || outer;
      var txt = (lab.textContent || '').trim(), key = null;
      if (/^NWI wetlands/.test(txt)) { key = 'NWI wetlands'; nm.innerHTML = nm.innerHTML.replace(/NWI wetlands \([^)]*\)/, 'NWI wetlands'); }
      else Object.keys(OVX).forEach(function (k) { if (txt.indexOf(k) === 0) key = k; });
      if (!key || !OVX[key]) return;
      var d = document.createElement('small'); d.className = 'mu-ovx'; d.textContent = OVX[key];
      outer.appendChild(d);
    });
  }

  function init() {
    if (ready) return;
    if (typeof L === 'undefined' || typeof groups === 'undefined' || typeof ctl === 'undefined' || typeof _allL === 'undefined' || typeof siteL === 'undefined' || !window.__rev || !window.ReviewStore || !$('revtools')) { setTimeout(init, 300); return; }
    try {
      build();
      if (typeof _placeMapLayers === 'function') _placeMapLayers();
      buildIdx(); ready = true;
      overlays(); setTimeout(overlays, 1200);
      snapshot(); refresh();
    } catch (e) { console.warn('map-ui init', e); ready = false; setTimeout(init, 600); }
  }
  window.__mapUI = { refresh: refresh, snapshot: snapshot, init: init, state: function () { return { show: SHOW, rev: revSet }; } };
  init();
})();
