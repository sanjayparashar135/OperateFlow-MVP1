# AI Architecture — Build 8 (Simplified Intelligent Intake)

Build 8 does not add intake agents or change models. It simplifies the intake product surface and runtime context.

## Agents (unchanged)

| Agent | Model | Reasoning |
|-------|-------|-----------|
| IntentClassificationAgent | `gpt-6-luna` | none |
| IntelligentIntakeAgent | `gpt-6.2-sol` | low |
| EstimationAnalysisAgent | primary model | separate |

No RAG, embeddings, vector database, or new orchestration framework.

## Runtime prompt

- Version: **`intake-v7`**
- Managed through Prompt Management (published DB version).
- Code bootstrap: `server/src/modules/ai/prompts/versions.ts`
- Concise BA instructions for five optional information areas.
- Complete simplified template is supplied on every substantive IntelligentIntakeAgent turn (no platform-branch filtering).

## Structured output

Simplified contract supports:

- `assistantMessage`
- `requestTitle`
- `projectUpdates` / `flowOperations` / `pendingFlowDiscoveries`
- `unknownFields`
- `followUpQuestions` (max 2) with clickable options
- `intakeReady`

Obsolete acceptance-criteria proposal/confirmation operations were removed. A small deterministic adapter (`toExtractionResult`) maps title and unknown markers onto validated field updates.

## Template

Published template key `oic-omft-intake` (Simplified Intelligent Intake). Revision 3.

Authoritative business fields (all optional):

- Technology → flow `platform` (`OIC` \| `OMFT` \| `UNKNOWN`)
- Request type → flow `requestType` (`NEW` \| `ENHANCEMENT` \| `UNKNOWN`)
- Project code → `projectCode`
- Expected go-live date → `expectedGoLiveDate`
- Expected business logic → `expectedBusinessLogic`

System-managed: request ID, requester, request date. AI-generated: request title (`projectName`).

The Excel questionnaire is superseded for this demo.

## Submission

Submission requires explicit confirmation. Optional fields may be empty or explicitly unknown. If no flow exists yet, submission materializes a flow (from pending discovery or `UNKNOWN`/`UNKNOWN`) for ServiceNow/Jira staging without fabricating OIC/NEW defaults.

## Evaluations

Scenarios and scoring focus on extraction, persistence, business-logic articulation, unknown handling, no invented facts, and submission readiness. Missing optional fields are not failures. Obsolete complicated-template scenarios are disabled.

## Demo cleanup

`server/scripts/clean-demo-data.ts` — transactional cleanup with local `pg_dump` backup. See README.
