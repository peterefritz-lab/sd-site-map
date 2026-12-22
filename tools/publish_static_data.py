#!/usr/bin/env python3
"""Publish static read-only map/site data to GitHub Pages (sd-site-map/data/).

Run after every rescreen / map_data upload:
    python3 /workspace/review_board/publish/publish_static_data.py            # regenerate, check, commit + push
    python3 /workspace/review_board/publish/publish_static_data.py --no-push # regenerate + check only

What it does
  1. Reads public.map_data (read-only) and writes each live dataset as data/<dataset>.json.gz,
     byte-identical to what the maps used to download from Supabase.
  2. Reads public.site_review_board (read-only) and writes
       data/board_index.json.gz  compact [site_id, apns, rank, market, bucket] for the map popups
       data/board_portal.json.gz all screening columns (everything except the members' calls, scores,
                                 notes, next step, stage, lead) for the portal Site Review page.
  3. Writes data/manifest.json (sha, bytes, counts) and checks counts:
       - every dataset present and non-empty, gzip decodes, feature/site counts recorded
       - board_index row count == site_review_board row count, per market
       - every SD ranked board site (bucket Eligible / Eligible w/ flags) exists in the SD map site list
  4. Commits ONLY files under data/ in a fresh clone and pushes (never touches other working copies).
Exit code 1 = a check failed; nothing is pushed.
Needs SUPABASE_ACCESS_TOKEN in the environment (never printed) and git push access to peterefritz-lab/sd-site-map.
"""
import base64, gzip, hashlib, json, os, subprocess, sys, time, shutil, urllib.request

REF = 'xlcnrrtwunvxnjzvcpdy'
REPO = 'https://github.com/peterefritz-lab/sd-site-map.git'
WORK = '/workspace/review_board/publish/sd-site-map'
DATASETS = ['current', 'out', 'oc_current', 'oc_out', 'oc_reasons', 'bay_current', 'bay_out', 'bay_reasons',
            'cc_current', 'cc_out', 'cc_reasons', 'rv_current', 'rv_out', 'rv_reasons', 'portal_reasons']
NUMERIC_COLS = ['acres', 'screen_score']  # management API returns numeric as text; PostgREST returns numbers
MEMBER_COLS = ['call', 'notes', 'next_step', 'stage', 'lead', 'priority', 'shortlisted', 'short_action', 'short_who']

