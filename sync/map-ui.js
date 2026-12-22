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
      '#panel #counts{margin:4px 0;font-size:12px}',
      '#mu-zchip{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:1100;background:rgba(17,24,39,.88);color:#fff;font:600 13px/1.3 system-ui,sans-serif;padding:7px 12px;border-radius:16px;max-width:92vw;text-align:center;pointer-events:none;display:none}',
      '.mu-cat .mu-sw.free{background:#fff;border:2px solid #6b7280}'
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
    if (l._free) { restyleFree(l); return; }
    var rv = !!gradeOf(l);
    if (!!l._mu === rv) return;
    l._mu = rv;
    var s = l.feature.properties.s;
    if (rv) { l.setStyle(REV_STYLE); try { if (l._map) l.bringToFront(); } catch (e) { } }
    else l.setStyle({ color: DARK[s], weight: 1.2, opacity: 0.9, dashArray: '3,3', fillOpacity: 0.45 });
  }

  /* ---------- show filter, counts, badges ---------- */
  function applyShow() {
    syncFree();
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
      var vis = ls.some(function (l) { if (l._free) return freeOn() && freeGroup.hasLayer(l); var g = groups[l.feature.properties.s]; return map.hasLayer(g) && g.hasLayer(l); });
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
    var ch = '<div class="mu-h">Parcel categories</div><div class="mu-hint">Tick a box to show or hide it. Tap (i) for the definition.</div>';
    [0, 1, 2, 3].forEach(function (i) {
      var none = i === 2;
      ch += '<div class="mu-cat' + (none ? ' off' : '') + '"><input type="checkbox" id="mu-c' + i + '" data-cat="' + i + '"' + (none ? ' disabled' : ' checked') + ' aria-label="' + esc(NAMES[i]) + '">' +
        '<label for="mu-c' + i + '" class="mu-nm" style="min-height:0;display:block"><span class="mu-sw" style="background:' + FILL[i] + '"></span> ' + esc(NAMES[i]) + ' <span class="mu-n" id="mu-n' + i + '"></span></label>' +
        '<button type="button" class="mu-i" data-def="' + i + '" aria-label="What does ' + esc(NAMES[i]) + ' mean?" title="' + esc(DEFS[i]) + '">i</button></div>' +
        '<div class="mu-def" id="mu-def' + i + '">' + esc(DEFS[i]) + '</div>';
    });
    ch += '<div class="mu-cat"><input type="checkbox" id="mu-free" checked aria-label="Other parcels (not screened in)">' +
      '<label for="mu-free" class="mu-nm" style="min-height:0;display:block"><span class="mu-sw free"></span> Other parcels (not screened in)</label>' +
      '<button type="button" class="mu-i" data-def="free" aria-label="What are other parcels?" title="Every other parcel in the county. Zoom in to level 16 or closer to click one.">i</button></div>' +
      '<div class="mu-def" id="mu-deffree">Every other parcel in the county, drawn as a thin gray outline. Zoom in to level 16 or closer, then tap any parcel for basic facts and why it was not screened in.</div>';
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
    note.innerHTML = 'Gray dotted line = combined site. Blue dashed = same-owner holding.<br>Shows eligible, eligible-with-flags and ROW-flag sites. Data as of Nov 30, 2026.<br>Screening only, not a legal determination. Zoom in to click any parcel; use Layers &amp; Filters (top right) to toggle.';
    panel.appendChild(note);

    /* events */
    cats.addEventListener('change', function (ev) {
      if (ev.target.id === 'mu-free') { if (ev.target.checked) { map.addLayer(freeGroup); ensureParcels(); syncFree(); } else map.removeLayer(freeGroup); badgeSig = ''; badges(); updateChip(); return; }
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

  /* ---------- every other parcel: clickable outlines from the public SanGIS parcel service (zoom 16+) ---------- */
  var PSVC = 'https://geo.sandag.org/server/rest/services/Hosted/Parcels/FeatureServer/0/query';
  var PFIELDS = 'apn,parcelid,situs_juris,situs_address,situs_fraction,situs_pre_dir,situs_street,situs_suffix,situs_post_dir,situs_suite,situs_community,situs_zip,acreage,SHAPE__Area,usable_sq_feet,taxstat,ownerocc,nucleus_use_cd,unitqty,asr_land,asr_impr';
  var HOST = 'https://geo.sandag.org/server/rest/services/Hosted/';
  var ZSVC = {
    SD: [HOST + 'Zoning_Base_SD/FeatureServer/0', 'ZONE_NAME'], CN: [HOST + 'Zoning_Unincorporated/FeatureServer/0', 'USEREG'],
    CB: ['https://utility.arcgis.com/usrsvcs/servers/7e4b62e84f5840b396a915f9b3af2ef1/rest/services/OpenData/ZoningDistrict/FeatureServer/0', 'ZONECLASS'],
    CV: ['https://services2.arcgis.com/2nV1ORz8qFa0iiF2/arcgis/rest/services/Chula_Vista_Zoning_District_Boundary_Data/FeatureServer/10', 'ZONE'],
    CO: ['https://services9.arcgis.com/1SAyrvXTnvKfdFdr/arcgis/rest/services/Zoning_-_Public_View/FeatureServer/105', 'ZONINGNAME'],
    EC: ['https://services2.arcgis.com/sNwJsChyrhgtFVFc/arcgis/rest/services/EnerGov/FeatureServer/4', 'ZONE'],
    EN: ['https://coemapservices.encinitasca.gov/hypegis/rest/services/PublicServices/Encinitas_Base_Zoning/FeatureServer/0', 'ZONEDESIGNATION'],
    ES: ['https://services2.arcgis.com/eJcVbjTyyZIzZ5Ye/arcgis/rest/services/Zoning/FeatureServer/0', 'ZONING'],
    LM: ['https://services3.arcgis.com/iYP51zxNr6TITn6r/arcgis/rest/services/ZoningOverlay/FeatureServer/88', 'ZONE_LABEL'],
    LG: ['https://services7.arcgis.com/D1qgPMtsRENpZIBr/arcgis/rest/services/Zoning___STA_Overlay/FeatureServer/51', 'CODE'],
    OC: ['https://gis.oceansideca.org/gis/rest/services/WebService/Planning_Hub/FeatureServer/11', 'ZONE_CODE'],
    PW: ['https://powaygis.poway.org/powaygis/rest/services/Public/PowHUB_Planning_Survey_Street_Transportation_Layers/MapServer/4', 'ZONINGCODE'],
    SM: ['https://services1.arcgis.com/e7Mp0AHrN8K5Kx6X/arcgis/rest/services/Zoning/FeatureServer/16', 'SPADISTRICTCODE'],
    ST: ['https://services8.arcgis.com/J9lw6cHYdxcsRYgI/arcgis/rest/services/Zoning/FeatureServer/4', 'TXTVALUE'],
    VS: ['https://gis.vista.gov/arcgis/rest/services/PortalView/Zoning/FeatureServer/0', 'DetailCode']
  };
  ['DM', 'IB', 'NC', 'SO'].forEach(function (c) { ZSVC[c] = ['https://services8.arcgis.com/Xr1lDrwMv89PhjD9/arcgis/rest/services/California_Statewide_Zoning_South/FeatureServer/0', 'CODE']; });
  var GSVC = { SD: [HOST + 'General_Plan_Land_Use_SD/FeatureServer/0', 'GP_LU_DESC'], CN: [HOST + 'General_Plan_Existing_CN/FeatureServer/0', 'DESCRIPTION'] };
  var ZFALL = ['https://services8.arcgis.com/Xr1lDrwMv89PhjD9/arcgis/rest/services/California_Statewide_Zoning_South/FeatureServer/0', 'Code'];
  var USECODES = {"000":"UNKNOWN","790":"MISC INST","096":"MH ON INDIAN RESERVATION","211":"1 - 3 STORY OFFICE ONLY","330":"THEATER-GENERIC","450":"NATURAL RESOURCES-MINIG, EXTRACTIVE, PROCESS","067":"INFO PARCEL-TIME SHARE","068":"INFO PARCEL-OWNER IN MH CO-OP","069":"INFO PARCEL-MH SPACE IN RENTAL PARK","070":"TIME SHARE GENERIC","072":"TIME SHARE INDEXED","090":"MANUFACTURED HOME IN PARK - NOT SPECIFIED","091":"MANUFACTURED HOME IN RENTAL PARK","092":"MH IN CONDO/SUBDIVISION PARK","093":"MH IN PLANNED UNIT DEVELOPMENT (PUD) PARK","094":"MANUFACTURED HOME IN CO-OP PARK","095":"MH IN LONG TERM LEASE PARK","097":"MH ON LEASED LAND - NOT A PARK","098":"MANUFACTURED HOME ACCESSORIES ONLY","099":"MH ON PRIVATE PROPERTY - NOT A PARK","100":"VACANT RESIDENTIAL (inferred; not printed in metadata table)","109":"SINGLE FAMILY RESIDENCE WITH ADU","110":"SINGLE FAMILY RESIDENCE - GENERIC","111":"SINGLE FAMILY RESIDENCE","112":"SINGLE FAMILY RESIDENCE W/GRANNY FLAT","113":"SINGLE FAMILY GATED COMMUNITY","114":"SINGLE FAMILY ATTACHED/PUD","115":"SINGLE FAMILY DETACHED/PUD","116":"SINGLE FAMILY RESIDENCE W/SHARED WATER SYS","117":"SINGLE FAMILY WITH AG BUILDINGS","118":"SINGLE FAMILY RESIDENCE ATTACHED - AGE RESTRICTED","119":"SINGLE FAMILY RESIDENCE DETACHED - AGE RESTRICTED","120":"DUPLEX - GENERIC","130":"2 - 4 UNITS - GENERIC","140":"5 - 15 UNITS GENERIC","150":"16 - 60 UNITS GENERIC","152":"16 - 60 UNITS SENIOR HOUSING","153":"16 - 60 UNITS - RESTRICTED RENTS","160":"61 UNITS AND UP GENERIC","162":"61 UNITS AND UP SENIOR HOUSING","163":"61 UNITS AND UP RESTRICTED HOUSING","170":"CONDOS AND OTHER RES CLASSIFICATIONS","171":"CONDOS ATTACHED","172":"CONDOS DETACHED","173":"2 UNIT PROJECT","174":"SEPARATE SUB-IDS-PROJECT OPERATED AS LG APT","175":"CONDOS ATTACHED - AGE RESTRICTED","176":"CONDOS DETACHED - AGE RESTRICTED","180":"CO-OP GENERIC","182":"CO-OP ON LEASED LAND","190":"SPECIAL-SLIVER, SMALL PARCEL","191":"COMMON AREA, RECREATION FACILITY FOR DEVELOP","192":"PARCEL USED FOR ACCESS (DRVWY FOR MULT PRCLS)","193":"SLIVER LEFT OVER-PARCEL NON-BUILDABLE","200":"VACANT LAND COMMERCIAL","209":"OFFICE LABORATORY","210":"GENERIC COMMERCIAL OFFICE/RETAIL 1-3 STORIES","212":"OFFICE/RETAIL BUILDING","213":"SINGLE TENANT STAND ALONE RETAIL BLDG","214":"CONVENIENCE STORE (7/11, CIRCLE K, ETC)","215":"DEPARTMENT STORE","216":"SINGLE STORY STRIP RETAIL","217":"COMBINATION COMMERCIAL/RESIDENTIAL BUILDING","218":"GARDENING/NURSERY","219":"RETAIL CONDOMINIMUM","220":"GENERIC-4 AND MORE STORY OFFICE BUILDING","221":"4 AND MORE STORY OFFICE","222":"4 OR MORE STORY RETAIL","230":"REGIONAL SHOPPING CENTER","232":"FACTORY OUTLET CENTER","240":"COMMUNITY SHOPPING CENTER","250":"NEIGHBORHOOD SHOPPING CENTER","251":"NEIGHBORHOOD SHOPPING CTR (ANCHOR W/DRUG/GROC)","252":"NEIGHBORHOOD SHOP CTR (UNANCHORED W/DRUG/GROC)","260":"HOTEL/MOTEL - GENERIC","261":"HOTEL","262":"RESORT HOTEL","263":"SRO HOTEL","264":"HOTEL CONDOMINIMUM","265":"MOTEL - INDEPENDENT","266":"MOTEL - CHAIN","267":"BED AND BREAKFAST","270":"SERVICE STATION - GENERIC","271":"SERVICE STATION","272":"SERVICE STATION WITH MINI-MART/RETAIL","273":"SERVICE STATION-CAR WASH W/MINI MART/RETAIL","274":"MINI LUBE/OIL CHANGE","280":"GENERIC MEDICAL/DENTAL OFFICE","281":"MEDICAL-DENTAL OFFICE","282":"VETERINARY OFFICES","283":"ANIMAL HOSPITAL","284":"KENNELS","290":"REST HOME/CONVALESCENT HOSPITAL","291":"COMBINATION ASSISTED LIVING/SKILLED NURSING","292":"CONVALESCENT HOSPITAL","293":"REST HOME","294":"RETIREMENT/INDEPENDENT LIVING","300":"OFFICE CONDOS","310":"GARAGE PARKING LOT/USED CAR","311":"PARKING LOT MINIMAL IMPROVEMENTS","312":"PARKING STRUCTURE","320":"TRAILER PARK","321":"MOBILE HOME PARK-RENTAL","322":"RV PARK","331":"MOVIE THEATER","332":"MOVIE THEATER - MULTIPLEX","333":"AUDITORIUM/LIVE THEATER","337":"DRIVE IN THEATER","340":"BOWLING ALLEY","342":"MISC. RECREATIONAL","343":"GYM/FITNESS CENTER","344":"AMUSEMENT PARK","345":"TENNIS/SWIM CLUB","346":"RACE TRACK","347":"PLAYING FIELD","348":"CASINO","349":"HORSE FACILITIES-RIDING STABLE","350":"GENERIC RESTAURANT/NIGHT CLUB/TAVERN","351":"RESTAURANT - INDEPENDENT","352":"CHAIN TYPE RESTAURANT","353":"NIGHT CLUB","354":"BAR/TAVERN","355":"FAST FOOD RESTAURANT","360":"CAR WASH","370":"GROCERY/DRUG LARGE CHAIN GENERIC","371":"GROCERY CHAIN","372":"DRUG STORE CHAIN","373":"GROCERY STORE INDEPENDENT","380":"AUTO SALES/SERVICE AGENCY","381":"NEW CAR DEALERSHIP","382":"USED CAR LOT","390":"GENERIC- RADIO STATION/BANK/MISC","391":"RADIO/TV STATION MEDIA CENTER","392":"BANK","397":"ANTENNA/CELL SITE","400":"VACANT INDUSTIAL","410":"FACTORY/LIGHT MANUFACTURING","411":"SINGLE TENANT INDUSTRIAL","412":"MULTI-TENANT INDUSTRIAL","413":"INDUSTRIAL LABORATORY","414":"R & D BUILDING","415":"MANUFACTURING CLEAN ROOM (ELECTRONICS)","416":"OFFICE/R & D/LIGHT MANUFACTURING (BIOTECH)","420":"FACTORY HEAVY MANUFACTURING","430":"WAREHOUSE-PROCESSING/STORAGE/DISTRIBUTION","432":"MAJOR DISTRIBUTION CENTER","433":"TANK FARM","440":"STORAGE BULK CHEMICAL/OIL REFINERY","442":"BULK STORAGE","443":"LUMBERYARD","452":"LANDFILL","453":"CEMENT/ROCK/GRAVEL PLANT","454":"WINERY/BREWERY","455":"PACKING COLD STORAGE","456":"PRIVATE WATER COMPANIES","457":"POWER PLANTS","458":"OPEN STORAGE","460":"AUTOMOTIVE REPAIR GARAGES","462":"TRUCK TERMINAL","463":"AUTO WRECKING YARDS","464":"SHIPYARD, SHIP/BOAT REPAIR FACILITIES","465":"AIRPLANE HANGAR","470":"INDUSTRIAL CONDOS","490":"MISC INDUSTRY/SPECIAL","500":"IRRIGATED FARM VACANT WATER AVAILABLE","510":"CITRUS","520":"AVOCADO","530":"VINES","532":"VINEYARD","533":"VINEYARD W/WINE TASTING ROOM","540":"TREES MISC","550":"LIVESTOCK","560":"POULTRY","570":"IRRIGATED CROPS OTHER VEG., FLORAL, FEEDING","580":"GROWING HOUSES","590":"MISC AGRICULTURAL","610":"1 - 10 ACRES RURAL LAND OTHER","620":"11 -40 ACRES NON-IRRIGATED","630":"41 - 160 ACRES NON-IRRIGATED","640":"161 -360 ACRES NON-IRRIGATED","650":"361 ACRES & UP NON-IRRIGATED","700":"INSTITUTIONAL - VACANT","710":"CHURCH","720":"CHURCH RECTORY, PRKG & OTHER CHURCH RELATED","730":"CEMETERY","740":"MAUSOLEUM","750":"MORTUARY","760":"PUBLIC BUILDING - SCHOOL, FIREHOUSE, LIBRARY, ETC","770":"HOSPITAL","780":"PRIVATE SCHOOLS & FACILITIES","782":"PRESCHOOL AND CHILDCARE FACILITY","783":"FRATERNITY AND SORORITY HOUSE","784":"DORMS-PRIVATE","792":"CORRECTIONAL FACILITY","800":"VACANT RECREATIONAL","810":"MEETING HALL/GYM","811":"MEETING HALL","812":"AMPHITHEATER","813":"ARENA/STADIUM","820":"GOLF COURSE","823":"DRIVING RANGE","830":"MARINA DOCKS","840":"RECREATIONAL CAMPS","850":"NON-TAXABLE","851":"MILITARY BASE","852":"STATE PARK","853":"COUNTY PARK","854":"CITY PARK","855":"NATIONAL PARK","856":"WATER TANK SITE","857":"INDIAN RESERVATION","858":"NATIONAL WILDLIFE REFUGE","859":"MISC NON-TAXABLE IMPROVEMENT","860":"OPEN SPACE","861":"OPEN SPACE OWNED BY AN HOA","862":"OPEN SPACE OWNED BY A DEVELOPER","864":"OPEN SPACE ESMT-IN FAVOR OF GOVERNMENT","865":"LAND BANK - CREDITS BEING SOLD","866":"MITIGATION LAND-CREDITS USED","867":"STATE ASSESSED","868":"CONSERVATION EASEMENT (UNDER CONTRACT - RESTRICTED)","870":"AGRICULTURAL PRESERVE (NOT UNDER CONTRACT","880":"AGRICULTURAL PRESERVE (UNDER CONTRACT - RESTRICTED)","881":"AGRICULTURAL PRESERVE WITH HOUSE","882":"AGRICULTURAL PRESERVE AVOCADO","883":"AGRICULTURAL PERSERVE","884":"AGRICULTURAL PRESERVE GRAZING","885":"VINEYARD UNDER CONTRACT","886":"URBAN AGRICULTURAL INCENTIVE ZONE (UAIZ)","887":"MILLS ACT (SINGLE FAM OWNER OCCUPIED)","888":"MILLS ACT (OTHER THAN SINGL FAM OWNER OCCUPIED)","889":"HABITAT FOR HUMANITY","890":"MISC/SPECIAL","900":"VACANT TAXABLE GOVT OWNED PROPERTY","910":"IMPROVED TAXABLE GOVT OWNED PROPERTY"};
  var FREE_Z = 16, MAXTILES = 90;
  var FREE_STYLE = { color: '#6b7280', weight: 1, opacity: 0.6, dashArray: null, fill: true, fillColor: '#ffffff', fillOpacity: 0 };
  var freeGroup = null, tiles = {}, tileOrder = [], freeByPid = {}, inflight = 0, queue = [], freeMsg = '', outP = null, loadTimer = null;

  function tileXY(lng, lat, z) {
    var n = Math.pow(2, z), r = lat * Math.PI / 180;
    return [Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
  }
  function tileBounds(x, y, z) {
    var n = Math.pow(2, z);
    function lat(yy) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * yy / n))) * 180 / Math.PI; }
    return { w: x / n * 360 - 180, e: (x + 1) / n * 360 - 180, n: lat(y), s: lat(y + 1) };
  }
  function chip(msg) {
    freeMsg = msg || '';
    var c = $('mu-zchip'); if (!c) { c = document.createElement('div'); c.id = 'mu-zchip'; document.body.appendChild(c); }
    c.textContent = freeMsg; c.style.display = freeMsg ? 'block' : 'none';
  }
  function freeOn() { return freeGroup && map.hasLayer(freeGroup); }
  function updateChip() {
    if (!freeOn()) { chip(''); return; }
    if (map.getZoom() < FREE_Z) chip('Zoom in a little more (level ' + FREE_Z + ') to click any parcel');
    else if (inflight || queue.length) chip('Loading parcels...');
    else if (freeMsg.indexOf('Could not') === 0) return;
    else chip('');
  }
  function ensureParcels() {
    if (!ready || !freeOn()) { updateChip(); return; }
    if (map.getZoom() < FREE_Z) { updateChip(); return; }
    var b = map.getBounds().pad(0.1), a = tileXY(b.getWest(), b.getNorth(), 16), c = tileXY(b.getEast(), b.getSouth(), 16);
    if ((c[0] - a[0] + 1) * (c[1] - a[1] + 1) > 120) { chip('Zoom in more to load parcels'); return; }
    for (var x = a[0]; x <= c[0]; x++) for (var y = a[1]; y <= c[1]; y++) {
      var k = x + '/' + y; if (tiles[k]) { tiles[k].t = Date.now(); continue; }
      tiles[k] = { x: x, y: y, layers: [], t: Date.now(), done: false }; tileOrder.push(k); queue.push(k);
    }
    pump(); updateChip();
  }
  function pump() {
    while (inflight < 6 && queue.length) { loadTile(queue.shift()); }
  }
  function loadTile(k) {
    var T = tiles[k]; if (!T) return; inflight++;
    var bb = tileBounds(T.x, T.y, 16), all = [];
    function page(off) {
      var qs = new URLSearchParams({ where: '1=1', geometry: [bb.w, bb.s, bb.e, bb.n].join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: PFIELDS, returnGeometry: 'true', outSR: '4326', geometryPrecision: '6', maxAllowableOffset: '0.000004', resultOffset: String(off), resultRecordCount: '2000', f: 'geojson' });
      return fetch(PSVC + '?' + qs.toString()).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
        if (j.error) throw new Error('service error');
        all = all.concat(j.features || []);
        var more = (j.properties && j.properties.exceededTransferLimit) || j.exceededTransferLimit;
        if (more && (j.features || []).length && off < 8000) return page(off + (j.features || []).length);
      });
    }
    page(0).then(function () { addFeatures(k, all); T.done = true; freeMsg = ''; }).catch(function (e) {
      console.warn('parcel tile', e); delete tiles[k]; tileOrder = tileOrder.filter(function (x) { return x !== k; }); chip('Could not load parcel outlines. Zoom or pan to retry.');
    }).then(function () { inflight--; pump(); updateChip(); evict(); });
  }
  function evict() {
    while (tileOrder.length > MAXTILES) {
      var k = tileOrder.shift(), T = tiles[k]; if (!T) continue;
      T.layers.forEach(function (l) {
        freeGroup.removeLayer(l); delete freeByPid[l._pid];
        l._rks.forEach(function (rk) { if (byKey[rk]) byKey[rk] = byKey[rk].filter(function (x) { return x !== l; }); });
      });
      delete tiles[k];
    }
  }
  function addrOf(a) {
    var parts = [a.situs_address > 0 ? a.situs_address : '', a.situs_fraction, a.situs_pre_dir, a.situs_street, a.situs_suffix, a.situs_post_dir].filter(function (x) { return x !== '' && x != null && String(x).trim() !== ''; });
    var s = parts.join(' ').replace(/\s+/g, ' ').trim(); if (s && a.situs_suite) s += ' #' + String(a.situs_suite).trim();
    return s;
  }
  function acresOf(a) {
    if (a.acreage != null && isFinite(+a.acreage) && +a.acreage > 0) return +a.acreage;
    var sf = a.SHAPE__Area != null ? +a.SHAPE__Area : (a.usable_sq_feet != null ? +a.usable_sq_feet : NaN);
    if (isFinite(sf) && sf > 0) return sf / 43560;
    return null;
  }
  function addFeatures(k, feats) {
    var T = tiles[k], groupsBy = {};
    feats.forEach(function (f) {
      var a = f.properties || {}, pid = a.parcelid; if (pid == null || !f.geometry) return;
      (groupsBy[pid] = groupsBy[pid] || []).push(f);
    });
    Object.keys(groupsBy).forEach(function (pid) {
      if (freeByPid[pid]) return;
      var fs = groupsBy[pid], apns = fs.map(function (f) { return String(f.properties.apn || ''); }).filter(Boolean);
      var a = fs[0].properties; if (!apns.length) return;
      var scr = null; apns.forEach(function (x) { if (!scr && byApn[x]) scr = byApn[x]; });
      var rings = [];
      fs.forEach(function (f) {
        var g = f.geometry; if (!g) return;
        if (g.type === 'Polygon') rings.push(g.coordinates);
        else if (g.type === 'MultiPolygon') rings = rings.concat(g.coordinates);
      });
      if (!rings.length) return;
      var geom = rings.length === 1 ? { type: 'Polygon', coordinates: rings[0] } : { type: 'MultiPolygon', coordinates: rings };
      var l = L.geoJSON({ type: 'Feature', geometry: geom, properties: {} }, { style: function () { return FREE_STYLE; } }).getLayers()[0];
      if (!l) return;
      l._free = true; l._pid = String(pid); l._apns = apns; l._screened = scr; l._attrs = a; l._rks = apns.map(function (x) { return 'APN:' + x; });
      l._pk = l._rks[0];
      var bd = l.getBounds().getCenter(), ad = addrOf(a);
      l.feature = scr ? scr.feature : { type: 'Feature', properties: { a: apns[0], n: apns.length, j: a.situs_juris || '', ac: a.acreage, ad: ad, sc: a.situs_community || '', ll: [bd.lat, bd.lng], z: '', s: -1 } };
      l.bindPopup(function () { return freeHtml(l); }, { maxWidth: 440, className: 'abpop', autoPan: true, autoPanPaddingTopLeft: [8, 96], autoPanPaddingBottomRight: [8, 24] });
      l.on('popupopen', function (e) { setTimeout(function () { freeExtras(l, e.popup); }, 0); setTimeout(function () { freeExtras(l, e.popup); }, 250); });
      l._rks.forEach(function (rk) { (byKey[rk] = byKey[rk] || []).push(l); });
      freeByPid[pid] = l; T.layers.push(l);
      restyleFree(l);
      if (!screenedVisible(l)) freeGroup.addLayer(l);
    });
  }
  function restyleFree(l) {
    var rv = !!gradeOf(l); l._mu = rv;
    l.setStyle(rv ? REV_STYLE : FREE_STYLE);
  }
  function screenedVisible(l) {
    if (!l._screened) return false;
    var s = l._screened; return s._snap === snapId;
  }
  function freePassFilters(l) {
    var jsel = $('jsel'), j = jsel ? jsel.value : '';
    if (j && (l._attrs.situs_juris || '') !== j) return false;
    if (typeof acMin !== 'undefined' && (acMin != null || acMax != null)) {
      var ac = acresOf(l._attrs);
      if (!(ac >= 0) || (acMin != null && ac < acMin) || (acMax != null && ac >= acMax)) return false;
    }
    return true;
  }
  /* free layers whose screened twin is on the map are hidden; the rest follow the Show toggle and the area/size filters */
  function syncFree() {
    if (!freeGroup) return;
    Object.keys(freeByPid).forEach(function (pid) {
      var l = freeByPid[pid];
      var want = !screenedVisible(l) && freePassFilters(l) && (SHOW === 'all' || (!!l._mu) === (SHOW === 'rev') || (SHOW === 'new' && !l._mu));
      var has = freeGroup.hasLayer(l);
      if (want && !has) freeGroup.addLayer(l); else if (!want && has) freeGroup.removeLayer(l);
    });
  }
  function jname(code) {
    var o = $('jsel') && Array.prototype.find.call($('jsel').options, function (x) { return x.value === code; });
    return o ? o.text : (code || '');
  }
  function row(k, v) { return v ? '<div><span style="color:#555">' + esc(k) + ':</span> <b>' + v + '</b></div>' : ''; }
  function freeHtml(l) {
    var a = l._attrs, ll = l.feature.properties.ll || [0, 0], p = l.feature.properties;
    if (l._screened) { var sp = l._screened.feature.properties; return typeof popup === 'function' ? popup(sp) : ''; }
    var addr = p.ad ? esc(p.ad) + (a.situs_community ? ', ' + esc(a.situs_community) : '') : 'No situs address';
    var q = ll[0].toFixed(6) + ',' + ll[1].toFixed(6);
    var uc = String(a.nucleus_use_cd || '').trim(), use = USECODES[uc] || (uc ? 'use code ' + uc : 'not recorded');
    var own = a.taxstat && a.taxstat !== 'T' ? 'Tax-exempt owner (public, school, church or similar)' : (a.ownerocc === 'Y' ? 'Owner-occupied' : (a.ownerocc === 'N' ? 'Not owner-occupied (investor or absentee)' : 'Not recorded'));
    var apnTxt = esc(l._apns[0]) + (l._apns.length > 1 ? ' (+' + (l._apns.length - 1) + ' stacked APNs)' : '');
    var zs0 = l._zState || {}, zone0 = zs0.zone || '', zd0 = (zone0 && typeof zd === 'function') ? zd(zone0, a.situs_juris || '') : (zs0.zdesc || '');
    var zoneHtml = zone0 ? ('Zoning: <b>' + esc(zone0) + '</b>' + (zd0 ? ' (' + esc(zd0) + ')' : '')) : (zs0.pending === false ? 'Zoning: <i style="color:#777">not found at this point</i>' : 'Zoning: <i style="color:#777">looking up...</i>');
    var whyHtml = (zs0.hit || zone0 || zs0.pending === false) ? '' : '<div class="mu-hint">Looking up zoning and the screening result...</div>';
    var h = '<div class="pop"><div class="verdict" style="color:#4b5563">Not screened in (no AB 1751 color)</div>' +
      '<div class="mu-extra" id="mu-why">' + whyHtml + '</div>' +
      '<div class="sec"><div class="sh">Parcel facts</div>' +
      '<div class="addr">' + addr + '</div>' +
      '<a href="https://www.google.com/maps/search/?api=1&query=' + q + '" target="_blank" rel="noopener">Open in Google Maps</a> · <a href="https://earth.google.com/web/search/' + q + '" target="_blank" rel="noopener">Open in Google Earth</a>' +
      '<div>APN <b>' + apnTxt + '</b> · ' + esc(jname(a.situs_juris)) + '</div>' +
      '<div>Parcel <b>' + (acresOf(a) != null ? acresOf(a).toFixed(2) : 'n/a') + ' ac</b></div>' +
      '<div id="mu-zone">' + zoneHtml + '</div><div id="mu-gp">' + (zs0.gp ? 'General plan: <b>' + esc(zs0.gp) + '</b>' : '') + '</div>' +
      '<div>Current use: ' + esc(use) + (a.unitqty ? ' · ' + a.unitqty + ' unit' + (a.unitqty > 1 ? 's' : '') : '') + '</div>' +
      '<div>Owner type (assessor): ' + esc(own) + '</div>' +
      '<div>Assessed land ' + (a.asr_land != null ? money(a.asr_land) : 'n/a') + ' · improvements ' + (a.asr_impr != null ? money(a.asr_impr) : 'n/a') + '</div>' +
      (window.OwnerInfo ? OwnerInfo.slotHtml('sd', l._apns) : '') +
      '</div></div>';
    return h;
  }
  function ptQuery(url, field, latlng, timeoutMs) {
    var qs = new URLSearchParams({ geometry: latlng.lng + ',' + latlng.lat, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: '*', returnGeometry: 'false', f: 'json' });
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 8000);
    return fetch(url + '/query?' + qs.toString(), ctrl ? { signal: ctrl.signal } : undefined).then(function (r) { return r.json(); }).then(function (j) {
      var f = (j.features || [])[0]; if (!f) return { code: '', desc: '' };
      var attrs = f.attributes || {}, fl = String(field || '').toLowerCase(), code = '', desc = '';
      Object.keys(attrs).forEach(function (k) {
        var lk = k.toLowerCase(), v = attrs[k];
        if (v == null || String(v).trim() === '') return;
        if (lk === fl || lk === 'code' || lk === 'zone' || lk === 'zoning' || lk === 'zone_name' || lk === 'zonecode' || lk === 'zoneclass' || lk === 'detailcode' || lk === 'usereg' || lk === 'txtvalue' || lk === 'spadistrictcode' || lk === 'zonedesignation' || lk === 'zone_label' || lk === 'zoningname' || lk === 'zone_code') { if (!code) code = String(v).trim(); }
        if (lk === 'description' || lk === 'zonedesc' || lk === 'ucd_description') { if (!desc) desc = String(v).trim(); }
      });
      if (!code && field) {
        Object.keys(attrs).forEach(function (k) { if (k.toLowerCase() === fl && attrs[k] != null) code = String(attrs[k]).trim(); });
      }
      return { code: code, desc: desc };
    }).catch(function () { return { code: '', desc: '' }; }).then(function (v) { clearTimeout(timer); return v; });
  }
  function loadOut() {
    if (outP) return outP;
    outP = (async function () {
      var sbc = window.__sbClient; if (!sbc) return null;
      if (window.StaticMapData) {
        try { return await window.StaticMapData.json('out'); }
        catch (e) { console.warn('static out lookup unavailable, using Supabase', e); }
      }
      var r = await sbc.from('map_data').select('part,data').eq('dataset', 'out').order('part');
      if (r.error || !r.data || !r.data.length) return null;
      var b64 = r.data.map(function (x) { return x.data; }).join('');
      var raw = atob(b64), u = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
      var t = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      return JSON.parse(t);
    })().catch(function (e) { console.warn('out lookup', e); outP = null; return null; });
    return outP;
  }
  function freeExtras(l, popupObj) {
    if (l._screened) return;
    if (l._zPending && l._zState) { paintFree(l, popupObj, l._zState); return; }
    if (l._zState && !l._zState.pending) { paintFree(l, popupObj, l._zState); return; }
    var a = l._attrs, ll = popupObj.getLatLng(), code = a.situs_juris || '';
    var zs = ZSVC[code], gs = GSVC[code];
    var state = l._zState = { zone: '', zdesc: '', gp: '', hit: null, cityZone: false, pending: true };
    l._zPending = true;
    var left = 1 + 1 + (zs ? 1 : 0) + (gs ? 1 : 0);
    function done() { left = Math.max(0, left - 1); if (!left) { state.pending = false; l._zPending = false; } paintFree(l, popupObj, state); }
    paintFree(l, popupObj, state);
    loadOut().then(function (out) {
      state.hit = out && (out[l._pid] || out[String(l._pid)]) || state.hit;
      if (state.hit) { state.zone = state.zone || state.hit[0] || ''; state.gp = state.gp || state.hit[1] || ''; }
      done();
    });
    ptQuery(ZFALL[0], ZFALL[1], ll, 8000).then(function (z) {
      if (z && z.code && !state.cityZone) { state.zone = z.code; state.zdesc = z.desc || state.zdesc; }
      done();
    });
    if (zs) ptQuery(zs[0], zs[1], ll, 5000).then(function (z) {
      if (z && z.code) { state.cityZone = true; state.zone = z.code; if (z.desc) state.zdesc = z.desc; }
      done();
    });
    if (gs) ptQuery(gs[0], gs[1], ll, 5000).then(function (g) {
      if (g && (g.code || g.desc)) state.gp = g.code || g.desc;
      done();
    });
  }
  function paintFree(l, popupObj, state) {
    var el = popupObj && popupObj.getElement && popupObj.getElement(); if (!el) return;
    var a = l._attrs, code = a.situs_juris || '';
    var zone = state.zone, zd_ = (zone && typeof zd === 'function') ? zd(zone, code) : '';
    if (!zd_ && state.zdesc) zd_ = state.zdesc;
    var ze = el.querySelector('#mu-zone'), ge = el.querySelector('#mu-gp'), we = el.querySelector('#mu-why');
    if (ze) ze.innerHTML = 'Zoning: ' + (zone ? '<b>' + esc(zone) + '</b>' + (zd_ ? ' (' + esc(zd_) + ')' : '') : (state.pending ? '<i style="color:#777">looking up...</i>' : '<i style="color:#777">not found at this point</i>'));
    if (ge && state.gp) ge.innerHTML = 'General plan: <b>' + esc(state.gp) + '</b>';
    if (!we) return;
    var why;
    if (state.hit) {
      why = '<div class="cmnote" style="border-left:4px solid #d7191c;background:#fdecec;padding:6px 8px;margin:6px 0;font-size:13px;line-height:1.35"><div style="font-weight:700;color:#9b1c1c;margin-bottom:2px">Screened and ruled out (Likely ineligible)</div>' +
        (state.hit[2] && state.hit[2].length ? '<ul class="vbul" style="margin:2px 0 0 16px;padding:0">' + state.hit[2].map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '<div>Fails at least one AB 1751 criterion.</div>') +
        '<div style="margin-top:3px;color:#555">Likely-ineligible parcels are not colored on this map.</div></div>';
    } else if (!state.pending || state.zone) {
      var uc = String(a.nucleus_use_cd || '').trim(), n = parseInt(uc, 10), sfHome = n >= 109 && n <= 119 && (a.unitqty > 0 || a.asr_impr > 0);
      var bits = [];
      if (sfHome) bits.push('it has a single-family home' + (zd_ && /single-family|residential/i.test(zd_) ? ' on ' + zd_ : ''));
      else if (zone && zd_ && /non-?residential|commercial|industrial|open space|agricultur/i.test(zd_)) bits.push('its zoning (' + zd_ + ') is not a multifamily or vacant-single-family candidate');
      else if (zone) bits.push('zone ' + zone + ' is not multifamily, and it is not a vacant single-family lot');
      else bits.push('zoning could not be matched, and it is not a vacant single-family lot');
      why = '<div class="cmnote" style="border-left:4px solid #6b7280;background:#f3f4f6;padding:6px 8px;margin:6px 0;font-size:13px;line-height:1.35"><div style="font-weight:700;color:#374151;margin-bottom:2px">Why it was not screened in</div>' +
        '<div>Likely reason: ' + esc(bits[0]) + '. The screen only checks multifamily-zoned parcels, vacant single-family lots and parcels with an unclassified zone.</div></div>';
    }
    if (why) we.innerHTML = why;
    try { if (popupObj._updateLayout) popupObj._updateLayout(); if (popupObj._adjustPan) popupObj._adjustPan(); } catch (e) { }
  }

  function initFree() {
    freeGroup = L.featureGroup().addTo(map);
    map.on('moveend zoomend', function () { clearTimeout(loadTimer); loadTimer = setTimeout(ensureParcels, 250); updateChip(); });
    setTimeout(ensureParcels, 500);
  }

  function init() {
    if (ready) return;
    if (typeof L === 'undefined' || typeof groups === 'undefined' || typeof ctl === 'undefined' || typeof _allL === 'undefined' || typeof siteL === 'undefined' || !window.__rev || !window.ReviewStore || !$('revtools')) { setTimeout(init, 300); return; }
    try {
      build();
      if (typeof _placeMapLayers === 'function') _placeMapLayers();
      buildIdx(); ready = true;
      overlays(); setTimeout(overlays, 1200);
      snapshot(); refresh(); initFree();
    } catch (e) { console.warn('map-ui init', e); ready = false; setTimeout(init, 600); }
  }
  window.__mapUI = { refresh: refresh, snapshot: snapshot, init: init, free: function () { return { byPid: freeByPid, group: freeGroup, tiles: tiles }; }, state: function () { return { show: SHOW, rev: revSet }; } };
  init();
})();
