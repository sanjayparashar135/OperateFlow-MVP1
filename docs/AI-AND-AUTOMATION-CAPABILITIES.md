# OperateFlow — AI and Automation Capability Register

Living document. Reflects implemented MVP1 capabilities through **Build 12** (including Refinement 3 simplified Operations assistance).

OperateFlow is a **delivery coordination platform**. It does **not** execute development, testing, or production deployment. Humans perform that work outside OperateFlow; the platform coordinates progress, escalations, communication, handovers, and business visibility.

**AI communication vs deterministic routing:** DeliveryEscalationAgent produces technical summaries and business-friendly ticket updates. Escalation routing, queue membership, assignment visibility, stage blocking/resume, and capacity release are deterministic — not agent decisions.

## Legend

| Kind | Meaning |
|------|---------|
| **AI** | LLM-generated analysis or communication |
| **Deterministic** | Rules, calculations, routing, status sync without LLM |
| **Human** | Explicit human decision or confirmation |
| **Simulated** | Database-backed Jira/ServiceNow staging (no external APIs) |

---

## Active AI agent inventory

| Agent ID | Label | Prompt | Role |
|----------|-------|--------|------|
| `intent_classification` | IntentClassificationAgent | intake classifier versions | Route requester messages |
| `intelligent_intake` | IntelligentIntakeAgent | `intake-v9` | Gather five intake areas |
| `request_assessment` | RequestAssessmentAgent | `assessment-v1` | Qualitative architect assistance |
| `delivery_planning` | DeliveryPlanningAgent | `delivery-planning-v2` | Explain resource recommendation |
| `delivery_escalation` | DeliveryEscalationAgent | `delivery-escalation-v1` | Technical summary + business update for blockers/resolutions |

Legacy (historical only): `estimation_analysis` / EstimationAnalysisAgent.

---

## Requester

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Start intake | Intent classification | AI | IntentClassificationAgent | Active | 3+ |
| Requirements gathering | Intelligent Intake (five areas) | AI | IntelligentIntakeAgent | Active | 8 |
| Field readiness | Completeness / submission readiness | Deterministic | — | Active | 8 |
| Submit request | Create SN/Jira staging records | Simulated + Deterministic | — | Active | 4+ |
| Suggested effort | Historical indicative estimate at submit | Deterministic | — | Active | 9 |
| Approve / revise / withdraw | Estimate decisions | Human | — | Active | 10 |
| Delivery visibility | Business status, milestones, AI business updates | Deterministic (+ AI text) | DeliveryEscalationAgent (read) | Active | 12 |

---

## Solution Architect

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Assess flows | Solution approach, assumptions, risks, dependencies | AI (advisory) | RequestAssessmentAgent | Active | 9 |
| Effort estimate | Category hours from historical evidence | Deterministic + Human finalize | — | Active | 9 |
| Package for approval | Versioned estimation package | Deterministic + Human | — | Active | 9–10 |

---

## Project Manager

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Resource matching | Skills, capacity, calendar feasibility | Deterministic | — | Active | 11 |
| Recommendation explanation | Why a candidate fits | AI (advisory) | DeliveryPlanningAgent | Active | 11 |
| Assign resource | Confirm assignment + plan | Human | — | Active | 11 |
| Monitor delivery | Business-visible stages and blockers | Deterministic | — | Active | 12 |

---

## Developer

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Execute assignment | Stage transitions (dev → unit test → complete) | Human + Deterministic | — | Active | 12 |
| Report blocker | Persist technical details; route to Development Lead | Human + Deterministic | — | Active | 12 |
| Blocker communication | Technical summary + business update | AI | DeliveryEscalationAgent | Active | 12 |
| Confirm / still blocked (developer-origin) | Lead guidance cycle | Human (+ AI on Lead guidance) | DeliveryEscalationAgent | Active | 12 |
| Resolve Operations assistance | Submit resolution / request more Ops details | Human + Deterministic | DeliveryEscalationAgent (on submit) | Active | 12 |

---

## Development Lead

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Escalation queue | Developer-originated blockers only | Deterministic | — | Active | 12 |
| Review AI summary | Technical summary for diagnosis | AI | DeliveryEscalationAgent | Active | 12 |
| Provide guidance | Technical resolution text to Developer | Human | — | Active | 12 |
| Oversight | Delivery work visibility | Deterministic | — | Active | 11–12 |

Operations-originated assistance does **not** enter the Lead actionable queue.

---

## Operations Lead

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Receive handover | Auto after Development Complete | Deterministic | — | Active | 12 |
| SIT / UAT / production / close | Record outcomes of external work | Human + Deterministic | — | Active | 12 |
| Request assistance | Route directly to assigned Developer | Human + Deterministic + AI | DeliveryEscalationAgent | Active | 12 |
| Verify resolution | Accept / unsuccessful (returns to Developer) | Human (+ AI on accept) | DeliveryEscalationAgent | Active | 12 |
| Provide more details | Respond when Developer requests clarification | Human | — | Active | 12 |

---

## OperateFlow Administrator

| Business process | Capability | Kind | Agent | Status | Build |
|------------------|------------|------|-------|--------|-------|
| Prompt / model config | Version and publish | Human + Deterministic | All agents | Active | 7+ |
| Observability / debugger | Traces, captures, redaction | Deterministic | — | Active | 3/7 |
| Evaluations | Scenario runs against production agents | Deterministic + AI | All active | Active | 7/12 |
| Feedback | Improvement triage | Human | — | Active | 7 |
| Demo reset | Reset Demo Delivery (guarded) | Deterministic | — | Active | 11–12 |

---

## Cross-cutting automation (not AI)

- Project/flow status roll-up and lifecycle labels
- Jira/ServiceNow staging status + append-only **business** comments
- Authorization and technical/business response projections
- Demo persona sessions (`AUTH_MODE=demo`)
- Capacity release after development handover (MVP1 simplification; does not recalculate approved effort)

---

## Explicitly out of scope / not implemented

- AI code generation or repository integration
- Actual deployment or test execution inside OperateFlow
- Timesheets / actual effort / progress percentages
- Real Jira/ServiceNow APIs
- RAG / vector databases / LangChain / LangGraph
- Automated rescheduling or resource costing
- Formal post-delivery requester acceptance / hypercare

---

## Build 12 delivery lifecycle (business)

Assigned for Delivery → Development in Progress → Unit Testing in Progress → Development Complete → Ready for SIT → SIT in Progress → SIT Complete → UAT in Progress → UAT Complete → Production Deployed → Delivery Complete

Blocked overlays (e.g. Development Blocked / Technical Assistance Required) preserve the underlying stage while an escalation is open.

### Escalation routing (deterministic)

| Origin | Route | Lead involved? |
|--------|-------|----------------|
| Developer blocker | Developer → Development Lead → Developer confirm | Yes |
| Operations assistance | Operations → assigned Developer → Operations verify | No |

DeliveryEscalationAgent communicates (blocker analysis, correction submitted, resolution accepted). It does not choose the next persona.

### Operations assistance (simplified)

1. Operations reports meaningful issue details → status **Awaiting Developer Resolution**; interrupted Ops stage preserved.
2. Assigned Developer sees the issue under My Assignments (while actionable), submits resolution details → **Awaiting Operations Verification** + business-friendly AI summary (does not claim resolved).
3. Operations **Accept Resolution** → escalation closed; interrupted stage resumes; confirmed resolution business update published.
4. Operations **Resolution Unsuccessful** (or Developer **Request Additional Details**) → return to the other party with history preserved; stage stays blocked.

No new resource allocation is created for assistance. Capacity release on handover / Delivery Complete remains unchanged.
