/* AB 1751 per-criterion checks list for the county maps (OC, Bay, Contra Costa, Riverside) + airport plan overlay.
   Every criterion shows PASS / FLAG / FAIL / NOT CHECKED. On phones the popup scrolls (max-height + overflow), and the
   zoom buttons / Layers panel hide while a popup is open so nothing covers the list. Added 2026-12-10. */
(function () {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var CN = { P: 'PASS', F: 'FLAG', X: 'FAIL', N: 'NOT CHECKED' };
  var css = '.abck{margin:6px 0 4px;border-top:1px solid #e5e7eb;padding-top:4px}.abck h4{margin:2px 0 4px;font-size:13px}' +
    '.abck .cnt{font-weight:normal;color:#555;font-size:12px}.abck table{border-collapse:collapse;width:100%;font-size:12px;table-layout:fixed}' +
    '.abck td{border-bottom:1px solid #f0f0f0;padding:3px 2px;vertical-align:top;word-wrap:break-word;overflow-wrap:anywhere}.abck td.s{width:86px;font-weight:600;text-align:right}' +
    '.abck .P{color:#15803d}.abck .F{color:#b45309}.abck .X{color:#b91c1c}.abck .N{color:#6b7280}.abck .ref{color:#888;font-size:11px}.abck td.an{font-weight:normal;color:#374151;font-size:12px;text-align:left;padding:0 2px 5px}' +
    '.abck tr.hl td{background:#fff7ed}.abck tr.hx td{background:#fef2f2}' +
    '@media (max-width:767px){.leaflet-popup-content{max-height:calc(100vh - var(--bh,30px) - 96px)!important;max-height:calc(100dvh - var(--bh,30px) - 96px)!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;width:calc(100vw - 60px)!important;max-width:calc(100vw - 60px)!important;box-sizing:border-box}' +
    '.leaflet-popup-content-wrapper{max-width:calc(100vw - 16px)!important}' +
    'body.pp-open .leaflet-control-zoom,body.pp-open .leaflet-control-layers,body.pp-open #fpanel{display:none!important}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function html(crit, c, an, hn) {
    if (!crit || !c) return '<div class="abck"><h4>AB 1751 checks</h4><div class="N">Per-criterion results not in this map version.</div></div>';
    var n = { X: 0, F: 0, N: 0, P: 0, W: 0 }, rows = '';
    crit.forEach(function (k, i) {
      var rawS = c.charAt(i) || 'N';
      var isSlopeFeas = (k[0] === 'slope_3dep' && (rawS === 'X' || rawS === 'F'));
      var s = isSlopeFeas ? 'F' : rawS;
      if (isSlopeFeas) n.W += 1; else n[s] = (n[s] || 0) + 1;
      var lbl = isSlopeFeas ? 'WARNING' : CN[s];
      var cls = s === 'X' ? 'hx' : s === 'F' ? 'hl' : '', note = (k[0] === 'coastal' && (s === 'F' || s === 'X')) ? '<tr class="' + cls + '"><td colspan="2" class="an">Inside the Coastal Zone: a coastal development permit (CDP) would be needed.</td></tr>' : (k[0] === 'airport' && an) ? '<tr class="' + cls + '"><td colspan="2" class="an">' + esc(an) + '</td></tr>' : (k[0] === 'habitat' && hn && (s === 'F' || s === 'X')) ? '<tr class="' + cls + '"><td colspan="2" class="an">' + esc(hn) + '</td></tr>' : '';
      rows += '<tr class="' + cls + '"><td>' + esc(k[1]) + '<div class="ref">' + esc(k[2] || '') + '</div></td><td class="s ' + s + '">' + lbl + '</td></tr>' + note;
    });
    var wStr = n.W ? ' · ' + n.W + ' slope warning' : '';
    return '<div class="abck"><h4>AB 1751 checks (' + crit.length + ') <span class="cnt">' + n.X + ' fail · ' + n.F + ' flag' + wStr + ' · ' + n.N + ' not checked · ' + n.P + ' pass</span></h4><table>' + rows + '</table></div>';
  }
  var COL = { 3: '#dc2626', 2: '#ea580c', 1: '#ca8a04', 0.5: '#7c3aed' };
  var cache = {};
  function airportLayer(map, county, on) {
    if (!map || !window.L) return;
    var c = cache[county];
    if (!on) { if (c && c.layer && map.hasLayer(c.layer)) map.removeLayer(c.layer); return; }
    if (c && c.layer) { if (!map.hasLayer(c.layer)) c.layer.addTo(map); return; }
    if (c && c.loading) return;
    cache[county] = { loading: true };
    fetch('../common/airports/' + county + '.json?v=1').then(function (r) { return r.json(); }).then(function (g) {
      var lyr = window.L.geoJSON(g, { interactive: true, bubblingMouseEvents: true,
        style: function (f) { var l = f.properties.l, col = COL[l] || '#7c3aed'; return { color: col, weight: l >= 1 ? 1.5 : 1, fillColor: col, fillOpacity: l >= 3 ? 0.18 : l >= 2 ? 0.12 : l >= 1 ? 0.08 : 0, dashArray: l < 1 ? '4 4' : null }; },
        onEachFeature: function (f, l) { l.bindTooltip(esc(f.properties.n), { sticky: true }); } });
      cache[county] = { layer: lyr }; lyr.addTo(map); if (lyr.bringToBack) lyr.bringToBack();
    }).catch(function (e) { cache[county] = null; console.warn('airport overlay', e); });
  }
  function hookPopupClass(map) {
    map.on('popupopen', function () { document.body.classList.add('pp-open'); });
    map.on('popupclose', function () { setTimeout(function () { if (!document.querySelector('.leaflet-popup')) document.body.classList.remove('pp-open'); }, 0); });
  }
  window.ABChecks = { html: html, airportLayer: airportLayer, hookPopupClass: hookPopupClass };
})();
