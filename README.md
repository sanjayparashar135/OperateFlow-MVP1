# OperateFlow MVP1

AI-powered enterprise delivery coordination platform for Oracle Integration Cloud (OIC) and Oracle Managed File Transfer (OMFT).

Builds 1–3 delivered foundation, auth/RBAC/draft intake, and real OpenAI Intelligent Intake with observability. **Builds 4 & 5** add end-to-end request submission, database-backed ServiceNow/Jira staging adapters, Solution Architect assessment, and AI-assisted estimation.

See [docs/product-roadmap.md](docs/product-roadmap.md).

## Development principle (MVP1)

Prioritize demonstrable business value and functional AI capabilities. Avoid unnecessary production-level complexity for MVP1. Clearly document simulated integrations and production limitations. Future client deployments will use approved enterprise SSO.

## Prerequisites

- Node.js 20.19+ (Node 24 verified; required by Prisma 7)
- npm 10+
- Docker Desktop running (for PostgreSQL)
- OpenAI API key (for live Intelligent Intake and AI estimation)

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
- Select **Requester** for Intelligent Intake and submission
- Select **Solution Architect** for Architect Workbench / estimation
- Select **Project Manager** / **Developer** for submitted request visibility
- Select **Development Lead** for Administration + Observability
- API health: http://127.0.0.1:3001/api/v1/health

### Browser walkthrough (complete business scenario)

1. Sign in as **Requester** → Intelligent Intake → complete project + at least one OIC/OMFT flow (chat and/or form).
2. Open **Review & submit** → confirm completeness → **Confirm submission**.
3. Note generated ServiceNow (`RITM…`) and Jira (`OF-…`) identifiers (clickable simulated records).
4. Switch to **Solution Architect** → Architect Workbench → open the submitted project.
5. Assess each flow: solution approach, notes, five-category hours. Optionally **Generate AI Estimate** when ≥5 comparable finalized Jira records exist.
6. **Finalize Estimate** per flow → project status moves to Partially Estimated / Estimation Complete.
7. Switch to **Project Manager** or **Requester** → Requests / Dashboard to view linked IDs and totals.
8. As **Development Lead** → Observability → filter workflow `estimation_analysis` or `intelligent_intake_turn`.

### OpenAI configuration

| Variable | Purpose | Default |
|----------|---------|---------|
| `OPENAI_API_KEY` | Server-side OpenAI credentials | _(empty)_ |
| `OPENAI_PRIMARY_MODEL` | Intake + Estimation Analysis Agent | `gpt-4o-mini` |
| `OPENAI_CLASSIFIER_MODEL` | Intent classification | `gpt-4o-mini` |
| `OPENAI_MAX_OUTPUT_TOKENS` | Max output tokens per call | `1800` |
| `OPENAI_TIMEOUT_MS` | Request timeout | `60000` |
| `OPENAI_MAX_RETRIES` | SDK retries | `2` |
| `OPENAI_USD_TO_CAD` | Estimated cost display conversion | `1.39` |

Uses the official OpenAI Node.js SDK **Responses API** with structured outputs. All LLM calls are server-side. If the API key is missing, intake forms and manual architect estimation remain usable; AI endpoints return a clear configuration error.

Observability CAD costs are **estimates** from configurable list-price assumptions — not OpenAI invoices.

### Demo personas

| Persona | Notable access |
|---------|----------------|
| Requester | Intelligent Intake, own drafts, submit, view own estimates |
| Solution Architect | Architect Workbench, assessment, AI estimation assistance |
| Project Manager / Developer | Submitted requests and estimates (read-only for Developer) |
| Development Lead | Administration + Observability |

### Simulated integrations

ServiceNow and Jira are **database-backed staging tables** (`SERVICENOW_STG_TBL`, `JIRA_STG_TBL`), not live external APIs. Replaceable adapter interfaces (`ServiceNowIntegration`, `JiraIntegration`) keep future API swaps straightforward. UI drawers clearly label records as simulated.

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
npm audit
npm audit --omit=dev
```

Optional bounded live smoke (requires `OPENAI_API_KEY`):

```bash
npm run ai:smoke -w server
```

## Notes

- Development services bind to localhost only.
- Demo Mode must be enabled explicitly via `AUTH_MODE=demo` and cannot run when `NODE_ENV=production`.
- Private drafts remain requester-owned; other personas see submitted requests only.
- Post-submission change management, requester estimate approval, resource assignment, Teams/Outlook, and real Jira/ServiceNow APIs remain out of scope.
- Do not commit secrets.
