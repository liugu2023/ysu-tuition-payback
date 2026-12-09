import type { ClassPeriod, Course } from "@orahako/academic-sdk"
import type {
  ClassOccurrence,
  CourseValueBreakdown,
  OngoingClassPayback,
  PaybackSummary,
  ScheduleSnapshot,
} from "./types"

const FALLBACK_PERIODS: Readonly<Record<number, readonly [number, number]>> = {
  1: [8 * 60, 8 * 60 + 45],
  2: [8 * 60 + 55, 9 * 60 + 40],
  3: [10 * 60, 10 * 60 + 45],
  4: [10 * 60 + 55, 11 * 60 + 40],
  5: [14 * 60, 14 * 60 + 45],
  6: [14 * 60 + 55, 15 * 60 + 40],
  7: [16 * 60, 16 * 60 + 45],
  8: [16 * 60 + 55, 17 * 60 + 40],
  9: [19 * 60, 19 * 60 + 45],
  10: [19 * 60 + 55, 20 * 60 + 40],
  11: [20 * 60 + 50, 21 * 60 + 35],
  12: [21 * 60 + 45, 22 * 60 + 30],
}

function parseTimeToMinutes(hhmm?: string): number | null {
  if (!hhmm) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m) return null
  const hh = Number(m[1])
  const mm = Number(m[2])
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null
  }
  return hh * 60 + mm
}

