# OperateFlow — Product Roadmap

Development reference for product direction. This document does **not** authorize implementation of future features.

## Product vision

OperateFlow is an AI-Powered Delivery Coordination Platform. Product branding and general application copy represent the full product vision—intelligent intake, collaboration, coordination, and end-to-end visibility—rather than current MVP implementation limits.

OIC and OMFT remain the supported intake technologies for this MVP; technology-specific terminology belongs only where functionally relevant. Business-facing interfaces should avoid internal implementation details and robotic or developer-oriented language.

OperateFlow coordinates intake, architect assessment, estimation, and delivery observability with human confirmation at consequential steps.

## Immediate functional scope

### A. Intelligent Intake
- Real conversational LLM interaction.
- Configurable, versioned intake templates.
- Project-level information with multiple integration flows.
- OIC and OMFT only.
- New service development and existing service enhancements.
- Editable, AI-populated intake forms.
- Human review and confirmed submission.
- One ServiceNow request per project.
- One Jira issue per integration flow.
- Jira and ServiceNow initially via database-backed integration adapters (replaceable).

### B. Solution Architect Assessment and Estimation
- Individual flow-level assessment.
- Historical Jira-based AI estimation assistance when enough comparable records exist.
- Minimum of five comparable architect-estimated Jira records required; retrieve up to ten relevant records.
- Architect-owned final estimation.
- Five standard estimation categories:
  1. Discovery, Design & Analysis
  2. Development, Documentation & Unit Testing
  3. SIT Deployment & Testing
  4. UAT Deployment & Testing
  5. Production Deployment & Hypercare
- Automatic project-level effort aggregation.

### C. Observability
- Authorized users can inspect application and AI execution traces.
- Named AI agents and execution spans.
- Parallel and sequential execution visualization.
- Model usage, input/output tokens, cached tokens, latency, estimated CAD cost, errors and retries.

## Deferred capabilities

Teams, Outlook, resource assignment, status follow-ups, RAG, embeddings, service knowledge discovery, and autonomous agents are deferred. Requester estimate approval, developer execution workflow, and real external Jira/ServiceNow API connections remain deferred.

## Technology stack and architecture

| Layer | Choice |
|-------|--------|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, TypeScript, Fastify, Zod |
| Database | PostgreSQL, Prisma ORM 7 (driver adapter) and migrations, Docker local DB |
| Architecture | Modular monolith; clear FE / API / logic / persistence / adapter boundaries |
| AI | OpenAI SDK Responses API; Intelligent Intake = IntentClassificationAgent + IntelligentIntakeAgent; structured outputs; EstimationAnalysisAgent separate |
| Observability | Structured logging, correlation IDs, PostgreSQL traces/spans, OpenTelemetry-compatible direction |
| Testing | Vitest, Fastify API testing, Playwright where appropriate |
| Deployment | Docker Compose; portable local and future VM config |

**Do not introduce:** microservices, Kubernetes, Redis, message brokers, vector databases, LangChain, or LangGraph.

## Build discipline

- Prioritize demonstrable business value and functional AI capabilities for MVP1.
- Avoid unnecessary production-level complexity; document simulated integrations and production limitations clearly.
- Build 1 establishes application foundation and UI shell.
- Build 2 adds authentication modes (`AUTH_MODE=demo` persona selection for demos; retained local password auth), RBAC, versioned intake templates, and draft intake.
- Build 3 adds real OpenAI Intelligent Intake (Responses API + structured outputs, lightweight named-agent orchestration, template-guided extraction) and PostgreSQL-backed AI observability (traces/spans, tokens, estimated CAD cost).
- **Builds 4 & 5 (delivered):** deterministic request submission; database-backed ServiceNow/Jira staging adapters (`SERVICENOW_STG_TBL`, `JIRA_STG_TBL`); project/flow lifecycle statuses; Solution Architect Workbench; five-category estimation; historical comparable Jira retrieval; Estimation Analysis Agent with validated advisory suggestions; dashboard/requests visibility by persona; estimation observability spans.
- **Build 6 Refinement 1 (delivered):** product landing page with persona entry; requester-focused dashboard and requests UX; conversation-first Intelligent Intake layout; deferred draft persistence; draft discard; system-managed fields excluded from user-facing completeness; health indicators moved to Observability.
- **Build 6 Refinement 2 (delivered):** product-vision branding principle; landing copy and full-bleed coordination animation; conversational intake greeting/copy; sidebar product branding.
- **Build 6 Refinement 8 (delivered):** simplified Intelligent Intake to two logical LLM agents (`IntentClassificationAgent`, `IntelligentIntakeAgent`); centralized `intake-v6` runtime prompt; single structured turn contract with real Responses API streaming of conversational text; upgraded defaults to `gpt-6-luna` / `gpt-6.2-sol` with configurable low reasoning effort; removed redundant extraction/conversation/review/planner orchestration paths while retaining validation, authorization, completeness, and submission readiness.
- Demo Mode uses database-backed personas (Requester, Solution Architect, Project Manager, Development Lead, Developer). Development Lead holds Administration and Observability demo permissions. Enterprise SSO remains deferred for future client deployments.
- Later builds implement remaining roadmap items under explicit approval.
- Seed only authorized development/demo users and template reference data — not fictional business transactions.
