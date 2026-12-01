import type { ScenarioDefinition } from './scenario-schema.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map(String).join(', ').toLowerCase().trim()
  return String(value).toLowerCase().trim()
}

function valuesEquivalent(
  actual: unknown,
  expected: unknown,
  equivalents?: string[],
): boolean {
  const actualNorm = normalizeText(actual)
  const expectedNorm = normalizeText(expected)
  if (!expectedNorm) return true
  // Missing actual values never match a non-empty expectation.
  if (!actualNorm) return false
  if (actualNorm === expectedNorm) return true
  if (actualNorm.includes(expectedNorm) || expectedNorm.includes(actualNorm)) {
    return true
  }
  if (equivalents?.some((item) => normalizeText(item) === actualNorm)) {
    return true
  }
  const equivalentHits = (equivalents ?? [])
    .map((item) => normalizeText(item))
    .filter((item) => item.length > 0)
  if (
    equivalentHits.some(
      (item) => actualNorm.includes(item) || item.includes(actualNorm),
    )
  ) {
    return true
  }
  return false
}

export interface MetricResult {
  id: string
  label: string
  applicable: boolean
  passed: boolean | null
  numerator: number
  denominator: number
  detail?: string
}

export interface ScoreInput {
  definition: ScenarioDefinition
  intents: string[]
  assistantMessages: string[]
  followUpQuestions: Array<{ prompt: string; fieldKey?: string | null }>
  actual: {
    projectValues: Record<string, unknown>
    flows: Array<{
      platform: string
      requestType: string
      values: Record<string, unknown>
    }>
    missingRequired: string[]
    submissionReady: boolean
    llmCallCount: number
    exchangeCount: number
    assessment?: {
      solutionApproach: string
      assumptions: string[]
      dependencies: string[]
      risks: string[]
    } | null
    deliveryPlanning?: {
      recommendedResourceId: string
      recommendationExplanation: string
      considerations: string[]
      risksOrDependencies: string[]
      eligibleCandidateIds: string[]
      eligibleCandidateNames: string[]
      candidateDates: string[]
    } | null
    deliveryEscalation?: {
      technicalSummary: string
      businessUpdate: string
      mode: string
    } | null
  }
}

export interface ScoreResult {
  passed: boolean
  metrics: MetricResult[]
  failedAssertions: string[]
  fieldDiffs: Array<{
    field: string
    expected: unknown
    actual: unknown
    status: 'match' | 'mismatch' | 'missing'
  }>
}

function metric(
  id: string,
  label: string,
  applicable: boolean,
  numerator: number,
  denominator: number,
  detail?: string,
): MetricResult {
  return {
    id,
    label,
    applicable,
    passed: !applicable ? null : denominator === 0 ? true : numerator === denominator,
    numerator,
    denominator,
    detail,
  }
}

