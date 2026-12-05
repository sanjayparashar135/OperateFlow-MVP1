# OperateFlow AI Administration Guide

Practical guide for the OperateFlow Administrator persona introduced in Build 7, updated for Build 8 simplified intake.

## Build 8 notes

- Active Intelligent Intake runtime prompt: **`intake-v7`**.
- Published intake template is the simplified five-area definition (all optional). The Excel questionnaire is superseded for this demo.
- Debugger persistence comparison includes project and flow structure; numeric token/TTFT metrics must remain visible (not redacted).
- Evaluation scenarios target simplified extraction / unknown handling; obsolete complicated-template scenarios are disabled.
- Clean demo baseline: `npx tsx server/scripts/clean-demo-data.ts --execute` (local demo DB + `AUTH_MODE=demo` only).

## Access

1. Set `AUTH_MODE=demo`.
2. Select **OperateFlow Administrator** (OperateFlow Admin).
3. Open **AI Administration** in the sidebar.

Business personas cannot access admin routes, debug payloads, prompt changes, model changes, or evaluation APIs.

## Diagnose a failed AI interaction

1. Open **Observability** and locate the trace.
2. Note execution type (`BUSINESS`, `EVALUATION`, `DEBUG_REPLAY`, `CANDIDATE_TEST`).
3. Open **AI Debugger** with the trace ID.
4. Inspect:
   - Captured request (instructions, user payload, draft context)
   - Captured response (parsed structured output)
   - Validation summary (accepted / rejected / remapped fields)
   - Persistence comparison table (`Field | Before | AI Proposed | Saved | Status | Reason`)
5. If debug data is unavailable, enable **Debug capture** under AI Configuration, reproduce once, then re-inspect. Do not treat reconstructed payloads as the exact original request.

## Create a regression scenario

1. From a failed evaluation or debugger session, create a **Feedback** item.
2. Capture observed vs expected behavior.
3. Use **Convert to scenario**.
4. Review and edit expected outcomes before trusting the scenario.
5. Never treat the original failed AI output as the correct expected result.

## Run evaluations

1. Open **AI Evaluations**.
2. Select scenarios (or run a bounded suite).
3. Confirm approximate cost (`confirmCost=true` for larger suites).
4. Drill into scenario results for field diffs, transcripts, metrics, and debugger links.

Held-out scenarios (`isHeldOut=true`) are reserved for regression and should not be used for prompt tuning.

## Interpret metrics

Metrics are deterministic where possible and show numerators/denominators:

- Intent accuracy
- Field extraction / persistence accuracy
- Flow creation accuracy
- Unsupported assumptions
- Repeated questions
- Submission readiness
- Conversational efficiency
- Latency / tokens / estimated CAD cost

`N/A` means the metric did not apply to that scenario. Scores are never fabricated.

## Compare prompt versions

1. Create a candidate from the published prompt in **Prompt Management**.
2. Optionally create a candidate model configuration.
3. Start an evaluation run with `comparisonMode` and the candidate IDs.
4. Compare baseline vs candidate pass rate, regressions, and cost/latency.

## Publish and roll back

- Publishing activates a new immutable version and archives the previous published version.
- Rollback re-activates a prior version.
- Suggestions from **Suggest Prompt Improvement** never auto-publish.

## Distinguish failure types

| Signal | Likely class |
|--------|--------------|
| Missing facts in captured response | Model / prompt / context |
| Facts present but wrong field keys | Prompt / mapping |
| Proposed value rejected with validation reason | Application / schema / template |
| Accepted by validation but not saved | Persistence / application |
| Saved in debugger but UI stale | Frontend refresh issue |

## Scenario JSON format

See evaluation export endpoint:

`GET /api/v1/admin/ai/evaluations/scenarios/export`

Format key: `operateflow-evaluation-scenarios-v1`.
