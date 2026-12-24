# Hosting and team tasks

## Hosting (since 23 Dec 2026)

- `erp.grammyelectronics.com` is served from Hostinger. Database, logins and functions are on Supabase.
- To publish a change: `npm ci && npm run build`, then put the contents of `dist/`
  (including `.htaccess`) in the site's `public_html` on Hostinger.
- Order: database change first, then the new files in `public_html/assets` (scripts, styles and the
  `.woff2` typefaces), and `index.html` last, so nobody gets a page whose files are not there yet. Old
  files in `assets` can stay: open tabs still use them. The ERP tells people with an open tab that there
  is a new version.
- Try it before everybody gets it: upload the new `index.html` as `next.html` and open
  `erp.grammyelectronics.com/next.html`.
- Never open a new file's address before it is uploaded: Hostinger remembers "not found" for about 5 minutes,
  and the page stays blank until then. If `next.html` is blank, wait and reload before looking further.
- The AI of Ask the ERP lies in `public_html/ai`, not in this repository: `gemma-4-e2b-web.litertlm` (2.0 GB, Google's
  Gemma 4 E2B for browsers from `litert-community/gemma-4-E2B-it-litert-lm`, commit `c6a1202`, sha256 `3a08e8d9…af35b5`) and
  `wasm-0.21.0/` (the folder `wasm` of the npm package `@litert-lm/core` 0.21.0). Both Apache 2.0. A new version of the
  package needs its own folder there and the name in `src/lib/ask/engine.ts`. Without these files only the AI is missing.
- Pushing to GitHub does not publish. Hostinger's "Deploy from Git" can do that once the
  repository owner approves Hostinger on GitHub.

## Team tasks (My Tasks)

- Tables `team_tasks` and `task_heads`, migration `20261223100000_team_tasks.sql`.
- Task heads (Akshay, Anmol, Ankit, Samarth) see, add, change and delete every task. This gives
  no other right in the ERP. Everyone else sees their own tasks and changes status and remarks.
- An owner without a login keeps their name on the task; the heads look after it.
- Meeting tasks come in through the `erp-mcp` connector (`add_meeting_tasks`). It only adds, and
  never adds the same task of a meeting twice.
