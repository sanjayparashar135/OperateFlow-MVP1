import { describe, expect, it } from 'vitest'
import {
  computeIntakeFieldResolution,
  summarizeIntakeReadiness,
} from './field-resolution.js'

describe('field resolution (Build 8 refinement 1)', () => {
  it('treats empty values as UNRESOLVED and __UNKNOWN__ as CONFIRMED_TBD', () => {
    const fields = computeIntakeFieldResolution({
      projectValues: {
        projectCode: '',
        expectedGoLiveDate: '__UNKNOWN__',
        expectedBusinessLogic: 'Sync employees nightly.',
      },
      flows: [],
    })

    expect(fields.technology).toBe('UNRESOLVED')
    expect(fields.requestType).toBe('UNRESOLVED')
    expect(fields.projectCode).toBe('UNRESOLVED')
    expect(fields.expectedGoLiveDate).toBe('CONFIRMED_TBD')
    expect(fields.expectedBusinessLogic).toBe('PROVIDED')
  })

  it('keeps UNKNOWN request type UNRESOLVED when placeholder marker is set', () => {
    const readiness = summarizeIntakeReadiness({
      projectValues: {
        projectCode: '__UNKNOWN__',
        expectedGoLiveDate: '__UNKNOWN__',
        expectedBusinessLogic: 'Payroll file transfer from Workday to HCM.',
      },
      flows: [
        {
          platform: 'OMFT',
          requestType: 'UNKNOWN',
          values: { _unresolvedRequestType: true },
        },
      ],
    })

    expect(readiness.fields.technology).toBe('PROVIDED')
    expect(readiness.fields.requestType).toBe('UNRESOLVED')
    expect(readiness.intakeReady).toBe(false)
    expect(readiness.addressedCount).toBe(4)
  })

  it('is ready only when all five areas are PROVIDED or CONFIRMED_TBD', () => {
    const readiness = summarizeIntakeReadiness({
      projectValues: {
        projectCode: '__UNKNOWN__',
        expectedGoLiveDate: '__UNKNOWN__',
        expectedBusinessLogic:
          'Enhance existing OIC employee sync to include contractor records nightly.',
        _businessLogicResolution: 'PROVIDED',
      },
      flows: [
        {
          platform: 'OIC',
          requestType: 'ENHANCEMENT',
          values: {},
        },
      ],
    })

    expect(readiness.intakeReady).toBe(true)
    expect(readiness.unresolvedFields).toEqual([])
    expect(readiness.addressedCount).toBe(5)
  })

  it('keeps preliminary business logic UNRESOLVED when sufficiency marker says so', () => {
    const readiness = summarizeIntakeReadiness({
      projectValues: {
        projectCode: 'HR-1',
        expectedGoLiveDate: '2026-06-01',
        expectedBusinessLogic:
          'Update the existing service that synchronizes supplier information.',
        _businessLogicResolution: 'UNRESOLVED',
      },
      flows: [{ platform: 'OIC', requestType: 'ENHANCEMENT', values: {} }],
    })

    expect(readiness.fields.expectedBusinessLogic).toBe('UNRESOLVED')
    expect(readiness.intakeReady).toBe(false)
  })

  it('accepts confirmed TBD business logic via marker', () => {
    const fields = computeIntakeFieldResolution({
      projectValues: {
        expectedBusinessLogic: 'Supplier sync enhancement details later.',
        _businessLogicResolution: 'CONFIRMED_TBD',
      },
      flows: [],
    })
    expect(fields.expectedBusinessLogic).toBe('CONFIRMED_TBD')
  })
})
