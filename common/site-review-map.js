/* Site Review panel in map popups (all 5 maps). Reads/writes ONLY the portal's Supabase review tables
   (site_review_board, site_review_scores, site_review_overrides). Screening data stays read-only.
   Last write wins. The map itself is behind the member login gate; this panel renders only for a signed-in member. */
(function () {
  'use strict';
  var CFG = window.PORTAL_CONFIG || {};
  if (!window.supabase || !CFG.supabaseUrl) return;
  var sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  var path = location.pathname;
  var MP = /\/sync\//.test(path) ? 'sync' : /\/oc\//.test(path) ? 'oc' : /\/bay\//.test(path) ? 'bay' : /\/cc\//.test(path) ? 'cc' : /\/riverside\//.test(path) ? 'riverside' : '';
  var MARKETS = { sync: ['SD'], oc: ['OC'], bay: ['BAY'], cc: ['CC'], riverside: ['RV'] }[MP] || [];
  var SD_CRIT = ['zoning', 'min_density', 'sb79', 'mobilehome', 'urban_infill', 'lot_size', 'he_lower', 'existing_housing', 'farmland', 'wetlands', 'fire', 'hazardous', 'fault', 'flood_sfha', 'floodway', 'nccp', 'habitat', 'easement', 'historic', 'water', 'sewer', 'coastal', 'remnant', 'site_check', 'manual_history', 'airport'];
  var CN = { P: 'PASS', F: 'FLAG', X: 'FAIL', N: 'NOT CHECKED' };
  var me = null, members = ['Peter', 'Brad'], critKeys = MP === 'sync' ? SD_CRIT : null, marketRows = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function fmtTs(t) { if (!t) return ''; return new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' }) + ' PT'; }
  var css = '.srm{margin-top:8px;border:1px solid #c7d2fe;background:#f5f7ff;border-radius:6px;padding:6px 8px;font-size:12px}' +
    '.srm.pursue,.srm.keep{border-color:#16a34a;background:#f0fdf4}.srm.pass,.srm.kill{border-color:#dc2626;background:#fef2f2}.srm.check,.srm.dig{border-color:#eab308;background:#fefce8}' +
    '.srm .pin.on{color:#a16207;font-weight:600}' +
    '.srm h4{margin:0 0 4px;font-size:12.5px}.srm .g{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.srm label{display:inline-flex;gap:3px;align-items:center;font-size:12px}' +
    '.srm select,.srm textarea,.srm input{font:inherit;font-size:12px;border:1px solid #cbd5e1;border-radius:4px;padding:2px 4px;background:#fff}.srm textarea{width:100%;box-sizing:border-box}' +
    '.srm .o{color:#9a3412;font-size:11px}.srm .mut{color:#6b7280}.srm details{margin-top:4px}.srm table{border-collapse:collapse;width:100%}.srm td{padding:1px 3px;border-bottom:1px solid #e5e7eb}' +
    '.srm .st{font-size:11px;color:#6b7280;margin-top:3px}.srm a{font-size:11.5px}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  async function whoami() {
    try {
      var s = await sb.auth.getSession(); var sess = s.data && s.data.session;
      if (!sess) { me = null; return null; }
      var email = String(sess.user.email || '').toLowerCase();
      var r = await sb.from('members').select('email,display_name');
      if (r.error || !r.data) { me = null; return null; }
      members = r.data.map(function (m) { return m.display_name; });
      var m = r.data.find(function (x) { return String(x.email).toLowerCase() === email; });
      me = m ? m.display_name : null;
    } catch (e) { me = null; }
    loadPass();
    return me;
  }
  sb.auth.onAuthStateChange(function () { setTimeout(function () { whoami().then(refreshAll); }, 0); });

  async function rowsForMarket() {
    if (marketRows) return marketRows;
    var out = [], i = 0;
    for (;;) {
      var q = await sb.from('site_review_board').select('site_id,apns,rank,market').in('market', MARKETS).order('site_id').range(i, i + 999);
      if (q.error) throw q.error;
      out = out.concat(q.data || []);
      if (!q.data || q.data.length < 1000) break;
      i += 1000;
    }
    marketRows = out; return out;
  }
  async function findSites(box, popupEl) {
    var key = box ? (box.getAttribute('data-key') || box.getAttribute('data-revkey') || '') : '';
    if (key && !/^APN:/.test(key)) {
      var r = await sb.from('site_review_board').select('site_id,rank').eq('site_id', key);
      if (r.data && r.data.length) return r.data;
    }
    var txt = (box && box.parentNode ? box.parentNode.textContent : (popupEl.textContent || '')) || '';
    var apns = [], m, re = /\b\d{3}-\d{2,3}-\d{2,4}\b|\b\d{7,10}\b/g;
    while ((m = re.exec(txt)) && apns.length < 12) { var d = digits(m[0]); if (d.length >= 7 && apns.indexOf(d) < 0) apns.push(d); }
    if (/^APN:/.test(key)) apns.unshift(digits(key));
    if (!apns.length) return [];
    var rows = await rowsForMarket();
    var hits = rows.filter(function (r) {
      var list = String(r.apns || '').split(/[,;]/).map(digits);
      return apns.some(function (a) { return list.indexOf(a) >= 0; });
    });
    hits.sort(function (a, b) { return (a.rank == null ? 1e9 : a.rank) - (b.rank == null ? 1e9 : b.rank); });
    return hits.slice(0, 6);
  }
  async function loadSite(sid) {
    var r = await Promise.all([sb.from('site_review_board').select('*').eq('site_id', sid), sb.from('site_review_scores').select('*').eq('site_id', sid), sb.from('site_review_overrides').select('*').eq('site_id', sid)]);
    if (r[0].error) throw r[0].error;
    var row = r[0].data && r[0].data[0]; if (!row) return null;
    var scores = {}; (r[1].data || []).forEach(function (s) { scores[s.member] = s.score; });
    var ovr = {}; (r[2].data || []).forEach(function (o) { ovr[o.field] = o; });
    return { row: row, scores: scores, ovr: ovr };
  }
  var OLDCALL = { Keep: 'Pursue', Dig: 'Check', Kill: 'Pass' };
  function normCall(c) { return c ? (OLDCALL[c] || c) : null; }
  var CALLO = { Pursue: 'Pursue: going after it', Check: 'Check: needs an answer first', Pass: 'Pass: not for us' };
  function ov(c, f) { var o = c.ovr[f]; return o && o.value != null && o.value !== '' ? o : null; }
  function html(c, multi) {
    var r = c.row, sid = r.site_id;
    var eo = ov(c, 'eligibility'), so = ov(c, 'score'), ro = ov(c, 'rank');
    var vals = members.map(function (x) { return c.scores[x]; }).filter(function (x) { return x != null; });
    var avg = vals.length ? (vals.reduce(function (a, b) { return a + b; }, 0) / vals.length).toFixed(1) : '-';
    var screenElig = r.bucket === 'Top 20' ? 'Top 20 list' : (r.bucket || '');
    var call = normCall(r.call);
    var h = '<div class="srm ' + (call ? call.toLowerCase() : '') + '" data-sid="' + esc(sid) + '"><h4>Site Review &middot; ' + esc(sid) + ((r.rank != null || ro) ? ' &middot; screen rank ' + esc(ro ? ro.value : r.rank) : ' &middot; not ranked (excluded)') +
      (ro ? ' <span class="o">screen said ' + esc(r.rank == null ? 'excluded' : r.rank) + ' (' + esc(ro.updated_by) + ')</span>' : '') + '</h4>' +
      (multi ? '<div class="mut">This parcel belongs to more than one review site; each is shown.</div>' : '') +
      (r.bucket === 'Excluded' && r.excl_reason ? '<div class="o">Excluded: ' + esc(r.excl_reason) + '</div>' : '') +
      '<div class="g"><label title="' + esc(call ? CALLO[call] || '' : 'Pursue: going after it. Check: needs an answer first. Pass: not for us.') + '">Call <select data-srm="call"><option value="">-</option>' + ['Pursue', 'Check', 'Pass'].map(function (x) { return '<option title="' + esc(CALLO[x]) + '"' + (call === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></label>' +
      members.map(function (mn) {
        var cur = c.scores[mn];
        if (mn !== me) return '<span>' + esc(mn) + ': <b>' + (cur == null ? '-' : cur) + '</b></span>';
        return '<label>' + esc(mn) + ' (you) <select data-srm="score"><option value="">-</option>' + [1, 2, 3, 4, 5].map(function (n) { return '<option' + (cur === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>';
      }).join('') + '<span>Avg <b>' + avg + '</b></span>' +
      (call === 'Pursue' ? '<label title="Stage only matters once a site is Pursue">Stage <select data-srm="stage"><option value="">-</option>' + ['Reviewing', 'Owner contacted', 'In talks', 'LOI', 'Dead'].map(function (x) { return '<option' + (r.stage === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></label>' +
      '<label title="Owner: who is leading it">Owner <select data-srm="lead"><option value="">-</option>' + members.concat(r.lead && members.indexOf(r.lead) < 0 ? [r.lead] : []).map(function (x) { return '<option' + (r.lead === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') + '</div>' +
      '<div class="g" style="margin-top:4px"><label>Eligibility <select data-srm="ovr" data-f="eligibility" data-screen="' + esc(screenElig) + '"><option value="">screen: ' + esc(screenElig || 'n/a') + '</option>' +
      ['Eligible', 'Eligible w/ flags', 'Likely ineligible', 'Excluded'].map(function (x) { return '<option' + (eo && eo.value === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></label>' +
      (eo ? '<span class="o">screen said ' + esc(screenElig) + ' &middot; ' + esc(eo.updated_by) + ' ' + fmtTs(eo.updated_at) + '</span>' : '') +
      '<label>Score <input data-srm="ovr" data-f="score" data-screen="' + esc(r.screen_score == null ? '' : r.screen_score) + '" size="5" value="' + esc(so ? so.value : '') + '" placeholder="' + esc(r.screen_score == null ? '' : r.screen_score) + '"></label>' +
      (so ? '<span class="o">screen said ' + esc(r.screen_score) + ' &middot; ' + esc(so.updated_by) + '</span>' : '<span class="mut">screen: ' + esc(r.screen_score == null ? '-' : r.screen_score) + '</span>') +
      '<label>Screen rank <input data-srm="ovr" data-f="rank" data-screen="' + esc(r.rank == null ? '' : r.rank) + '" size="5" value="' + esc(ro ? ro.value : '') + '" placeholder="' + esc(r.rank == null ? 'excl.' : r.rank) + '"></label></div>' +
      '<div style="margin-top:4px"><label style="display:block">Notes<textarea data-srm="notes" rows="2">' + esc(r.notes || '') + '</textarea></label>' +
      '<label style="display:block">Next step<textarea data-srm="next_step" rows="1">' + esc(r.next_step || '') + '</textarea></label></div>' +
      critHtml(c) +
      '<div class="st"><span class="srm-st">' + (r.updated_by ? 'Last edited by ' + esc(r.updated_by) + ' at ' + fmtTs(r.updated_at) : 'No review edits yet') + '</span> &middot; <a href="' + esc((CFG.portalUrl || 'https://peterefritz-lab.github.io/partnership-portal/').replace(/#.*$/, '')) + '#/sites/review" target="_blank" rel="noopener">Open Site Review in portal &#8599;</a></div></div>';
    return h;
  }
  function critHtml(c) {
    var r = c.row, keys = critKeys, code = r.screen_checks;
    if (!keys || !code) return '';
    return '<details><summary>Override a check (screen value stays saved)</summary><table>' + keys.map(function (k, i) {
      var s = code.charAt(i) || 'N', o = ov(c, 'crit:' + k), cur = o ? o.value : CN[s];
      return '<tr><td>' + esc(k.replace(/_/g, ' ')) + '</td><td class="mut">screen: ' + CN[s] + '</td><td><select data-srm="ovr" data-f="crit:' + k + '" data-screen="' + CN[s] + '">' +
        ['PASS', 'FLAG', 'FAIL', 'NOT CHECKED'].map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select>' + (o ? ' <span class="o">' + esc(o.updated_by) + ' ' + fmtTs(o.updated_at) + '</span>' : '') + '</td></tr>';
    }).join('') + '</table></details>';
  }
  function setSt(panel, t) { var s = panel && panel.querySelector('.srm-st'); if (s) s.textContent = t; }

  async function fill(popupEl) {
    if (!popupEl) return;
    if (!me) await whoami();
    if (!me) return;
    var holder = popupEl.querySelector('.srm-holder');
    if (!holder) {
      holder = document.createElement('div'); holder.className = 'srm-holder';
      var box0 = popupEl.querySelector('.revbox');
      var host = (box0 && box0.parentNode) || popupEl.querySelector('.leaflet-popup-content') || popupEl;
      if (box0) host.insertBefore(holder, box0); else host.appendChild(holder);
    }
    if (holder.getAttribute('data-done')) return;
    holder.setAttribute('data-done', '1');
    holder.innerHTML = '<div class="srm mut">Site Review: loading...</div>';
    try {
      var box = popupEl.querySelector('.revbox');
      var sites = await findSites(box, popupEl);
      if (!sites.length) { holder.innerHTML = '<div class="srm"><span class="mut">Site Review: not on the review list.</span></div>'; return; }
      var parts = [];
      for (var i = 0; i < sites.length; i++) { var c = await loadSite(sites[i].site_id); if (c) parts.push(html(c, sites.length > 1)); }
      holder.innerHTML = parts.join('');
    } catch (e) { holder.innerHTML = '<div class="srm mut">Site Review could not load: ' + esc(e.message || e) + '</div>'; }
  }
  function refreshSite(sid) {
    var panels = document.querySelectorAll('.leaflet-popup .srm[data-sid="' + CSS.escape(sid) + '"]');
    if (!panels.length) return;
    loadSite(sid).then(function (c) {
      if (!c) return;
      Array.prototype.forEach.call(panels, function (pnl) {
        var a = document.activeElement; if (pnl.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { pnl.setAttribute('data-dirty', '1'); return; }
        var tmp = document.createElement('div'); tmp.innerHTML = html(c, false); pnl.replaceWith(tmp.firstChild);
      });
    }).catch(function () { });
  }
  function refreshAll() {
    Array.prototype.forEach.call(document.querySelectorAll('.leaflet-popup .srm[data-sid]'), function (p) { refreshSite(p.getAttribute('data-sid')); });
    Array.prototype.forEach.call(document.querySelectorAll('.leaflet-popup'), function (p) { var h = p.querySelector('.srm-holder'); if (me && (!h || !h.querySelector('.srm[data-sid]'))) { if (h) h.removeAttribute('data-done'); fill(p); } });
  }
  document.addEventListener('focusout', function (e) {
    var pnl = e.target.closest && e.target.closest('.srm[data-dirty]'); if (!pnl) return;
    setTimeout(function () { if (!pnl.contains(document.activeElement)) { pnl.removeAttribute('data-dirty'); refreshSite(pnl.getAttribute('data-sid')); } }, 50);
  });
  var mo = new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      Array.prototype.forEach.call(m.addedNodes || [], function (n) {
        if (!n || n.nodeType !== 1) return;
        var pops = [];
        if (n.classList && n.classList.contains('leaflet-popup')) pops.push(n);
        if (n.querySelectorAll) Array.prototype.push.apply(pops, n.querySelectorAll('.leaflet-popup'));
        pops.forEach(function (p) { setTimeout(function () { fill(p); }, 80); });
      });
    });
  });
  mo.observe(document.body, { childList: true, subtree: true });

  async function saveBoard(sid, patch, pnl) {
    setSt(pnl, 'Saving...');
    var r = await sb.from('site_review_board').update(patch).eq('site_id', sid).select().single();
    if (r.error) { setSt(pnl, 'Could not save: ' + r.error.message); return; }
    refreshSite(sid);
    if ('call' in patch) loadPass();
  }
  document.addEventListener('change', async function (e) {
    var el = e.target; if (!el || !el.getAttribute) return; var k = el.getAttribute('data-srm'); if (!k) return;
    var pnl = el.closest('.srm'), sid = pnl.getAttribute('data-sid');
    try {
      if (k === 'call') return saveBoard(sid, { call: el.value || null }, pnl);
      if (k === 'notes' || k === 'next_step') { var p = {}; p[k] = el.value; return saveBoard(sid, p, pnl); }
      if (k === 'priority' || k === 'stage' || k === 'lead') { var p2 = {}; p2[k] = el.value || null; return saveBoard(sid, p2, pnl); }
      if (k === 'short') return saveBoard(sid, { shortlisted: el.checked }, pnl);
      if (k === 'score') {
        setSt(pnl, 'Saving...');
        var r = el.value ? await sb.from('site_review_scores').upsert({ site_id: sid, member: me, score: parseInt(el.value, 10), updated_at: new Date().toISOString() }, { onConflict: 'site_id,member' })
          : await sb.from('site_review_scores').delete().eq('site_id', sid).eq('member', me);
        if (r.error) { setSt(pnl, 'Could not save: ' + r.error.message); return; }
        refreshSite(sid); return;
      }
      if (k === 'ovr') {
        var f = el.getAttribute('data-f'), v = String(el.value || '').trim(), scr = el.getAttribute('data-screen');
        setSt(pnl, 'Saving...');
        var r2 = (!v || v === scr) ? await sb.from('site_review_overrides').delete().eq('site_id', sid).eq('field', f)
          : await sb.from('site_review_overrides').upsert({ site_id: sid, field: f, value: v, screen_value: scr }, { onConflict: 'site_id,field' });
        if (r2.error) { setSt(pnl, 'Could not save: ' + r2.error.message); return; }
        refreshSite(sid); return;
      }
    } catch (err) { setSt(pnl, 'Could not save: ' + (err.message || err)); }
  });
  try {
    var ch = sb.channel('map-site-review');
    ['site_review_board', 'site_review_scores', 'site_review_overrides'].forEach(function (t) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, function (p) { var sid = (p.new && p.new.site_id) || (p.old && p.old.site_id); if (sid) refreshSite(sid); });
    });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'site_review_board' }, function () { loadPass(); });
    ch.subscribe();
  } catch (e) { }
  if (MP && MP !== 'sync') {
    var ck = { oc: 'oc', bay: 'bay', cc: 'cc', riverside: 'rv' }[MP];
    fetch('../common/crit-' + ck + '.json?v=1').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) { critKeys = j; refreshAll(); } }).catch(function () { });
  }
  whoami();
  /* ---------- Pass outline: parcels of sites marked Pass (call Pass or old Kill) get a red outline ---------- */
  var PASS_MAPS = [], passRows = null, passLoaded = false, passT = null, passIdx = null, passIdxN = -1;
  var PASS_STYLE = { pane: 'passOutline', color: '#dc2626', weight: 3, opacity: 1, dashArray: null, fill: false, interactive: false };
  if (window.L && L.Map && L.Map.addInitHook) L.Map.addInitHook(function () { PASS_MAPS.push(this); var m = this; this.on('layeradd', function () { schedulePass(400); }); schedulePass(800); m.on('zoomend', function () { schedulePass(200); }); });
  function schedulePass(ms) { clearTimeout(passT); passT = setTimeout(drawPass, ms || 100); }
  function napn(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^0-9A-Z]/g, ''); }
  async function loadPass() {
    if (!me) { passRows = null; passLoaded = false; drawPass(); return; }
    try {
      var out = [], i = 0;
      for (;;) {
        var q = await sb.from('site_review_board').select('site_id,apns,call').in('market', MARKETS).in('call', ['Pass', 'Kill']).order('site_id').range(i, i + 999);
        if (q.error) throw q.error;
        out = out.concat(q.data || []);
        if (!q.data || q.data.length < 1000) break;
        i += 1000;
      }
      passRows = out.filter(function (r) { var c = normCall(r.call); return c === 'Pass'; });
      passLoaded = true;
    } catch (e) { return; }
    drawPass();
  }
  function passSets() {
    var ids = {}, apns = {};
    (passRows || []).forEach(function (r) {
      ids[String(r.site_id)] = 1;
      String(r.apns || '').split(/[,;]/).forEach(function (a) { var d = napn(a); if (d) apns[d] = 1; });
    });
    return { ids: ids, apns: apns };
  }
  function layerApns(l) {
    var out = [], p = l.feature && l.feature.properties;
    if (p) { if (p.a != null) out.push(p.a); if (p.apns != null) String(p.apns).split(/[,;]/).forEach(function (a) { out.push(a); }); }
    if (l._apns && l._apns.length) l._apns.forEach(function (a) { out.push(a); });
    return out.map(napn).filter(Boolean);
  }
  function isPoly(l) { return l && (l instanceof L.Polygon) && typeof l.getLatLngs === 'function'; }
  function eachLeaf(g, fn) { if (!g) return; if (g.eachLayer && !(g instanceof L.Polygon)) g.eachLayer(function (c) { eachLeaf(c, fn); }); else fn(g); }
  function drawPass() {
    if (!window.L) return;
    addPassLegend();
    PASS_MAPS = PASS_MAPS.filter(function (m) { return m && m._container && document.body.contains(m._container); });
    var ps = passSets(), any = passLoaded && (passRows || []).length > 0;
    PASS_MAPS.forEach(function (m) {
      try {
        if (!m.getPane('passOutline')) { var pn = m.createPane('passOutline'); pn.style.zIndex = 450; pn.style.pointerEvents = 'none'; }
        if (!m._passGroup) { m._passGroup = L.layerGroup(); m._passSig = null; }
        if (me && passLoaded && !m.hasLayer(m._passGroup)) m._passGroup.addTo(m);
        if (!me || !passLoaded) { m._passGroup.clearLayers(); m._passSig = null; if (m.hasLayer(m._passGroup)) m.removeLayer(m._passGroup); return; }
        var hits = [], seen = [];
        if (any) m.eachLayer(function (top) {
          eachLeaf(top, function (l) {
            if (!isPoly(l) || l._passOutline || seen.indexOf(l) >= 0) return;
            seen.push(l);
            var hit = false, p = l.feature && l.feature.properties;
            if (p && p.site_id != null && ps.ids[String(p.site_id)]) hit = true;
            if (!hit && l._si != null && typeof SITES !== 'undefined' && SITES[l._si] && ps.ids[String(SITES[l._si][0])]) hit = true;
            if (!hit && l._si == null) { var aa = layerApns(l); for (var k = 0; k < aa.length; k++) if (ps.apns[aa[k]]) { hit = true; break; } }
            if (hit) hits.push(l);
          });
        });
        var sig = hits.map(function (l) { return L.stamp(l); }).sort().join(',') + '#' + (passRows || []).map(function (r) { return r.site_id; }).sort().join(',');
        if (sig === m._passSig) return;
        m._passSig = sig;
        m._passGroup.clearLayers();
        hits.forEach(function (l) {
          var o = L.polygon(l.getLatLngs(), PASS_STYLE); o._passOutline = true; m._passGroup.addLayer(o);
          try { var el = o.getElement && o.getElement(); if (el) el.setAttribute('class', (el.getAttribute('class') || '') + ' pass-outline'); } catch (e) { }
        });
      } catch (e) { }
    });
  }
  function addPassLegend() {
    if (document.getElementById('pass-legend')) return;
    var row;
    var rv = document.getElementById('mu-review');
    if (rv) {
      var lgs = rv.querySelectorAll('.mu-lg'); if (!lgs.length) return;
      row = document.createElement('div'); row.id = 'pass-legend'; row.className = 'mu-lg';
      row.innerHTML = '<span class="ex" style="background:#fdae61;border:3px solid #dc2626"></span><span>Red outline: marked Pass</span>';
      lgs[lgs.length - 1].parentNode.insertBefore(row, lgs[lgs.length - 1].nextSibling);
      return;
    }
    var fp = document.querySelector('#fpanel .note');
    if (fp && /Reviewed = thick black outline/.test(fp.textContent)) {
      row = document.createElement('div'); row.id = 'pass-legend'; row.className = 'note';
      row.innerHTML = '<span style="display:inline-block;width:22px;height:12px;border:3px solid #dc2626;vertical-align:middle;margin-right:4px;box-sizing:border-box"></span>Red outline: marked Pass';
      fp.parentNode.insertBefore(row, fp.nextSibling);
    }
  }
  setInterval(function () { addPassLegend(); if (me) loadPass(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && me) loadPass(); });
  window.addEventListener('focus', function () { if (me) loadPass(); });
})();
