# AI Architecture — Build 7 additions

Build 7 does not add intake agents. It adds an administrator improvement workspace around the existing agents:

- IntentClassificationAgent
- IntelligentIntakeAgent
- EstimationAnalysisAgent (unchanged behavior; prompt/config registry compatible)

## Runtime resolution

Published PostgreSQL prompt and model-configuration versions are resolved per agent at call time. Code-based prompt files remain bootstrap sources for the initial published versions (`intake-v6`, `estimation-v1`, `config-v1`).

## Debug capture

Administrator-controlled setting (`AiSystemSetting.debug_capture`):

- disabled / enabled
- retention days
- clear records

When enabled, request/response payloads are captured at the OpenAI boundary, redacted, and stored in `AiDebugCapture` linked to spans.

## Evaluations

Evaluations invoke the same production orchestrator/agents/validators. Drafts are marked `isEvaluation=true` and excluded from business lists, architect queues, and historical estimation retrieval. Traces use `executionType=EVALUATION` (or `CANDIDATE_TEST` / `DEBUG_REPLAY`).

## Feedback loop

Feedback items can be created from traces, debugger sessions, evaluation failures, conversation turns, or business helpful/not-helpful controls. Feedback can be converted into held-out regression scenarios after administrator review of expected outcomes.
