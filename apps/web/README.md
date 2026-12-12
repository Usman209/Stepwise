# Stepwise web

Next.js front end for the Stepwise API. See the root README, section "Web app".

```bash
cp .env.example .env.local
pnpm install            # from the repo root (pnpm workspace)
pnpm dev                # http://localhost:3001
pnpm test:ui            # Playwright smoke tests (after `pnpm build`)
```

- `src/app/bff/`: server-side auth and API proxy (tokens stay in httpOnly cookies)
- `src/lib/`: API client, types, en/ur dictionary
- `src/components/`: shared UI, step editor
