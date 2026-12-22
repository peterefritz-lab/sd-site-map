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

  async function srmRetry(fn) {
    var delays = [400, 1200, 2800], lastErr = null;
    for (var a = 0; a <= delays.length; a++) {
      try {
        var r = await fn();
        if (r && !r.error) return r;
        lastErr = (r && r.error) || new Error('query failed');
      } catch (e) { lastErr = e; }
      if (a < delays.length) await new Promise(function (res) { setTimeout(res, delays[a]); });
    }
    throw lastErr;
  }
  async function rowsForMarket() {
    if (marketRows) return marketRows;
    if (window.StaticMapData) {
      try {
        var idx = await window.StaticMapData.boardIndex();
        marketRows = idx.filter(function (r) { return MARKETS.indexOf(r.market) >= 0; });
        return marketRows;
      } catch (e) { console.warn('static board index unavailable, using Supabase', e); }
    }
    var out = [], lastId = null;
    for (;;) {
      var q = await srmRetry(function () {
        var b = sb.from('site_review_board').select('site_id,apns,rank,market').in('market', MARKETS).order('site_id', { ascending: true }).limit(1000);
        if (lastId !== null) b = b.gt('site_id', lastId);
        return b;
      });
      var rows = q.data || [];
      out = out.concat(rows);
      if (rows.length < 1000) break;
      lastId = rows[rows.length - 1].site_id;
    }
    marketRows = out; return out;
  }
  async function findSites(box, popupEl) {
    var key = box ? (box.getAttribute('data-key') || box.getAttribute('data-revkey') || '') : '';
    if (key && !/^APN:/.test(key)) {
      if (window.StaticMapData) {
        try {
          var ix = await window.StaticMapData.boardIndex();
          var hit = ix.filter(function (x) { return String(x.site_id) === key; }).map(function (x) { return { site_id: x.site_id, rank: x.rank }; });
          if (hit.length) return hit;
        } catch (e) { }
      }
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
  /* ---------- Call outlines: parcels of sites with a call get a colored outline (Pursue/Keep green, Check/Dig amber, Pass/Kill red) ---------- */
  var PASS_MAPS = [], passRows = null, passLoaded = false, passT = null, passIdx = null, passIdxN = -1;
  var PASS_STYLE = { pane: 'passOutline', color: '#dc2626', weight: 3, opacity: 1, dashArray: null, fill: false, interactive: false };
  var CALL_COLOR = { Pursue: '#16a34a', Check: '#d4a00a', Pass: '#dc2626' };
  var CALL_RANK = { Pass: 3, Pursue: 2, Check: 1 };
  if (window.L && L.Map && L.Map.addInitHook) L.Map.addInitHook(function () { PASS_MAPS.push(this); var m = this; this.on('layeradd', function () { schedulePass(400); }); schedulePass(800); m.on('zoomend', function () { schedulePass(200); }); });
  function schedulePass(ms) { clearTimeout(passT); passT = setTimeout(drawPass, ms || 100); }
  function napn(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^0-9A-Z]/g, ''); }
  async function loadPass() {
    if (!me) { passRows = null; passLoaded = false; drawPass(); return; }
    try {
      var out = [], lastId = null;
      for (;;) {
        var q = await srmRetry(function () {
          var b = sb.from('site_review_board').select('site_id,apns,call').in('market', MARKETS).in('call', ['Pass', 'Kill', 'Pursue', 'Keep', 'Check', 'Dig']).order('site_id', { ascending: true }).limit(1000);
          if (lastId !== null) b = b.gt('site_id', lastId);
          return b;
        });
        var rows = q.data || [];
        out = out.concat(rows);
        if (rows.length < 1000) break;
        lastId = rows[rows.length - 1].site_id;
      }
      passRows = out.filter(function (r) { var c = normCall(r.call); return !!CALL_COLOR[c]; }).map(function (r) { return { site_id: r.site_id, apns: r.apns, call: normCall(r.call) }; });
      passLoaded = true;
    } catch (e) { return; }
    drawPass();
  }
  function putCall(o, k, c) { if (!o[k] || CALL_RANK[c] > CALL_RANK[o[k]]) o[k] = c; }
  function passSets() {
    var ids = {}, apns = {};
    (passRows || []).forEach(function (r) {
      putCall(ids, String(r.site_id), r.call);
      String(r.apns || '').split(/[,;]/).forEach(function (a) { var d = napn(a); if (d) putCall(apns, d, r.call); });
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
        var callOf = [];
        if (any) m.eachLayer(function (top) {
          eachLeaf(top, function (l) {
            if (!isPoly(l) || l._passOutline || seen.indexOf(l) >= 0) return;
            seen.push(l);
            var hit = null, p = l.feature && l.feature.properties;
            if (p && p.site_id != null && ps.ids[String(p.site_id)]) hit = ps.ids[String(p.site_id)];
            if (!hit && l._si != null && typeof SITES !== 'undefined' && SITES[l._si] && ps.ids[String(SITES[l._si][0])]) hit = ps.ids[String(SITES[l._si][0])];
            if (l._si == null) { var aa = layerApns(l); for (var k = 0; k < aa.length; k++) { var c = ps.apns[aa[k]]; if (c && (!hit || CALL_RANK[c] > CALL_RANK[hit])) hit = c; } }
            if (hit) hits.push([l, hit]);
            if (isScreened(l)) callOf.push([l, hit || null]);
          });
        });
        m._callOf = callOf;
        var sig = hits.map(function (h) { return L.stamp(h[0]) + ':' + h[1]; }).sort().join(',') + '#' + (passRows || []).map(function (r) { return r.site_id; }).sort().join(',');
        if (sig === m._passSig) return;
        applyCallFilter(m);
        m._passSig = sig;
        m._passGroup.clearLayers();
        hits.forEach(function (h) {
          var l = h[0], call = h[1];
          var w = (call === 'Pass') ? 3 : 4.5;
          var h = L.polygon(l.getLatLngs(), L.extend({}, PASS_STYLE, { color: '#ffffff', weight: w + 4, opacity: 0.9 })); h._passOutline = true; h._callHalo = true; h._haloCall = call; m._passGroup.addLayer(h);
          var o = L.polygon(l.getLatLngs(), L.extend({}, PASS_STYLE, { color: CALL_COLOR[call] || PASS_STYLE.color, weight: w })); o._passOutline = true; o._callOutline = call; m._passGroup.addLayer(o);
          try { var el = o.getElement && o.getElement(); if (el) el.setAttribute('class', (el.getAttribute('class') || '') + ' pass-outline call-outline-' + call.toLowerCase()); } catch (e) { }
        });
      } catch (e) { }
    });
  }

  /* ---------- Call filter: show only Pursue / Check / Pass / unassigned (AA-21, 2026-12-18) ---------- */
  var callFilter = '';
  try { callFilter = localStorage.getItem('ab1751_callFilter_' + MP) || ''; } catch (e) { }
  function isScreened(l) {
    if (l._passOutline) return false;
    if (l._si != null) return true;
    var p = l.feature && l.feature.properties; if (!p) return false;
    if (MP === 'sync') return p.a != null && p.c != null && !l._free;
    return p.apns != null && (p.overall_status != null || p.site_id != null || p.c != null);
  }
  function setHidden(l, hide) {
    var o = l.options;
    if (hide) {
      if (!l._cfSaved) l._cfSaved = { opacity: o.opacity, fillOpacity: o.fillOpacity, interactive: o.interactive };
      o.interactive = false;
      if (l.setStyle) l.setStyle({ opacity: 0, fillOpacity: 0 });
    } else if (l._cfSaved) {
      o.interactive = l._cfSaved.interactive;
      if (l.setStyle) l.setStyle({ opacity: l._cfSaved.opacity, fillOpacity: l._cfSaved.fillOpacity });
      l._cfSaved = null;
    }
  }
  function applyCallFilter(m) {
    var list = m._callOf || [];
    list.forEach(function (x) {
      var l = x[0], c = x[1];
      var hide = false;
      if (callFilter === 'unassigned') hide = !!c;
      else if (callFilter) hide = c !== callFilter;
      setHidden(l, hide);
    });
    if (m._passGroup) m._passGroup.eachLayer(function (o) {
      var show;
      if (callFilter === 'unassigned') show = false;
      else if (!callFilter) show = true;
      else show = (o._callOutline || o._haloCall) === callFilter;
      if (o.setStyle) o.setStyle({ opacity: show ? (o._callHalo ? 0.9 : 1) : 0 });
    });
  }
  function setCallFilter(v) {
    callFilter = v || '';
    try { localStorage.setItem('ab1751_callFilter_' + MP, callFilter); } catch (e) { }
    PASS_MAPS.forEach(function (m) { try { applyCallFilter(m); } catch (e) { } });
    document.querySelectorAll('select.call-filter').forEach(function (s) { if (s.value !== callFilter) s.value = callFilter; });
  }
  window.__callFilter = function (v) { if (v !== undefined) setCallFilter(v); return callFilter; };
  function addCallFilter() {
    if (document.getElementById('call-filter-row')) return;
    var anchor = document.getElementById('pass-legend');
    var host = anchor ? anchor.parentNode : null;
    if (!host) return;
    var last = host.querySelectorAll('.call-legend'); last = last.length ? last[last.length - 1] : anchor;
    var row = document.createElement('div'); row.id = 'call-filter-row'; row.className = 'call-filter-row'; row.style.cssText = 'font-size:12px;margin-top:3px';
    row.innerHTML = '<label>Show by review call: <select class="call-filter" style="font:inherit;font-size:12px"><option value="">All sites</option><option value="Pursue">Pursue only</option><option value="Check">Check only</option><option value="Pass">Pass only</option><option value="unassigned">Unassigned only</option></select></label>';
    last.parentNode.insertBefore(row, last.nextSibling);
    var sel = row.querySelector('select'); sel.value = callFilter;
    sel.addEventListener('change', function () { setCallFilter(sel.value); });
  }
  function addPassLegend() {
    setTimeout(addCallFilter, 0);
    if (document.getElementById('pass-legend')) return;
    var rows = [['#16a34a', 'Thick green outline: Pursue'], ['#d4a00a', 'Thick yellow outline: Check'], ['#dc2626', 'Red outline: Pass']];
    var rv = document.getElementById('mu-review');
    if (rv) {
      var lgs = rv.querySelectorAll('.mu-lg'); if (!lgs.length) return;
      var after = lgs[lgs.length - 1];
      rows.forEach(function (rw, i) {
        var row = document.createElement('div'); if (i === 0) row.id = 'pass-legend'; row.className = 'mu-lg call-legend';
        row.innerHTML = '<span class="ex" style="background:#fdae61;border:3px solid ' + rw[0] + '"></span><span>' + rw[1] + '</span>';
        after.parentNode.insertBefore(row, after.nextSibling); after = row;
      });
      return;
    }
    var fp = document.querySelector('#fpanel .note');
    if (fp && /Reviewed = thick black outline/.test(fp.textContent)) {
      var prev = fp;
      rows.forEach(function (rw, i) {
        var row = document.createElement('div'); if (i === 0) row.id = 'pass-legend'; row.className = 'note call-legend';
        row.innerHTML = '<span style="display:inline-block;width:22px;height:12px;border:3px solid ' + rw[0] + ';vertical-align:middle;margin-right:4px;box-sizing:border-box"></span>' + rw[1];
        prev.parentNode.insertBefore(row, prev.nextSibling); prev = row;
      });
    }
  }
  setInterval(function () { addPassLegend(); addCallFilter(); if (me) loadPass(); PASS_MAPS.forEach(function (m) { if (callFilter) { try { applyCallFilter(m); } catch (e) { } } }); }, 60000);
  [3000, 8000, 15000, 30000].forEach(function (t) { setTimeout(function () { addPassLegend(); addCallFilter(); }, t); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && me) loadPass(); });
  window.addEventListener('focus', function () { if (me) loadPass(); });
  /* ---------- Parcels for Google Earth (KML): built in the browser from parcel data already loaded in the map ---------- */
  var KML_MAPS = [], KML_SRC = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
  if (window.L && L.Map && L.Map.addInitHook) L.Map.addInitHook(function () {
    var m = this; KML_MAPS.push(m);
    m.on('popupopen', function (e) { try { var src = e.popup && e.popup._source; if (src && KML_SRC) KML_SRC.set(e.popup, src); setTimeout(function () { kmlDecorate(e.popup && e.popup.getElement ? e.popup.getElement() : null); }, 0); } catch (x) { } });
  });
  (function () {
    var mo2 = new MutationObserver(function () { kmlDecorateAll(); });
    mo2.observe(document.body, { childList: true, subtree: true });
  })();
  var KML_LINK = 'Parcels for Google Earth (KML)';
  var KML_HINT = 'Open in Google Earth (File &gt; Import / Projects &gt; Import KML) or Google My Maps.';
  function kmlDecorateAll() { Array.prototype.forEach.call(document.querySelectorAll('.leaflet-popup'), kmlDecorate); }
  function kmlDecorate(pop) {
    if (!pop || !pop.querySelectorAll) return;
    var links = pop.querySelectorAll('a[href*="earth.google.com"]');
    Array.prototype.forEach.call(links, function (a) {
      var par = a.parentNode; if (!par || par.querySelector('.kml-dl')) return;
      if (!/Google Earth/.test(a.textContent || '')) return;
      var l = document.createElement('a'); l.href = '#'; l.className = 'kml-dl'; l.textContent = KML_LINK; l.setAttribute('role', 'button');
      l.style.cssText = 'white-space:nowrap';
      var hint = document.createElement('div'); hint.className = 'kml-hint'; hint.innerHTML = KML_HINT;
      hint.style.cssText = 'font-size:11px;color:#6b7280;margin:1px 0 2px';
      var sep = document.createTextNode(' \u00b7 ');
      if (a.nextSibling) { par.insertBefore(sep, a.nextSibling); par.insertBefore(l, sep.nextSibling); } else { par.appendChild(sep); par.appendChild(l); }
      var holder = document.createElement('span'); holder.className = 'kml-hint-row'; holder.style.display = 'block'; holder.appendChild(hint);
      if (l.nextSibling) par.insertBefore(holder, l.nextSibling); else par.appendChild(holder);
    });
  }
  function kmlMap() { for (var i = KML_MAPS.length - 1; i >= 0; i--) { var m = KML_MAPS[i]; if (m && m._container && document.body.contains(m._container)) return m; } return null; }
  function kmlIsSD() { return MP === 'sync'; }
  function kx(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kdig(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^0-9A-Z]/g, ''); }
  function kApnSD(a) { if (a == null || a === '' || a === 'null' || String(a).indexOf('PID') === 0) return ''; return String(a); }
  function kNum(v) { return (v != null && v !== '' && isFinite(+v)) ? (+v) : null; }

  /* collect parcel records: {apns:[labels], label, acres, zone, polys:[ [ring...] ...], b:[w,s,e,n], sd:{cs,os,vs}, key} */
  function kmlCollect(map) {
    var out = [], seen = [];
    function addLayer(l) {
      if (!l || seen.indexOf(l) >= 0) return; seen.push(l);
      if (l._passOutline) return;
      if (!(l instanceof L.Polygon) || typeof l.toGeoJSON !== 'function') return;
      if (l._si != null) return; /* SD combined-site / sub-site outlines, not parcels */
      var g; try { g = l.toGeoJSON().geometry; } catch (e) { return; }
      if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return;
      var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      var rec = { polys: polys, layer: l };
      var p = (l.feature && l.feature.properties) || {};
      if (kmlIsSD()) {
        if (l._free && !l._screened) {
          var fa = (l._apns || []).map(String).filter(Boolean);
          rec.apns = fa; rec.label = fa.join(', '); rec.acres = null; rec.zone = '';
          try { var at = l._attrs || {}; if (at.acreage != null && +at.acreage > 0) rec.acres = +at.acreage; var zs = l._zState || {}; if (zs.zone) rec.zone = String(zs.zone); } catch (e) { }
          rec.free = true;
        } else {
          var sp = (l._free && l._screened) ? l._screened.feature.properties : p;
          var a = kApnSD(sp.a);
          rec.apns = a ? [a] : []; rec.label = a; rec.acres = kNum(sp.ac); rec.zone = sp.z != null ? String(sp.z) : '';
          rec.sd = { cs: sp.cs, os: sp.os, vs: sp.vs }; rec.apnRaw = String(sp.a == null ? '' : sp.a);
        }
      } else {
        if (p.apns == null && l._lookup) return;
        if (p.apns == null) return;
        var list = String(p.apns).split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
        rec.apns = list; rec.label = list.join(', '); rec.acres = kNum(p.acres); rec.zone = p.zone != null ? String(p.zone) : (p.zones != null ? String(p.zones) : '');
        rec.siteId = p.site_id != null ? String(p.site_id) : null;
        rec.pool = p.site_id == null;
      }
      var w = 180, s = 90, e2 = -180, n = -90;
      polys.forEach(function (pg) { pg.forEach(function (r) { r.forEach(function (c) { if (c[0] < w) w = c[0]; if (c[0] > e2) e2 = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; }); }); });
      rec.b = [w, s, e2, n];
      out.push(rec);
    }
    function walk(g) { if (!g) return; if (g.eachLayer && !(g instanceof L.Polygon)) g.eachLayer(walk); else addLayer(g); }
    map.eachLayer(walk);
    return out;
  }
  function kmlSiteFor(popupEl, src) {
    /* returns {id, members:[rec], fileId} */
    var map = kmlMap(); if (!map) return null;
    var all = kmlCollect(map);
    var box = popupEl.querySelector('.revbox');
    var key = box ? (box.getAttribute('data-key') || '') : '';
    var members = [], id = '';
    if (kmlIsSD()) {
      var S = (typeof SITES !== 'undefined') ? SITES : [];
      var si = -1;
      if (src && src._si != null) si = src._si;
      else if (src && src.feature) {
        var sp = (src._free && src._screened) ? src._screened.feature.properties : src.feature.properties;
        if (src._free && !src._screened) sp = null;
        if (sp) { si = (sp.cs != null && sp.cs >= 0) ? sp.cs : ((sp.os != null && sp.os >= 0) ? sp.os : ((sp.vs != null && sp.vs >= 0) ? sp.vs : -1)); }
      }
      if (si < 0 && key && !/^APN:/.test(key)) { for (var i = 0; i < S.length; i++) if (String(S[i][0]) === key) { si = i; break; } }
      if (si >= 0) {
        id = String(S[si][0]);
        var apnSet = {}; String(S[si][14] || '').split(',').forEach(function (x) { var d = kdig(x); if (d) apnSet[d] = 1; });
        members = all.filter(function (r) {
          if (r.sd) { if (r.sd.cs === si || r.sd.os === si || r.sd.vs === si) return true; }
          var d = kdig(r.apnRaw != null ? r.apnRaw : (r.apns[0] || ''));
          return !!(d && apnSet[d]);
        });
      } else if (src) {
        members = all.filter(function (r) { return r.layer === src || (src._screened && r.layer === src._screened); });
        if (!members.length && src._free) { var one = kmlCollectSingle(src); if (one) members = [one]; }
        id = members.length ? (members[0].label || '') : '';
        if (!id && members.length) id = 'parcel';
      }
    } else {
      var pool = all.filter(function (r) { return r.pool; });
      var byApn = {}; pool.forEach(function (r) { r.apns.forEach(function (a) { var d = kdig(a); if (d && !byApn[d]) byApn[d] = r; }); });
      var siteIds = {}; all.forEach(function (r) { if (r.siteId) siteIds[r.siteId] = r; });
      var txt = popupEl.textContent || '';
      if (src && src.feature && src.feature.properties && src.feature.properties.site_id != null) {
        id = String(src.feature.properties.site_id);
        String(src.feature.properties.apns || '').split(/[,;]/).forEach(function (a) { var r = byApn[kdig(a)]; if (r && members.indexOf(r) < 0) members.push(r); });
        if (!members.length) { var sr = kmlFromGeo(src, id); if (sr) members = [sr]; }
      } else if (src && src.feature && src.feature.properties && src.feature.properties.apns != null) {
        var r0 = all.filter(function (r) { return r.layer === src; })[0] || kmlFromGeo(src, '');
        if (r0) { members = [r0]; id = r0.label; }
      } else if (key && siteIds[key]) {
        id = key;
        String(siteIds[key].siteApns || '').split(/[,;]/);
        var srec = siteIds[key];
        (srec.layer.feature.properties.apns || '').split(/[,;]/).forEach(function (a) { var r = byApn[kdig(a)]; if (r && members.indexOf(r) < 0) members.push(r); });
        if (!members.length) members = [srec];
      } else {
        /* standalone popup (deep link, lookup, built-out marker): use the review key, else APNs in the text */
        if (key && byApn[kdig(key)]) { members = [byApn[kdig(key)]]; id = members[0].label; }
        if (!members.length) {
          var m, re = /\b\d{3}-\d{2,3}-\d{2,4}\b|\b\d{7,10}\b/g, found = [];
          while ((m = re.exec(txt)) && found.length < 12) { var d = kdig(m[0]); if (d.length >= 7 && found.indexOf(d) < 0) found.push(d); }
          /* if the APN belongs to a multi-parcel review site, use that site */
          var sidHit = null;
          found.forEach(function (d) { if (sidHit) return; Object.keys(siteIds).forEach(function (s) { if (sidHit) return; var aa = String(siteIds[s].layer.feature.properties.apns || '').split(/[,;]/).map(kdig); if (aa.indexOf(d) >= 0) sidHit = s; }); });
          if (sidHit) {
            id = sidHit;
            String(siteIds[sidHit].layer.feature.properties.apns || '').split(/[,;]/).forEach(function (a) { var r = byApn[kdig(a)]; if (r && members.indexOf(r) < 0) members.push(r); });
          }
          if (!members.length) found.forEach(function (d) { var r = byApn[d]; if (r && members.indexOf(r) < 0) members.push(r); });
          if (!id && members.length) id = members[0].label;
          if (!members.length && found.length) {
            /* lookup parcel drawn on the lookup layer */
            all.forEach(function (r) { if (!members.length && r.apns.some(function (a) { return kdig(a) === found[0]; })) { members.push(r); id = r.label; } });
          }
        }
      }
    }
    if (!members.length) return null;
    return { id: id || 'site', members: members, all: all };
  }
  function kmlFromGeo(l, id) {
    try {
      var g = l.toGeoJSON().geometry; if (!g) return null;
      var polys = g.type === 'Polygon' ? [g.coordinates] : (g.type === 'MultiPolygon' ? g.coordinates : null); if (!polys) return null;
      var p = l.feature.properties || {}; var list = String(p.apns || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
      var rec = { polys: polys, layer: l, apns: list, label: list.join(', '), acres: kNum(p.acres), zone: p.zones || p.zone || '' };
      var w = 180, s = 90, e2 = -180, n = -90;
      polys.forEach(function (pg) { pg.forEach(function (r) { r.forEach(function (c) { if (c[0] < w) w = c[0]; if (c[0] > e2) e2 = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; }); }); });
      rec.b = [w, s, e2, n]; return rec;
    } catch (e) { return null; }
  }
  function kmlCollectSingle(l) { return kmlFromGeo(l, ''); }

  /* geometry helpers, coordinates are [lng, lat] */
  function kCentroid(rec) {
    var best = null, bestA = -1;
    rec.polys.forEach(function (pg) {
      var r = pg[0]; if (!r || r.length < 3) return;
      var A = 0, cx = 0, cy = 0;
      for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var f = r[j][0] * r[i][1] - r[i][0] * r[j][1]; A += f; cx += (r[j][0] + r[i][0]) * f; cy += (r[j][1] + r[i][1]) * f; }
      var c;
      if (Math.abs(A) < 1e-18) { var sx = 0, sy = 0; r.forEach(function (q) { sx += q[0]; sy += q[1]; }); c = [sx / r.length, sy / r.length]; }
      else c = [cx / (3 * A), cy / (3 * A)];
      if (!kInside(c, pg)) c = kInnerPoint(pg) || c;
      if (Math.abs(A) > bestA) { bestA = Math.abs(A); best = c; }
    });
    return best;
  }
  function kInRing(pt, r) {
    var inside = false;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      var xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function kInside(pt, pg) { if (!kInRing(pt, pg[0])) return false; for (var h = 1; h < pg.length; h++) if (kInRing(pt, pg[h])) return false; return true; }
  function kInnerPoint(pg) {
    /* scan horizontal lines and take the middle of the widest interior span */
    var r = pg[0], ys = r.map(function (c) { return c[1]; }), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), best = null, bestW = 0;
    for (var k = 1; k < 20; k++) {
      var y = y0 + (y1 - y0) * k / 20, xs = [];
      pg.forEach(function (ring) { for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) { var yi = ring[i][1], yj = ring[j][1]; if ((yi > y) !== (yj > y)) xs.push(ring[j][0] + (y - yj) * (ring[i][0] - ring[j][0]) / (yi - yj)); } });
      xs.sort(function (a, b) { return a - b; });
      for (var q = 0; q + 1 < xs.length; q += 2) { var w = xs[q + 1] - xs[q]; if (w > bestW) { var mid = [(xs[q] + xs[q + 1]) / 2, y]; if (kInside(mid, pg)) { bestW = w; best = mid; } } }
    }
    return best;
  }
  function kMeters() { return { lat: 110574 }; }
  function kDistPtSeg(p, a, b, kx_, ky) {
    var px = p[0] * kx_, py = p[1] * ky, ax = a[0] * kx_, ay = a[1] * ky, bx = b[0] * kx_, by = b[1] * ky;
    var dx = bx - ax, dy = by - ay, t = (dx || dy) ? ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy) : 0;
    t = Math.max(0, Math.min(1, t)); var qx = ax + t * dx, qy = ay + t * dy; return Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
  }
  function kNear(site, rec, R) {
    var lat0 = (site.b[1] + site.b[3]) / 2, ky = 110574, kx_ = 111320 * Math.cos(lat0 * Math.PI / 180);
    var pad = R / ky, padx = R / kx_;
    if (rec.b[0] > site.b[2] + padx || rec.b[2] < site.b[0] - padx || rec.b[1] > site.b[3] + pad || rec.b[3] < site.b[1] - pad) return false;
    /* vertex of rec inside site or vertex of site inside rec => overlapping */
    var rp = [], sp = [];
    rec.polys.forEach(function (pg) { pg.forEach(function (r) { r.forEach(function (c) { rp.push(c); }); }); });
    site.polys.forEach(function (pg) { pg.forEach(function (r) { r.forEach(function (c) { sp.push(c); }); }); });
    for (var i = 0; i < rp.length; i++) for (var j = 0; j < site.polys.length; j++) if (kInside(rp[i], site.polys[j])) return true;
    for (var i2 = 0; i2 < sp.length; i2++) for (var j2 = 0; j2 < rec.polys.length; j2++) if (kInside(sp[i2], rec.polys[j2])) return true;
    var sEdges = []; site.polys.forEach(function (pg) { pg.forEach(function (r) { for (var i = 1; i < r.length; i++) sEdges.push([r[i - 1], r[i]]); }); });
    var rEdges = []; rec.polys.forEach(function (pg) { pg.forEach(function (r) { for (var i = 1; i < r.length; i++) rEdges.push([r[i - 1], r[i]]); }); });
    for (var a = 0; a < rp.length; a++) for (var e = 0; e < sEdges.length; e++) if (kDistPtSeg(rp[a], sEdges[e][0], sEdges[e][1], kx_, ky) <= R) return true;
    for (var b = 0; b < sp.length; b++) for (var e2 = 0; e2 < rEdges.length; e2++) if (kDistPtSeg(sp[b], rEdges[e2][0], rEdges[e2][1], kx_, ky) <= R) return true;
    return false;
  }
  function kCoords(r) { var o = r.map(function (c) { return c[0].toFixed(7) + ',' + c[1].toFixed(7) + ',0'; }); if (o.length && o[0] !== o[o.length - 1]) o.push(o[0]); return o.join(' '); }
  function kPolyKml(rec) {
    var s = rec.polys.map(function (pg) {
      return '<Polygon><tessellate>1</tessellate><altitudeMode>clampToGround</altitudeMode><outerBoundaryIs><LinearRing><coordinates>' + kCoords(pg[0]) + '</coordinates></LinearRing></outerBoundaryIs>' +
        pg.slice(1).map(function (h) { return '<innerBoundaryIs><LinearRing><coordinates>' + kCoords(h) + '</coordinates></LinearRing></innerBoundaryIs>'; }).join('') + '</Polygon>';
    }).join('');
    return rec.polys.length > 1 ? '<MultiGeometry>' + s + '</MultiGeometry>' : s;
  }
  function kDesc(rec) {
    var rows = ['APN: ' + (rec.label || 'none on record')];
    if (rec.acres != null) rows.push('Acres: ' + (+rec.acres).toFixed(2));
    if (rec.zone) rows.push('Zoning: ' + rec.zone);
    return rows.join('\n');
  }
  function kmlBuild(site) {
    var mem = site.members, R = 300;
    var sb_ = [180, 90, -180, -90];
    mem.forEach(function (r) { sb_[0] = Math.min(sb_[0], r.b[0]); sb_[1] = Math.min(sb_[1], r.b[1]); sb_[2] = Math.max(sb_[2], r.b[2]); sb_[3] = Math.max(sb_[3], r.b[3]); });
    var siteGeom = { b: sb_, polys: [] }; mem.forEach(function (r) { siteGeom.polys = siteGeom.polys.concat(r.polys); });
    var seenKey = {};
    mem.forEach(function (r) { seenKey[r.label || ('L' + seenKey.length)] = 1; if (r.apnRaw) seenKey[r.apnRaw] = 1; });
    var neigh = [];
    site.all.forEach(function (r) {
      if (mem.indexOf(r) >= 0) return;
      if (!kmlIsSD() && !r.pool) return; /* county top-site shapes duplicate pool parcels */
      var k = r.apnRaw || r.label || '';
      if (k && seenKey[k]) return;
      if (!kNear(siteGeom, r, R)) return;
      if (k) seenKey[k] = 1;
      neigh.push(r);
    });
    var cx = (sb_[0] + sb_[2]) / 2, cy = (sb_[1] + sb_[3]) / 2;
    var dxm = (sb_[2] - sb_[0]) * 111320 * Math.cos(cy * Math.PI / 180), dym = (sb_[3] - sb_[1]) * 110574;
    var range = Math.max(Math.sqrt(dxm * dxm + dym * dym) * 2.2, 350);
    var pm = function (r, style, lstyle) {
      var c = kCentroid(r);
      var nm = r.label || '';
      return '<Placemark><name>' + kx(nm) + '</name><description>' + kx(kDesc(r)) + '</description><styleUrl>#' + style + '</styleUrl>' + kPolyKml(r) + '</Placemark>' +
        (c && nm ? '<Placemark><name>' + kx(nm) + '</name><styleUrl>#' + lstyle + '</styleUrl><Point><altitudeMode>clampToGround</altitudeMode><coordinates>' + c[0].toFixed(7) + ',' + c[1].toFixed(7) + ',0</coordinates></Point></Placemark>' : '');
    };
    var k = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>\n' +
      '<name>' + kx(site.id + ' parcels') + '</name>\n' +
      '<LookAt><longitude>' + cx.toFixed(7) + '</longitude><latitude>' + cy.toFixed(7) + '</latitude><altitude>0</altitude><heading>0</heading><tilt>0</tilt><range>' + Math.round(range) + '</range><altitudeMode>relativeToGround</altitudeMode></LookAt>\n' +
      '<Style id="site"><IconStyle><scale>0</scale></IconStyle><LabelStyle><scale>0</scale></LabelStyle><LineStyle><color>ff0045ff</color><width>4</width></LineStyle><PolyStyle><color>4d0045ff</color></PolyStyle></Style>\n' +
      '<Style id="siteLbl"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>ff0045ff</color><scale>1.1</scale></LabelStyle></Style>\n' +
      '<Style id="nbr"><IconStyle><scale>0</scale></IconStyle><LabelStyle><scale>0</scale></LabelStyle><LineStyle><color>ffffffff</color><width>1</width></LineStyle><PolyStyle><fill>0</fill><outline>1</outline></PolyStyle></Style>\n' +
      '<Style id="nbrLbl"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>ffffffff</color><scale>0.8</scale></LabelStyle></Style>\n' +
      '<Folder><name>' + kx('Site ' + site.id + ' (' + mem.length + ' parcel' + (mem.length > 1 ? 's' : '') + ')') + '</name>\n' + mem.map(function (r) { return pm(r, 'site', 'siteLbl'); }).join('\n') + '\n</Folder>\n' +
      '<Folder><name>' + kx('Neighboring parcels within about 300 m (' + neigh.length + ')') + '</name>\n' + neigh.map(function (r) { return pm(r, 'nbr', 'nbrLbl'); }).join('\n') + '\n</Folder>\n' +
      '</Document></kml>\n';
    return { kml: k, members: mem.length, neighbors: neigh.length };
  }
  function kmlDownload(text, fname) {
    var blob = new Blob([text], { type: 'application/vnd.google-earth.kml+xml' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = fname; a.style.display = 'none'; document.body.appendChild(a); a.click();
    setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { } }, 2000);
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a.kml-dl') : null; if (!a) return;
    e.preventDefault(); e.stopPropagation();
    var pop = a.closest('.leaflet-popup'); if (!pop) return;
    var hint = pop.querySelector('.kml-hint');
    try {
      var src = null;
      var map = kmlMap();
      if (map && map._popup && KML_SRC && KML_SRC.has(map._popup)) src = KML_SRC.get(map._popup);
      if (!src && map && map._popup) src = map._popup._source || null;
      var site = kmlSiteFor(pop, src);
      if (!site) { if (hint) hint.textContent = 'Could not find this parcel in the loaded map data.'; return; }
      var res = kmlBuild(site);
      var fid = String(site.id).replace(/[^0-9A-Za-z_-]+/g, '_') || 'site';
      kmlDownload(res.kml, fid + '_parcels.kml');
      a.setAttribute('data-kml-info', res.members + '/' + res.neighbors);
      if (hint) hint.innerHTML = KML_HINT;
    } catch (err) { if (hint) hint.textContent = 'Could not build the KML: ' + (err && err.message || err); }
  }, true);
})();
