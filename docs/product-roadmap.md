# OperateFlow — Product Roadmap

Development reference for product direction. This document does **not** authorize implementation of future features.

## Product vision

OperateFlow is an AI-powered enterprise delivery coordination platform for organizations using Oracle Integration Cloud (OIC) and Oracle Managed File Transfer (OMFT). It coordinates intake, architect assessment, estimation, and delivery observability with human confirmation at consequential steps.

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

Teams, Outlook, resource assignment, status follow-ups, RAG, embeddings, service knowledge discovery, and autonomous agents are deferred.

## Technology stack and architecture

| Layer | Choice |
|-------|--------|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, TypeScript, Fastify, Zod |
| Database | PostgreSQL, Prisma ORM 7 (driver adapter) and migrations, Docker local DB |
| Architecture | Modular monolith; clear FE / API / logic / persistence / adapter boundaries |
| Future AI | OpenAI SDK, lightweight TypeScript orchestration, structured outputs, named agents |
| Observability | Structured logging, correlation IDs, OpenTelemetry-compatible direction |
| Testing | Vitest, Fastify API testing, Playwright where appropriate |
| Deployment | Docker Compose; portable local and future VM config |

**Do not introduce:** microservices, Kubernetes, Redis, message brokers, vector databases, LangChain, or LangGraph.

## Build discipline

- Build 1 establishes application foundation and UI shell only.
- Later builds implement roadmap items above under explicit approval.
- Empty transactional database at foundation; no fictional business seed data.
