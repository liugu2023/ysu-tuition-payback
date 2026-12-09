import {
  handoffCasServiceTicket,
  type CasSlice,
  type SessionService,
} from "@orahako/academic-sdk"
import type { EpayRecord, TuitionSnapshot } from "./types"

const EPAY_ORIGIN = "https://epay.ysu.edu.cn"
const EPAY_ALL_PAY_URL = `${EPAY_ORIGIN}/pay/allPay.html`
const REQUEST_TIMEOUT_MS = 20_000
const UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"

function extractBalancedObject(source: string, openBraceIdx: number): string | null {
  if (source[openBraceIdx] !== "{") return null
  let depth = 0
  let inString: string | null = null
  let escaped = false
  for (let i = openBraceIdx; i < source.length; i++) {
    const ch = source[i]!
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === "\\") {
        escaped = true
      } else if (ch === inString) {
        inString = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      inString = ch
      continue
    }
    if (ch === "{") depth++
    else if (ch === "}") {
      depth--
      if (depth === 0) return source.slice(openBraceIdx, i + 1)
    }
  }
  return null
}

function parseLooseJsonObject(raw: string): Record<string, unknown> {
  const quoted = raw.replace(
    /"(?:[^"\\]|\\[\s\S])*"|([{\[,]\s*)([A-Za-z_$][\w$]*)(\s*:)/g,
    (match, prefix: string | undefined, key: string | undefined, suffix: string | undefined) =>
      prefix === undefined ? match : `${prefix}"${key}"${suffix}`
  )
  return JSON.parse(quoted) as Record<string, unknown>
}

function parseYearNum(chargeYear: string, payName: string): number {
  const m = /(\d{4})/.exec(chargeYear) ?? /(\d{4})/.exec(payName)
  return m ? Number(m[1]) : 0
}

/**
 * Parses `https://epay.ysu.edu.cn/pay/allPay.html` HTML to extract paid tuition & dorm records.
 */
export function parseEpayAllPayHtml(html: string): TuitionSnapshot {
  const qrMatch = /"?queryResult"?\s*:\s*\{/.exec(html)
  if (!qrMatch) {
    throw new Error("缴费页面未包含账单数据（可能登录会话已失效）")
  }
  const openIdx = qrMatch.index + qrMatch[0].length - 1
  const objText = extractBalancedObject(html, openIdx)
  if (!objText) {
    throw new Error("缴费账单 JSON 结构解析失败")
  }
  const parsed = parseLooseJsonObject(objText)
  const names = (parsed.names ?? {}) as Record<string, unknown>
  const rows = Array.isArray(parsed.rows) ? (parsed.rows as unknown[][]) : []

  const col = (row: unknown[], key: string): string => {
    const idx = Number(names[key])
    if (!Number.isInteger(idx) || idx <= 0 || idx - 1 >= row.length) return ""
    const val = row[idx - 1]
    return val == null ? "" : String(val).trim()
  }

  const records: EpayRecord[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const id = col(row, "id")
    const payName = col(row, "payName")
    if (!id || !payName || seen.has(id)) continue
    seen.add(id)

    const amountNum = Number(col(row, "amountN").replace(/,/g, ""))
    const overTime = col(row, "overTime")
    const isPaid = Boolean(overTime && /^\d{4}-\d{2}-\d{2}/.test(overTime))
    const isTuition = payName.includes("学费")
    const isDorm = payName.includes("住宿")

    records.push({
      id,
      payName,
      chargeYear: col(row, "chargeYear"),
      amount: Number.isFinite(amountNum) ? amountNum : 0,
      payAmountText: col(row, "payAmount") || col(row, "amount"),
      overTime,
      isPaid,
      isTuition,
      isDorm,
    })
  }

  const paidTuitions = records
    .filter((r) => r.isPaid && r.isTuition && r.amount > 0)
    .sort((a, b) => parseYearNum(b.chargeYear, b.payName) - parseYearNum(a.chargeYear, a.payName))

  const latestTuition = paidTuitions[0]
  const targetYear = latestTuition
    ? parseYearNum(latestTuition.chargeYear, latestTuition.payName)
    : 0

  const matchingDorm = records.find(
    (r) =>
      r.isPaid &&
      r.isDorm &&
      !r.isTuition &&
      r.amount > 0 &&
      (targetYear === 0 || parseYearNum(r.chargeYear, r.payName) === targetYear)
  )

  return {
    records,
    autoAnnualTuition: latestTuition?.amount ?? 0,
    autoAnnualDorm: matchingDorm?.amount ?? 0,
    chargeYear: latestTuition?.chargeYear ?? "",
    sourcePayName: latestTuition?.payName ?? "",
    fetchedAt: Date.now(),
  }
}

export async function fetchEpayTuitionSnapshot(
  cas: CasSlice,
  session: SessionService
): Promise<TuitionSnapshot> {
  const jar = session.createCookieJar()
  const { response } = await handoffCasServiceTicket(cas, session, jar, {
    serviceUrl: EPAY_ALL_PAY_URL,
    allowlist: { origins: [EPAY_ORIGIN] },
    headers: {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`缴费平台返回 HTTP ${response.status}`)
  }
  const html = await response.text()
  return parseEpayAllPayHtml(html)
}