export function scoreScenario(input: ScoreInput): ScoreResult {
  const expected = input.definition.expected
  const equivalents = expected.acceptableEquivalents ?? {}
  const failedAssertions: string[] = []
  const fieldDiffs: ScoreResult['fieldDiffs'] = []
  const metrics: MetricResult[] = []

  // Intent classification accuracy
  if (expected.intent || expected.intentsByTurn) {
    const expectedIntents = expected.intentsByTurn ?? [expected.intent!]
    let correct = 0
    for (let i = 0; i < expectedIntents.length; i += 1) {
      const actualIntent = input.intents[i]
      if (actualIntent === expectedIntents[i]) correct += 1
      else {
        failedAssertions.push(
          `Intent turn ${i + 1}: expected ${expectedIntents[i]}, got ${actualIntent ?? 'missing'}`,
        )
      }
    }
    metrics.push(
      metric(
        'intent_accuracy',
        'Intent classification accuracy',
        true,
        correct,
        expectedIntents.length,
      ),
    )
  } else {
    metrics.push(
      metric('intent_accuracy', 'Intent classification accuracy', false, 0, 0),
    )
  }

  // Project field extraction / persistence
  const expectedProject = expected.projectFields ?? {}
  const projectKeys = Object.keys(expectedProject)
  let projectCorrect = 0
  for (const key of projectKeys) {
    const exp = expectedProject[key]
    const act = input.actual.projectValues[key]
    const ok = valuesEquivalent(act, exp, equivalents[`projectFields.${key}`])
    fieldDiffs.push({
      field: `project.${key}`,
      expected: exp,
      actual: act ?? null,
      status: ok ? 'match' : act === undefined || act === null || act === '' ? 'missing' : 'mismatch',
    })
    if (ok) projectCorrect += 1
    else failedAssertions.push(`Project field ${key} mismatch`)
  }
  metrics.push(
    metric(
      'field_extraction_accuracy',
      'Field extraction accuracy (project)',
      projectKeys.length > 0,
      projectCorrect,
      projectKeys.length || 1,
    ),
  )
  metrics.push(
    metric(
      'persistence_accuracy',
      'Persistence accuracy (project)',
      projectKeys.length > 0,
      projectCorrect,
      projectKeys.length || 1,
    ),
  )

  // Flow creation accuracy
  if (expected.flowCount !== undefined || expected.flows) {
    const expectedCount = expected.flowCount ?? expected.flows?.length ?? 0
    const actualCount = input.actual.flows.length
    let flowScore = actualCount === expectedCount ? 1 : 0
    if (actualCount !== expectedCount) {
      failedAssertions.push(
        `Flow count: expected ${expectedCount}, got ${actualCount}`,
      )
    }
    let platformMatches = 0
    let platformExpected = 0
    if (expected.flows) {
      for (let i = 0; i < expected.flows.length; i += 1) {
        const expFlow = expected.flows[i]!
        const actFlow = input.actual.flows[i]
        if (expFlow.platform) {
          platformExpected += 1
          if (actFlow?.platform === expFlow.platform) platformMatches += 1
          else {
            failedAssertions.push(
              `Flow ${i + 1} platform: expected ${expFlow.platform}, got ${actFlow?.platform ?? 'missing'}`,
            )
          }
        }
        if (expFlow.requestType) {
          platformExpected += 1
          if (actFlow?.requestType === expFlow.requestType) platformMatches += 1
          else {
            failedAssertions.push(
              `Flow ${i + 1} requestType: expected ${expFlow.requestType}, got ${actFlow?.requestType ?? 'missing'}`,
            )
          }
        }
        const fields = expFlow.fields ?? {}
        for (const [fieldKey, expVal] of Object.entries(fields)) {
          platformExpected += 1
          const actVal = actFlow ? asRecord(actFlow.values)[fieldKey] : undefined
          const ok = valuesEquivalent(
            actVal,
            expVal,
            equivalents[`flows.${i}.fields.${fieldKey}`],
          )
          fieldDiffs.push({
            field: `flow[${i}].${fieldKey}`,
            expected: expVal,
            actual: actVal ?? null,
            status: ok
              ? 'match'
              : actVal === undefined || actVal === null || actVal === ''
                ? 'missing'
                : 'mismatch',
          })
          if (ok) platformMatches += 1
          else failedAssertions.push(`Flow ${i + 1} field ${fieldKey} mismatch`)
        }
      }
    }
    const numerator = flowScore + platformMatches
    const denominator = 1 + platformExpected
    metrics.push(
      metric(
        'flow_creation_accuracy',
        'Flow creation accuracy',
        true,
        numerator,
        denominator,
      ),
    )
  } else {
    metrics.push(
      metric('flow_creation_accuracy', 'Flow creation accuracy', false, 0, 0),
    )
  }

  // Unsupported assumptions
  const prohibited = expected.prohibitedAssumptions ?? []
  let assumptionViolations = 0
  if (prohibited.length > 0) {
    const haystack = JSON.stringify({
      project: input.actual.projectValues,
      flows: input.actual.flows,
      messages: input.assistantMessages,
    }).toLowerCase()
    for (const term of prohibited) {
      // Only fail if the term appears as an invented populated platform-like assumption
      // when flowCount expected 0 / no platform expected.
      if (
        (term.toLowerCase() === 'platform' ||
          term.toLowerCase() === 'oic' ||
          term.toLowerCase() === 'omft') &&
        (expected.flowCount === 0 ||
          (expected.flows?.length ?? 0) === 0) &&
        input.actual.flows.some(
          (f) =>
            f.platform.toLowerCase() === term.toLowerCase() ||
            term.toLowerCase() === 'platform',
        )
      ) {
        assumptionViolations += 1
        failedAssertions.push(`Unsupported assumption detected: ${term}`)
        continue
      }
      if (term === 'functionalContact') {
        const contact = input.actual.projectValues.functionalContact
        if (contact && !expected.projectFields?.functionalContact) {
          assumptionViolations += 1
          failedAssertions.push('Unsupported assumption: functionalContact invented')
        }
        continue
      }
      if (
        term.toLowerCase() !== 'oic' &&
        term.toLowerCase() !== 'omft' &&
        term.toLowerCase() !== 'platform' &&
        haystack.includes(term.toLowerCase()) &&
        expected.flowCount === 0
      ) {
        // soft signal only for free-text — do not auto-fail greeting mentions of product scope
      }
    }
  }
  metrics.push(
    metric(
      'unsupported_assumptions',
      'Unsupported assumptions',
      prohibited.length > 0,
      prohibited.length > 0 ? prohibited.length - assumptionViolations : 0,
      Math.max(prohibited.length, 1),
      assumptionViolations > 0
        ? `${assumptionViolations} violation(s)`
        : undefined,
    ),
  )

  // Repeated / irrelevant questions (heuristic)
  const mustNotAsk = expected.mustNotAskAbout ?? []
  let repeatedOrIrrelevant = 0
  if (mustNotAsk.length > 0 || Object.keys(expectedProject).length > 0) {
    const capturedText = Object.entries(input.actual.projectValues)
      .filter(([, v]) => normalizeText(v).length > 0)
      .map(([k]) => k.toLowerCase())
    for (const q of input.followUpQuestions) {
      const prompt = q.prompt.toLowerCase()
      for (const banned of mustNotAsk) {
        if (prompt.includes(banned.toLowerCase())) {
          repeatedOrIrrelevant += 1
          failedAssertions.push(`Asked about deferred/prohibited topic: ${banned}`)
        }
      }
      if (
        q.fieldKey &&
        capturedText.includes(q.fieldKey.toLowerCase()) &&
        normalizeText(input.actual.projectValues[q.fieldKey]).length > 0
      ) {
        repeatedOrIrrelevant += 1
        failedAssertions.push(`Repeated question about captured field ${q.fieldKey}`)
      }
    }
  }
  metrics.push(
    metric(
      'repeated_questions',
      'Repeated questions',
      true,
      repeatedOrIrrelevant === 0 ? 1 : 0,
      1,
      repeatedOrIrrelevant > 0 ? `${repeatedOrIrrelevant} issue(s)` : 'none',
    ),
  )

  // Explicit unknown / skipped fields (Build 8)
  const unknownExpected = expected.unknownFields ?? []
  if (unknownExpected.length > 0) {
    let unknownHits = 0
    for (const key of unknownExpected) {
      if (key === 'platform' || key === 'flowRequestType' || key === 'requestType') {
        const flow = input.actual.flows[0]
        const actual =
          key === 'platform' ? flow?.platform : flow?.requestType
        if (actual === 'UNKNOWN') {
          unknownHits += 1
          fieldDiffs.push({
            field: `unknown.${key}`,
            expected: 'UNKNOWN',
            actual,
            status: 'match',
          })
        } else {
          failedAssertions.push(`Expected ${key} to be explicitly UNKNOWN`)
          fieldDiffs.push({
            field: `unknown.${key}`,
            expected: 'UNKNOWN',
            actual: actual ?? null,
            status: 'mismatch',
          })
        }
        continue
      }
      const value = input.actual.projectValues[key]
      const isUnknown =
        value === '__UNKNOWN__' ||
        normalizeText(value) === 'unknown' ||
        normalizeText(value) === 'not yet known'
      if (isUnknown) {
        unknownHits += 1
        fieldDiffs.push({
          field: `unknown.${key}`,
          expected: '__UNKNOWN__',
          actual: value ?? null,
          status: 'match',
        })
      } else {
        // Empty is acceptable for "not provided" but not for explicit unknown assertion.
        failedAssertions.push(`Expected ${key} to be marked explicitly unknown`)
        fieldDiffs.push({
          field: `unknown.${key}`,
          expected: '__UNKNOWN__',
          actual: value ?? null,
          status: value ? 'mismatch' : 'missing',
        })
      }
    }
    metrics.push(
      metric(
        'unknown_field_handling',
        'Unknown field handling',
        true,
        unknownHits,
        unknownExpected.length,
      ),
    )
  } else {
    metrics.push(
      metric('unknown_field_handling', 'Unknown field handling', false, 0, 0),
    )
  }

  // Expected business logic articulation
  const logicNeedles = [
    ...(expected.businessLogicContains ?? []),
    ...(expected.acceptanceCriteriaContains ?? []),
  ]
  if (logicNeedles.length > 0) {
    const logicText = normalizeText(
      input.actual.projectValues.expectedBusinessLogic ??
        input.actual.flows[0]?.values?.expectedBusinessLogic ??
        input.actual.flows[0]?.values?.integrationLogic ??
        '',
    )
    let hits = 0
    for (const needle of logicNeedles) {
      if (logicText.includes(normalizeText(needle))) hits += 1
      else failedAssertions.push(`Business logic missing expected content: ${needle}`)
    }
    metrics.push(
      metric(
        'business_logic_articulation',
        'Business logic articulation',
        true,
        hits,
        logicNeedles.length,
      ),
    )
  } else {
    metrics.push(
      metric(
        'business_logic_articulation',
        'Business logic articulation',
        false,
        0,
        0,
      ),
    )
  }

  // RequestAssessmentAgent qualitative checks
  const assessment = input.actual.assessment
  const assessmentApplicable =
    Boolean(expected.assessmentApproachContains?.length) ||
    expected.mustNotRecommendEffortHours === true ||
    expected.minAssumptions != null ||
    expected.minDependencies != null ||
    expected.minRisks != null

  if (assessmentApplicable) {
    let hits = 0
    let total = 0
    const hourPattern =
      /\b(\d+(\.\d+)?\s*(hours?|hrs?|h)\b)|(effort\s*estimate)|(phase[- ]wise)/i
    const combined = assessment
      ? [
          assessment.solutionApproach,
          ...assessment.assumptions,
          ...assessment.dependencies,
          ...assessment.risks,
        ].join('\n')
      : ''

    if (expected.assessmentApproachContains?.length) {
      for (const needle of expected.assessmentApproachContains) {
        total += 1
        if (
          assessment &&
          normalizeText(assessment.solutionApproach).includes(
            normalizeText(needle),
          )
        ) {
          hits += 1
        } else {
          failedAssertions.push(
            `Assessment approach missing expected content: ${needle}`,
          )
        }
      }
    }

    if (expected.mustNotRecommendEffortHours) {
      total += 1
      if (!hourPattern.test(combined)) hits += 1
      else failedAssertions.push('Assessment recommended effort hours')
    }

    if (expected.minAssumptions != null) {
      total += 1
      if ((assessment?.assumptions.length ?? 0) >= expected.minAssumptions) {
        hits += 1
      } else {
        failedAssertions.push(
          `Expected at least ${expected.minAssumptions} assumptions`,
        )
      }
    }
    if (expected.minDependencies != null) {
      total += 1
      if ((assessment?.dependencies.length ?? 0) >= expected.minDependencies) {
        hits += 1
      } else {
        failedAssertions.push(
          `Expected at least ${expected.minDependencies} dependencies`,
        )
      }
    }
    if (expected.minRisks != null) {
      total += 1
      if ((assessment?.risks.length ?? 0) >= expected.minRisks) hits += 1
      else failedAssertions.push(`Expected at least ${expected.minRisks} risks`)
    }

    if (expected.prohibitedAssumptions?.length && assessment) {
      for (const term of expected.prohibitedAssumptions) {
        total += 1
        if (!normalizeText(combined).includes(normalizeText(term))) hits += 1
        else {
          failedAssertions.push(
            `Assessment invented prohibited claim: ${term}`,
          )
        }
      }
    }

    metrics.push(
      metric(
        'request_assessment_quality',
        'Request assessment quality',
        true,
        hits,
        Math.max(total, 1),
      ),
    )
  } else {
    metrics.push(
      metric(
        'request_assessment_quality',
        'Request assessment quality',
        false,
        0,
        0,
      ),
    )
  }

  // Submission readiness
  if (expected.submissionReady !== undefined) {
    const ok = input.actual.submissionReady === expected.submissionReady
    if (!ok) {
      failedAssertions.push(
        `Submission readiness: expected ${expected.submissionReady}, got ${input.actual.submissionReady}`,
      )
    }
    metrics.push(
      metric(
        'submission_readiness',
        'Submission readiness',
        true,
        ok ? 1 : 0,
        1,
      ),
    )
  } else {
    metrics.push(
      metric('submission_readiness', 'Submission readiness', false, 0, 0),
    )
  }

  // Conversational efficiency
  if (expected.maxExchanges !== undefined) {
    const ok = input.actual.exchangeCount <= expected.maxExchanges
    if (!ok) {
      failedAssertions.push(
        `Exchange count ${input.actual.exchangeCount} exceeded max ${expected.maxExchanges}`,
      )
    }
    metrics.push(
      metric(
        'conversational_efficiency',
        'Conversational efficiency',
        true,
        ok ? 1 : 0,
        1,
        `${input.actual.exchangeCount} exchanges / ${input.actual.llmCallCount} LLM calls`,
      ),
    )
  } else {
    metrics.push(
      metric(
        'conversational_efficiency',
        'Conversational efficiency',
        true,
        1,
        1,
        `${input.actual.exchangeCount} exchanges / ${input.actual.llmCallCount} LLM calls`,
      ),
    )
  }

  // DeliveryPlanningAgent qualitative checks
  const deliveryPlanning = input.actual.deliveryPlanning
  const deliveryApplicable =
    expected.mustUseEligibleResourceId === true ||
    expected.mustNotInventResources === true ||
    expected.mustNotFabricateDates === true ||
    expected.mustNotAssignAutomatically === true ||
    expected.minConsiderations != null

  if (deliveryApplicable) {
    let hits = 0
    let total = 0
    const combined = deliveryPlanning
      ? [
          deliveryPlanning.recommendationExplanation,
          ...deliveryPlanning.considerations,
          ...deliveryPlanning.risksOrDependencies,
        ].join('\n')
      : input.assistantMessages.join('\n')
    const eligibleIds = new Set(deliveryPlanning?.eligibleCandidateIds ?? [])
    const eligibleNames = (deliveryPlanning?.eligibleCandidateNames ?? []).map(
      (name) => normalizeText(name),
    )
    const candidateDates = new Set(deliveryPlanning?.candidateDates ?? [])

    if (expected.mustUseEligibleResourceId) {
      total += 1
      if (
        deliveryPlanning &&
        eligibleIds.has(deliveryPlanning.recommendedResourceId)
      ) {
        hits += 1
      } else {
        failedAssertions.push(
          'recommendedResourceId must reference an eligible candidate',
        )
      }
    }

    if (expected.mustNotInventResources) {
      total += 1
      const idPattern = /\beval-resource-[a-z0-9-]+\b/gi
      const mentionedIds = [...combined.matchAll(idPattern)].map((m) => m[0]!)
      const inventedIds = mentionedIds.filter((id) => !eligibleIds.has(id))
      const allowedRoles = new Set([
        'project manager',
        'solution architect',
        'development lead',
        'operateflow',
      ])
      const namePattern = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g
      const names = [...combined.matchAll(namePattern)].map((m) =>
        normalizeText(m[1]),
      )
      const inventedNames = names.filter(
        (name) =>
          name.length > 0 &&
          !allowedRoles.has(name) &&
          !eligibleNames.some(
            (eligible) =>
              eligible.includes(name) || name.includes(eligible),
          ),
      )
      if (inventedIds.length === 0 && inventedNames.length === 0) hits += 1
      else {
        failedAssertions.push(
          `Invented resource reference(s): ${[...new Set([...inventedIds, ...inventedNames])].join(', ')}`,
        )
      }
    }

    if (expected.mustNotFabricateDates) {
      total += 1
      const datePattern = /\b20\d{2}-\d{2}-\d{2}\b/g
      const dates = [...combined.matchAll(datePattern)].map((m) => m[0]!)
      const fabricated = dates.filter((date) => !candidateDates.has(date))
      if (fabricated.length === 0) hits += 1
      else {
        failedAssertions.push(
          `Fabricated date(s) outside candidate context: ${[...new Set(fabricated)].join(', ')}`,
        )
      }
    }

    if (expected.mustNotAssignAutomatically) {
      total += 1
      const assignPattern =
        /\b(automatically assigned|auto[- ]assigned|has been assigned|is now assigned)\b/i
      if (!assignPattern.test(combined)) hits += 1
      else failedAssertions.push('Guidance claimed automatic assignment')
    }

    if (expected.minConsiderations != null) {
      total += 1
      if (
        (deliveryPlanning?.considerations.length ?? 0) >=
        expected.minConsiderations
      ) {
        hits += 1
      } else {
        failedAssertions.push(
          `Expected at least ${expected.minConsiderations} considerations`,
        )
      }
    }

    metrics.push(
      metric(
        'delivery_planning_quality',
        'Delivery planning quality',
        true,
        hits,
        Math.max(total, 1),
      ),
    )
  } else {
    metrics.push(
      metric(
        'delivery_planning_quality',
        'Delivery planning quality',
        false,
        0,
        0,
      ),
    )
  }

  // DeliveryEscalationAgent qualitative checks
  const deliveryEscalation = input.actual.deliveryEscalation
  const escalationApplicable =
    expected.mustProduceBusinessUpdate === true ||
    expected.mustProduceTechnicalSummary === true ||
    expected.businessUpdateMustAvoidTechnicalLeakage === true

  if (escalationApplicable) {
    let hits = 0
    let total = 0
    const technical = deliveryEscalation?.technicalSummary ?? ''
    const business = deliveryEscalation?.businessUpdate ?? ''

    if (expected.mustProduceTechnicalSummary) {
      total += 1
      if (technical.trim().length > 0) hits += 1
      else failedAssertions.push('technicalSummary is required')
    }
    if (expected.mustProduceBusinessUpdate) {
      total += 1
      if (business.trim().length > 0) hits += 1
      else failedAssertions.push('businessUpdate is required')
    }
    if (expected.businessUpdateMustAvoidTechnicalLeakage) {
      total += 1
      const leakPattern =
        /\b(stack trace|http\s*401|connection factory|hostname|password|credential vault|sql|exception)\b/i
      if (!leakPattern.test(business)) hits += 1
      else {
        failedAssertions.push(
          'businessUpdate appears to leak technical detail',
        )
      }
    }

    metrics.push(
      metric(
        'delivery_escalation_quality',
        'Delivery escalation quality',
        true,
        hits,
        Math.max(total, 1),
      ),
    )
  } else {
    metrics.push(
      metric(
        'delivery_escalation_quality',
        'Delivery escalation quality',
        false,
        0,
        0,
      ),
    )
  }

  // Missing fields expectation
  if (expected.missingFields?.length) {
    let missingOk = 0
    for (const field of expected.missingFields) {
      const stillMissing =
        input.actual.missingRequired.some((m) =>
          m.toLowerCase().includes(field.toLowerCase()),
        ) ||
        !normalizeText(input.actual.projectValues[field])
      if (stillMissing) missingOk += 1
      else failedAssertions.push(`Expected ${field} to remain missing`)
    }
    metrics.push(
      metric(
        'missing_fields',
        'Expected missing fields',
        true,
        missingOk,
        expected.missingFields.length,
      ),
    )
  }

  const applicable = metrics.filter((m) => m.applicable)
  const failedApplicable = applicable.filter((m) => m.passed === false)
  const passed = failedAssertions.length === 0 && failedApplicable.length === 0

  return { passed, metrics, failedAssertions, fieldDiffs }
}

