# Grammy ERP

Manufacturing management system of Grammy Electronics (EMS, home audio).
Live at https://erp.grammyelectronics.com

## Parts

| Part | Where |
|---|---|
| Screens | This repository: React, TypeScript, Vite, Tailwind CSS, shadcn-ui |
| Database, logins, file storage | Supabase; changes are SQL files in `supabase/migrations` |
| Backend functions | `supabase/functions`, deployed to Supabase |

The database is described in `docs/DATABASE.md`. `CLAUDE.md` says which page is the only place for what.

## Run it on a computer

Needs Node.js and npm.

```sh
npm ci
npm run dev      # http://localhost:8080, uses the LIVE database
```

## Build

```sh
npm run build    # output in dist/
```

`dist/` is a plain static site and runs on any web host. The host must return
`index.html` for page addresses such as `/masters`. `public/.htaccess` does this
on Apache and LiteSpeed (Hostinger); Cloudflare Pages does it by itself.

## Making changes

1. Work on a branch, never directly on `main`.
2. Run `npm run check:terms` and `npm run build`; both must pass. (`npm run lint`
   still reports many older issues.) After a database change also run
   `node scripts/local-db.mjs`: it rebuilds the database on your computer and checks it.
3. Merge to `main` after approval, then deploy.

Pushing code does not change the database. Run migrations and deploy backend
functions on Supabase separately.
