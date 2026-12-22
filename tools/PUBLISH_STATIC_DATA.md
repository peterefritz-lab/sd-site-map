# Publishing the static map data (run after every rescreen)

The maps and the portal Site Review page load the big read-only screening data from static files in `data/`
on GitHub Pages instead of Supabase. Supabase is still the source for sign-in and for the Site Review calls,
scores, notes, next steps, stage and owner.

**After you upload new screening results to Supabase (`map_data` or `site_review_board` screening columns), republish:**

    python3 /workspace/review_board/publish/publish_static_data.py

(or `python3 tools/publish_static_data.py` from a clone of this repo).

- Reads Supabase (read-only), rewrites `data/*.json.gz` and `data/manifest.json`, and checks the counts
  (every dataset present, board index rows = site_review_board rows, ranked SD board sites present on the SD map).
- If a check fails it exits 1 and pushes nothing.
- Commits only `data/` from its own clone at `/workspace/review_board/publish/sd-site-map`, so it never touches
  other working copies or uncommitted edits.
- `--no-push` regenerates and checks without committing.
- GitHub Pages updates about a minute after the push. Browsers pick up new files because each file URL carries
  its content hash from the manifest.

If the static files are missing or stale, the maps still work: every loader falls back to the old Supabase
`map_data` read when a static file fails, and sites that exist on only one side still show.
Add `?static=0` to a map or portal URL to force the old Supabase reads.

Rollback: `git revert` the egress-fix commits (code) and push; the data in Supabase is unchanged.
