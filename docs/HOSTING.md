# Hosting and team tasks

## Hosting (since 23 Dec 2026)

- `erp.grammyelectronics.com` is served from Hostinger. Database, logins and functions are on Supabase.
- To publish a change: `npm ci && npm run build`, then put the contents of `dist/`
  (including `.htaccess`) in the site's `public_html` on Hostinger.
- Pushing to GitHub does not publish. Hostinger's "Deploy from Git" can do that once the
  repository owner approves Hostinger on GitHub.

## Team tasks (My Tasks)

- Tables `team_tasks` and `task_heads`, migration `20261223100000_team_tasks.sql`.
- Task heads (Akshay, Anmol, Ankit, Samarth) see, add, change and delete every task. This gives
  no other right in the ERP. Everyone else sees their own tasks and changes status and remarks.
- An owner without a login keeps their name on the task; the heads look after it.
- Meeting tasks come in through the `erp-mcp` connector (`add_meeting_tasks`). It only adds, and
  never adds the same task of a meeting twice.