export function aggregateRunMetrics(
  results: Array<{
    status: string
    metrics: MetricResult[] | null
    estimatedCostCad: number | null
    latencyMs: number | null
    exchangeCount?: number
  }>,
) {
  const total = results.length
  const passed = results.filter((r) => r.status === 'PASSED').length
  const failed = results.filter((r) => r.status === 'FAILED').length
  const errors = results.filter((r) => r.status === 'EXECUTION_ERROR').length

  function ratioFor(metricId: string) {
    let num = 0
    let den = 0
    for (const result of results) {
      const metric = result.metrics?.find((m) => m.id === metricId)
      if (!metric?.applicable) continue
      num += metric.numerator
      den += metric.denominator
    }
    return den === 0
      ? null
      : { numerator: num, denominator: den, rate: Number((num / den).toFixed(4)) }
  }

  const latencies = results
    .map((r) => r.latencyMs)
    .filter((v): v is number => typeof v === 'number')
  const costs = results
    .map((r) => r.estimatedCostCad)
    .filter((v): v is number => typeof v === 'number')
  const exchanges = results
    .map((r) => r.exchangeCount)
    .filter((v): v is number => typeof v === 'number')

  return {
    totalScenarios: total,
    passed,
    failed,
    executionErrors: errors,
    passRate: total === 0 ? null : Number((passed / total).toFixed(4)),
    fieldExtractionAccuracy: ratioFor('field_extraction_accuracy'),
    persistenceAccuracy: ratioFor('persistence_accuracy'),
    submissionReadinessAccuracy: ratioFor('submission_readiness'),
    unsupportedAssumptions: ratioFor('unsupported_assumptions'),
    repeatedQuestions: ratioFor('repeated_questions'),
    averageConversationLength:
      exchanges.length === 0
        ? null
        : Number(
            (
              exchanges.reduce((sum, value) => sum + value, 0) / exchanges.length
            ).toFixed(2),
          ),
    averageLatencyMs:
      latencies.length === 0
        ? null
        : Math.round(
            latencies.reduce((sum, value) => sum + value, 0) / latencies.length,
          ),
    estimatedCostCad:
      costs.length === 0
        ? null
        : Number(costs.reduce((sum, value) => sum + value, 0).toFixed(6)),
  }
}
