import { extractSetCookies, type PluginHttpService } from "@orahako/sdk"
import type { EpayRecord, TuitionSnapshot } from "./types"

const CAS_HOST = "cer.ysu.edu.cn"
const EPAY_HOST = "epay.ysu.edu.cn"
const EPAY_ALL_PAY_URL = "https://epay.ysu.edu.cn/pay/allPay.html"
const CAS_EPAY_LOGIN_URL = `https://cer.ysu.edu.cn/authserver/login?service=${encodeURIComponent(EPAY_ALL_PAY_URL)}`
const REQUEST_TIMEOUT_MS = 20_000
const UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"

interface RawCasCookie {
  readonly name?: unknown
  readonly value?: unknown
}

export function extractCasCookiesFromCredential(credential: string | null): Record<string, string> {
  if (!credential) return {}
  const trimmed = credential.trim()
  if (!trimmed) return {}
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { cookies?: unknown }
      if (Array.isArray(parsed.cookies)) {
        const out: Record<string, string> = {}
        for (const item of parsed.cookies as RawCasCookie[]) {
          if (typeof item?.name === "string" && typeof item?.value === "string" && item.value) {
            out[item.name] = item.value
          }
        }
        return out
      }
    } catch {
      return {}
    }
  }
  if (trimmed.startsWith("TGT-")) {
    return { CASTGC: trimmed, AUTHTGC: trimmed }
  }
  return {}
}

function getHeader(headers: Record<string, string | string[] | undefined>, key: string): string {
  const lower = key.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? (v[0] ?? "") : (v ?? "")
    }
  }
  return ""
}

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
  http: PluginHttpService,
  credential: string | null
): Promise<TuitionSnapshot> {
  const casCookies = extractCasCookiesFromCredential(credential)
  if (Object.keys(casCookies).length === 0) {
    throw new Error("未检测到燕山大学 CAS 登录凭证，请先登录")
  }

  const jar = new Map<string, Record<string, string>>()
  jar.set(CAS_HOST, { ...casCookies })

  const setHostCookies = (host: string, setCookieHeaders: readonly string[]): void => {
    const current = jar.get(host) ?? {}
    for (const sc of setCookieHeaders) {
      const first = sc.split(";", 1)[0]
      if (!first) continue
      const eq = first.indexOf("=")
      if (eq > 0) {
        current[first.slice(0, eq).trim()] = first.slice(eq + 1).trim()
      }
    }
    jar.set(host, current)
  }

  const cookieHeaderFor = (host: string): string => {
    const current = jar.get(host)
    if (!current) return ""
    return Object.entries(current)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ")
  }

  let currentUrl = CAS_EPAY_LOGIN_URL
  for (let hop = 0; hop < 10; hop++) {
    const parsedUrl = new URL(currentUrl)
    const cookie = cookieHeaderFor(parsedUrl.hostname)
    const res = await http.send({
      url: currentUrl,
      method: "GET",
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      redirect: "manual",
      timeoutMs: REQUEST_TIMEOUT_MS,
    })

    setHostCookies(parsedUrl.hostname, extractSetCookies(res.headers))

    const loc = getHeader(res.headers, "location")
    if (res.status >= 300 && res.status < 400 && loc) {
      currentUrl = new URL(loc, currentUrl).toString()
      continue
    }

    if (parsedUrl.hostname === CAS_HOST) {
      throw new Error("校方 CAS 会话已失效，请重新登录")
    }
    if (parsedUrl.hostname !== EPAY_HOST) {
      throw new Error(`意外跳转至非缴费域名：${parsedUrl.hostname}`)
    }

    const html = await res.text()
    return parseEpayAllPayHtml(html)
  }

  throw new Error("缴费平台重定向次数过多")
}