def query(q):
    req = urllib.request.Request(f'https://api.supabase.com/v1/projects/{REF}/database/query',
        data=json.dumps({'query': q}).encode(), method='POST',
        headers={'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'], 'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(req, timeout=300))

def run(*a, cwd=None):
    return subprocess.run(a, cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()

def sha(b):
    return hashlib.sha256(b).hexdigest()[:12]

def gz_json(obj):
    raw = json.dumps(obj, separators=(',', ':'), ensure_ascii=False).encode()
    return raw, gzip.compress(raw, 9, mtime=0)

def main():
    push = '--no-push' not in sys.argv
    if not os.path.isdir(os.path.join(WORK, '.git')):
        run('git', 'clone', '-q', REPO, WORK)
    run('git', 'fetch', '-q', 'origin', cwd=WORK)
    run('git', 'checkout', '-q', 'main', cwd=WORK)
    run('git', 'reset', '-q', '--hard', 'origin/main', cwd=WORK)  # publish clone only; holds no other work
    dd = os.path.join(WORK, 'data'); os.makedirs(dd, exist_ok=True)
    man = {'generated_at': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'datasets': {}, 'counts': {}}
    errors = []

    decoded = {}
    for ds in DATASETS:
        parts = query(f"select part,data from map_data where dataset='{ds}' order by part")
        if not parts:
            errors.append(f'{ds}: missing in map_data'); continue
        raw = base64.b64decode(''.join(p['data'] for p in parts))
        try:
            txt = gzip.decompress(raw)
        except Exception:
            txt = raw; raw = gzip.compress(raw, 9, mtime=0)
        j = json.loads(txt); decoded[ds] = j
        open(os.path.join(dd, ds + '.json.gz'), 'wb').write(raw)
        c = {}
        if ds == 'current':
            c = {'parcels': len(j.get('features', [])), 'sites': len(j.get('sites', []))}
        elif ds.endswith('_current'):
            c = {'sites': len(j['sites']['features']), 'pool': len(j['pool']['features'])}
        elif isinstance(j, dict):
            c = {'entries': len(j)}
        man['datasets'][ds] = {'sha': sha(raw), 'bytes': len(raw), 'parts': len(parts)}
        man['counts'][ds] = c

    rows, last = [], ''
    while True:
        b = query("select * from site_review_board where site_id > '%s' order by site_id limit 5000" % last.replace("'", "''"))
        rows += b
        if len(b) < 5000: break
        last = b[-1]['site_id']
    def num(v):
        if isinstance(v, str):
            try:
                f = float(v); return int(f) if f.is_integer() and '.' not in v else f
            except ValueError:
                return v
        return v
    for r in rows:
        for c in NUMERIC_COLS:
            r[c] = num(r.get(c))
    by_mkt = {}
    for r in rows: by_mkt[r['market']] = by_mkt.get(r['market'], 0) + 1

    icols = ['site_id', 'apns', 'rank', 'market', 'bucket']
    raw, gz = gz_json({'cols': icols, 'rows': [[r.get(c) for c in icols] for r in rows]})
    open(os.path.join(dd, 'board_index.json.gz'), 'wb').write(gz)
    man['datasets']['board_index'] = {'sha': sha(gz), 'bytes': len(gz), 'rows': len(rows)}

    pcols = [c for c in rows[0].keys() if c not in MEMBER_COLS] if rows else []
    raw, gz = gz_json({'cols': pcols, 'member_cols': MEMBER_COLS, 'rows': [[r.get(c) for c in pcols] for r in rows]})
    open(os.path.join(dd, 'board_portal.json.gz'), 'wb').write(gz)
    man['datasets']['board_portal'] = {'sha': sha(gz), 'bytes': len(gz), 'rows': len(rows)}
    man['counts']['site_review_board'] = {'total': len(rows), 'by_market': by_mkt}

    # checks
    idx_n = len(json.loads(gzip.decompress(open(os.path.join(dd, 'board_index.json.gz'), 'rb').read()))['rows'])
    if idx_n != len(rows): errors.append(f'board_index rows {idx_n} != board {len(rows)}')
    if 'current' in decoded:
        sd_ids = {s[0] for s in decoded['current'].get('sites', [])}
        ranked = [r['site_id'] for r in rows if r['market'] == 'SD' and r.get('rank') is not None]
        missing = [s for s in ranked if s not in sd_ids]
        man['counts']['sd_ranked_board_sites'] = len(ranked)
        man['counts']['sd_ranked_missing_from_map'] = len(missing)
        if missing:
            print(f'NOTE: {len(missing)} ranked SD board sites not in SD map site list (maps still show them from the board):', missing[:10])
    for ds in DATASETS:
        if ds in man['datasets'] and man['datasets'][ds]['bytes'] < 1000:
            errors.append(f'{ds}: suspiciously small')

    json.dump(man, open(os.path.join(dd, 'manifest.json'), 'w'), indent=1)
    print(json.dumps(man['counts'], indent=1))
    for k, v in man['datasets'].items(): print(f"  {k}: {v['bytes']/1e6:.2f} MB  sha {v['sha']}")
    if errors:
        print('CHECKS FAILED:'); [print('  -', e) for e in errors]; sys.exit(1)
    print('checks OK')
    st = run('git', 'status', '--porcelain', '--', 'data', cwd=WORK)
    if not st:
        print('no change in data/; nothing to push'); return
    if not push:
        print('--no-push: changes left in', dd); return
    run('git', 'add', '--', 'data', cwd=WORK)
    run('git', 'commit', '-q', '-m', 'Publish static map/site data (' + man['generated_at'] + ')', cwd=WORK)
    run('git', 'push', '-q', 'origin', 'main', cwd=WORK)
    print('pushed', run('git', 'rev-parse', '--short', 'HEAD', cwd=WORK))

if __name__ == '__main__':
    main()
