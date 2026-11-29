# OperateFlow MVP1

AI-powered enterprise delivery coordination platform for Oracle Integration Cloud (OIC) and Oracle Managed File Transfer (OMFT).

Builds 1–3 delivered foundation, auth/RBAC/draft intake, and real OpenAI Intelligent Intake with observability. **Builds 4 & 5** add end-to-end request submission, database-backed ServiceNow/Jira staging adapters, Solution Architect assessment, and AI-assisted estimation. **Build 7** adds the OperateFlow Administrator workspace for AI observability, debugger, evaluations, prompt/config versioning, and continuous improvement. **Build 8** simplifies Intelligent Intake to five optional business information areas (`intake-v7`), superseding the Excel-based questionnaire for this demo, and provides a clean demo-data baseline.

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

- Product landing: http://127.0.0.1:5173/
- Choose a persona → **Enter Workspace** → dashboard at `/dashboard`
- Select **Requester** for Intelligent Intake and submission
- Select **Solution Architect** for Architect Workbench / estimation
- Select **Project Manager** / **Developer** for submitted request visibility
- Select **Development Lead** for delivery oversight of submitted requests
- Select **OperateFlow Administrator** for AI Administration (observability, debugger, evaluations, prompts, templates, health)
- API health: http://127.0.0.1:3001/api/v1/health
- Admin guide: [docs/admin/ai-administration-guide.md](docs/admin/ai-administration-guide.md)

### Simplified Intelligent Intake (Build 8)

Business-facing intake captures five **optional** information areas:

1. Technology — OIC / OMFT / Unknown  
2. Request Type — New development / Enhancement / Unknown  
3. Project Code  
4. Expected Go-Live Date  
5. Expected Business Logic  

None of these block submission when unknown. The AI generates a request title. Runtime prompt: **`intake-v7`**. The Excel intake form under `docs/reference/` is retained as historical reference only and is **not** the functional template.

Optional-field semantics:

| State | Representation |
|-------|----------------|
| Not yet discussed | Empty / unset |
| Provided | Stored value |
| Explicitly unknown / skipped | `__UNKNOWN__` (dates/text) or enum `UNKNOWN` (technology / request type) |

### Browser walkthrough (complete business scenario)

1. Open the landing page → choose **Requester** → Enter Workspace.
2. **New Request** → describe the business need in chat (draft is created after the first real message or edit).
3. Answer useful follow-ups or say unknown/skip → **Review & Submit** → confirm (optional fields may remain unknown).
4. Note generated ServiceNow (`RITM…`) and Jira (`JIRA-…`) identifiers (clickable simulated records).
5. Switch to **Solution Architect** → Architect Workbench → assess the simplified request; optionally **Generate AI Estimate** when ≥5 comparable finalized Jira records exist.
6. **Finalize Estimate** per flow → project status moves to Partially Estimated / Estimation Complete.
7. Switch to **Project Manager** or **Requester** → Requests / Dashboard to view linked IDs and totals.
8. As **OperateFlow Administrator** → AI Administration → Observability / Debugger / Evaluations for AI quality improvement.

### Clean demo data

After validation, reset transactional demo data (preserves personas, published prompts/templates/configs, and evaluation scenario definitions):

```bash
cd server
npx tsx scripts/clean-demo-data.ts          # dry-run counts
npx tsx scripts/clean-demo-data.ts --execute  # backup + delete
```

Requires `AUTH_MODE=demo`, non-production `NODE_ENV`, and a local OperateFlow PostgreSQL database. Creates a SQL backup under `backups/`.

### OpenAI configuration

| Variable | Purpose | Default |
|----------|---------|---------|
| `OPENAI_API_KEY` | Server-side OpenAI credentials | _(empty)_ |
| `OPENAI_PRIMARY_MODEL` | IntelligentIntakeAgent + Estimation Analysis Agent | `gpt-6.2-sol` |
| `OPENAI_CLASSIFIER_MODEL` | IntentClassificationAgent | `gpt-6-luna` |
| `OPENAI_REASONING_EFFORT` | Primary-model reasoning effort | `low` |
| `OPENAI_CLASSIFIER_REASONING_EFFORT` | Classifier reasoning effort | `none` |
| `OPENAI_MAX_OUTPUT_TOKENS` | Max output tokens per call | `1800` |
| `OPENAI_TIMEOUT_MS` | Request timeout | `60000` |
| `OPENAI_MAX_RETRIES` | SDK retries | `2` |
| `OPENAI_USD_TO_CAD` | Estimated cost display conversion | `1.39` |

Uses the official OpenAI Node.js SDK **Responses API** with structured outputs. Intelligent Intake uses two logical LLM agents (`IntentClassificationAgent`, `IntelligentIntakeAgent`) plus deterministic validation/persistence. All LLM calls are server-side. If the API key is missing, intake forms and manual architect estimation remain usable; AI endpoints return a clear configuration error. Model selection does not silently fall back to GPT-4o-mini.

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

Optional bounded live smoke / intake evaluation (requires `OPENAI_API_KEY`):

```bash
npm run ai:smoke -w server
npm run ai:live-eval -w server
```

## Notes

- Development services bind to localhost only.
- Demo Mode must be enabled explicitly via `AUTH_MODE=demo` and cannot run when `NODE_ENV=production`.
- Private drafts remain requester-owned; other personas see submitted requests only.
- Post-submission change management, requester estimate approval, resource assignment, Teams/Outlook, and real Jira/ServiceNow APIs remain out of scope.
- Do not commit secrets.
