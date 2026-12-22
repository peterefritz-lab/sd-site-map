/* Per-parcel view + specific flag reasons + overlay links (all 5 maps). Added 2026-12-18 (AA-21).
   - Site outlines/polygons only catch clicks on their boundary line, so a click inside a combined/owner site opens that parcel's own popup.
   - Parcel popups list every parent site (combined, same-owner, vacant core, split chain) with rank and portal link.
   - #apn= / ?apn= opens the parcel's own popup.
   - FLAG/FAIL rows name the rule that tripped (screen note) and, for mapped layers, offer a "show this layer" toggle. */
(function () {
  'use strict';
  var path = location.pathname;
  var MP = /\/sync\//.test(path) ? 'sync' : /\/oc\//.test(path) ? 'oc' : /\/bay\//.test(path) ? 'bay' : /\/cc\//.test(path) ? 'cc' : /\/riverside\//.test(path) ? 'riverside' : '';
  if (!MP) return;
  var SD = MP === 'sync';
  var CFG = window.PORTAL_CONFIG || {};
  var PORTAL = (CFG.portalUrl || 'https://peterefritz-lab.github.io/partnership-portal/').replace(/#.*$/, '');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function apnList(t) { return String(t || '').split(/[,;]/).map(digits).filter(function (a) { return a.length >= 7 && a.length <= 12; }); }
  /* bugfix2 2026-12-19: deep-link index also accepts PID-style / 13+ digit parcel IDs (OC parcels with no APN, e.g. PID0590000002767). */
  function apnListDL(t) { return String(t || '').split(/[,;]/).map(digits).filter(function (a) { return a.length >= 7; }); }
  var css = '.pv-box{margin-top:6px;border-top:1px solid #e5e7eb;padding-top:5px;font-size:12px;line-height:1.45}' +
    '.pv-box .pv-h{font-weight:700}.pv-box button.pv-link{border:0;background:none;color:#1d4ed8;cursor:pointer;padding:0;font:inherit;text-decoration:underline}' +
    '.pv-why{font-weight:normal;color:#374151;font-size:11.5px;margin-top:2px}.pv-why .pv-src{color:#6b7280}' +
    '.pv-why .pv-k{color:#111827}.pv-why .pv-tochk{color:#1f2937}.pv-st{font-weight:700}.pv-st.X{color:#b91c1c}.pv-st.F{color:#b45309}' +
    '.pv-show{border:1px solid #94a3b8;background:#fff;border-radius:4px;font-size:11px;padding:0 5px;cursor:pointer;margin-left:4px}' +
    '.pv-show.on{background:#dbeafe;border-color:#2563eb}.pv-tag{display:inline-block;background:#f1f5f9;border-radius:4px;padding:0 5px;font-size:11px;color:#334155;margin-left:4px}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- overlays registry ---------- */
  var OV = {};           // id -> {name, layer, color}
  var ovCtl = null;
  function addOverlay(id, name, gj, color, fillOpacity) {
    if (!window.L || !gj) return null;
    var lyr = L.geoJSON(gj, { interactive: false, style: { color: color, weight: 1, fillColor: color, fillOpacity: fillOpacity == null ? 0.3 : fillOpacity } });
    OV[id] = { name: name, layer: lyr, color: color };
    return lyr;
  }
  function toggleOverlay(id, on) {
    var o = OV[id]; if (!o || !window.__pvMap) return false;
    var m = window.__pvMap;
    if (on == null) on = !m.hasLayer(o.layer);
    if (on) o.layer.addTo(m); else m.removeLayer(o.layer);
    syncOvChecks();
    return on;
  }
  function syncOvChecks() {
    document.querySelectorAll('input[data-pv-ov]').forEach(function (c) { var o = OV[c.getAttribute('data-pv-ov')]; c.checked = !!(o && window.__pvMap && window.__pvMap.hasLayer(o.layer)); });
  }
  function fetchJSON(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }

  /* criterion -> overlay ids (SD names match OVERLAYS entries already in the page) */
  var SD_CRIT = ['zoning', 'min_density', 'sb79', 'mobilehome', 'urban_infill', 'lot_size', 'he_lower', 'existing_housing', 'farmland', 'wetlands', 'fire', 'hazardous', 'fault', 'flood_sfha', 'floodway', 'nccp', 'habitat', 'easement', 'historic', 'water', 'sewer', 'coastal', 'remnant', 'site_check', 'manual_history', 'airport'];
  var SD_LAYER_FOR = {
    wetlands: ['nwi'], habitat: ['crithab'],
    nccp: ['mhpa', 'mscp', 'conserved', 'mhcp', 'cbhmp', 'pama'],
    fire: ['sra', 'lra', 'vhfsz'], fault: ['ap'], flood_sfha: ['sfha'], floodway: ['floodway'], farmland: ['fmmp'],
    easement: ['cced'], coastal: ['coastal'], sb79: ['sb79'], he_lower: ['hcd'], airport: ['airport'], urban_infill: ['urban']
  };
  var SD_EXISTING = { sra: 'CAL FIRE SRA High/Very High', lra: 'CAL FIRE LRA Very High (2025)', vhfsz: 'city VHFHSZ layer', ap: 'Alquist-Priolo fault zones', sfha: 'FEMA 100-yr SFHA', floodway: 'FEMA regulatory floodway', fmmp: 'FMMP prime/statewide farmland', mhpa: 'City MHPA (MSCP preserve)', mscp: 'County MSCP hardline/conserved', conserved: 'SANDAG conserved lands', cced: 'CCED conservation easements', coastal: 'Coastal Zone', sb79: 'SB 79', hcd: 'HCD sites inventory', urban: '2020 Census urban area', nwi: 'NWI wetlands' };
  var SD_NEW = [
    ['nwi2', 'NWI wetlands, rebuilt (every parcel with a wetland flag, incl. small wetlands)', 'sd_nwi.json', '#41ae76'],
    ['crithab', 'USFWS critical habitat (habitat criterion)', 'sd_crithab.json', '#a16207'],
    ['mhcp', 'MHCP Focused Planning Areas (Oceanside, Encinitas, Escondido, San Marcos, Vista, Solana Beach)', 'sd_mhcp.json', '#65a30d'],
    ['cbhmp', 'Carlsbad Habitat Management Plan preserve system', 'sd_cbhmp.json', '#4d7c0f'],
    ['pama', 'County MSCP PAMA / amendment areas', 'sd_pama.json', '#166534']
  ];
  var LAYER_NAME = { nwi: 'USFWS NWI wetlands', crithab: 'USFWS designated critical habitat', mhcp: 'MHCP Focused Planning Areas', cbhmp: 'Carlsbad HMP preserve', pama: 'County MSCP PAMA/amendment areas', mhpa: 'City of San Diego MHPA', mscp: 'County MSCP', conserved: 'SANDAG conserved lands' };

  /* ---------- ranks (portal Site Review board) ---------- */
  var RANKS = null, rankWait = null;
  var PV_MKT = { sync: 'SD', oc: 'OC', bay: 'BAY', cc: 'CC', riverside: 'RV' }[MP] || '';
  async function pvRetry(fn) {
    var delays = [400, 1200, 2800], lastErr = null;
    for (var attempt = 0; attempt <= delays.length; attempt++) {
      try {
        var res = await fn();
        if (res && !res.error) return res;
        lastErr = (res && res.error) || new Error('query failed');
      } catch (e) { lastErr = e; }
      if (attempt < delays.length) await new Promise(function (r) { setTimeout(r, delays[attempt]); });
    }
    throw lastErr;
  }
  function loadRanks() {
    if (RANKS) return Promise.resolve(RANKS);
    if (rankWait) return rankWait;
    var sb = window.__sbClient || (window.supabase && CFG.supabaseUrl ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }) : null);
    if (!sb) return Promise.resolve({});
    rankWait = (async function () {
      var out = {};
      if (window.StaticMapData) {
        try {
          (await window.StaticMapData.boardIndex()).forEach(function (r) { if (!PV_MKT || r.market === PV_MKT) out[String(r.site_id)] = r; });
          RANKS = out; return out;
        } catch (e) { console.warn('static board index unavailable, using Supabase', e); out = {}; }
      }
      try {
        var lastId = null;
        for (;;) {
          var q = await pvRetry(function () {
            var b = sb.from('site_review_board').select('site_id,rank,bucket').order('site_id', { ascending: true }).limit(1000);
            if (PV_MKT) b = b.eq('market', PV_MKT);
            if (lastId !== null) b = b.gt('site_id', lastId);
            return b;
          });
          var rows = q.data || [];
          rows.forEach(function (r) { out[String(r.site_id)] = r; });
          if (rows.length < 1000) break;
          lastId = rows[rows.length - 1].site_id;
        }
      } catch (e) { console.warn('ranks', e); }
      RANKS = out; return out;
    })();
    return rankWait;
  }
  function rankText(sid, fallback) {
    var r = RANKS && RANKS[sid];
    if (r) { if (r.rank != null) return 'rank ' + r.rank; if (r.bucket === 'Excluded') return 'excluded, not ranked'; }
    if (fallback != null && fallback !== '') return 'rank ' + fallback;
    return RANKS ? 'not ranked' : 'rank loading';
  }
  function portalHref(sid) { return PORTAL + '#/sites/' + encodeURIComponent(sid); }

  /* ---------- AA-26: standard "To check" step per criterion ---------- */
  var TOCHECK = {
    zoning: 'Confirm the zone (and any specific plan or planned-development rules) allows multifamily townhomes; for single-family zones, confirm the parcel is vacant or underused. Needs-review zones: confirm with the city and counsel.',
    min_density: 'Confirm the minimum density in the zoning code or specific plan; a minimum above 50 du/ac makes AB 1751 unavailable (confirm with counsel).',
    sb79: 'Check how much of the site is inside the mapped SB 79 transit zone (half or more excludes it); in a pushback city, confirm with counsel.',
    mobilehome: 'Confirm whether a mobilehome or RV park operates here and whether residents are protected; confirm with counsel.',
    urban_infill: 'Confirm the site is in an urban area, or that at least 3 sides (75% of the perimeter) adjoin urban uses, using aerial photos or a site visit.',
    lot_size: 'Check the lot can fit at least two 600-sf lots; if the site is over the 150-unit cap, size the project to the cap or split the site.',
    he_lower: 'Check the housing element site inventory (HCD / city) to see whether this site is identified for lower-income housing; if it is, confirm with counsel.',
    existing_housing: 'Confirm existing units, tenants, affordability restrictions, rent control and Ellis Act history from title, permits and the owner; confirm tenant protections with counsel.',
    farmland: 'Check the FMMP farmland designation and any Williamson Act contract; confirm with counsel if under contract.',
    wetlands: 'See if the lot layout can avoid the mapped wetland; biological review (wetland delineation).',
    fire: 'Check the CAL FIRE hazard map and any city or district fire zone; city-only zones are flagged, not excluded. Very high fire zones need fire-safety mitigation; confirm requirements with the fire authority and counsel.',
    hazardous: 'Check EnviroStor and GeoTracker for the site; for closed cases, confirm the closure allows residential use.',
    fault: 'Check the Alquist-Priolo zone; a geologic/fault study is likely needed and homes must meet seismic code.',
    flood_sfha: 'Check the FEMA flood map; building is allowed with a LOMR or NFIP-compliant design. See if lots can avoid the flood area.',
    floodway: 'Check the FEMA floodway; building is allowed only with a no-rise certification. See if lots can avoid the floodway.',
    nccp: 'Check the conservation plan status and boundaries (NCCP/HCP, MSCP, MHCP, MSHCP); biological review and lot design may avoid conserved areas.',
    habitat: 'Biological review and lot design: confirm USFWS critical habitat coverage (50% or more fails) and any survey-area requirements.',
    easement: 'Check the recorded easement or open-space restriction in title; confirm whether it is a conservation easement.',
    historic: 'Confirm designated or contributing status with the city historic register, the State Office of Historic Preservation and the National Register.',
    water: 'Confirm water service with the water provider or district.',
    sewer: 'Confirm sewer service with the sewer district (or septic feasibility).',
    coastal: 'Coastal Zone: a coastal development permit (CDP) is needed; confirm with the city and Coastal Commission, and with counsel.',
    bcdc: 'Check whether the site is within BCDC jurisdiction (shoreline band) and whether a BCDC permit is needed.',
    remnant: 'Check on aerial photos and the parcel map whether this is an unbuildable sliver, right-of-way or common-area lot.',
    site_check: 'Check Assessor records, aerial photos and permits to confirm current use and that the parcel is a usable development site.',
    manual_history: 'Check Ellis Act (15-year), rent control and tenant history with title and the city.',
    slope_3dep: 'Check where the steep slope sits (edge or middle) on a topo map, and the local hillside / steep-slope rules.',
    airport: 'Confirm ALUCP zone limits (noise, safety zones, density) with the ALUC / airport land use plan.'
  };
  function toCheck(key, st, note) {
    var n = String(note || '');
    /* SB 79 decision (Peter, 2026-12-21): draft SANDAG zone stays FLAG until final; pushback cities keep the counsel note. */
    if (key === 'sb79' && /DRAFT SANDAG SB 79 zone/.test(n)) return (/pushback/i.test(n) ? 'SB 79 pushback city, may reopen for AB 1751: confirm with counsel. ' : '') + 'Stays FLAG until SANDAG finalizes its SB 79 map: re-check the share of the site inside the final zone (half or more would likely exclude it) when SANDAG finalizes.';
    if (key === 'sb79' && /Mapped SB 79 zone:/.test(n) && /pushback/i.test(n)) return 'SB 79 pushback city, may reopen for AB 1751: confirm with counsel. Confirm the mapped SB 79 zone and the share of the site inside it.';
    if (key === 'sb79' && /pushback/i.test(n)) return 'SB 79 pushback city, may reopen for AB 1751: confirm with counsel.';
    if (key === 'habitat' && /critical habitat/i.test(n) && st === 'X') return 'Confirm USFWS final critical habitat coverage; 50% or more of the site fails, so check whether the mapped area is accurate and whether a smaller site or lot design avoids it; confirm with counsel.';
    if (key === 'fire' && /LOCAL|city-adopted|city-published|city\/district/i.test(n)) return 'City- or district-only fire zone (flagged, not excluded): confirm the local fire zone and its rules with the fire authority; whether it excludes under AB 1751 is a legal question, confirm with counsel.';
    return TOCHECK[key] || 'Review the note and confirm this check with the city and, where the rule is uncertain, counsel.';
  }

  /* ---------- county reasons dataset ---------- */
  var REAS = null, reasWait = null;
  function loadReasons() {
    if (SD) return Promise.resolve(null);
    if (REAS) return Promise.resolve(REAS);
    if (reasWait) return reasWait;
    var sb = window.__sbClient || (window.supabase && CFG.supabaseUrl ? (window.__pvSb = window.__pvSb || window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })) : null);
    if (!sb) return Promise.resolve(null);
    reasWait = (async function () {
      try {
        if (window.StaticMapData) {
          try { REAS = await window.StaticMapData.json(MP.replace('riverside', 'rv') + '_reasons'); return REAS; }
          catch (e) { console.warn('static reasons unavailable, using Supabase', e); }
        }
        var parts = [], i = 0;
        for (;;) {
          var q = await sb.from('map_data').select('part,data').eq('dataset', MP.replace('riverside', 'rv') + '_reasons').order('part').range(i, i + 4);
          if (q.error) throw q.error;
          parts = parts.concat(q.data || []);
          if (!q.data || q.data.length < 5) break;
          i += 5;
        }
        if (!parts.length) return null;
        var b64 = parts.map(function (p) { return p.data; }).join('');
        var bin = atob(b64), u = new Uint8Array(bin.length);
        for (var k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
        var t = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
        REAS = JSON.parse(t);
      } catch (e) { console.warn('reasons', e); REAS = null; }
      return REAS;
    })();
    return reasWait;
  }
  function countyReason(apn, idx) {
    if (!REAS) return '';
    if (!REAS._dig) { REAS._dig = {}; Object.keys(REAS.r).forEach(function (k) { var d = digits(k) || k; if (!REAS._dig[d]) REAS._dig[d] = REAS.r[k]; }); }
    var e = REAS.r[apn] || REAS._dig[digits(apn) || apn] || REAS._dig[apn]; if (!e) return '';
    var v = e[String(idx)]; return v == null ? '' : REAS.d[v];
  }
  /* AA-26: look up by the raw APN string first (combined "a;b" keys on the Bay map, PID keys on the OC map),
     then by each part as written, then by digits. */
  function countyReasonRaw(raw, idx) {
    if (!REAS) return '';
    raw = String(raw == null ? '' : raw).trim();
    var e = REAS.r[raw];
    if (e && e[String(idx)] != null) return REAS.d[e[String(idx)]];
    var parts = raw.split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
    for (var i = 0; i < parts.length; i++) { var n = countyReason(parts[i], idx); if (n) return n; }
    return '';
  }
  function countyPieceReason(fid, idx) {
    if (!REAS || !REAS.p || fid == null) return '';
    var e = REAS.p[String(fid)]; if (!e) return '';
    var v = e[String(idx)]; return v == null ? '' : REAS.d[v];
  }
  function reasonBlock(key, st, why, ids, who) {
    var word = st === 'X' ? 'FAIL' : 'FLAG';
    return '<div class="pv-why pv-rb" data-crit="' + esc(key) + '">' +
      '<div><b class="pv-k">Status:</b> <span class="pv-st ' + st + '">' + word + '</span>' + (who ? ' <span class="pv-src">' + who + '</span>' : '') + '</div>' +
      '<div><b class="pv-k">Why:</b> ' + (why ? esc(why) : '<i>Reason detail not recorded for this ' + word.toLowerCase() + '.</i>') + (ids && ids.length ? ' ' + layerButtons(ids) : '') + '</div>' +
      '<div class="pv-tochk"><b class="pv-k">To check:</b> ' + esc(toCheck(key, st, why)) + '</div></div>';
  }

  /* ======================= SAN DIEGO ======================= */
  var sdParcelByApn = null, sdSiteById = null, sdMembers = null;
  function sdIndex() {
    if (sdParcelByApn) return;
    sdParcelByApn = {}; sdSiteById = {}; sdMembers = {};
    if (typeof byApn !== 'undefined') Object.keys(byApn).forEach(function (a) { sdParcelByApn[a] = byApn[a]; });
    SITES.forEach(function (t, i) { sdSiteById[String(t[0])] = i; sdMembers[i] = []; });
    _allL.forEach(function (l) {
      var p = l.feature.properties;
      ['cs', 'os', 'vs'].forEach(function (k) { if (p[k] != null && p[k] >= 0 && sdMembers[p[k]]) sdMembers[p[k]].push(p); });
    });
  }
  function noteOf(p, i) {
    var o = p.o; if (!o || typeof o !== 'object') return '';
    var v = o[String(i)]; if (v == null) return '';
    return (typeof NOTES !== 'undefined' && NOTES[v] != null) ? String(NOTES[v]) : '';
  }
  function sdParents(p) {
    var out = [];
    [['cs', 'Combined site'], ['os', 'Same-owner site'], ['vs', 'Vacant-core site']].forEach(function (k) {
      var i = p[k[0]];
      if (i != null && i >= 0 && SITES[i]) out.push({ id: String(SITES[i][0]), label: k[1], drawn: true });
    });
    if (p.rc && !out.some(function (x) { return x.id === String(p.rc); })) out.push({ id: String(p.rc), label: 'Split chain / parent site', drawn: sdSiteById[String(p.rc)] != null });
    return out;
  }
  function parentsHtml(list, parcelApn) {
    if (!list.length) return '<div class="pv-box"><span class="pv-h">Parent sites:</span> none. This is a single parcel, not part of a combined or same-owner site on this map.</div>';
    return '<div class="pv-box"><div class="pv-h">Parent sites this parcel belongs to</div>' + list.map(function (x) {
      var open = x.drawn ? '<button type="button" class="pv-link" data-pv-site="' + esc(x.id) + '">open site popup</button> · ' : '<span class="pv-tag">not drawn on this map</span> ';
      return '<div>' + esc(x.label) + ' <b>' + esc(x.id) + '</b> <span class="pv-rank" data-pv-rank="' + esc(x.id) + '">(' + esc(rankText(x.id)) + ')</span> · ' + open + '<a href="' + esc(portalHref(x.id)) + '" target="_blank" rel="noopener">Open in portal &#8599;</a></div>';
    }).join('') + '</div>';
  }
  function layerButtons(ids) {
    return ids.filter(function (id) { return OV[id]; }).map(function (id) {
      var on = window.__pvMap && window.__pvMap.hasLayer(OV[id].layer);
      return '<button type="button" class="pv-show' + (on ? ' on' : '') + '" data-pv-toggle="' + esc(id) + '">' + (on ? 'hide' : 'show') + ' ' + esc(OV[id].short || OV[id].name) + '</button>';
    }).join('');
  }
  function sdLayersFor(critKey, note) {
    var ids = (SD_LAYER_FOR[critKey] || []).slice();
    if (critKey === 'wetlands') ids = OV.nwi2 ? ['nwi2'] : ['nwi'];
    if (critKey === 'nccp') {
      var n = String(note || '');
      var pick = [];
      if (/MHCP/.test(n)) pick.push('mhcp');
      if (/Carlsbad HMP/.test(n)) pick.push('cbhmp');
      if (/PAMA|amendment/.test(n)) pick.push('pama');
      if (/MHPA/.test(n)) pick.push('mhpa');
      if (/County MSCP/.test(n) && !/PAMA/.test(n)) pick.push('mscp');
      if (/conserved/.test(n)) pick.push('conserved');
      if (pick.length) ids = pick;
    }
    if (critKey === 'fire') {
      var f = String(note || ''); var fp = [];
      if (/SRA/.test(f)) fp.push('sra');
      if (/LRA/.test(f)) fp.push('lra');
      if (/City VH|city|local/i.test(f)) fp.push('vhfsz');
      if (fp.length) ids = fp;
    }
    return ids;
  }
  function whyHtml(critKey, st, note, ids, label) {
    var word = st === 'X' ? 'FAIL' : 'FLAG';
    var txt = note ? esc(note) : '';
    return '<div class="pv-why">' + (label ? '<b>' + esc(label) + ':</b> ' : '') + (txt || ('Reason detail not recorded for this ' + word.toLowerCase() + '.')) + (ids && ids.length ? ' ' + layerButtons(ids) : '') + '</div>';
  }
  /* SD parcel popup: add header, parents; annotate criteria rows */
  function sdDecorateParcel(el, l) {
    var p = l.feature.properties, apn = String(p.a);
    var pop = el.querySelector('.pop'); if (!pop || pop.querySelector('.pv-parcel')) return;
    var banner = document.createElement('div'); banner.className = 'pv-box pv-parcel';
    var par = sdParents(p);
    banner.innerHTML = '<div><b>Parcel ' + esc(apn) + '</b> <span class="pv-tag">individual parcel' + (par.length ? ', part of ' + par.map(function (x) { return esc(x.id); }).join(', ') : '') + '</span></div>' +
      '<div>Status: <b>' + esc(SNAME[p.s] || '') + '</b> · Zone <b>' + esc(p.z || '') + '</b> · ' + (+p.ac).toFixed(2) + ' ac</div>' +
      (window.OwnerInfo ? OwnerInfo.slotHtml('sd', [apn]) : '') + parentsHtml(par, apn);
    pop.insertBefore(banner, pop.firstChild);
    // criteria rows in the AB 1751 summary
    var rows = pop.querySelectorAll('.crit');
    rows.forEach(function (r, i) {
      var s = p.c[i]; if (s !== 'F' && s !== 'X') return;
      var key = SD_CRIT[i]; var note = noteOf(p, i);
      var span = r.querySelector('span:last-child') || r;
      span.insertAdjacentHTML('beforeend', reasonBlock(key, s, note, sdLayersFor(key, note)));
    });
    fillRanks(banner);
  }
  function sdDecorateSite(el, l) {
    var i = l._si, t = SITES[i], sx = (PARCELS.sx && PARCELS.sx[i]) || null;
    var pop = el.querySelector('.pop'); if (!pop || pop.querySelector('.pv-site')) return;
    sdIndex();
    var ms = sdMembers[i] || [];
    var box = document.createElement('div'); box.className = 'pv-box pv-site';
    var kind = t[1] === 'C' ? 'Combined site' : t[1] === 'O' ? 'Same-owner site' : 'Vacant-core site';
    var extra = '';
    if (t[1] !== 'C' && t[16] && sdSiteById[String(t[16])] != null) extra = '<div>Inside combined site <b>' + esc(t[16]) + '</b> <span class="pv-rank" data-pv-rank="' + esc(t[16]) + '">(' + esc(rankText(String(t[16]))) + ')</span> · <button type="button" class="pv-link" data-pv-site="' + esc(String(t[16])) + '">open site popup</button> · <a href="' + esc(portalHref(String(t[16]))) + '" target="_blank" rel="noopener">Open in portal &#8599;</a></div>';
    box.innerHTML = '<div><b>' + esc(kind) + ' ' + esc(t[0]) + '</b> <span class="pv-rank" data-pv-rank="' + esc(t[0]) + '">(' + esc(rankText(String(t[0]))) + ')</span> · <a href="' + esc(portalHref(String(t[0]))) + '" target="_blank" rel="noopener">Open in portal &#8599;</a></div>' + extra +
      '<div class="pv-h" style="margin-top:3px">Parcels in this site (click a parcel on the map to open its own popup)</div><div>' + ms.map(function (p) {
        var col = SCOL[p.s] || '#999';
        return '<button type="button" class="pv-link" data-pv-apn="' + esc(p.a) + '" title="' + esc(SNAME[p.s] || '') + '"><span style="display:inline-block;width:9px;height:9px;background:' + col + ';border:1px solid #555;margin-right:2px"></span>' + esc(p.a) + '</button>';
      }).join(' · ') + '</div>';
    pop.insertBefore(box, pop.firstChild);
    var rows = pop.querySelectorAll('.crit');
    var code = sx ? sx.c : '';
    rows.forEach(function (r, ci) {
      var s = code[ci]; if (s !== 'F' && s !== 'X') return;
      var key = SD_CRIT[ci];
      var groups = {};
      ms.forEach(function (p) {
        var ps = p.c[ci]; if (ps !== 'F' && ps !== 'X') return;
        var n = noteOf(p, ci) || '(reason detail not recorded)';
        (groups[n] = groups[n] || []).push(p.a == null || p.a === '' ? 'parcel with no APN' : String(p.a));
      });
      var span = r.querySelector('span:last-child') || r;
      var keys = Object.keys(groups);
      var html;
      if (!keys.length) html = reasonBlock(key, s, '', sdLayersFor(key, ''));
      else html = keys.map(function (n) {
        var ids = sdLayersFor(key, n);
        var who = groups[n].length === ms.length ? 'all ' + ms.length + ' parcels' : groups[n].length + ' of ' + ms.length + ' parcels (' + groups[n].join(', ') + ')';
        return reasonBlock(key, s, n, ids, esc(who));
      }).join('');
      span.insertAdjacentHTML('beforeend', html);
    });
    fillRanks(box);
  }
  function fillRanks(root) {
    loadRanks().then(function () {
      root.querySelectorAll('[data-pv-rank]').forEach(function (s) { s.textContent = '(' + rankText(s.getAttribute('data-pv-rank')) + ')'; });
    });
  }
  window.__pvOpenParcel = function (apn) {
    if (!SD) return countyOpenParcel(String(apn == null ? '' : apn));
    apn = digits(apn);
    if (SD) {
      sdIndex();
      var l = sdParcelByApn[apn];
      if (!l) return false;
      var g = groups[l.feature.properties.s];
      if (g && !map.hasLayer(g)) map.addLayer(g);
      if (!map.hasLayer(l)) l.addTo(map);
      map.fitBounds(l.getBounds(), { maxZoom: 18, padding: [40, 40] });
      setTimeout(function () { try { l.openPopup(); } catch (e) { console.warn(e); } }, 300);
      return true;
    }
    return countyOpenParcel(apn);
  };
  window.__pvOpenSite = function (sid) {
    if (SD) { if (window.__rev) window.__rev.zoomToKey(String(sid), true); return; }
    countyOpenSite(sid);
  };

  /* ======================= COUNTY MAPS ======================= */
  var cPool = null, cPoolRaw = null, cSites = null, cParents = null;
  function cmap() { var o = window.__oc || window.__bay || window.__cc || window.__rv; return o; }
  function countyIndex() {
    var o = cmap(); if (!o || !o.map || !o.data) return false;
    if (cPool) return true;
    cPool = {}; cPoolRaw = {}; cSites = {}; cParents = {};
    var visit = function (g) {
      if (!g || !g.eachLayer) return;
      g.eachLayer(function (l) {
        if (l.eachLayer && !l.feature) { visit(l); return; }
        var f = l.feature; if (!f || !f.properties) return;
        var p = f.properties;
        if (p.site_id != null) { if (!cSites[String(p.site_id)]) { cSites[String(p.site_id)] = l; l._pvSite = true; } }
        else if (p.apns != null && p.overall_status != null) { apnListDL(p.apns).forEach(function (a) { if (!cPool[a]) cPool[a] = l; }); if (!cPoolRaw[String(p.apns)]) cPoolRaw[String(p.apns)] = l; l._pvPool = true; }
      });
    };
    visit(o.map);
    (o.data.sites.features || []).forEach(function (f) {
      var p = f.properties;
      apnList(p.apns).forEach(function (a) { (cParents[a] = cParents[a] || []).push(p); });
    });
    return true;
  }
  function strokeOnly(l) {
    if (!l || l._pvStroke || !window.L) return;
    l._pvStroke = true;
    l._containsPoint = function (pt) { return L.Polyline.prototype._containsPoint.call(this, pt, true); };
  }
  /* bugfix 2026-12-19: a link may name a combined feature by all its APNs ("a;b", also %3B-encoded).
     Look up the joined digits first (old behaviour), then each APN separately; a single member APN already resolves through cPool. */
  function countyFindParcel(apn) {
    var l = cPool[apn]; if (l) return l;
    var raw = String(apn || '');
    if (cPool[digits(raw)]) return cPool[digits(raw)];
    var parts = raw.split(/[,;]/).map(digits).filter(function (x) { return x; });
    for (var i = 0; i < parts.length; i++) { if (cPool[parts[i]]) return cPool[parts[i]]; }
    if (parts.length > 1 && cPoolRaw) { var j = parts.join(''); for (var k in cPoolRaw) { if (digits(k) === j) return cPoolRaw[k]; } }
    return null;
  }
  function countyOpenParcel(apn) {
    if (!countyIndex()) return false;
    var l = countyFindParcel(apn); if (!l) return false;
    var o = cmap();
    if (!o.map.hasLayer(l)) { try { l.addTo(o.map); } catch (e) { } }
    var b = l.getBounds();
    o.map.fitBounds(b, { maxZoom: 18, padding: [40, 40] });
    setTimeout(function () { try { l.openPopup(); } catch (e) { console.warn(e); } }, 350);
    return true;
  }
  function countyOpenSite(sid) {
    if (!countyIndex()) return;
    var l = cSites[sid]; if (!l) return;
    cmap().map.fitBounds(l.getBounds(), { maxZoom: 18, padding: [40, 40] });
    setTimeout(function () { try { l.openPopup(); } catch (e) { } }, 350);
  }
  var COUNTY_LAYER_FOR = { wetlands: ['nwi'], habitat: MP === 'riverside' ? ['crithab', 'mshcpsv'] : ['crithab'], nccp: ['nccp'], fire: ['fire'], flood_sfha: ['sfha'], floodway: ['floodway'], fault: ['fault'], airport: ['airport'] };
  function countyDecorate(el, l) {
    var p = l.feature.properties;
    var pp = el.querySelector('.pp'); if (!pp) return;
    countyIndex();
    var crit = (cmap().data && cmap().data.crit) || [];
    if (l._pvPool && !pp.querySelector('.pv-parcel')) {
      var apns = apnList(p.apns);
      var parents = [];
      apns.forEach(function (a) { (cParents[a] || []).forEach(function (s) { if (!parents.some(function (x) { return x.id === String(s.site_id); })) parents.push({ id: String(s.site_id), label: s.role === 'excl' ? 'Site (excluded at check)' : 'Listed site', drawn: !!cSites[String(s.site_id)], rank: s.rank }); }); });
      var slopeIdx = -1;
      for (var si = 0; si < crit.length; si++) { if (crit[si] && crit[si][0] === 'slope_3dep') { slopeIdx = si; break; } }
      var hasSlopeWarn = slopeIdx >= 0 && p.c && (p.c.charAt(slopeIdx) === 'X' || p.c.charAt(slopeIdx) === 'F');
      var slopeBox = '';
      if (hasSlopeWarn && p.overall_status === 'Eligible') {
        var sdTxt = p.slope_detail ? (' (' + esc(p.slope_detail) + ')') : ' (parts exceed 15% slope)';
        slopeBox = '<div class="pv-slope-warn" style="margin:5px 0 3px;padding:6px 8px;border-left:4px solid #d97706;background:#fffbeb;font-size:12px;line-height:1.4;color:#78350f">' +
          '<b>Steep slope warning:</b> parts of this parcel have steep slopes' + sdTxt + ' per USGS 3DEP. ' +
          'Not an AB 1751 eligibility test (parcel stays green Eligible), but steep terrain may limit buildable lots, grading cost, and layout. ' +
          '<b>To check:</b> civil engineer slope/grading review.</div>';
      }
      var banner = document.createElement('div'); banner.className = 'pv-box pv-parcel';
      banner.innerHTML = '<div><b>Parcel ' + esc(p.apns) + '</b> <span class="pv-tag">individual parcel' + (parents.length ? ', part of ' + parents.map(function (x) { return esc(x.id); }).join(', ') : '') + '</span></div>' +
        slopeBox +
        (parents.length ? '<div class="pv-box" style="border-top:0"><div class="pv-h">Parent sites this parcel belongs to</div>' + parents.map(function (x) {
          return '<div>' + esc(x.label) + ' <b>' + esc(x.id) + '</b> (' + esc(x.rank != null && x.rank !== '' ? 'rank ' + x.rank : rankText(x.id)) + ') · ' + (x.drawn ? '<button type="button" class="pv-link" data-pv-site="' + esc(x.id) + '">open site popup</button> · ' : '') + '<a href="' + esc(portalHref(x.id)) + '" target="_blank" rel="noopener">Open in portal &#8599;</a></div>';
        }).join('') + '</div>' : '<div class="pv-box" style="border-top:0"><span class="pv-h">Parent sites:</span> none on this map (single parcel).</div>');
      pp.insertBefore(banner, pp.firstChild);
    }
    if (l._pvSite && !pp.querySelector('.pv-site')) {
      var mem = apnList(p.apns);
      if (mem.length > 1 || true) {
        var box = document.createElement('div'); box.className = 'pv-box pv-site';
        box.innerHTML = '<div class="pv-h">Parcels in this site (click a parcel on the map to open its own popup)</div><div>' + mem.map(function (a) {
          var pl = cPool[a]; var col = pl ? (pl.feature.properties.overall_status === 'Eligible' ? '#1a9850' : '#fdae61') : '#999';
          return pl ? '<button type="button" class="pv-link" data-pv-apn="' + esc(a) + '"><span style="display:inline-block;width:9px;height:9px;background:' + col + ';border:1px solid #555;margin-right:2px"></span>' + esc(a) + '</button>' : esc(a);
        }).join(' · ') + '</div>';
        pp.insertBefore(box, pp.firstChild);
      }
    }
    // reasons under flagged checks
    var apply = function () {
      var tbl = pp.querySelector('.abck table'); if (!tbl || tbl.getAttribute('data-pv') === '1') return;
      tbl.setAttribute('data-pv', '1');
      var trs = Array.prototype.filter.call(tbl.querySelectorAll('tr'), function (tr) { return tr.querySelector('td.s'); });
      var code = p.c || '';
      trs.forEach(function (tr, i) {
        var s = code.charAt(i); if (s !== 'F' && s !== 'X') return;
        var key = crit[i] ? crit[i][0] : '';
        var groups = {}, order = [];
        var add = function (n, who) { if (!groups[n]) { groups[n] = []; order.push(n); } groups[n].push(who); };
        var rawAll = String(p.apns || '');
        if (l._pvPool) {
          var pn = countyPieceReason(l.feature.id, i) || countyReasonRaw(rawAll, i);
          if (pn) add(pn, rawAll);
        } else {
          var parts = rawAll.split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
          parts.forEach(function (a) { var n = countyReasonRaw(a, i); if (n) add(n, a); });
          if (!order.length) { var n0 = countyReasonRaw(rawAll, i); if (n0) add(n0, rawAll); }
        }
        var ids = (COUNTY_LAYER_FOR[key] || []).filter(function (id) { return OV[id]; });
        var html = '';
        var nParts = rawAll.split(/[,;]/).filter(function (x) { return x.trim(); }).length;
        order.forEach(function (n) {
          var who = l._pvSite && nParts > 1 ? (groups[n].length === nParts ? 'all parcels' : groups[n].join(', ')) : '';
          html += reasonBlock(key, s, n, ids, esc(who));
        });
        var dispS = (key === 'slope_3dep' && (s === 'X' || s === 'F')) ? 'F' : s;
        if (key === 'slope_3dep' && (s === 'X' || s === 'F')) {
          var sWhy = (order.length ? order.join('; ') : '') || (p.slope_detail ? ('USGS 3DEP terrain slope: ' + p.slope_detail + '. Not an AB 1751 eligibility test, but may limit buildable lots, grading cost, and layout.') : 'USGS 3DEP steep terrain warning (>15% slope). Not an AB 1751 eligibility test, but may limit buildable lots, grading cost, and layout.');
          html = reasonBlock(key, 'F', sWhy, ids).replace(/<span class="pv-st [FX]">(FAIL|FLAG)<\/span>/g, '<span class="pv-st F">WARNING<\/span>');
        } else if (!html) {
          html = reasonBlock(key, dispS, '', ids);
        }
        var nr = document.createElement('tr'); nr.className = 'pv-whyrow'; nr.innerHTML = '<td colspan="2">' + html + '</td>'; tr.parentNode.insertBefore(nr, tr.nextSibling);
      });
      /* AA-27: if flagged_criteria lists checks not in this map's crit array (e.g. remnant, sewer, water, site_check),
         render them as FLAG rows so an 'Eligible w/ flags' parcel never shows 0 flags in the checks table. */
      var critSet = {}; crit.forEach(function (k) { critSet[k[0]] = true; });
      var EXTRA_META = {
        remnant: ['Parcel shape / remnant check', 'Practical feasibility', 'Irregular or narrow parcel shape (possible remnant / sliver) flagged by screen.'],
        sewer: ['Public sewer service', '66499.46(a)(13)', 'Public sewer availability not confirmed from GIS layer (may be septic or outside mapped sewer boundary).'],
        water: ['Public water service', '66499.46(a)(13)', 'Public water availability not confirmed from GIS layer.'],
        site_check: ['Site / aerial check', 'Practical diligence', 'Flagged for aerial, access, easement, or existing-use review.'],
        easement: ['Conservation / utility easement', '66499.46(a)(9)(J)', 'Possible easement or deed restriction noted in parcel / GIS layer.'],
        fault: ['Alquist-Priolo earthquake fault zone', '66499.46(a)(9)(E)', 'Parcel intersects or is near a mapped Alquist-Priolo fault zone.'],
        mobilehome: ['Mobilehome / RV park check', '66499.46(a)(2)(C)', 'Possible mobilehome or RV park use flagged for verification.'],
        farmland: ['Prime farmland / Williamson Act', '66499.46(a)(9)(A)', 'Mapped farmland or agricultural preserve designation flagged for verification.'],
        urban_infill: ['Urban area / 75% infill perimeter', '66499.46(a)(2)(D)', 'Urbanized area or 75% adjoining urban perimeter check flagged for verification.']
      };
      var extras = String(p.flagged_criteria || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(function (x) { return x && !critSet[x]; });
      if (extras.length) {
        var tbody = tbl.tBodies[0] || tbl;
        extras.forEach(function (ek) {
          var meta = EXTRA_META[ek] || [ek.replace(/_/g, ' '), 'Screen flag', 'Flagged by screening pipeline (' + ek + ').'];
          var r1 = document.createElement('tr'); r1.className = 'hl';
          r1.innerHTML = '<td>' + esc(meta[0]) + '<div class="ref">' + esc(meta[1]) + '</div></td><td class="s F">FLAG</td>';
          var r2 = document.createElement('tr'); r2.className = 'pv-whyrow';
          r2.innerHTML = '<td colspan="2">' + reasonBlock(ek, 'F', meta[2], []) + '</td>';
          tbody.appendChild(r1); tbody.appendChild(r2);
        });
        var cntEl = pp.querySelector('.abck .cnt');
        if (cntEl) {
          cntEl.textContent = cntEl.textContent.replace(/(\d+)\s+flag/, function (_, num) { return (parseInt(num, 10) + extras.length) + ' flag'; });
        }
      }
    };
    if (!SD) loadReasons().then(apply);
  }

  /* ======================= setup ======================= */
  function dlParam(name) {
    var re = new RegExp('[#&?]' + name + '=([^&#]+)', 'i'), m = re.exec(location.hash || '') || re.exec(location.search || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1]).trim(); } catch (e) { return m[1].trim(); }
  }
  function handleApnLink() {
    if (dlParam('site')) return;
    var raw = dlParam('apn'), a = digits(raw); if (!a) return;
    /* bugfix 2026-12-19: county maps get the raw value so "a;b" combined-APN links keep their separator */
    setTimeout(function () { window.__pvOpenParcel(SD ? a : raw); }, 900);
  }
  function legendNote(map) {
    if (SD) {
      var note = document.querySelector('.mu-note');
      if (note && !document.querySelector('.pv-legend')) {
        var d = document.createElement('div'); d.className = 'pv-legend'; d.style.cssText = 'font-size:12px;margin-top:4px';
        d.innerHTML = '<b>Parcels and sites:</b> every screened parcel is drawn on its own, with its own status color and dashed outline, including parcels inside a combined site (gray dotted outline) or a same-owner / vacant-core site (blue or green dashed outline; off by default). Click any parcel to open that parcel\'s popup; click a site\'s outline line to open the site popup. Parcels with a thin gray outline and no fill are "Other parcels (not screened in)".<br><b>Map overlays are off by default.</b> Turn them on under "Map overlays", or use the "show ..." button next to a flag in a popup.';
        note.parentNode.insertBefore(d, note.nextSibling);
      }
    } else {
      var n = document.querySelector('#fpanel .note');
      if (n && !document.querySelector('.pv-legend')) {
        var d2 = document.createElement('div'); d2.className = 'pv-legend note';
        d2.innerHTML = '<b>Parcels and sites:</b> each parcel is drawn with its own status color. Site outlines sit on top but only the outline line opens the site popup; clicking inside opens the parcel underneath. <b>Map overlays (airport, wetlands, habitat, flood, fire) are off by default.</b>';
        n.parentNode.insertBefore(d2, n.nextSibling);
      }
    }
  }
  function overlayPanel(map) {
    if (SD || ovCtl) return;
    var fp = document.querySelector('#fpanel #fp-body'); if (!fp) return;
    var d = document.createElement('div'); d.className = 'pv-ovl'; d.style.cssText = 'border-top:1px solid #e5e7eb;margin-top:4px;padding-top:4px';
    d.innerHTML = '<div style="font-weight:600">Map overlays (off by default)</div>' + Object.keys(OV).map(function (id) {
      return '<label><input type="checkbox" data-pv-ov="' + id + '"><span class="sw" style="background:' + OV[id].color + ';opacity:.6"></span>' + esc(OV[id].name) + '</label>';
    }).join('');
    fp.appendChild(d);
    d.addEventListener('change', function (ev) { var id = ev.target.getAttribute('data-pv-ov'); if (id) toggleOverlay(id, ev.target.checked); });
  }
  function registerExistingSD() {
    // find existing overlay layers by matching the Layers control labels is not exposed; match by style color instead
    map.eachLayer(function (l) {
      if (!(l instanceof L.GeoJSON) || l._pvPool) return;
      var c = l.options && l.options.style && typeof l.options.style === 'object' ? l.options.style.color : null;
      if (!c || l.options.interactive !== false) return;
      Object.keys(SD_EXISTING).forEach(function (id) {
        if (OV[id]) return;
        var want = SD_EXISTING[id];
        // identify by color uniqueness where possible
        var colors = { sra: '#b30000', lra: '#ff0000', ap: '#7a0177', sfha: '#2b8cbe', floodway: '#08306b', fmmp: '#bf812d', mhpa: '#006d2c', mscp: '#00441b', conserved: '#74c476', cced: '#238b45', coastal: '#6baed6', hcd: '#e7298a', urban: '#636363', nwi: '#41ae76' };
        if (colors[id] && c === colors[id]) OV[id] = { name: want, short: want, layer: l };
      });
    });
    // city VHFHSZ layers share color #ff7f00: group them
    var vh = [];
    map.eachLayer(function (l) { if (l instanceof L.GeoJSON && l.options.interactive === false && l.options.style && l.options.style.color === '#ff7f00') vh.push(l); });
    if (vh.length) OV.vhfsz = { name: 'City VHFHSZ layers', short: 'city VHFHSZ layers', layer: L.layerGroup(vh) };
  }
  var sdOvLoaded = false;
  function loadSdNewOverlays() {
    if (sdOvLoaded) return; sdOvLoaded = true;
    var ctl = window.__pvCtl;
    Promise.all(SD_NEW.map(function (o) { return fetchJSON('../common/overlays/' + o[2] + '?v=1').then(function (gj) { return [o, gj]; }, function (e) { console.warn('overlay', o[2], e); return null; }); })).then(function (res) {
      res.forEach(function (r) {
        if (!r) return;
        var o = r[0];
        var lyr = addOverlay(o[0], o[1], r[1], o[3], 0.3);
        if (ctl && lyr) ctl.addOverlay(lyr, '<span class="sw" style="background:' + o[3] + ';opacity:.6"></span>' + esc(o[1]));
      });
      // old display NWI stays available; relabel happens in legend text
      document.querySelectorAll('.pv-why .pv-pending').forEach(function (x) { });
    });
  }

  function setup(map) {
    if (map.__pvSetup) return; map.__pvSetup = true;
    window.__pvMap = map;
    if (SD) {
      if (typeof siteL !== 'undefined') siteL.forEach(strokeOnly);
      sdIndex();
      window.__pvCtl = (typeof ctl !== 'undefined') ? ctl : null;
      registerExistingSD();
      loadSdNewOverlays();
    } else {
      countyIndex();
      Object.keys(cSites).forEach(function (k) { strokeOnly(cSites[k]); });
      loadCountyOverlays(map);
    }
    function decoratePopup(e) {
      var src = e.popup && e.popup._source; var el = e.popup && e.popup.getElement();
      if (!src || !el) return;
      setTimeout(function () {
        try {
          if (SD) {
            if (src._si != null) sdDecorateSite(el, src);
            else if (src.feature && src.feature.properties && src.feature.properties.c && !src._free) sdDecorateParcel(el, src);
          } else if (src.feature && src.feature.properties) countyDecorate(el, src);
        } catch (x) { window.__pvErr = String(x && x.stack || x); console.warn('parcel view', x); }
      }, 0);
    }
    map.on('popupopen', decoratePopup);
    /* a popup opened by a deep link before this script was ready still gets decorated */
    var decorateOpen = function () { if (map._popup && (!map._popup.isOpen || map._popup.isOpen())) decoratePopup({ popup: map._popup }); };
    decorateOpen(); setTimeout(decorateOpen, 1500); setTimeout(decorateOpen, 3500);
    /* review box injection calls popup.update(), which rebuilds the content and drops our banner; re-decorate whenever that happens */
    if (typeof MutationObserver !== 'undefined') {
      var pvT = null;
      new MutationObserver(function () {
        if (pvT) return;
        pvT = setTimeout(function () {
          pvT = null;
          var pop = map._popup; if (!pop || !pop.getElement) return;
          var el = pop.getElement(); if (!el || !document.body.contains(el)) return;
          if (el.querySelector('.pv-parcel') || el.querySelector('.pv-site')) return;
          decorateOpen();
        }, 60);
      }).observe(map.getContainer(), { childList: true, subtree: true });
    }
    map.on('overlayadd overlayremove', syncOvChecks);
    setTimeout(function () { legendNote(map); }, 1500);
    loadRanks();
    handleApnLink();
    window.addEventListener('hashchange', handleApnLink);
  }
  function loadCountyOverlays(map) {
    var pre = MP.replace('riverside', 'rv');
    var defs = [['nwi', 'NWI wetlands', pre + '_nwi.json', '#41ae76'], ['crithab', 'USFWS critical habitat', pre + '_crithab.json', '#a16207'], ['nccp', 'NCCP / HCP conservation areas', pre + '_nccp.json', '#65a30d'], ['sfha', 'FEMA 100-yr flood zone (SFHA)', pre + '_sfha.json', '#2b8cbe'], ['fire', pre === 'cc' ? 'Fire zones: CAL FIRE high / very high + MOFD local WUI-FA' : 'Fire hazard zones (CAL FIRE + local city/county zones)', pre + '_fire.json', '#b30000'], ['floodway', 'FEMA regulatory floodway', pre + '_floodway.json', '#08306b']];
    if (pre === 'cc' || pre === 'rv') defs.push(['fault', 'Alquist-Priolo fault zones', pre + '_fault.json', '#7a0177']);
    if (pre === 'rv') defs.push(['mshcpsv', 'MSHCP survey-area parcels (RCA parcel info; habitat flag)', 'rv_mshcp_survey.json', '#b45309']);
    defs.push(['airport', 'Airport land use compatibility zones', '../airports/' + pre + '.json', '#7c3aed']);
    Promise.all(defs.map(function (o) { return fetchJSON((o[2].indexOf('../') === 0 ? '../common/' + o[2].slice(3) : '../common/overlays/' + o[2]) + '?v=1').then(function (gj) { return [o, gj]; }, function () { return null; }); })).then(function (res) {
      res.forEach(function (r) { if (!r) return; var o = r[0]; addOverlay(o[0], o[1], r[1], o[3], 0.3); if (OV[o[0]]) OV[o[0]].short = o[1]; });
      overlayPanel(map);
    });
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('[data-pv-toggle],[data-pv-site],[data-pv-apn]'); if (!t) return;
    ev.preventDefault(); ev.stopPropagation();
    if (t.hasAttribute('data-pv-toggle')) { var on = toggleOverlay(t.getAttribute('data-pv-toggle')); t.classList.toggle('on', on); var id = t.getAttribute('data-pv-toggle'); t.textContent = (on ? 'hide ' : 'show ') + (OV[id].short || OV[id].name); }
    else if (t.hasAttribute('data-pv-site')) window.__pvOpenSite(t.getAttribute('data-pv-site'));
    else if (t.hasAttribute('data-pv-apn')) window.__pvOpenParcel(t.getAttribute('data-pv-apn'));
  }, true);

  var tries = 0;
  (function wait() {
    tries++;
    var m = null;
    try { if (SD && typeof map !== 'undefined' && map && typeof siteL !== 'undefined' && typeof _allL !== 'undefined' && typeof SITES !== 'undefined') m = map; } catch (e) { }
    if (!SD) { var o = cmap(); if (o && o.map && o.data) m = o.map; }
    if (m) { try { setup(m); } catch (e) { console.warn('parcel view setup', e); } return; }
    if (tries < 600) setTimeout(wait, 300);
  })();
})();
