import type {
  FieldDataType,
  FieldScope,
  FlowRequestType,
  IntegrationPlatform,
  RequiredMode,
} from '../../generated/prisma/client.js'

export interface TemplateFieldDef {
  fieldKey: string
  scope: FieldScope
  platform?: IntegrationPlatform
  requestType?: FlowRequestType
  groupKey: string
  label: string
  description?: string
  dataType: FieldDataType
  allowedValues?: string[]
  requiredMode: RequiredMode
  condition?: {
    fieldKey: string
    equals?: string
    notEmpty?: boolean
  }
  displayOrder: number
  aiGuidance?: string
  exampleText?: string
  systemManaged?: boolean
  structurallyEssential?: boolean
}

/**
 * Explicit unknown / skipped sentinel for optional free-text and date fields.
 * Empty string = not yet discussed. This sentinel = requester marked unknown/skipped.
 */
export const UNKNOWN_FIELD_VALUE = '__UNKNOWN__'

/** Business UI label for unresolved or confirmed-TBD values. */
export const UNKNOWN_FIELD_DISPLAY = 'TBD'
export const NOT_PROVIDED_DISPLAY = 'TBD'

/** Business-facing simplified intake (Build 8). All five areas must be addressed. */
const projectFields: TemplateFieldDef[] = [
  {
    fieldKey: 'projectName',
    scope: 'PROJECT',
    groupKey: 'general',
    label: 'Request Title',
    description:
      'AI-generated concise title from the business requirement. Requester may edit during review.',
    dataType: 'STRING',
    requiredMode: 'OPTIONAL',
    displayOrder: 10,
    aiGuidance:
      'Generate a concise descriptive request title from supplied business context. Do not ask the requester to invent a title.',
    exampleText: 'Nightly Workday to Oracle HCM employee sync',
  },
  {
    fieldKey: 'requestorName',
    scope: 'PROJECT',
    groupKey: 'general',
    label: 'Requester',
    dataType: 'STRING',
    requiredMode: 'OPTIONAL',
    displayOrder: 20,
    systemManaged: true,
    aiGuidance: 'System-managed signed-in identity. Do not ask for this.',
  },
  {
    fieldKey: 'requestDate',
    scope: 'PROJECT',
    groupKey: 'general',
    label: 'Request Date',
    dataType: 'DATE',
    requiredMode: 'OPTIONAL',
    displayOrder: 30,
    systemManaged: true,
    aiGuidance: 'System-managed request creation date. Do not ask for this.',
  },
  {
    fieldKey: 'projectCode',
    scope: 'PROJECT',
    groupKey: 'business',
    label: 'Project Code',
    description: 'Optional financial or project tracking code.',
    dataType: 'STRING',
    requiredMode: 'OPTIONAL',
    displayOrder: 40,
    aiGuidance:
      'Must be addressed. Capture when supplied. If the requester says unknown, not available, skip, later, or TBD, mark confirmed TBD and do not ask again.',
    exampleText: 'PRJ-1042',
  },
  {
    fieldKey: 'expectedGoLiveDate',
    scope: 'PROJECT',
    groupKey: 'business',
    label: 'Expected Go-Live Date',
    description: 'Target date when known. May be confirmed TBD when not yet decided.',
    dataType: 'DATE',
    requiredMode: 'OPTIONAL',
    displayOrder: 50,
    aiGuidance:
      'Must be addressed. Use ISO date (YYYY-MM-DD) when known. Never invent a date. If unknown or not decided, mark confirmed TBD and move on. Do not store the literal text TBD in the date value.',
  },
  {
    fieldKey: 'expectedBusinessLogic',
    scope: 'PROJECT',
    groupKey: 'business',
    label: 'Expected Business Logic',
    description:
      'What the business expects the integration to accomplish. Include volunteered source/target, scheduling, scope, and objectives.',
    dataType: 'TEXT',
    requiredMode: 'OPTIONAL',
    displayOrder: 60,
    aiGuidance:
      'Must be addressed. Articulate professionally from requester facts only. Preserve source and target systems, business behavior, scheduling, scope, and objectives when mentioned. If vague, ask one focused business clarification. If the requester cannot provide more, accept the available description or confirmed TBD. Do not invent details or perform technical solutioning.',
    exampleText:
      'Synchronize employee information from Workday into Oracle HCM every night so HR records stay current.',
  },
]

