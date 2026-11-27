/**
 * Idempotent development bootstrap for local users + published intake template.
 * Passwords come from environment variables — never hardcode secrets.
 */
import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { hashPassword } from '../src/modules/auth/password.js'
import { ensurePublishedTemplate } from '../src/modules/intake/template-service.js'
import type { UserRole } from '../src/generated/prisma/client.js'

interface SeedUser {
  email: string
  name: string
  role: UserRole
  passwordEnv: string
  canAccessObservability?: boolean
}

const SEED_USERS: SeedUser[] = [
  {
    email: 'admin@operateflow.local',
    name: 'Local Admin',
    role: 'ADMINISTRATOR',
    passwordEnv: 'SEED_ADMIN_PASSWORD',
  },
  {
    email: 'requester@operateflow.local',
    name: 'Local Requester',
    role: 'REQUESTER',
    passwordEnv: 'SEED_REQUESTER_PASSWORD',
  },
  {
    email: 'architect@operateflow.local',
    name: 'Local Architect',
    role: 'SOLUTION_ARCHITECT',
    passwordEnv: 'SEED_ARCHITECT_PASSWORD',
  },
  {
    email: 'pm@operateflow.local',
    name: 'Local Project Manager',
    role: 'PROJECT_MANAGER',
    passwordEnv: 'SEED_PM_PASSWORD',
  },
]

async function run() {
  loadEnv()
  const prisma = createPrismaClient()

  try {
    const template = await ensurePublishedTemplate(prisma)
    console.log(
      `Template ready: ${template.key} v${template.version} (${template.fields.length} fields)`,
    )

    for (const seed of SEED_USERS) {
      const password = process.env[seed.passwordEnv]
      if (!password || password.trim().length < 10) {
        console.warn(
          `Skipping ${seed.email}: set ${seed.passwordEnv} (min 10 chars) in .env`,
        )
        continue
      }

      const passwordHash = await hashPassword(password)
      const user = await prisma.user.upsert({
        where: { email: seed.email },
        create: {
          email: seed.email,
          name: seed.name,
          role: seed.role,
          passwordHash,
          canAccessObservability: seed.canAccessObservability ?? false,
          isActive: true,
        },
        update: {
          name: seed.name,
          role: seed.role,
          passwordHash,
          isActive: true,
          canAccessObservability: seed.canAccessObservability ?? false,
        },
      })
      console.log(`Upserted user ${user.email} (${user.role})`)
    }

    console.log('Seed completed')
  } finally {
    await prisma.$disconnect()
  }
}

void run()
