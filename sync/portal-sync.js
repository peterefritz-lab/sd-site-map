/* Shared map sync: reads and writes the same Supabase tables as the partnership portal.
   Signed out: the map behaves like the test map (reviews saved in this browser).
   Signed in: grade, priority, status and notes are shared with the portal, plus flags and comments. */
(function () {
  'use strict';
  var CFG = window.PORTAL_CONFIG || {};
  var configured = CFG.supabaseUrl && CFG.supabaseUrl.indexOf('REPLACE_') !== 0 && CFG.supabaseAnonKey && CFG.supabaseAnonKey.indexOf('REPLACE_') !== 0;
  var sb = null, me = null, members = [], sites = [], parcels = [], comments = [], ready = false;
  var cache = {}, snap = {}, byKey = {}, apnToSiteIdx = null;
  var Local = null, starting = false, pending = 0, reloadTimer = null, channel = null;
  var hasSitesFeature = false, reviewKeySet = {};

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function ago(iso) {
    if (!iso) return ''; var s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });
  }
  function portalLink(code) {
    var base = (CFG.portalUrl && CFG.portalUrl.indexOf('REPLACE_') !== 0) ? CFG.portalUrl.replace(/#.*$/, '') : '';
    if (!base || !code) return '';
    return base + (hasSitesFeature ? '#/sites/' : '#/screening/') + encodeURIComponent(code);
  }
  function setState(msg) { var el = document.querySelector('#test-banner .sync-state'); if (el) el.textContent = msg; }

  /* ---------- APN index from the map's own site table ---------- */
  function apnIndex() {
    if (apnToSiteIdx) return apnToSiteIdx;
    apnToSiteIdx = {};
    if (typeof SITES !== 'undefined') SITES.forEach(function (t, i) { String(t[14] || '').split(',').forEach(function (a) { a = digits(a); if (a && apnToSiteIdx[a] == null) apnToSiteIdx[a] = i; }); });
    return apnToSiteIdx;
  }
  function mapKeyForApn(apn) { var i = apnIndex()[apn]; return i != null ? String(SITES[i][0]) : 'APN:' + apn; }

  /* ---------- cache: map keys -> review records built from portal rows ---------- */
  function rebuild() {
    var pBy = {}; parcels.forEach(function (p) { (pBy[p.site_id] = pBy[p.site_id] || []).push(p.apn); });
    var nc = {}; byKey = {};
    sites.forEach(function (s) {
      if (s.archived_at) return;
      var aps = pBy[s.id] || [];
      var primary = s.map_site_id || (aps.length ? mapKeyForApn(aps[0]) : null);
      if (!primary) return;
      var rec = { grade: s.grade || '', priority: s.priority || '', status: s.status || 'New', notes: s.notes || '', initials: s.updated_by || '', ts: s.updated_at || '', apn: s.apn_text || aps.join(','), address: '', acres: s.acres != null ? String(s.acres) : '', zone: s.zone || '', site_id: primary };
      var keys = [primary];
      aps.forEach(function (a) { keys.push('APN:' + a); var k = mapKeyForApn(a); if (keys.indexOf(k) < 0) keys.push(k); });
      keys.forEach(function (k, ix) {
        byKey[k] = s;
        if (ix === 0) nc[k] = rec;
        else if (!Object.prototype.hasOwnProperty.call(nc, k)) Object.defineProperty(nc, k, { value: rec, enumerable: false, writable: true, configurable: true });
      });
    });
    cache = nc; snap = {};
    Object.getOwnPropertyNames(cache).forEach(function (k) { snap[k] = JSON.stringify(pick(cache[k])); });
  }
  function pick(r) { r = r || {}; return { grade: r.grade || '', priority: r.priority || '', status: (r.status && r.status !== 'New') ? r.status : '', notes: r.notes || '' }; }

  var Backend = {
    id: 'portal',
    loadAll: function () { return cache; },
    saveAll: function (obj) {
      var keys = {}; Object.getOwnPropertyNames(obj).forEach(function (k) { keys[k] = 1; }); Object.keys(snap).forEach(function (k) { keys[k] = 1; });
      var seenSites = {};
      Object.keys(keys).forEach(function (k) {
        var cur = Object.prototype.hasOwnProperty.call(obj, k) ? pick(obj[k]) : pick(null);
        var was = snap[k] || JSON.stringify(pick(null));
        if (JSON.stringify(cur) === was) return;
        var site = byKey[k];
        if (site) { if (seenSites[site.id]) return; seenSites[site.id] = 1; }
        snap[k] = JSON.stringify(cur);
        push(k, cur, obj[k]);
      });
    },
    getInitials: function () { return me ? me.display_name : ''; },
    setInitials: function (v) { return me ? me.display_name : v; }
  };

  function push(key, cur, raw) {
    var patch = { grade: cur.grade || null, priority: cur.priority || null, status: cur.status || null, notes: cur.notes || null };
    var site = byKey[key];
    pending++; setState('Saving...');
    var p = site ? sb.from('sites').update(patch).eq('id', site.id).select().single() : ensureSite(key, patch, raw);
    Promise.resolve(p).then(function (res) {
      if (res && res.error) throw res.error;
      var row = res && res.data; if (row) upsertLocal(sites, row);
      rebuild(); if (window.__rev) window.__rev.refresh();
      done(true);
    }).catch(function (e) { console.warn('sync save', e); done(false, e); scheduleReload(0); });
  }
  function done(ok, e) { pending = Math.max(0, pending - 1); setState(ok ? (pending ? 'Saving...' : 'All changes saved · shared with the portal') : 'Could not save: ' + ((e && e.message) || 'error')); }
  function upsertLocal(arr, row) { for (var i = 0; i < arr.length; i++) if (arr[i].id === row.id) { arr[i] = row; return; } arr.push(row); }

  function metaFor(key) { return (window._revMeta || {})[key] || {}; }
  async function ensureSite(key, patch, raw) {
    if (byKey[key]) return { data: byKey[key] };
    var m = metaFor(key), isApn = key.indexOf('APN:') === 0;
    var code = isApn ? key.slice(4) : key;
    var aps = String(m.apn || (raw && raw.apn) || (isApn ? code : '')).split(',').map(digits).filter(function (a) { return a.length >= 7 && a.length <= 12; });
    if (!isApn && typeof SITES !== 'undefined') { var t = SITES.find(function (x) { return String(x[0]) === key; }); if (t) aps = String(t[14] || '').split(',').map(digits).filter(Boolean); }
    var row = Object.assign({
      code: code, source: 'map', category: 'From map', map_site_id: isApn ? null : key,
      jurisdiction: (m.juris || '') + (m.community ? ' · ' + m.community : '') || null,
      apn_text: (m.apn || aps.join(', ')) + (m.address && m.address.indexOf('No situs') !== 0 ? ' · ' + m.address : ''),
      acres: m.acres && isFinite(+m.acres) ? +m.acres : null, zone: m.zone || null, county: 'San Diego',
      preview_only: !!(hasSitesFeature && isReviewQueueKey(code, aps))
    }, patch || {});
    var ins = await sb.from('sites').insert(row).select().single();
    if (ins.error && ins.error.code === '23505') ins = await sb.from('sites').select('*').eq('code', code).single();
    if (ins.error) throw ins.error;
    upsertLocal(sites, ins.data);
    if (aps.length) {
      var pr = await sb.from('site_parcels').upsert(aps.map(function (a) { return { apn: a, site_id: ins.data.id }; }), { onConflict: 'apn', ignoreDuplicates: true }).select();
      if (!pr.error && pr.data) pr.data.forEach(function (p) { upsertLocal(parcels, Object.assign({ id: p.apn }, p)); });
    }
    rebuild();
    return { data: ins.data };
  }

  async function loadSitesFeature() {
    hasSitesFeature = false; reviewKeySet = {};
    try {
      var rpc = await sb.rpc('has_feature', { f: 'site_review' });
      if (!rpc.error && rpc.data === true) hasSitesFeature = true;
      if (!hasSitesFeature && me && me.email) {
        var fa = await sb.from('feature_access').select('feature').eq('feature', 'site_review').eq('email', me.email);
        hasSitesFeature = !fa.error && !!(fa.data && fa.data.length);
      }
    } catch (e) { console.warn('loadSitesFeature access', e); }
    try { window.__sitesFeature = !!hasSitesFeature; } catch (e) { }
    if (!hasSitesFeature) return;
    try {
      var i = 0, step = 1000;
      for (;;) {
        var q = await sb.from('review_sites').select('site_key,apns').range(i, i + step - 1);
        if (q.error) break;
        (q.data || []).forEach(function (row) {
          if (row.site_key) reviewKeySet[row.site_key] = 1;
          (row.apns || []).forEach(function (a) { a = digits(a); if (a) reviewKeySet['APN:' + a] = 1; });
        });
        if (!q.data || q.data.length < step) break;
        i += step;
      }
    } catch (e) { console.warn('loadSitesFeature keys', e); }
  }
  function isReviewQueueKey(code, aps) {
    if (reviewKeySet[code]) return true;
    return (aps || []).some(function (a) { return reviewKeySet['APN:' + a]; });
  }

  /* ---------- data load + realtime ---------- */
  async function loadData() {

    var r = await Promise.all([
      sb.from('members').select('*'),
      sb.from('sites').select('*').is('archived_at', null),
      sb.from('site_parcels').select('*'),
      sb.from('comments').select('*').eq('entity_type', 'site').is('deleted_at', null).order('created_at')
    ]);
    for (var i = 0; i < r.length; i++) if (r[i].error) throw r[i].error;
    members = r[0].data; sites = r[1].data; parcels = r[2].data.map(function (p) { return Object.assign({ id: p.apn }, p); }); comments = r[3].data;
    rebuild();
  }
  function scheduleReload(ms) {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async function () {
      try { await loadData(); refreshAll(); } catch (e) { console.warn('sync reload', e); }
    }, ms == null ? 400 : ms);
  }
  function subscribe() {
    if (channel) { try { sb.removeChannel(channel); } catch (e) { } channel = null; }
    try {
      channel = sb.channel('map-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sites' }, function () { scheduleReload(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_parcels' }, function () { scheduleReload(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, function () { scheduleReload(); })
        .subscribe(function (st) { if (st === 'SUBSCRIBED') setState('Live · shared with the portal'); });
    } catch (e) { console.warn('realtime', e); }
  }
  function refreshAll() {
    if (window.__rev) window.__rev.refresh();
    document.querySelectorAll('.revbox').forEach(function (box) { syncBox(box); });
  }

  /* ---------- popup panel: shared fields, flag, comments ---------- */
  function syncBox(box) {
    var key = box.getAttribute('data-revkey');
    var mode = box.querySelector('.rev-mode'); if (mode) mode.textContent = me ? '(shared with the portal)' : '(saved in this browser)';
    var active = document.activeElement && box.contains(document.activeElement) && /TEXTAREA|INPUT/.test(document.activeElement.tagName);
    if (me && !active) {
      var r = cache[key];
      if (r) box.querySelectorAll('[data-f]').forEach(function (el) {
        var f = el.getAttribute('data-f');
        if (f === 'ts') el.textContent = r.ts ? 'Last edit ' + ago(r.ts) + (r.initials ? ' · ' + r.initials : '') : '';
        else if (f === 'initials') { el.value = me.display_name; el.disabled = true; }
        else if (f in r) el.value = r[f] || (f === 'status' ? 'New' : '');
      });
      else { var ini = box.querySelector('[data-f=initials]'); if (ini) { ini.value = me.display_name; ini.disabled = true; } }
    }
    var host = box.querySelector('.sync-panel');
    if (!host) { host = document.createElement('div'); host.className = 'sync-panel'; box.appendChild(host); }
    if (active && host.contains(document.activeElement)) return;
    if (!configured) { host.innerHTML = ''; return; }
    if (!me) { host.innerHTML = '<div class="sp-note">Sign in under Review tools to flag this site and see comments shared with the portal.</div>'; return; }
    var s = byKey[key];
    if (hasSitesFeature) {
      var sel = box.querySelector('[data-f=status]');
      if (sel) ['Outreach', 'LOI', 'Dead'].forEach(function (st) {
        var exists = false; for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === st) exists = true;
        if (!exists) sel.appendChild(new Option(st, st));
      });
    }
    var list = s ? comments.filter(function (c) { return c.entity_type === 'site' && c.entity_id === s.id && !c.deleted_at; }) : [];
    var link = s ? portalLink(s.code) : (hasSitesFeature && key ? portalLink(key) : '');
    var contact = '';
    if (hasSitesFeature && me) {
      contact = '<div class="sp-h">Owner contact <span class="sp-note" style="font-weight:400">(manual; shared with Sites)</span></div>' +
        '<input type="text" data-sync="contact_name" placeholder="Contact name" value="' + esc(s && s.contact_name || '') + '">' +
        '<input type="text" data-sync="contact_phone" placeholder="Phone" value="' + esc(s && s.contact_phone || '') + '">' +
        '<input type="text" data-sync="contact_email" placeholder="Email" value="' + esc(s && s.contact_email || '') + '">' +
        '<textarea data-sync="mailing_address" rows="2" placeholder="Mailing address">' + esc(s && s.mailing_address || '') + '</textarea>' +
        '<textarea data-sync="contact_notes" rows="2" placeholder="Contact notes">' + esc(s && s.contact_notes || '') + '</textarea>';
    }
    host.setAttribute('data-sites-feature', hasSitesFeature ? '1' : '0');
    host.innerHTML =
      contact +
      '<div class="sp-flag' + (s && s.flagged ? ' on' : '') + '"><button type="button" data-sync="flag">' + (s && s.flagged ? '&#9873; Flagged: look at this' : '&#9872; Flag: look at this') + '</button>' +
      (s && s.flagged ? '<span class="sp-by">' + esc(s.flagged_by || '') + ' · ' + esc(ago(s.flagged_at)) + '</span><input type="text" data-sync="flagnote" maxlength="300" placeholder="Why (optional)" value="' + esc(s.flag_note || '') + '">' : '') + '</div>' +
      '<div class="sp-h">Comments (' + list.length + ')' + (link ? ' <a href="' + esc(link) + '" target="_blank" rel="noopener">Open in portal &#8599;</a>' : '') + '</div>' +
      '<div class="sp-list">' + (list.length ? list.slice(-20).map(function (c) {
        var mine = c.author === me.display_name;
        return '<div class="sp-c"><b>' + esc(c.author) + '</b> <span class="sp-t">' + esc(ago(c.created_at)) + (c.source === 'map' ? ' · map' : ' · portal') + '</span>' + (mine ? ' <button type="button" class="sp-x" data-sync="del" data-id="' + esc(c.id) + '" title="Delete">&times;</button>' : '') + '<div>' + esc(c.body).replace(/@(\w+)/g, '<span class="sp-m">@$1</span>') + '</div></div>';
      }).join('') : '<div class="sp-note">No comments yet.</div>') + '</div>' +
      '<textarea data-sync="body" rows="2" maxlength="5000" placeholder="Comment. Type @' + esc(other()) + ' to mention."></textarea>' +
      '<button type="button" class="primary" data-sync="post">Comment</button>';
  }
  function other() { var o = members.filter(function (m) { return !me || m.display_name !== me.display_name; })[0]; return o ? o.display_name : 'Brad'; }

  async function onSyncClick(ev) {
    var b = ev.target.closest && ev.target.closest('[data-sync]'); if (!b || b.tagName === 'TEXTAREA' || b.tagName === 'INPUT') return;
    var box = b.closest('.revbox'); if (!box || !me) return;
    var key = box.getAttribute('data-revkey'), act = b.getAttribute('data-sync');
    try {
      if (act === 'flag') {
        var s = byKey[key];
        if (!s) s = (await ensureSite(key, {}, null)).data;
        var res = await sb.from('sites').update({ flagged: !s.flagged }).eq('id', s.id).select().single();
        if (res.error) throw res.error; upsertLocal(sites, res.data); rebuild(); syncBox(box);
      } else if (act === 'post') {
        var ta = box.querySelector('[data-sync=body]'), body = (ta.value || '').trim(); if (!body) return;
        b.disabled = true;
        var s2 = byKey[key] || (await ensureSite(key, {}, null)).data;
        var mentions = members.filter(function (m) { return new RegExp('@' + m.display_name + '\\b', 'i').test(body); }).map(function (m) { return m.display_name; });
        var ins = await sb.from('comments').insert({ entity_type: 'site', entity_id: s2.id, body: body, mentions: mentions, source: 'map' }).select().single();
        if (ins.error) throw ins.error; comments.push(ins.data); ta.value = ''; rebuild(); syncBox(box);
      } else if (act === 'del') {
        if (!confirm('Delete this comment?')) return;
        var d = await sb.from('comments').delete().eq('id', b.getAttribute('data-id'));
        if (d.error) throw d.error; comments = comments.filter(function (c) { return c.id !== b.getAttribute('data-id'); }); syncBox(box);
      }
      setState('All changes saved · shared with the portal');
    } catch (e) { console.warn(e); setState('Could not save: ' + (e.message || 'error')); b.disabled = false; }
  }
  async function onSyncChange(ev) {
    var el = ev.target, f = el && el.getAttribute && el.getAttribute('data-sync');
    var contact = { contact_name: 1, contact_phone: 1, contact_email: 1, mailing_address: 1, contact_notes: 1 };
    if (!f || (f !== 'flagnote' && !contact[f])) return;
    var box = el.closest('.revbox'), key = box && box.getAttribute('data-revkey'); if (!key || !me) return;
    try {
      var s = byKey[key];
      if (!s) s = (await ensureSite(key, {}, null)).data;
      var patch = {}; patch[f === 'flagnote' ? 'flag_note' : f] = el.value.trim() || null;
      var res = await sb.from('sites').update(patch).eq('id', s.id).select().single();
      if (res.error) throw res.error;
      upsertLocal(sites, res.data); rebuild();
      setState('All changes saved · shared with the portal');
    } catch (e) { console.warn(e); setState('Could not save: ' + (e.message || 'error')); }
  }

  /* ---------- sign in panel ---------- */
  function renderAuth(msg) {
    var el = document.getElementById('sync-auth'); if (!el) return;
    if (!configured) { el.innerHTML = '<div class="sp-note">Shared sync is not configured yet. Reviews are saved in this browser.</div>'; return; }
    if (me) { el.innerHTML = '<div class="sp-auth-on">Signed in as <b>' + esc(me.display_name) + '</b>. Edits are shared with the portal. <button type="button" id="sync-out">Sign out</button></div>'; return; }
    el.innerHTML = '<form id="sync-login" class="sp-auth"><div class="sp-note">Sign in with your portal login to share edits.</div>' +
      '<input type="email" id="sync-email" placeholder="Email" autocomplete="username" required>' +
      '<input type="password" id="sync-pw" placeholder="Password" autocomplete="current-password" required>' +
      '<button type="submit" class="primary">Sign in</button>' + (msg ? '<div class="sp-err">' + esc(msg) + '</div>' : '') + '</form>';
  }
  async function onAuthSubmit(ev) {
    if (!ev.target || ev.target.id !== 'sync-login') return;
    ev.preventDefault();
    var r = await sb.auth.signInWithPassword({ email: document.getElementById('sync-email').value.trim(), password: document.getElementById('sync-pw').value });
    if (r.error) renderAuth('Email or password do not match.');
  }
  async function onSession(session) {
    var email = session && session.user && session.user.email ? session.user.email.toLowerCase() : null;
    if (!email) { me = null; useLocal(); return; }
    if (starting === email || (ready && me && me.email === email)) return;
    starting = email;
    try {
      var m = await sb.from('members').select('*').eq('email', email).maybeSingle();
      if (m.error || !m.data) { me = null; await sb.auth.signOut(); renderAuth('That login is not a portal member.'); return; }
      me = m.data; await loadSitesFeature(); await loadData(); ready = true;
      window.ReviewStore.use(Backend);
      renderAuth(); refreshAll(); subscribe(); deepLink();
      setState('Signed in as ' + me.display_name + ' · shared with the portal');
    } catch (e) { console.warn('sync start', e); setState('Could not load shared data: ' + (e.message || 'error')); }
    finally { starting = false; }
  }
  function useLocal() {
    ready = false; cache = {}; snap = {}; byKey = {}; hasSitesFeature = false; reviewKeySet = {};
    if (channel) { try { sb.removeChannel(channel); } catch (e) { } channel = null; }
    if (window.ReviewStore) window.ReviewStore.use(Local);
    renderAuth(); refreshAll(); setState(configured ? 'Not signed in: reviews are saved in this browser only.' : 'Reviews are saved in this browser only.');
  }

  /* ---------- #apn= deep link from the portal ---------- */
  /* Deep links (2026-12-16): ?site=ID or #site=ID opens that site's popup; ?apn= also accepted alongside #apn=. */
  function dlParam(name) {
    var re = new RegExp('[#&?]' + name + '=([^&#]+)', 'i'), m = re.exec(location.hash || '') || re.exec(location.search || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1]).trim(); } catch (e) { return m[1].trim(); }
  }
  function deepLink() {
    if (!window.__rev) return;
    var sid = dlParam('site');
    if (sid && typeof SITES !== 'undefined') {
      var hit = SITES.find(function (t) { return String(t[0]).toUpperCase() === sid.toUpperCase(); });
      if (hit) {
        setTimeout(function () { window.__rev.zoomToKey(String(hit[0]), true); }, 300);
        setTimeout(function () { document.querySelectorAll('.revbox').forEach(syncBox); }, 900);
        return;
      }
    }
    var ap = dlParam('apn'); if (!ap) return;
    var m = [null, ap];
    var apn = digits(m[1]); if (!apn) return;
    /* AA-21: an #apn= / ?apn= link opens that parcel's own popup (parcel-view.js); fall back to the site. */
    setTimeout(function () { if (window.__pvOpenParcel && window.__pvOpenParcel(apn)) return; window.__rev.zoomToKey(mapKeyForApn(apn), true); }, 300);
    setTimeout(function () { document.querySelectorAll('.revbox').forEach(syncBox); }, 900);
  }

  function addStyles() {
    var css = '.sync-panel{margin-top:8px;border-top:1px solid #e5e7eb;padding-top:8px;font-size:12px}' +
      '.sync-panel textarea{width:100%;box-sizing:border-box;margin:6px 0 4px;font:inherit}' +
      '.sp-flag button{border:1px solid #f59e0b;background:#fff7ed;color:#92400e;border-radius:6px;padding:3px 8px;cursor:pointer;font-size:12px}' +
      '.sp-flag.on button{background:#f59e0b;color:#fff}.sp-flag input{width:100%;box-sizing:border-box;margin-top:4px;font:inherit}' +
      '.sp-by,.sp-t{color:#6b7280;font-size:11px;margin-left:6px}.sp-h{font-weight:600;margin:8px 0 4px;display:flex;gap:8px;align-items:center}.sp-h a{font-weight:400;margin-left:auto}' +
      '.sp-list{max-height:160px;overflow:auto}.sp-c{padding:4px 0;border-top:1px solid #f3f4f6}.sp-m{color:#4f46e5;background:#eef2ff;border-radius:4px;padding:0 2px}' +
      '.sp-x{border:0;background:none;color:#9ca3af;cursor:pointer;float:right}.sp-note{color:#6b7280;font-size:12px;margin:4px 0}.sp-err{color:#b91c1c;font-size:12px;margin-top:4px}' +
      '.sp-auth input{width:100%;box-sizing:border-box;margin:3px 0;font:inherit}.sp-auth-on{font-size:12px;margin:4px 0 8px}#sync-auth{margin-bottom:8px}' +
      '.sync-panel input[data-sync^="contact"],.sync-panel textarea[data-sync^="contact"],.sync-panel textarea[data-sync=mailing_address]{width:100%;box-sizing:border-box;margin:3px 0;font:inherit;padding:4px 6px}';
    var st = document.createElement('style'); st.id = 'portal-sync-css'; st.textContent = css; document.head.appendChild(st);
  }

  /* ---------- login gate: the map data is not in this page; it is loaded from the database after sign in ---------- */
  var gateEl = null, mapStarted = false, gateBusy = false, gateMsg = '';
  function gateUI(html) {
    if (!gateEl) {
      gateEl = document.createElement('div'); gateEl.id = 'sync-gate';
      gateEl.style.cssText = 'position:fixed;inset:0;z-index:5000;background:#f3f4f6;display:flex;align-items:center;justify-content:center;font:14px system-ui,sans-serif;color:#111';
      document.body.appendChild(gateEl);
    }
    gateEl.innerHTML = '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:22px;width:min(340px,90vw);box-shadow:0 4px 20px rgba(0,0,0,.08)">' + html + '</div>';
  }
  function gateLogin(msg) {
    msg = msg || gateMsg;
    gateUI('<h2 style="margin:0 0 4px;font-size:18px">Shared screening map</h2><div style="color:#6b7280;margin-bottom:12px">Private. Sign in with your portal login to load the map.</div>' +
      '<form id="gate-form"><input type="email" id="gate-email" placeholder="Email" autocomplete="username" required style="width:100%;box-sizing:border-box;margin:3px 0;padding:8px;font:inherit">' +
      '<input type="password" id="gate-pw" placeholder="Password" autocomplete="current-password" required style="width:100%;box-sizing:border-box;margin:3px 0;padding:8px;font:inherit">' +
      '<button type="submit" style="width:100%;margin-top:8px;padding:9px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font:600 14px system-ui;cursor:pointer">Sign in</button></form>' +
      (msg ? '<div style="color:#b91c1c;margin-top:8px">' + esc(msg) + '</div>' : ''));
    var f = document.getElementById('gate-form');
    f.addEventListener('submit', async function (ev) {
      ev.preventDefault(); gateMsg = '';
      var r = await sb.auth.signInWithPassword({ email: document.getElementById('gate-email').value.trim(), password: document.getElementById('gate-pw').value });
      if (r.error) gateLogin('Email or password do not match.');
    });
  }
  async function fetchMapDataSupabase() {
    var parts = [], page = 3, i = 0, total = null;
    // fetch in small groups so each response stays modest
    for (;;) {
      var r = await sb.from('map_data').select('part,data').eq('dataset', 'current').order('part').range(i, i + page - 1);
      if (r.error) throw r.error;
      if (!r.data.length) break;
      r.data.forEach(function (x) { parts[x.part] = x.data; });
      i += r.data.length;
      gateUI('<div style="font-weight:600">Loading map data</div><div style="color:#6b7280;margin-top:6px">' + i + ' of about 21 parts</div>');
      if (r.data.length < page) break;
    }
    if (!parts.length) throw new Error('no_data');
    return parts.join('');
  }
  // Static copy on GitHub Pages first (common/static-data.js); Supabase map_data only as a fallback.
  async function fetchMapData() {
    if (window.StaticMapData) {
      try { return await window.StaticMapData.b64('current'); }
      catch (e) { console.warn('static map data unavailable, using Supabase', e); }
    }
    return fetchMapDataSupabase();
  }
  async function gateSession(session) {
    var email = session && session.user && session.user.email ? session.user.email.toLowerCase() : null;
    if (!email) { if (mapStarted) { location.reload(); return; } gateLogin(); return; }
    if (mapStarted || gateBusy) return;
    gateBusy = true;
    try {
      gateUI('<div style="font-weight:600">Checking access...</div>');
      var m = await sb.from('members').select('email').eq('email', email).maybeSingle();
      if (m.error || !m.data) { gateMsg = 'That login is not a portal member.'; await sb.auth.signOut(); gateLogin(); return; }
      var b64 = await fetchMapData();
      gateUI('<div style="font-weight:600">Starting map...</div>');
      mapStarted = true;
      await window.__startMap(b64);
      var t0 = Date.now();
      (function waitMap() { if (typeof map !== 'undefined' && map && typeof SITES !== 'undefined' && document.getElementById('revtools')) { if (gateEl) { gateEl.remove(); gateEl = null; } } else if (Date.now() - t0 < 60000) setTimeout(waitMap, 200); })();
    } catch (e) { console.warn('map load', e); gateLogin('Could not load the map: ' + (e && e.message || 'error')); }
    finally { gateBusy = false; }
  }

  function boot() {
    if (!window.ReviewStore || !window.__rev || typeof map === 'undefined' || !map || typeof SITES === 'undefined' || !document.getElementById('revtools')) { setTimeout(boot, 300); return; }
    Local = window.ReviewStore.backend;
    addStyles(); renderAuth();
    function hookBoxes() { document.querySelectorAll('.revbox').forEach(function (box) { syncBox(box); }); }
    map.on('popupopen', function () {
      hookBoxes();
      setTimeout(hookBoxes, 0);
      setTimeout(hookBoxes, 80);
      setTimeout(hookBoxes, 300);
    });
    if (!window.__syncBoxMo) {
      window.__syncBoxMo = new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          if (!m.addedNodes) return;
          m.addedNodes.forEach(function (n) {
            if (!n || n.nodeType !== 1) return;
            var boxes = [];
            if (n.classList && n.classList.contains('revbox')) boxes.push(n);
            else if (n.querySelectorAll) n.querySelectorAll('.revbox').forEach(function (b) { boxes.push(b); });
            boxes.forEach(function (b) { if (!b.querySelector('.sync-panel')) syncBox(b); });
          });
        });
      });
      window.__syncBoxMo.observe(document.body, { childList: true, subtree: true });
    }
    document.body.addEventListener('click', onSyncClick);
    document.body.addEventListener('change', onSyncChange);
    document.body.addEventListener('submit', onAuthSubmit);
    document.body.addEventListener('click', function (e) { if (e.target && e.target.id === 'sync-out' && sb) sb.auth.signOut(); });
    window.addEventListener('hashchange', deepLink);
    sb.auth.getSession().then(function (r) { if (r.data && r.data.session) onSession(r.data.session); });
  }

  function init() {
    if (!configured || !window.supabase) { gateUI('<h2 style="margin:0 0 6px;font-size:18px">Shared screening map</h2><div style="color:#6b7280">Not configured yet.</div>'); return; }
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    window.__sbClient = sb;
    sb.auth.onAuthStateChange(function (ev, session) {
      setTimeout(function () { gateSession(session); if (mapStarted) onSession(session); }, 0);
    });
    boot();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
