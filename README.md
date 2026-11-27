# OperateFlow MVP1

AI-powered enterprise delivery coordination platform foundation for Oracle Integration Cloud (OIC) and Oracle Managed File Transfer (OMFT).

Build 1 provides the application shell, Fastify API, PostgreSQL persistence foundation, and professional empty states. Domain features (intake, estimation, observability UI) are intentionally not implemented yet. See [docs/product-roadmap.md](docs/product-roadmap.md).

## Prerequisites

- Node.js 20.19+ (Node 24 verified; required by Prisma 7)
- npm 10+
- Docker Desktop running (for PostgreSQL)

## Quick start

```bash
# 1. Install dependencies (single root lockfile)
npm install

# 2. Configure environment
copy .env.example .env

# 3. Start PostgreSQL (requires Docker Desktop)
npm run db:up

# 4. Generate Prisma client and apply migrations
npm run db:generate
npm run db:migrate

# 5. Start API and UI (separate terminals)
npm run dev:server
npm run dev:app
```

- UI: http://127.0.0.1:5173/
- API health: http://127.0.0.1:3001/api/v1/health
- API ready: http://127.0.0.1:3001/api/v1/ready

## Workspace layout

| Path | Role |
|------|------|
| `app/` | React + Vite + Tailwind frontend |
| `server/` | Fastify + Prisma API |
| `docker-compose.yml` | Local PostgreSQL (bound to 127.0.0.1) |
| `docs/product-roadmap.md` | Product direction reference |

## Useful commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run persistence:test
npm run persistence:restart
npm run db:down
```

## Notes

- Development services bind to localhost only.
- `.env` is Git-ignored; `.env.example` contains placeholders only.
- Do not commit secrets.
- Prisma Client is generated to `server/src/generated/` (Git-ignored). Run `npm run db:generate` after install.
- Root `overrides.effect` pins a patched `effect@3.22.5` until Prisma ships a release that does so itself.
