/* Western Riverside County AB 1751 shared map. Same login, sites / site_parcels / comments tables and review fields as the San Diego map.
   Map data is NOT in this page: it is loaded from public.map_data (datasets rv_current, rv_out) after a member signs in. */
(function () {
  'use strict';
  /* Banner-aware layout (fix 2026-12-10): the banner wraps to 2-4 lines on narrower windows, so popup auto-pan padding and map controls follow its live height. */
  (function () {
    function bh() { var b = document.getElementById('banner'); return b ? b.offsetHeight : 30; }
    function sync() { document.documentElement.style.setProperty('--bh', bh() + 'px'); }
    sync(); window.addEventListener('resize', sync); window.addEventListener('load', sync);
    var P = window.L && window.L.Popup && window.L.Popup.prototype;
    function narrow() { return window.matchMedia && window.matchMedia('(max-width:767px)').matches; }
    /* Phone width: the Layers & filters panel would sit on top of an open popup, so it folds itself away while a popup is open and comes back when the last popup closes. */
    function foldPanel() {
      if (!narrow()) return;
      var b = document.getElementById('fp-body'), t = document.getElementById('fp-toggle');
      if (b && t && b.style.display !== 'none') { t.click(); window.__fpAutoFolded = true; }
    }
    function unfoldPanel() {
      if (!window.__fpAutoFolded) return;
      setTimeout(function () {
        if (document.querySelectorAll('.leaflet-popup').length) return;
        window.__fpAutoFolded = false;
        var b = document.getElementById('fp-body'), t = document.getElementById('fp-toggle');
        if (b && t && b.style.display === 'none') t.click();
      }, 0);
    }
    function topPad() {
      var pad = bh() + 14, fp = document.getElementById('fpanel');
      if (narrow() && fp) { var r = fp.getBoundingClientRect(); if (r.bottom > 0) pad = Math.max(pad, Math.ceil(r.bottom) + 8); }
      return pad;
    }
    function rightPad() { /* wide screens: keep the popup left of the open Layers & filters panel */
      var fp = document.getElementById('fpanel');
      if (!narrow() && fp && fp.getBoundingClientRect().left > window.innerWidth / 2) return Math.max(10, Math.ceil(window.innerWidth - fp.getBoundingClientRect().left) + 10);
      return 10;
    }
    if (P && P._adjustPan && !P._bannerPatched) {
      var orig = P._adjustPan; P._adjustPan = function () { this.options.autoPanPaddingTopLeft = [10, topPad()]; this.options.autoPanPaddingBottomRight = [rightPad(), 24]; return orig.apply(this, arguments); };
      var oAdd = P.onAdd; P.onAdd = function () { foldPanel(); return oAdd.apply(this, arguments); };
      var oRem = P.onRemove; P.onRemove = function () { var r = oRem.apply(this, arguments); unfoldPanel(); return r; };
      P._bannerPatched = true;
    }
  })();
  var CFG = window.PORTAL_CONFIG || {};
  var sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  var RCAGIS = 'https://gis.conserveriverside.com/arcgis/rest/services/PublicServices/Parcel_Info_Public/FeatureServer/0/query';
  var me = null, members = [], sites = [], parcels = [], comments = [], hasSites = false, started = false, busy = false, gateEl = null, channel = null, reloadT = null;
  var byCode = {}, byApn = {}, DATA = null, OUT = null, map = null, L = window.L;
  var layers = {}, badgeLayer = null, lookupLayer = null, apnIndex = {};
  var KEYS = {};   // key -> {rec}
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fm9(d) { return d.length === 9 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : d; }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function ago(iso) { if (!iso) return ''; var s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' }); }
  function setState(m) { document.getElementById('state').textContent = m; }
  function apnList(t) { return String(t || '').split(/[,;]/).map(digits).filter(function (a) { return a.length >= 7 && a.length <= 12; }); }
  function portalBase() { return (CFG.portalUrl || '').replace(/#.*$/, ''); }
  document.getElementById('portal-link').href = portalBase() + '#/sites/riverside';

  /* ---------- gate ---------- */
  function gateUI(html) {
    if (!gateEl) { gateEl = document.createElement('div'); gateEl.style.cssText = 'position:fixed;inset:0;z-index:5000;background:#f3f4f6;display:flex;align-items:center;justify-content:center;font:14px system-ui,sans-serif;color:#111'; document.body.appendChild(gateEl); }
    gateEl.innerHTML = '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:22px;width:min(340px,90vw);box-shadow:0 4px 20px rgba(0,0,0,.08)">' + html + '</div>';
  }
  var gateMsg = '';
  function gateLogin(msg) {
    msg = msg || gateMsg;
    gateUI('<h2 style="margin:0 0 4px;font-size:18px">Western Riverside County screening map</h2><div style="color:#6b7280;margin-bottom:12px">Private. Sign in with your portal login to load the map.</div>' +
      '<form id="gate-form"><input type="email" id="gate-email" placeholder="Email" autocomplete="username" required style="width:100%;box-sizing:border-box;margin:3px 0;padding:8px;font:inherit"><input type="password" id="gate-pw" placeholder="Password" autocomplete="current-password" required style="width:100%;box-sizing:border-box;margin:3px 0;padding:8px;font:inherit"><button type="submit" style="width:100%;margin-top:8px;padding:9px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font:600 14px system-ui;cursor:pointer">Sign in</button></form>' +
      (msg ? '<div style="color:#b91c1c;margin-top:8px">' + esc(msg) + '</div>' : ''));
    document.getElementById('gate-form').addEventListener('submit', async function (ev) {
      ev.preventDefault(); gateMsg = '';
      var r = await sb.auth.signInWithPassword({ email: document.getElementById('gate-email').value.trim(), password: document.getElementById('gate-pw').value });
      if (r.error) gateLogin('Email or password do not match.');
    });
  }
  async function fetchDatasetSupabase(ds) {
    var parts = [], i = 0, page = 3;
    for (;;) {
      var r = await sb.from('map_data').select('part,data').eq('dataset', ds).order('part').range(i, i + page - 1);
      if (r.error) throw r.error; if (!r.data.length) break;
      r.data.forEach(function (x) { parts[x.part] = x.data; }); i += r.data.length;
      gateUI('<div style="font-weight:600">Loading map data</div><div style="color:#6b7280;margin-top:6px">' + ds + ': ' + i + ' parts</div>');
      if (r.data.length < page) break;
    }
    if (!parts.length) throw new Error('no_data');
    var s = atob(parts.join('')), u = new Uint8Array(s.length); for (var k = 0; k < s.length; k++) u[k] = s.charCodeAt(k);
    return JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  }  // Static copy on GitHub Pages first (common/static-data.js); Supabase map_data only as a fallback.
  async function fetchDataset(ds) {
    if (window.StaticMapData) {
      try { return await window.StaticMapData.json(ds); }
      catch (e) { console.warn('static dataset unavailable, using Supabase', ds, e); }
    }
    return fetchDatasetSupabase(ds);
  }

  async function onSession(session) {
    var email = session && session.user && session.user.email ? session.user.email.toLowerCase() : null;
    if (!email) { if (started) { location.reload(); return; } gateLogin(); return; }
    if (started || busy) return; busy = true;
    try {
      gateUI('<div style="font-weight:600">Checking access...</div>');
      var m = await sb.from('members').select('*').eq('email', email).maybeSingle();
      if (m.error || !m.data) { gateMsg = 'That login is not a portal member.'; await sb.auth.signOut(); gateLogin(); return; }
      me = m.data;
      DATA = await fetchDataset('rv_current'); OUT = await fetchDataset('rv_out');
      await loadFeature(); await loadData();
      started = true; startMap(); subscribe();
      gateEl.remove(); gateEl = null; setState('Signed in as ' + me.display_name + ' · shared with the portal');
    } catch (e) { console.warn('rv load', e); gateLogin('Could not load the map: ' + (e && e.message || 'error')); }
    finally { busy = false; }
  }

  /* ---------- shared data ---------- */
  async function loadFeature() {
    hasSites = false;
    try { var r = await sb.rpc('has_feature', { f: 'site_review' }); if (!r.error && r.data === true) hasSites = true; } catch (e) { }
  }
  function rebuild() {
    byCode = {}; byApn = {}; var pBy = {};
    parcels.forEach(function (p) { (pBy[p.site_id] = pBy[p.site_id] || []).push(p.apn); });
    sites.forEach(function (s) { if (s.archived_at) return; byCode[s.code] = s; (pBy[s.id] || []).forEach(function (a) { byApn[a] = s; }); apnList(s.apn_text).forEach(function (a) { if (!byApn[a] && s.county === 'Riverside') byApn[a] = s; }); });
  }
  async function loadData() {
    var r = await Promise.all([sb.from('members').select('*'), sb.from('sites').select('*').is('archived_at', null), sb.from('site_parcels').select('*'), sb.from('comments').select('*').eq('entity_type', 'site').is('deleted_at', null).order('created_at')]);
    for (var i = 0; i < r.length; i++) if (r[i].error) throw r[i].error;
    members = r[0].data; sites = r[1].data; parcels = r[2].data; comments = r[3].data; rebuild();
  }
  function subscribe() {
    try {
      channel = sb.channel('rv-map-sync');
      ['sites', 'site_parcels', 'comments'].forEach(function (t) { channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, function () { clearTimeout(reloadT); reloadT = setTimeout(async function () { try { await loadData(); refreshAll(); } catch (e) { console.warn(e); } }, 400); }); });
      channel.subscribe(function (st) { if (st === 'SUBSCRIBED') setState('Live · ' + me.display_name + ' · shared with the portal'); });
    } catch (e) { console.warn('realtime', e); }
  }
  function siteFor(rec) {
    var s = byCode['RV-' + rec.key]; if (s) return s;
    for (var i = 0; i < rec.apns.length; i++) if (byApn[rec.apns[i]]) return byApn[rec.apns[i]];
    return null;
  }
  async function ensureSite(rec, patch) {
    var s = siteFor(rec); if (s) return s;
    var row = Object.assign({ code: 'RV-' + rec.key, source: 'map', category: 'From map', map_site_id: rec.key, jurisdiction: rec.juris || null, apn_text: rec.apns.join(', ') + (rec.addr ? ' · ' + rec.addr : ''), acres: rec.acres != null && isFinite(+rec.acres) ? +rec.acres : null, zone: rec.zone || null, est_units: rec.units || null, county: 'Riverside' }, patch || {});
    var ins = await sb.from('sites').insert(row).select().single();
    if (ins.error && ins.error.code === '23505') ins = await sb.from('sites').select('*').eq('code', row.code).single();
    if (ins.error) throw ins.error;
    upsert(sites, ins.data);
    if (rec.apns.length) { var pr = await sb.from('site_parcels').upsert(rec.apns.map(function (a) { return { apn: a, site_id: ins.data.id }; }), { onConflict: 'apn', ignoreDuplicates: true }).select(); if (!pr.error && pr.data) pr.data.forEach(function (p) { parcels.push(p); }); }
    rebuild(); return ins.data;
  }
  function upsert(arr, row) { for (var i = 0; i < arr.length; i++) if (arr[i].id === row.id) { arr[i] = row; return; } arr.push(row); }

  /* ---------- map ---------- */
  var CLS = { top: '#e00000', excl: '#7a7a7a', E: '#1a9850', F: '#fdae61' };
  function gmaps(y, x) { return 'https://www.google.com/maps/search/?api=1&query=' + (+y).toFixed(6) + ',' + (+x).toFixed(6); }
  function earth(y, x) { return 'https://earth.google.com/web/search/' + (+y).toFixed(6) + ',' + (+x).toFixed(6); }
  var CTYLAYER = 'https://gis.countyofriverside.us/arcgis/rest/services/parcels/Parcels/MapServer/0';  /* County parcel layer with PRIMARY_OWNER (browser only; Cloudflare check) */
  function money(v) { return v == null || v === '' || !isFinite(+v) ? 'n/a' : '$' + Math.round(+v).toLocaleString('en-US'); }
  function ownerLines(p) {  /* owner / mailing / absentee / assessed values (County Assessor via GIS open-data bulk file 2026-12-01) */
    var o = [];
    if (p.own) o.push('Owner: ' + p.own); else o.push({ t: 'Owner: not in free download, County lookup', u: CTYLAYER });
    if (p.mail) o.push('Mailing address: ' + p.mail);
    if (p.abs) o.push('Absentee owner: ' + p.abs);
    if (p.lv != null || p.iv != null) o.push('Assessed land ' + money(p.lv) + ' · improvements ' + money(p.iv) + ' (Prop 13 base-year values, not market)');
    return o;
  }
  function recFromTop(p) { return { key: p.site_id, c: p.c, an: p.an, hn: p.hn, ax: p.ax, apns: apnList(p.apns), kind: p.role, title: (p.role === 'top' ? 'TOP ' + p.rank + ' · ' : (p.ax ? (p.hx && p.failing !== 'airport' ? 'Excluded: federal critical habitat (50%+) · ' : 'Excluded: airport-incompatible · ') : 'Excluded at aerial/web check · ')) + p.site_id, addr: p.addr, acres: p.acres, units: p.units, zone: p.zones, juris: p.subarea, lat: p.lat, lon: p.lon,
    lines: [p.addr || '(no situs address in county data)', 'APN(s): ' + p.apns, p.subarea, p.acres + ' ac combined · ~' + p.units + ' homes @ AB 1751 floor (22.5 du/ac; 15 in Canyon Lake/Calimesa; cap 150)', 'Zone: ' + p.zones, 'Slope: ' + (p.slope_status || ''), 'Flags: ' + (p.flags || 'none')].concat(p.stype && p.stype.charAt(0) === 'O' ? ['Same-owner group: touching parcels share one mailing address (owner-name proxy; names pulled for the top 15 only)'] : []), own: ownerLines(p), note: p.use }; }
  function recFromPool(p, c) { var a = apnList(p.apns); return { key: a[0] || ('PID' + Math.round(c.lat * 1e5)), apns: a, kind: 'pool', c: p.c, an: p.an, hn: p.hn, ax: p.ax, title: p.ax ? (p.hx && p.failing !== 'airport' ? 'Excluded: federal critical habitat covers 50%+ (not ranked)' : 'Excluded: airport - residential incompatible (not ranked)') : (p.overall_status === 'Eligible' ? 'Eligible' : (p.overall_status === 'Likely ineligible' ? 'Excluded (likely ineligible)' : 'Eligible w/ flags')) + ' parcel', addr: '', acres: p.acres, zone: p.zone, juris: p.subarea, lat: c.lat, lon: c.lng,
    lines: ['APN ' + p.apns, p.subarea, p.acres + ' ac · zone ' + p.zone, 'Potential (footprint proxy): ' + p.potential, 'Flags: ' + (p.flagged_criteria || 'none'), 'Single parcel; contiguous assemblages are in the workbook'], own: ownerLines(p), note: '' }; }
  function reviewBox(rec) {
    var s = siteFor(rec), link = portalBase() && s ? portalBase() + '#/sites/riverside/portal/' + encodeURIComponent(s.code) : '';
    var list = s ? comments.filter(function (c) { return c.entity_id === s.id && !c.deleted_at; }) : [];
    var g = (s && s.grade) || '', pr = (s && s.priority) || '', st = (s && s.status) || 'New';
    var sel = function (f, opts, cur) { return '<select data-f="' + f + '"><option value=""></option>' + opts.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select>'; };
    var stOpts = ['New', 'Reviewing', 'Pursue', 'Hold', 'Pass'].concat(hasSites ? ['Outreach', 'LOI', 'Dead'] : []);
    if (stOpts.indexOf(st) < 0) stOpts.push(st);
    return '<div class="revbox srm-lean" data-key="' + esc(rec.key) + '"><b>Review</b> <span class="sp-note">(shared with the portal)</span>' +
      '<div class="row"><label>Grade' + sel('grade', ['A', 'B', 'C', 'D', 'Pass'], g) + '</label><label>Priority' + sel('priority', ['High', 'Medium', 'Low'], pr) + '</label></div>' +
      '<label>Status<select data-f="status">' + stOpts.map(function (o) { return '<option' + (o === st ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></label>' +
      '<label>Notes<textarea data-f="notes" rows="2">' + esc((s && s.notes) || '') + '</textarea></label>' +
      '<div class="row"><button type="button" data-act="flag" class="' + (s && s.flagged ? 'flagon' : '') + '">' + (s && s.flagged ? '&#9873; Flagged' : '&#9872; Flag: look at this') + '</button></div>' +
      '<div style="margin-top:4px"><b>Comments (' + list.length + ')</b>' + (link ? ' <a href="' + esc(link) + '" target="_blank" rel="noopener">Open in portal &#8599;</a>' : '') + '</div>' +
      '<div>' + (list.slice(-10).map(function (c) { return '<div class="sp-c"><b>' + esc(c.author) + '</b> <span class="sp-t">' + esc(ago(c.created_at)) + '</span><div>' + esc(c.body).replace(/@(\w+)/g, '<span class="sp-m">@$1</span>') + '</div></div>'; }).join('') || '<div class="sp-note">No comments yet.</div>') + '</div>' +
      '<textarea data-f="body" rows="2" maxlength="5000" placeholder="Comment. Type @Brad to mention."></textarea><button type="button" class="primary" data-act="post">Comment</button></div>';
  }
  function popupHtml(rec) {
    KEYS[rec.key] = rec;
    return '<div class="pp"><h3>' + esc(rec.title) + '</h3>' + rec.lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') +
      (rec.c && window.ABChecks ? ABChecks.html(DATA && DATA.crit, rec.c, rec.an, rec.hn) : '') +
      (rec.note ? '<div><i>' + esc(rec.note) + '</i></div>' : '') +
      '<div class="k">' + (rec.own ? rec.own.map(function (l) { return '<div>' + (typeof l === 'string' ? esc(l) : esc(l.t) + ' <a target="_blank" rel="noopener" href="' + esc(l.u) + '">&#8599;</a>') + '</div>'; }).join('') : 'Owner / assessed value: not in this lookup') + '<div>Last sale: not in free data</div></div>' +
      '<div><a target="_blank" rel="noopener" href="' + gmaps(rec.lat, rec.lon) + '">Google Maps</a> · <a target="_blank" rel="noopener" href="' + earth(rec.lat, rec.lon) + '">Google Earth</a></div>' + reviewBox(rec) + '</div>';
  }
  function gradeOf(rec) { var s = siteFor(rec); return s && s.grade ? s.grade : ''; }
  function styleTop(f) { var p = f.properties, g = gradeOf({ key: p.site_id, apns: apnList(p.apns) }); return g ? { color: '#000', opacity: 1, weight: 4, fillOpacity: .3, fillColor: CLS[p.role], dashArray: null } : { color: CLS[p.role], opacity: 1, weight: 2.5, fillOpacity: .25, dashArray: p.role === 'excl' ? '4 4' : '5 4' }; }
  function stylePool(f) { var p = f.properties, g = gradeOf({ key: apnList(p.apns)[0] || '', apns: apnList(p.apns) }), c = (p.ax || p.overall_status === 'Likely ineligible') ? '#4b5563' : (p.overall_status === 'Eligible' ? CLS.E : CLS.F); return g ? { color: '#000', opacity: 1, weight: 3, fillColor: c, fillOpacity: .35, dashArray: null } : { color: c, opacity: 1, weight: .8, fillColor: c, fillOpacity: .2, dashArray: '3 3' }; }
  function restyle() { layers.top.setStyle(styleTop); layers.pool.setStyle(stylePool); drawBadges(); }
  function drawBadges() {
    badgeLayer.clearLayers(); var seen = {};
    sites.forEach(function (s) {
      if (!s.grade || s.archived_at) return; var ll = null;
      var t = DATA.sites.features.find(function (f) { return 'RV-' + f.properties.site_id === s.code; });
      if (t) ll = [t.properties.lat, t.properties.lon]; else { var a = apnList(s.apn_text)[0]; if (a && apnIndex[a]) ll = apnIndex[a]; }
      if (ll && !seen[s.code]) { seen[s.code] = 1; L.marker(ll, { interactive: false, icon: L.divIcon({ className: '', html: '<div class="badge">' + esc(s.grade === 'Pass' ? 'P' : s.grade) + '</div>', iconSize: [20, 20] }) }).addTo(badgeLayer); }
    });
  }
  function refreshAll() {
    restyle();
    var pp = document.querySelector('.leaflet-popup .revbox'); if (!pp) return;
    var act = document.activeElement; if (act && pp.contains(act) && /TEXTAREA|INPUT|SELECT/.test(act.tagName)) return;
    var rec = KEYS[pp.getAttribute('data-key')]; if (rec) pp.outerHTML = reviewBox(rec);
  }
  function startMap() {
    document.getElementById('map').style.paddingTop = '0';
    map = L.map('map', { preferCanvas: true, zoomControl: true }).setView([33.65, -117.20], 10);
    if (window.ABChecks) ABChecks.hookPopupClass(map);
    var osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: 'OSM' }).addTo(map);
    var sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, attribution: 'Esri World Imagery' });
    L.control.layers({ 'Street': osm, 'Aerial': sat }, null, { position: 'bottomright' }).addTo(map);
    DATA.pool.features.forEach(function (f) { if ((+f.properties.acres || 0) < 0.01) return; var a = apnList(f.properties.apns)[0]; var g = f.geometry; if (a && g) { var c = g.coordinates; while (Array.isArray(c[0])) c = c[0]; apnIndex[a] = [c[1], c[0]]; } });
    layers.pool = L.geoJSON(DATA.pool, { filter: function (f) { return (+f.properties.acres || 0) >= 0.01; }, style: stylePool, bubblingMouseEvents: false, onEachFeature: function (f, l) { l.bindPopup(function () { var c = l.getBounds().getCenter(); return popupHtml(recFromPool(f.properties, c)); }, { maxWidth: 340, autoPan: true, autoPanPaddingTopLeft: [10, 50] }); } });
    var topMarks = L.layerGroup(); layers.marks = topMarks;
    layers.top = L.geoJSON(DATA.sites, { style: styleTop, bubblingMouseEvents: false, onEachFeature: function (f, l) {
      var p = f.properties; l.bindPopup(function () { return popupHtml(recFromTop(p)); }, { maxWidth: 340, autoPan: true, autoPanPaddingTopLeft: [10, 50] });
      if (p.role === 'top') L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<span class="rk">' + p.rank + '</span>' }) }).addTo(topMarks).bindPopup(function () { return popupHtml(recFromTop(p)); }, { maxWidth: 340, autoPan: true, autoPanPaddingTopLeft: [10, 50] });
    } });
    layers.built = L.layerGroup(DATA.built.map(function (r) { var rec = { key: apnList(r[0])[0] || 'B' + r[4], apns: apnList(r[0]), kind: 'built', title: 'Built-out eligible site (footprint proxy)', acres: r[3], zone: r[1], juris: '', lat: r[4], lon: r[5], lines: ['APN ' + r[0], r[3] + ' ac · zone ' + r[1], (r[2] === 'E' ? 'Eligible' : 'Eligible w/ flags') + ' but built-out by footprint proxy: confirm on aerial'], note: '' };
      return L.circleMarker([r[4], r[5]], { radius: 4, color: '#555', weight: 1, fillOpacity: .5 }).bindPopup(function () { return popupHtml(rec); }, { maxWidth: 340, autoPan: true, autoPanPaddingTopLeft: [10, 50] }); }));
    badgeLayer = L.layerGroup().addTo(map); lookupLayer = L.layerGroup().addTo(map);
    layers.pool.addTo(map); layers.top.addTo(map); topMarks.addTo(map);
    restyle(); filterPanel();
    map.on('click', function (e) { if (map.getZoom() >= 16) lookup(e.latlng); else setState('Zoom in to level 16+ and click any parcel to look it up'); });
    popupDelegates(); deepLink(); window.addEventListener('hashchange', deepLink);
  }
  function filterPanel() {
    var d = document.createElement('div'); d.id = 'fpanel';
    d.innerHTML = '<h4>Layers &amp; filters <span id="fp-toggle">hide</span></h4><div id="fp-body">' +
      '<label><input type="checkbox" data-l="top" checked><span class="sw" style="background:#e00000"></span>Top 15 + excluded at check</label>' +
      '<label><input type="checkbox" data-l="E" checked><span class="sw" style="background:#1a9850"></span>Eligible (not built-out)</label>' +
      '<label><input type="checkbox" data-l="F" checked><span class="sw" style="background:#fdae61"></span>Eligible w/ flags (not built-out)</label>' +
      '<label><input type="checkbox" data-l="AX" checked><span class="sw" style="background:#4b5563"></span>Excluded: airport / critical habitat / statutory fail (not ranked)</label>' +
      '<label><input type="checkbox" data-l="built"><span class="sw" style="background:#999"></span>Built-out eligible sites &ge;0.5 ac</label>' +
      '<label><input type="checkbox" data-l="rev"> Reviewed only (grade set)</label>' +
      '<div class="note">Reviewed = thick black outline + badge. Unreviewed = dashed. Click any parcel at zoom 16+ for live parcel lookup (RCA parcel layer) and screening result (CAL FIRE, MSHCP conserved land etc. = Likely ineligible with reasons).<br>Owner mailing address, absentee flag and assessed land / improvement values: County Assessor via County GIS open data (2026-12-01); owner names: pulled by browser from the County parcel layer for the top-15 APNs (2026-12-10); other parcels show a County lookup link. Unincorporated zoning = County Planning layer (2026-11-28). Screen run 2026-12-10 (rules v2). MSHCP criteria cells = FLAG.</div></div>';
    document.body.appendChild(d); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    document.getElementById('fp-toggle').onclick = function () { var b = document.getElementById('fp-body'); b.style.display = b.style.display === 'none' ? '' : 'none'; this.textContent = b.style.display === 'none' ? 'show' : 'hide'; };
    d.addEventListener('change', applyFilters);
  }
  function applyFilters() {
    var v = {}; document.querySelectorAll('#fpanel [data-l]').forEach(function (c) { v[c.getAttribute('data-l')] = c.checked; });
    function set(l, on) { if (on && !map.hasLayer(l)) map.addLayer(l); if (!on && map.hasLayer(l)) map.removeLayer(l); }
    set(layers.top, v.top); set(layers.marks, v.top); set(layers.built, v.built);
    layers.pool.eachLayer(function (l) { var p = l.feature.properties, ok = ((p.ax || p.overall_status === 'Likely ineligible') ? v.AX : (p.overall_status === 'Eligible' ? v.E : v.F)) && (!v.rev || gradeOf({ key: apnList(p.apns)[0] || '', apns: apnList(p.apns) })); l.setStyle(ok ? stylePool(l.feature) : { opacity: 0, fillOpacity: 0, interactive: false }); if (l._path) l._path.style.pointerEvents = ok ? '' : 'none'; if (!ok) l.options.interactive = false; else l.options.interactive = true; });
    layers.top.eachLayer(function (l) { var hide = v.rev && !gradeOf({ key: l.feature.properties.site_id, apns: apnList(l.feature.properties.apns) }); l.setStyle(hide ? { opacity: 0, fillOpacity: 0 } : styleTop(l.feature)); if (l._path) l._path.style.pointerEvents = hide ? 'none' : ''; l.options.interactive = !hide; });
  }
  /* live Riverside parcel lookup (RCA parcel info layer) for any parcel, screened or not */
  async function lookup(ll, apn) {
    try {
      var dd = digits(apn), fm = dd.length === 9 ? dd.slice(0, 3) + '-' + dd.slice(3, 6) + '-' + dd.slice(6) : dd;
      var q = apn ? 'where=' + encodeURIComponent("apn = '" + dd + "'") : 'geometry=' + ll.lng + ',' + ll.lat + '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects';
      var r = await (await fetch(RCAGIS + '?f=geojson&outSR=4326&returnGeometry=true&outFields=apn,situs_street,situs_city,class_code,geo_acreage,criteria_cell,mail_street,mail_city&' + q)).json();
      var f = r.features && r.features[0]; if (!f) { setState('No parcel found there'); return; }
      var pr = f.properties, d = digits(pr.apn), out = OUT[d];
      lookupLayer.clearLayers(); var gl = L.geoJSON(f, { style: { color: '#2563eb', weight: 3, fillOpacity: .1 }, interactive: false }).addTo(lookupLayer);
      var b = gl.getBounds().getCenter();
      var res = out ? ['Screen result: LIKELY INELIGIBLE (' + (out[3] || 0) + ' flags)', 'Zone ' + (out[0] || '?') + (out[1] ? ' · GP ' + out[1] : '')].concat(out[2].map(function (t) { return 'FAIL ' + t; })) : (apnIndex[d] ? ['Screen result: eligible-pool parcel (see colored polygon)'] : ['Not in the screened result set: built-out, non-residential, or filtered out upstream. Not checked.']);
      var rec = { key: d, apns: [d], kind: 'lookup', title: 'Parcel ' + fm9(d), addr: pr.situs_street || '', zone: out ? out[0] : '', juris: '', lat: b.lat, lon: b.lng, acres: null,
        lines: [(pr.situs_street ? pr.situs_street + (pr.situs_city ? ', ' + pr.situs_city : '') : '(no situs address)'), 'Assessor class: ' + (pr.class_code || 'n/a') + (pr.geo_acreage ? ' · ' + (+pr.geo_acreage).toFixed(2) + ' ac' : ''), (pr.criteria_cell ? 'MSHCP criteria cell ' + pr.criteria_cell : 'Not in an MSHCP criteria cell'), '(RCA parcel info layer, live)'].concat(res), own: [{ t: 'Owner: not in free download, County lookup', u: CTYLAYER }].concat(pr.mail_street ? ['Mailing address: ' + pr.mail_street + (pr.mail_city ? ', ' + pr.mail_city : '')] : []), note: '' };
      L.popup({ maxWidth: 340, autoPan: true, autoPanPaddingTopLeft: [10, 50] }).setLatLng(b).setContent(popupHtml(rec)).openOn(map);
    } catch (e) { console.warn('lookup', e); setState('Parcel lookup failed: ' + (e.message || 'error')); }
  }
  /* Deep links (2026-12-16): ?site=ID or #site=ID opens that site's popup; ?apn=... / #apn=... now also opens the popup. */
  function dlParam(name) {
    var re = new RegExp('[#&?]' + name + '=([^&#]+)', 'i'), m = re.exec(location.hash || '') || re.exec(location.search || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1]).trim(); } catch (e) { return m[1].trim(); }
  }
  function dlFind(group, pred) {
    var hit = null;
    if (group && group.eachLayer) group.eachLayer(function (l) { if (!hit && l.feature && pred(l.feature.properties || {})) hit = l; });
    return hit;
  }
  function dlOpen(layer) {
    if (!layer) return false;
    var b = layer.getBounds && layer.getBounds();
    if (b && b.isValid && b.isValid()) map.fitBounds(b, { maxZoom: 18, padding: [40, 40] });
    else if (layer.getLatLng) map.setView(layer.getLatLng(), 18);
    setTimeout(function () { try { if (!map.hasLayer(layer)) layer.addTo(map); layer.openPopup(); } catch (e) { console.warn('deep link popup', e); } }, 350);
    return true;
  }
  function deepLink() {
    var sid = dlParam('site'), ap = dlParam('apn'), a = digits(ap), layer = null;
    /* bugfix 2026-12-19: keep each APN of a combined "a;b" link (digits() alone joins them into one number). */
    var aq = String(ap || '').split(/[,;]/).map(digits).filter(function (x) { return x; }), aqj = aq.join('');
    /* bugfix2 2026-12-19: also match PID-style / 13+ digit parcel IDs (OC parcels with no APN). */
    function dlApnHit(p) { var L = apnList(p.apns).concat(String(p.apns || '').split(/[,;]/).map(digits).filter(function (x) { return x.length > 12; })); if (L.indexOf(a) >= 0 || aq.some(function (x) { return L.indexOf(x) >= 0; })) return true; return aq.length > 1 && digits(p.apns) === aqj; }
    if (!sid && !a) return;
    if (sid) layer = dlFind(layers.top, function (p) { return String(p.site_id).toUpperCase() === sid.toUpperCase(); });
    /* AA-21: an #apn= / ?apn= link opens the parcel's own popup (pool layer) before any site that contains it. */
    if (!layer && a && !sid) layer = dlFind(layers.pool, function (p) { return dlApnHit(p); });
    if (!layer && a) layer = dlFind(layers.top, function (p) { return dlApnHit(p); });
    if (!layer && a) layer = dlFind(layers.pool, function (p) { return dlApnHit(p); });
    if (dlOpen(layer)) return;
    if (!a) { setState('Deep link: site ' + sid + ' not found on this map'); return; }
    if (apnIndex[a]) { map.setView(apnIndex[a], 18); return; }
    var t = DATA.sites.features.find(function (f) { return apnList(f.properties.apns).indexOf(a) >= 0; });
    if (t) { map.setView([t.properties.lat, t.properties.lon], 17); return; }
    map.setView([33.75, -117.30], 16); lookup(null, a);
  }

  /* ---------- review box events ---------- */
  function popupDelegates() {
    var root = document.getElementById('map');
    root.addEventListener('change', async function (ev) {
      var el = ev.target, box = el.closest && el.closest('.revbox'); if (!box || !el.getAttribute('data-f') || el.getAttribute('data-f') === 'body') return;
      var rec = KEYS[box.getAttribute('data-key')]; var f = el.getAttribute('data-f'), v = el.value || null; if (f === 'status' && v === 'New') v = null;
      try { setState('Saving...'); var s = await ensureSite(rec, {}); var patch = {}; patch[f] = v; var r = await sb.from('sites').update(patch).eq('id', s.id).select().single(); if (r.error) throw r.error; upsert(sites, r.data); rebuild(); restyle(); setState('All changes saved · shared with the portal'); }
      catch (e) { console.warn(e); setState('Could not save: ' + (e.message || 'error')); }
    });
    root.addEventListener('click', async function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-act]'); if (!b) return; var box = b.closest('.revbox'); if (!box) return; var rec = KEYS[box.getAttribute('data-key')];
      try {
        if (b.getAttribute('data-act') === 'flag') { var s = await ensureSite(rec, {}); var r = await sb.from('sites').update({ flagged: !s.flagged }).eq('id', s.id).select().single(); if (r.error) throw r.error; upsert(sites, r.data); rebuild(); box.outerHTML = reviewBox(rec); }
        else if (b.getAttribute('data-act') === 'post') {
          var ta = box.querySelector('[data-f=body]'), body = (ta.value || '').trim(); if (!body) return; b.disabled = true;
          var s2 = await ensureSite(rec, {}); var mentions = members.filter(function (m) { return new RegExp('@' + m.display_name + '\\b', 'i').test(body); }).map(function (m) { return m.display_name; });
          var ins = await sb.from('comments').insert({ entity_type: 'site', entity_id: s2.id, body: body, mentions: mentions, source: 'map' }).select().single(); if (ins.error) throw ins.error; comments.push(ins.data); box.outerHTML = reviewBox(rec);
        }
        setState('All changes saved · shared with the portal');
      } catch (e) { console.warn(e); setState('Could not save: ' + (e.message || 'error')); b.disabled = false; }
    });
  }
  sb.auth.onAuthStateChange(function (ev, session) { setTimeout(function () { onSession(session); }, 0); });
  sb.auth.getSession().then(function (r) { if (!r.data.session) gateLogin(); });
  window.__rv = { sb: sb, get map() { return map; }, get data() { return DATA; }, lookup: lookup };
})();
