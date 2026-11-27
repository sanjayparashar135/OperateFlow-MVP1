import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { generateJiraIssueKey } from './id-generators.js'
import type {
  CreateJiraInput,
  JiraIntegration,
  JiraRecord,
  UpdateJiraEstimationInput,
} from './types.js'

type TxClient = Prisma.TransactionClient

export class DatabaseJiraIntegration implements JiraIntegration {
  constructor(private readonly prisma: PrismaClient | TxClient) {}

  async createIssue(input: CreateJiraInput): Promise<JiraRecord> {
    const issueKey = await generateJiraIssueKey(this.prisma as PrismaClient)
    const created = await this.prisma.jiraStg.create({
      data: {
        issueKey,
        requestId: input.requestId,
        flowId: input.flowId,
        serviceNowId: input.serviceNowId,
        summary: input.summary.slice(0, 255),
        requirementDescription: input.requirementDescription,
        platform: input.platform,
        requestType: input.requestType,
        acceptanceCriteria: input.acceptanceCriteria,
        status: 'Pending Assessment',
      },
    })
    return created
  }

  async updateEstimation(
    issueId: string,
    input: UpdateJiraEstimationInput,
  ): Promise<JiraRecord> {
    return this.prisma.jiraStg.update({
      where: { id: issueId },
      data: {
        status: input.status,
        estimatedEffortHours: input.estimatedEffortHours,
        estimationBreakdown: input.estimationBreakdown,
        assessmentId: input.assessmentId,
      },
    })
  }
}
