/**
 * 为演示账号灌近 30 天用量汇总数据（usage_logs）
 * 不影响密码/角色；可重复执行（会先删掉上次 seed 标记的记录）
 *
 * 运行: cd web && npx tsx prisma/seed-stats-demo.ts
 * 可选: SEED_PHONE=1381462090 SEED_DAYS=30
 */
import { config as loadEnv } from 'dotenv'
import { resolve } from 'path'
import { createHash, randomUUID } from 'crypto'
import { Prisma, PrismaClient, UsageStatus } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

loadEnv({ path: resolve(__dirname, '../.env') })

const PHONE = process.env.SEED_PHONE || '13810462090'
const DAYS = Math.min(90, Math.max(7, parseInt(process.env.SEED_DAYS || '30', 10)))
const SEED_PREFIX = 'seed-stats-'
const KEY_NAME = 'demo-stats-seed'

const MODEL_WEIGHTS: Array<{ model: string; weight: number; provider: string }> = [
  { model: 'gpt-4o-mini', weight: 35, provider: 'openai' },
  { model: 'gpt-4o', weight: 22, provider: 'openai' },
  { model: 'gpt-5.5', weight: 8, provider: 'openai' },
  { model: 'deepseek-flash', weight: 10, provider: 'deepseek' },
  { model: 'deepseek-v4-pro', weight: 4, provider: 'deepseek' },
  { model: 'qwen2.5:7b-instruct', weight: 12, provider: 'ollama' },
  { model: 'qwen3.5:27b', weight: 10, provider: 'ollama' },
  { model: 'qwen3-vl:4b', weight: 6, provider: 'ollama' },
]

function createPrisma() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('DATABASE_URL 未设置')
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl:
      /(^|[?&])sslmode=require(&|$)/i.test(databaseUrl) ||
      /(^|[?&])ssl=true(&|$)/i.test(databaseUrl)
        ? { rejectUnauthorized: false }
        : undefined,
  })
  return {
    prisma: new PrismaClient({ adapter: new PrismaPg(pool) }),
    pool,
  }
}

function mulberry32(seed: number) {
  return function rand() {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickModel(rand: () => number, available: Set<string>) {
  const pool = MODEL_WEIGHTS.filter((m) => available.has(m.model))
  if (pool.length === 0) return null
  const total = pool.reduce((s, m) => s + m.weight, 0)
  let r = rand() * total
  for (const m of pool) {
    r -= m.weight
    if (r <= 0) return m
  }
  return pool[pool.length - 1]
}

function dayVolume(rand: () => number, dayOffset: number, weekday: number) {
  const weekend = weekday === 0 || weekday === 6
  const base = weekend ? 18 : 55
  const recency = 1 + ((DAYS - dayOffset) / DAYS) * 0.35
  const noise = 0.7 + rand() * 0.6
  return Math.max(8, Math.round(base * recency * noise))
}

async function main() {
  const { prisma, pool } = createPrisma()
  const rand = mulberry32(20261103)

  try {
    const user = await prisma.user.findUnique({ where: { phone: PHONE } })
    if (!user) {
      throw new Error(`用户不存在: phone=${PHONE}，请先注册/确认手机号`)
    }

    const pricingRows = await prisma.modelPricing.findMany({
      where: { enabled: true },
      select: { modelName: true, inputPrice: true, outputPrice: true, provider: true },
    })
    const priceMap = new Map(
      pricingRows.map((p) => [
        p.modelName,
        {
          input: Number(p.inputPrice),
          output: Number(p.outputPrice),
          provider: p.provider,
        },
      ])
    )
    const available = new Set(pricingRows.map((p) => p.modelName))

    let apiKey = await prisma.apiKey.findFirst({
      where: { userId: user.id, name: KEY_NAME },
    })
    if (!apiKey) {
      apiKey = await prisma.apiKey.create({
        data: {
          userId: user.id,
          name: KEY_NAME,
          keyHash: createHash('sha256').update(`seed-demo-key-${user.id}`).digest('hex'),
          status: 'active',
          rateLimitPerMin: 120,
        },
      })
      console.log('created demo api key:', apiKey.id)
    }

    const deleted = await prisma.usageLog.deleteMany({
      where: {
        userId: user.id,
        requestId: { startsWith: SEED_PREFIX },
      },
    })
    console.log(`cleared previous seed logs: ${deleted.count}`)

    const now = new Date()
    const rows: Prisma.UsageLogCreateManyInput[] = []

    for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset--) {
      const day = new Date(now)
      day.setHours(0, 0, 0, 0)
      day.setDate(day.getDate() - dayOffset)
      const count = dayVolume(rand, dayOffset, day.getDay())

      for (let i = 0; i < count; i++) {
        const picked = pickModel(rand, available)
        if (!picked) continue
        const price = priceMap.get(picked.model)
        if (!price) continue

        const hour = 9 + Math.floor(rand() * 13)
        const minute = Math.floor(rand() * 60)
        const second = Math.floor(rand() * 60)
        const createdAt = new Date(day)
        createdAt.setHours(hour, minute, second, 0)

        const statusRoll = rand()
        const status: UsageStatus =
          statusRoll < 0.93 ? 'success' : statusRoll < 0.98 ? 'error' : 'rate_limited'

        const inputTokens =
          status === 'success' ? 120 + Math.floor(rand() * 2800) : 40 + Math.floor(rand() * 200)
        const outputTokens =
          status === 'success' ? 60 + Math.floor(rand() * 1200) : Math.floor(rand() * 40)
        const totalTokens = inputTokens + outputTokens

        const rawCost =
          (inputTokens / 1000) * price.input + (outputTokens / 1000) * price.output
        const cost = status === 'success' ? rawCost * 1.2 : 0
        const saved =
          status === 'success' && rand() < 0.25 ? cost * (0.05 + rand() * 0.2) : 0

        const useVirtual = rand() < 0.12
        const requestedModel = useVirtual
          ? (['auto', 'eco', 'premium'] as const)[Math.floor(rand() * 3)]
          : picked.model

        rows.push({
          userId: user.id,
          apiKeyId: apiKey.id,
          model: picked.model,
          requestedModel: requestedModel !== picked.model ? requestedModel : null,
          provider: price.provider || picked.provider,
          inputTokens,
          outputTokens,
          totalTokens,
          cost: new Prisma.Decimal(cost.toFixed(6)),
          saved_cost: new Prisma.Decimal(saved.toFixed(6)),
          latencyMs:
            status === 'success'
              ? 300 + Math.floor(rand() * 2200)
              : 80 + Math.floor(rand() * 400),
          status,
          requestId: `${SEED_PREFIX}${dayOffset}-${i}-${randomUUID().slice(0, 8)}`,
          createdAt,
          routeReason: useVirtual
            ? JSON.stringify({ tier: requestedModel, reason: 'seed-demo', confidence: 0.8 })
            : null,
        })
      }
    }

    const batch = 500
    for (let i = 0; i < rows.length; i += batch) {
      await prisma.usageLog.createMany({ data: rows.slice(i, i + batch) })
    }

    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const todayRows = rows.filter((r) => r.createdAt && (r.createdAt as Date) >= todayStart)
    const todayTokens = todayRows.reduce((s, r) => s + (r.totalTokens as number), 0)

    console.log('seed stats done:')
    console.log('  phone:', PHONE)
    console.log('  userId:', user.id)
    console.log('  days:', DAYS)
    console.log('  usage_logs inserted:', rows.length)
    console.log('  today requests (seed):', todayRows.length)
    console.log('  today tokens (seed):', todayTokens)
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
