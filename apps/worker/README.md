# @stepwise/worker

Runs background jobs (BullMQ queues `ai`, `checks`, `notifications`, and the daily retention clean-up).
It is the same build as `@stepwise/api`, started with `--mode=worker`: it builds the app's modules
but opens no HTTP server. It needs `REDIS_URL`.

```sh
pnpm build                 # builds apps/api (the worker has no build of its own)
pnpm start:worker          # node apps/api/dist/main.js --mode=worker, reading apps/api/.env
```

Run the API next to it with `APP_MODE=api`, so the API process never starts workers.
Without Redis, use `APP_MODE=all` (the default) and skip this process: jobs then run inside the API.
