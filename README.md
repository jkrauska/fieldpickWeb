# fieldpickWeb

Field and game scheduling for youth baseball leagues, running in the browser.
It's live at **[fieldpick.com](https://fieldpick.com)**.

This is a web rewrite of [fieldpick](https://github.com/jkrauska/fieldpick) (and
[James Harvey's fall variant](https://github.com/jamesmharvey/fieldpick)), the
PuLP/CBC scheduler San Francisco Little League has used since 2023. The schedule
is still solved as a mixed-integer program, now with [HiGHS](https://highs.dev)
compiled to WebAssembly running in a Web Worker, so nothing has to be installed.

See [plan.md](plan.md) for the roadmap.

## Layout

```
apps/web/          React + Vite SPA and the Cloudflare Worker API (Hono, D1, R2)
packages/core/     season schema, slot generation, validation (pure TypeScript)
packages/solver/   model builder + HiGHS wrapper (browser and Node)
fixtures/          test seasons and schedules: team codes only, no personal data
scripts/           privacy guard, git hooks
```

## Develop

```bash
pnpm install
./scripts/install-hooks.sh
pnpm test
pnpm dev            # http://localhost:5173
```

The database schema is in `apps/web/migrations`. To apply it locally:

```bash
pnpm --filter @fieldpick/web db:migrate:local
```

## Privacy

This repo is public. Coach names, emails, phone numbers and rosters never go in
git; they belong in the league's database. Teams are referred to by code
(`Majors_07`). `pnpm privacy` runs in CI and as a pre-commit hook.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
