/* Owner / assessor info for the shared screening maps (San Diego, Orange, San Mateo, Santa Clara, Contra Costa).
   Everything is looked up live, by APN, from each county's own free public GIS service when a popup opens (nothing is stored in the map data):
     San Diego   County PDS "Assessor Parcels" layer: owner name, mailing address, owner-occupied flag, assessed land / improvements, last deed date
     San Mateo   County ACTIVE_PARCELS_APN layer: owner name(s) (COMBINEDOWNERNAMES)
     Santa Clara County publishes no owner name or values in its public GIS (Assessor search shows mailing address only, by hand)
     Contra Costa  County CCMAP assessment parcels: owner MAILING address (no name published), assessed land / improvements, last deed date
     Orange      OC Treasurer-Tax Collector secured-tax layer: assessed land / improvements (owner name is not published)
   If a county service is unreachable the popup says so and keeps working. Mark: window.OwnerInfo. */
(function () {
  'use strict';
  var CACHE = {};
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(v) { return v == null || v === '' || !isFinite(+v) ? 'n/a' : '$' + Math.round(+v).toLocaleString('en-US'); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function titleCase(s) { return clean(s).toLowerCase().replace(/\b([a-z])/g, function (m) { return m.toUpperCase(); }).replace(/\b(Llc|Lp|Llp|Inc|Tr|Ii|Iii|Iv|Nv|Ca|Tx|Po)\b/g, function (m) { return m.toUpperCase(); }); }

  var SD = 'https://gis-public.sandiegocounty.gov/arcgis/rest/services/PDS/PDS_Layers/MapServer/0/query';
  var SM = 'https://gis.smcgov.org/maps/rest/services/Common/ACTIVE_PARCELS_APN/MapServer/0/query';
  var CC = 'https://gis.cccounty.us/arcgis/rest/services/CCMAP/Assessment_Parcels_ArcPro/MapServer/0/query';
  var OC = 'https://ocgis.com/arcpub/rest/services/Treasurer_Tax_Collector/TTC_Final/MapServer/0/query';

  function q(url, where, fields) {
    var key = url + '|' + where;
    if (CACHE[key]) return CACHE[key];
    var u = url + '?f=json&returnGeometry=false&outFields=' + encodeURIComponent(fields) + '&where=' + encodeURIComponent(where);
    CACHE[key] = fetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error.message || 'query error');
      return (j.features || []).map(function (f) { return f.attributes; });
    });
    CACHE[key].catch(function () { delete CACHE[key]; });
    return CACHE[key];
  }
  function inList(vals) { return '(' + vals.map(function (v) { return "'" + String(v).replace(/'/g, "''") + "'"; }).join(',') + ')'; }
  function mmyy(s) { s = String(s || ''); if (/^\d{6}$/.test(s)) return s.slice(0, 2) + '/' + (+s.slice(4) > 30 ? '19' : '20') + s.slice(4); return s ? s : ''; }

  /* ---- adapters: each returns [{ group key, lines[] , n parcels }] ---- */
  function groupRows(rows, keyFn) {
    var g = {}, order = [];
    rows.forEach(function (r) { var k = keyFn(r); if (!g[k]) { g[k] = []; order.push(k); } g[k].push(r); });
    return order.map(function (k) { return g[k]; });
  }
  function sdLines(rows) {
    if (!rows.length) return ['Owner: not found in the County Assessor parcel layer for these APNs'];
    var out = [], groups = groupRows(rows, function (r) { return clean(r.OWN_NAME1) + '|' + clean(r.OWN_NAME2) + '|' + clean(r.OWN_ADDR1); });
    if (groups.length > 1) out.push(groups.length + ' different owners across ' + rows.length + ' parcels:');
    groups.slice(0, 6).forEach(function (g) {
      var r = g[0], nm = [clean(r.OWN_NAME1), clean(r.OWN_NAME2)].filter(Boolean).join(' / ');
      var mail = [clean(r.OWN_ADDR1), clean(r.OWN_ADDR2), clean(r.OWN_ADDR3), clean(r.OWN_ADDR4)].filter(Boolean).join(', ') + (r.OWN_ZIP ? ' ' + String(r.OWN_ZIP).replace(/^(\d{5})(\d{4})$/, '$1-$2') : '');
      var land = 0, imp = 0; g.forEach(function (x) { land += +x.ASR_LAND || 0; imp += +x.ASR_IMPR || 0; });
      var occ = String(r.OWNEROCC || '').toUpperCase();
      out.push('<b>Owner: ' + esc(titleCase(nm) || 'name not on file') + '</b>' + (groups.length > 1 || g.length > 1 ? ' (' + g.length + ' parcel' + (g.length > 1 ? 's' : '') + ')' : ''));
      if (mail.trim()) out.push('Mailing address: ' + esc(titleCase(mail)));
      out.push((occ === 'N' ? 'Absentee owner (not owner-occupied)' : occ === 'Y' ? 'Owner-occupied' : 'Owner-occupied: n/a') + ' · assessed land ' + money(land) + ' · improvements ' + money(imp) + (r.DOCDATE ? ' · last deed recorded ' + esc(mmyy(r.DOCDATE)) : '') + ' <span class="sp-note">(Prop 13 base-year values, not market)</span>');
    });
    if (groups.length > 6) out.push('+' + (groups.length - 6) + ' more owners (see the County Assessor)');
    return out;
  }
  function smLines(rows) {
    if (!rows.length) return ['Owner: not found in the San Mateo County parcel layer for these APNs'];
    var names = groupRows(rows, function (r) { return clean(r.COMBINEDOWNERNAMES); }), out = [];
    if (names.length > 1) out.push(names.length + ' different owners across ' + rows.length + ' parcels:');
    names.slice(0, 6).forEach(function (g) { out.push('<b>Owner: ' + esc(titleCase(g[0].COMBINEDOWNERNAMES) || 'name not on file') + '</b>' + (names.length > 1 || g.length > 1 ? ' (' + g.length + ' parcel' + (g.length > 1 ? 's' : '') + ')' : '')); });
    out.push('<span class="sp-note">Mailing address, assessed values and last sale are not in San Mateo County\u2019s free GIS.</span>');
    return out;
  }
  function ccLines(rows) {
    if (!rows.length) return ['Owner mailing address: not found in the Contra Costa assessment layer for these APNs'];
    function mail(r) { return clean([clean(r.N_STR_NBR), clean(r.N_STR_NM), clean(r.N_STR_SUF), clean(r.N_APT_NBR)].filter(Boolean).join(' ') + ', ' + clean(r.N_CTY_ST) + ' ' + (r.N_ZIP || '')).replace(/^,\s*/, ''); }
    function situs(r) { return clean([r.S_STR_NBR, r.S_STR_NM, r.S_STR_SUF].filter(Boolean).join(' ')); }
    var groups = groupRows(rows, mail), out = [];
    out.push('<b>Owner name:</b> not published (the Contra Costa Assessor does not post owner names)');
    if (groups.length > 1) out.push(groups.length + ' different owner mailing addresses across ' + rows.length + ' parcels:');
    else if (rows.length > 1) out.push('All ' + rows.length + ' parcels share one mailing address (likely one owner)');
    groups.slice(0, 6).forEach(function (g) {
      var r = g[0], land = 0, imp = 0; g.forEach(function (x) { land += +x.LAND_VALUE || 0; imp += +x.IMP_VAL || 0; });
      var m = mail(r), same = clean(r.N_STR_NBR) && clean(r.S_STR_NBR) && clean(r.N_STR_NBR) === clean(r.S_STR_NBR) && clean(r.N_STR_NM).toUpperCase() === clean(r.S_STR_NM).toUpperCase();
      out.push('Owner mailing address: ' + esc(titleCase(m)) + (groups.length > 1 ? ' (' + g.length + ' parcel' + (g.length > 1 ? 's' : '') + ')' : ''));
      out.push((same ? 'Mailing address = site address (owner-occupied likely)' : 'Mailing address differs from the parcel (possible absentee owner)') + ' · assessed land ' + money(land) + ' · improvements ' + money(imp) + (r.C_DED_DateStr ? ' · last deed recorded ' + esc(r.C_DED_DateStr) : '') + ' <span class="sp-note">(Prop 13 base-year values, not market)</span>');
    });
    return out;
  }
  function ocLines(rows) {
    var out = ['<b>Owner name:</b> not published (Orange County does not post owner names in free data)'];
    if (!rows.length) { out.push('Assessed values: not found for these APNs'); return out; }
    var land = 0, imp = 0, dq = false; rows.forEach(function (x) { land += +x.alv || 0; imp += +x.aiv || 0; if (+x.Delinquent) dq = true; });
    out.push('Assessed land ' + money(land) + ' · improvements ' + money(imp) + (rows.length > 1 ? ' (' + rows.length + ' parcels)' : '') + (dq ? ' · <b>tax-delinquent parcel</b>' : '') + ' <span class="sp-note">(OC Treasurer-Tax Collector secured roll; Prop 13 base-year values, not market)</span>');
    return out;
  }
  function fmtOC(d) { return d.length === 8 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : d; }

  /* county: 'sd' | 'oc' | 'bay' | 'cc'; apns: array or delimited string */
  function load(county, apns) {
    var list = (Array.isArray(apns) ? apns : String(apns || '').split(/[,;\s]+/)).map(digits).filter(function (a) { return a.length >= 7; });
    list = list.filter(function (a, i) { return list.indexOf(a) === i; }).slice(0, 40);
    if (!list.length) return Promise.resolve(['Owner: no APN on this feature']);
    if (county === 'sd') return q(SD, 'APN IN ' + inList(list), 'APN,OWN_NAME1,OWN_NAME2,OWN_ADDR1,OWN_ADDR2,OWN_ADDR3,OWN_ADDR4,OWN_ZIP,ASR_LAND,ASR_IMPR,DOCDATE,OWNEROCC').then(sdLines);
    if (county === 'cc') return q(CC, 'APN IN ' + inList(list), 'APN,S_STR_NBR,S_STR_NM,S_STR_SUF,N_STR_NBR,N_STR_NM,N_STR_SUF,N_APT_NBR,N_CTY_ST,N_ZIP,LAND_VALUE,IMP_VAL,C_DED_DateStr').then(ccLines);
    if (county === 'oc') return q(OC, 'AssessmentNo IN ' + inList(list.map(fmtOC)), 'AssessmentNo,alv,aiv,Delinquent').then(ocLines);
    if (county === 'bay') {
      var sm = list.filter(function (a) { return a.length === 9; }), scc = list.filter(function (a) { return a.length === 8; });
      var p = sm.length ? q(SM, 'APN IN ' + inList(sm), 'APN,COMBINEDOWNERNAMES').then(smLines) : Promise.resolve([]);
      return p.then(function (l) {
        if (scc.length) l = l.concat(['<b>Owner (Santa Clara County parcel' + (scc.length > 1 ? 's' : '') + '):</b> name not published. The County Assessor shows the <a target="_blank" rel="noopener" href="https://asr.santaclaracounty.gov/online-services/property-search/searching-records-buying-maps">mailing address by APN</a> (no bulk or API access).']);
        return l;
      });
    }
    return Promise.resolve([]);
  }

  /* Fill every <div class="own-slot" data-county data-apns> as popups render. */
  function fill(el) {
    if (!el || el._ownDone) return; el._ownDone = 1;
    var county = el.getAttribute('data-county'), apns = el.getAttribute('data-apns');
    el.innerHTML = '<div class="sp-note">Looking up owner / assessor record\u2026</div>';
    load(county, apns).then(function (lines) {
      el.innerHTML = lines.map(function (l) { return '<div>' + l + '</div>'; }).join('');
    }, function (err) {
      el.innerHTML = '<div class="sp-note">Owner lookup is unavailable right now (' + esc(err && err.message || 'network') + '). Try again by reopening the popup.</div>';
      el._ownDone = 0;
    });
  }
  function scan(root) { if (root && root.querySelectorAll) { var n = root.querySelectorAll('.own-slot'); for (var i = 0; i < n.length; i++) fill(n[i]); if (root.classList && root.classList.contains('own-slot')) fill(root); } }
  function start() {
    scan(document);
    new MutationObserver(function (ms) { ms.forEach(function (m) { for (var i = 0; i < m.addedNodes.length; i++) if (m.addedNodes[i].nodeType === 1) scan(m.addedNodes[i]); }); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.OwnerInfo = { load: load, fill: fill, slotHtml: function (county, apns) { return '<div class="k own-slot" style="margin-top:6px;padding-top:4px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.4" data-county="' + county + '" data-apns="' + esc((Array.isArray(apns) ? apns : [apns]).join(',')) + '"></div>'; } };
})();
