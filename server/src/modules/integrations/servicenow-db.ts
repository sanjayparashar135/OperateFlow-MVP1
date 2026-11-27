import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { generateSnowNumber } from './id-generators.js'
import type {
  CreateServiceNowInput,
  ServiceNowIntegration,
  ServiceNowRecord,
} from './types.js'

type TxClient = Prisma.TransactionClient

export class DatabaseServiceNowIntegration implements ServiceNowIntegration {
  constructor(private readonly prisma: PrismaClient | TxClient) {}

  async createRequest(input: CreateServiceNowInput): Promise<ServiceNowRecord> {
    const snowNumber = await generateSnowNumber(this.prisma as PrismaClient)
    const created = await this.prisma.serviceNowStg.create({
      data: {
        snowNumber,
        requestId: input.requestId,
        shortDescription: input.shortDescription.slice(0, 255),
        detailedDescription: input.detailedDescription,
        requesterName: input.requesterName,
        requesterEmail: input.requesterEmail,
        projectName: input.projectName,
        businessPriority: input.businessPriority || 'Medium',
        status: 'Open',
      },
    })
    return created
  }
}
