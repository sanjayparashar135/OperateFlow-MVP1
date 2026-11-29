# Evaluation scenario format

Export/import format: `operateflow-evaluation-scenarios-v1`

## Shape

```json
{
  "format": "operateflow-evaluation-scenarios-v1",
  "scenarios": [
    {
      "key": "workday-hcm-employee-sync",
      "name": "Employee sync Workday to HCM",
      "description": "...",
      "agentOrWorkflow": "e2e_intake",
      "category": "domain",
      "evaluationType": "single_turn",
      "tags": ["workday", "hcm"],
      "enabled": true,
      "isHeldOut": true,
      "definition": {
        "userMessages": ["..."],
        "initialDraft": {
          "projectValues": {},
          "flows": []
        },
        "expected": {
          "intent": "new_requirement",
          "projectFields": { "projectName": "Employee Master Sync" },
          "flowCount": 1,
          "flows": [
            {
              "platform": "OIC",
              "requestType": "NEW",
              "fields": {
                "providerSystems": "Workday",
                "consumerSystems": "HCM"
              }
            }
          ],
          "submissionReady": false,
          "prohibitedAssumptions": ["OMFT"],
          "mustNotAskAbout": ["authentication methods"],
          "maxExchanges": 4,
          "acceptableEquivalents": {
            "projectFields.projectName": ["Employee Master Sync", "Emp Sync"]
          }
        }
      }
    }
  ]
}
```

## Rules

- Expected outcomes are human-authored.
- Held-out scenarios are for regression, not prompt tuning.
- Evaluations measure persisted state, not merely conversational claims.
- Import via `POST /api/v1/admin/ai/evaluations/scenarios/import`.
