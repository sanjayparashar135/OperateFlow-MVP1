# OperateFlow MVP1

AI-powered enterprise delivery coordination platform for Oracle Integration Cloud (OIC) and Oracle Managed File Transfer (OMFT).

Build 1 delivered the application foundation. Build 2 added authentication modes, RBAC, versioned intake templates, and draft intake. Build 3 adds real OpenAI Intelligent Intake and AI observability.

See [docs/product-roadmap.md](docs/product-roadmap.md).

## Development principle (MVP1)

Prioritize demonstrable business value and functional AI capabilities. Avoid unnecessary production-level complexity for MVP1. Clearly document simulated integrations and production limitations. Future client deployments will use approved enterprise SSO.

## Prerequisites

- Node.js 20.19+ (Node 24 verified; required by Prisma 7)
- npm 10+
- Docker Desktop running (for PostgreSQL)
- OpenAI API key (for live Intelligent Intake)

## Quick start (Demo Mode)

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
copy .env.example .env
# Set SESSION_SECRET (32+ chars)
# Set AUTH_MODE=demo
# Set OPENAI_API_KEY for live AI (optional for UI/manual intake)

# 3. Start PostgreSQL
npm run db:up

# 4. Generate Prisma client and apply migrations
npm run db:generate
npm run db:migrate

# 5. Bootstrap demo personas + published intake template
npm run seed:demo-personas

# 6. Start API and UI (separate terminals)
npm run dev:server
npm run dev:app
```

- UI: http://127.0.0.1:5173/
- Select **Requester** for Intelligent Intake
- Select **Development Lead** for Administration + Observability
- API health: http://127.0.0.1:3001/api/v1/health

### OpenAI configuration

| Variable | Purpose | Default |
|----------|---------|---------|
| `OPENAI_API_KEY` | Server-side OpenAI credentials | _(empty)_ |
| `OPENAI_PRIMARY_MODEL` | Extraction / guidance / review / assistance | `gpt-4o-mini` |
| `OPENAI_CLASSIFIER_MODEL` | Intent classification | `gpt-4o-mini` |
| `OPENAI_MAX_OUTPUT_TOKENS` | Max output tokens per call | `1800` |
| `OPENAI_TIMEOUT_MS` | Request timeout | `60000` |
| `OPENAI_MAX_RETRIES` | SDK retries | `2` |
| `OPENAI_USD_TO_CAD` | Estimated cost display conversion | `1.39` |

Uses the official OpenAI Node.js SDK **Responses API** with structured outputs. All LLM calls are server-side. If the API key is missing, intake forms remain usable manually and AI endpoints return a clear configuration error.

Observability CAD costs are **estimates** from configurable list-price assumptions — not OpenAI invoices.

### Demo personas

| Persona | Notable access |
|---------|----------------|
| Requester | Intelligent Intake chat + draft forms |
| Solution Architect / Project Manager / Developer | Delivery personas |
| Development Lead | Administration + Observability |

## Useful commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run seed:demo-personas
npm run seed:dev-users
npm run persistence:test
npm run db:down
```

Optional bounded live smoke (requires `OPENAI_API_KEY`):

```bash
npm run ai:smoke -w server
```

## Notes

- Development services bind to localhost only.
- Demo Mode must be enabled explicitly via `AUTH_MODE=demo` and cannot run when `NODE_ENV=production`.
- Final submission, Jira/ServiceNow ticket creation, and Architect estimation remain deferred (Build 4+).
- Do not commit secrets.
