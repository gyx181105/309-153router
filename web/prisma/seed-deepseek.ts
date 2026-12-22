/**
 * 写入 DeepSeek 供应商与当前官方模型定价（可重复执行）
 *
 * 售价：官方高峰价（USD / 1M）按 7.2 汇率换成 ¥/1K，再乘 1.2 平台加价。
 * 成本价按高峰价入库，避免高峰时段亏本。
 *
 * 运行: cd web && npm run seed:deepseek
 */
import { config as loadEnv } from 'dotenv'
import { resolve } from 'path'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

loadEnv({ path: resolve(__dirname, '../.env') })

const FX = 7.2
const MARKUP = 1.2
const BASE_URL = 'https://api.deepseek.com'

function usdPer1mToCnyPer1k(usdPer1m: number): number {
  return Number(((usdPer1m * FX) / 1000).toFixed(6))
}

function sell(cost: number): number {
  return Number((cost * MARKUP).toFixed(6))
}

const MODELS = [
  {
    modelName: 'deepseek-flash',
    // 高峰：$0.30 / $1.20 per 1M
    inputCost: usdPer1mToCnyPer1k(0.3),
    outputCost: usdPer1mToCnyPer1k(1.2),
    maxTokens: 1_000_000,
    tier: 'eco',
    description: 'DeepSeek V4.1 Flash，低成本通用对话',
    fallbackModel: 'gpt-4o-mini',
    fallbackProvider: 'openai',
    fallbackProviderUrl: 'https://api.openai.com/v1',
  },
  {
    modelName: 'deepseek-v4-pro',
    // 高峰：$1.32 / $3.96 per 1M
    inputCost: usdPer1mToCnyPer1k(1.32),
    outputCost: usdPer1mToCnyPer1k(3.96),
    maxTokens: 1_000_000,
    tier: 'reasoning',
    description: 'DeepSeek V4 Pro，复杂推理与高质量生成',
    fallbackModel: 'gpt-4o',
    fallbackProvider: 'openai',
    fallbackProviderUrl: 'https://api.openai.com/v1',
  },
] as const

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
  return { prisma: new PrismaClient({ adapter: new PrismaPg(pool) }), pool }
}

async function main() {
  const { prisma, pool } = createPrisma()
  try {
    const provider = await prisma.provider.upsert({
      where: { code: 'deepseek' },
      create: {
        code: 'deepseek',
        name: 'DeepSeek',
        baseUrl: BASE_URL,
      },
      update: {
        name: 'DeepSeek',
        baseUrl: BASE_URL,
      },
    })

    for (const m of MODELS) {
      const inputPrice = sell(m.inputCost)
      const outputPrice = sell(m.outputCost)
      await prisma.modelPricing.upsert({
        where: { modelName: m.modelName },
        create: {
          modelName: m.modelName,
          provider: 'deepseek',
          providerId: provider.id,
          enabled: true,
          inputPrice,
          outputPrice,
          inputCost: m.inputCost,
          outputCost: m.outputCost,
          maxTokens: m.maxTokens,
          description: m.description,
          provider_url: BASE_URL,
          tier: m.tier,
          is_virtual: false,
          fallback_model: m.fallbackModel,
          fallback_provider: m.fallbackProvider,
          fallback_provider_url: m.fallbackProviderUrl,
        },
        update: {
          provider: 'deepseek',
          providerId: provider.id,
          enabled: true,
          inputPrice,
          outputPrice,
          inputCost: m.inputCost,
          outputCost: m.outputCost,
          maxTokens: m.maxTokens,
          description: m.description,
          provider_url: BASE_URL,
          tier: m.tier,
          is_virtual: false,
          fallback_model: m.fallbackModel,
          fallback_provider: m.fallbackProvider,
          fallback_provider_url: m.fallbackProviderUrl,
        },
      })
      console.log(
        `${m.modelName}: cost ${m.inputCost}/${m.outputCost}  sell ${inputPrice}/${outputPrice}  tier=${m.tier}`,
      )
    }
    console.log(`DeepSeek provider id=${provider.id} ready`)
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