export function formatMinutesHHmm(totalMinutes: number): string {
  const safe = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440
  const hh = Math.floor(safe / 60)
  const mm = safe % 60
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`
}

export function formatDurationMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

/**
 * Parses a weeks expression like "1-16周", "1-15(单)", "2-16(双)", "1-8,10-16" into sorted week numbers.
 */
export function parseWeeksString(weeks?: string): number[] {
  if (!weeks) return []
  const result = new Set<number>()
  const parts = weeks.split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean)
  for (const part of parts) {
    const oddOnly = part.includes("单")
    const evenOnly = part.includes("双")
    const rangeMatch = /(\d+)\s*[-~至到]\s*(\d+)/.exec(part)
    if (rangeMatch) {
      const start = Math.max(1, Number(rangeMatch[1]))
      const end = Math.min(30, Number(rangeMatch[2]))
      for (let w = start; w <= end; w++) {
        if (oddOnly && w % 2 === 0) continue
        if (evenOnly && w % 2 === 1) continue
        result.add(w)
      }
      continue
    }
    const singleMatch = /(\d+)/.exec(part)
    if (singleMatch) {
      const w = Number(singleMatch[1])
      if (w >= 1 && w <= 30) result.add(w)
    }
  }
  return [...result].sort((a, b) => a - b)
}

function getCourseWeeks(course: Course): number[] {
  if (Array.isArray(course.weekList) && course.weekList.length > 0) {
    return [...new Set(course.weekList.filter((w) => Number.isInteger(w) && w >= 1 && w <= 30))].sort(
      (a, b) => a - b
    )
  }
  return parseWeeksString(course.weeks)
}

function resolveSectionBounds(
  startSection: number,
  endSection: number,
  periods: readonly ClassPeriod[]
): { readonly startMinute: number; readonly endMinute: number } {
  const bySection = new Map<number, ClassPeriod>()
  for (const p of periods) {
    bySection.set(p.section, p)
  }
  const startP = bySection.get(startSection)
  const endP = bySection.get(endSection)
  const startMinute =
    startP?.startMinute ??
    parseTimeToMinutes(startP?.startTime) ??
    FALLBACK_PERIODS[startSection]?.[0] ??
    8 * 60 + (startSection - 1) * 55
  const endMinute =
    endP?.endMinute ??
    parseTimeToMinutes(endP?.endTime) ??
    FALLBACK_PERIODS[endSection]?.[1] ??
    startMinute + Math.max(1, endSection - startSection + 1) * 45
  return { startMinute, endMinute: Math.max(startMinute + 1, endMinute) }
}

export function makeOccurrenceKey(
  week: number,
  weekDay: number,
  startSection: number,
  courseName: string
): string {
  return `${week}:${weekDay}:${startSection}:${courseName}`
}

export function computePaybackSummary(
  schedule: ScheduleSnapshot,
  effectiveTuition: number,
  skippedKeys: readonly string[],
  now: Date
): PaybackSummary {
  const safeTuition = Number.isFinite(effectiveTuition) && effectiveTuition > 0 ? effectiveTuition : 0
  const skippedSet = new Set(skippedKeys)
  const jsDay = now.getDay()
  const todayWeekDay = jsDay === 0 ? 7 : jsDay
  const currentWeek = Math.max(1, schedule.currentWeek || 1)
  const nowSeconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()

  // First pass: expand all occurrences to compute total semester sections
  interface RawOcc {
    readonly key: string
    readonly courseName: string
    readonly teacher: string
    readonly classroom: string
    readonly week: number
    readonly weekDay: number
    readonly startSection: number
    readonly endSection: number
    readonly sectionCount: number
    readonly startMinute: number
    readonly endMinute: number
    readonly status: "past" | "ongoing" | "upcoming"
    readonly skipped: boolean
  }

  const allOccs: RawOcc[] = []
  let totalSections = 0

  for (const course of schedule.courses) {
    const weeks = getCourseWeeks(course)
    if (weeks.length === 0) continue
    const startSec = Math.max(1, course.startSection)
    const endSec = Math.max(startSec, course.endSection)
    const sectionCount = endSec - startSec + 1
    const { startMinute, endMinute } = resolveSectionBounds(startSec, endSec, schedule.periods)

    for (const week of weeks) {
      const key = makeOccurrenceKey(week, course.weekDay, startSec, course.name)
      const skipped = skippedSet.has(key)

      let status: "past" | "ongoing" | "upcoming"
      if (week < currentWeek) {
        status = "past"
      } else if (week > currentWeek) {
        status = "upcoming"
      } else if (course.weekDay < todayWeekDay) {
        status = "past"
      } else if (course.weekDay > todayWeekDay) {
        status = "upcoming"
      } else {
        const startSecOfDay = startMinute * 60
        const endSecOfDay = endMinute * 60
        if (nowSeconds >= endSecOfDay) status = "past"
        else if (nowSeconds >= startSecOfDay) status = "ongoing"
        else status = "upcoming"
      }

      totalSections += sectionCount
      allOccs.push({
        key,
        courseName: course.name,
        teacher: course.teacher ?? "",
        classroom: course.classroom ?? "",
        week,
        weekDay: course.weekDay,
        startSection: startSec,
        endSection: endSec,
        sectionCount,
        startMinute,
        endMinute,
        status,
        skipped,
      })
    }
  }

  const tuitionPerSection = totalSections > 0 ? safeTuition / totalSections : 0
  const tuitionPerMinute = tuitionPerSection / 45

  let completedSections = 0
  let skippedSections = 0
  let earnedTotal = 0
  let wastedTotal = 0
  let ongoingClass: OngoingClassPayback | null = null
  const todayOccurrences: ClassOccurrence[] = []

  const courseMap = new Map<
    string,
    {
      totalSections: number
      completedSections: number
      skippedSections: number
      totalValue: number
      earnedValue: number
    }
  >()

  for (const raw of allOccs) {
    const tuitionValue = raw.sectionCount * tuitionPerSection
    const occ: ClassOccurrence = {
      ...raw,
      startTimeText: formatMinutesHHmm(raw.startMinute),
      endTimeText: formatMinutesHHmm(raw.endMinute),
      tuitionValue,
    }

    if (raw.week === currentWeek && raw.weekDay === todayWeekDay) {
      todayOccurrences.push(occ)
    }

    const stats = courseMap.get(raw.courseName) ?? {
      totalSections: 0,
      completedSections: 0,
      skippedSections: 0,
      totalValue: 0,
      earnedValue: 0,
    }
    stats.totalSections += raw.sectionCount
    stats.totalValue += tuitionValue

    if (raw.skipped) {
      skippedSections += raw.sectionCount
      wastedTotal += tuitionValue
      stats.skippedSections += raw.sectionCount
    } else if (raw.status === "past") {
      completedSections += raw.sectionCount
      earnedTotal += tuitionValue
      stats.completedSections += raw.sectionCount
      stats.earnedValue += tuitionValue
    } else if (raw.status === "ongoing") {
      const startSecOfDay = raw.startMinute * 60
      const endSecOfDay = raw.endMinute * 60
      const totalSeconds = Math.max(1, endSecOfDay - startSecOfDay)
      const elapsedSeconds = Math.max(0, Math.min(totalSeconds, nowSeconds - startSecOfDay))
      const progress = elapsedSeconds / totalSeconds
      const earnedSoFar = tuitionValue * progress
      earnedTotal += earnedSoFar
      stats.earnedValue += earnedSoFar
      if (!ongoingClass) {
        ongoingClass = {
          occurrence: occ,
          elapsedSeconds,
          totalSeconds,
          remainingSeconds: Math.max(0, totalSeconds - elapsedSeconds),
          earnedSoFar,
          perSecondRate: tuitionValue / totalSeconds,
          progress,
        }
      }
    }

    courseMap.set(raw.courseName, stats)
  }

  todayOccurrences.sort((a, b) => a.startSection - b.startSection)
  const nextClassToday = todayOccurrences.find((o) => o.status === "upcoming") ?? null

  const courseBreakdown: CourseValueBreakdown[] = [...courseMap.entries()]
    .map(([name, s]) => ({ name, ...s }))
    .sort((a, b) => b.totalValue - a.totalValue)

  const paybackPercent = safeTuition > 0 ? Math.min(100, (earnedTotal / safeTuition) * 100) : 0

  return {
    effectiveTuition: safeTuition,
    totalSections,
    tuitionPerSection,
    tuitionPerMinute,
    completedSections,
    skippedSections,
    ongoingClass,
    nextClassToday,
    earnedTotal,
    wastedTotal,
    paybackPercent,
    todayOccurrences,
    courseBreakdown,
  }
}
