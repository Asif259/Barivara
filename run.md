# Local development commands

Use Node.js 24 and npm 11.19.0. From the repository root:

```sh
npm ci --include=dev
npm run prisma:generate
npm run dev
```

Configure `apps/api/.env` and `apps/web/.env` from the examples before starting. The default development URLs are API `http://localhost:4000/api/v1` and web `http://localhost:3000`.

| Task | Command |
|---|---|
| API only | `npm run dev -- --filter=barivara-api` |
| Web only | `npm run dev -- --filter=barivara-web` |
| Both applications | `npm run dev` |
| Checks | `npm run check` |
| Build both applications | `npm run build:all` |
| Hostinger API build | `npm run build` |
| Graph refresh | `npm run graph:refresh` |
| Graph freshness | `npm run graph:status` |

See [AI-assisted development and CI/CD](docs/development-workflow.md) for isolated integration testing and release configuration.