/**
 * Internal flow structure retained for submission, staging, and Architect assessment.
 * Technology and request type are optional for the requester; UNKNOWN is an explicit value.
 */
const flowCommonFields: TemplateFieldDef[] = [
  {
    fieldKey: 'flowKey',
    scope: 'FLOW',
    groupKey: 'inventory',
    label: 'Flow ID',
    dataType: 'STRING',
    requiredMode: 'OPTIONAL',
    displayOrder: 10,
    systemManaged: true,
    structurallyEssential: true,
    aiGuidance: 'System-generated identifier. Do not ask the requester.',
  },
  {
    fieldKey: 'flowName',
    scope: 'FLOW',
    groupKey: 'inventory',
    label: 'Flow Name',
    dataType: 'STRING',
    requiredMode: 'OPTIONAL',
    displayOrder: 20,
    structurallyEssential: true,
    aiGuidance:
      'Prefer a meaningful short name derived from the business requirement.',
  },
  {
    fieldKey: 'platform',
    scope: 'FLOW',
    groupKey: 'inventory',
    label: 'Technology',
    dataType: 'ENUM',
    allowedValues: ['OIC', 'OMFT', 'UNKNOWN'],
    requiredMode: 'OPTIONAL',
    displayOrder: 30,
    structurallyEssential: true,
    systemManaged: true,
    aiGuidance:
      'Must be addressed. Oracle Integration Cloud (OIC), Oracle Managed File Transfer (OMFT), or UNKNOWN when the requester confirms TBD/not sure. Persist independently of request type. Never default silently to OIC.',
  },
  {
    fieldKey: 'flowRequestType',
    scope: 'FLOW',
    groupKey: 'inventory',
    label: 'Request Type',
    dataType: 'ENUM',
    allowedValues: ['NEW', 'ENHANCEMENT', 'UNKNOWN'],
    requiredMode: 'OPTIONAL',
    displayOrder: 40,
    structurallyEssential: true,
    systemManaged: true,
    aiGuidance:
      'Must be addressed. NEW (new development), ENHANCEMENT, or UNKNOWN when the requester confirms TBD/not sure. Persist independently of technology. Never default silently to NEW.',
  },
  {
    fieldKey: 'notes',
    scope: 'FLOW',
    groupKey: 'inventory',
    label: 'Notes',
    dataType: 'TEXT',
    requiredMode: 'OPTIONAL',
    displayOrder: 50,
    aiGuidance:
      'Optional internal notes. Prefer expectedBusinessLogic at project scope for the business description.',
  },
]

export const TEMPLATE_KEY = 'oic-omft-intake'
export const TEMPLATE_NAME = 'Simplified Intelligent Intake'

/** Build 8 Refinement 1 — five addressed information areas; Excel template superseded. */
export const TEMPLATE_DEFINITION_REVISION = 4

export function getTemplateFieldDefinitions(): TemplateFieldDef[] {
  return [...projectFields, ...flowCommonFields]
}

export function countMandatoryTemplateFields(
  defs: TemplateFieldDef[] = getTemplateFieldDefinitions(),
): { mandatory: number; conditional: number; totalRequired: number } {
  const mandatory = defs.filter((field) => field.requiredMode === 'MANDATORY').length
  const conditional = defs.filter(
    (field) => field.requiredMode === 'CONDITIONAL',
  ).length
  return { mandatory, conditional, totalRequired: mandatory + conditional }
}

export function templateDefinitionFingerprint(
  defs: TemplateFieldDef[] = getTemplateFieldDefinitions(),
): string {
  return defs
    .map(
      (field) =>
        [
          field.fieldKey,
          field.scope,
          field.platform ?? '',
          field.requestType ?? '',
          field.requiredMode,
          field.label,
          field.dataType,
          (field.allowedValues ?? []).join(','),
          field.aiGuidance ?? '',
          field.systemManaged ? '1' : '0',
        ].join(':'),
    )
    .sort()
    .join('|')
}

/** Business-facing field keys shown in requester summary / edit / review. */
export const SIMPLIFIED_SUMMARY_FIELD_KEYS = [
  'projectName',
  'projectCode',
  'expectedGoLiveDate',
  'expectedBusinessLogic',
] as const

export const SIMPLIFIED_FLOW_DISPLAY_KEYS = [
  'platform',
  'flowRequestType',
] as const
