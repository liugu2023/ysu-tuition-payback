import type { ClassPeriod, Course } from "@orahako/academic-sdk"

export interface EpayRecord {
  readonly id: string
  readonly payName: string
  readonly chargeYear: string
  readonly amount: number
  readonly payAmountText: string
  readonly overTime: string
  readonly isPaid: boolean
  readonly isTuition: boolean
  readonly isDorm: boolean
}

export interface TuitionSnapshot {
  readonly records: readonly EpayRecord[]
  readonly autoAnnualTuition: number
  readonly autoAnnualDorm: number
  readonly chargeYear: string
  readonly sourcePayName: string
  readonly fetchedAt: number
}

export interface ScheduleSnapshot {
  readonly semester: string
  readonly currentWeek: number
  readonly weekDay: number
  readonly courses: readonly Course[]
  readonly periods: readonly ClassPeriod[]
  readonly fetchedAt: number
}

export type PaybackMode = "semester" | "year"

export interface ClassOccurrence {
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
  readonly startTimeText: string
  readonly endTimeText: string
  readonly tuitionValue: number
  readonly status: "past" | "ongoing" | "upcoming"
  readonly skipped: boolean
}

export interface OngoingClassPayback {
  readonly occurrence: ClassOccurrence
  readonly elapsedSeconds: number
  readonly totalSeconds: number
  readonly remainingSeconds: number
  readonly earnedSoFar: number
  readonly perSecondRate: number
  readonly progress: number
}

export interface CourseValueBreakdown {
  readonly name: string
  readonly totalSections: number
  readonly completedSections: number
  readonly skippedSections: number
  readonly totalValue: number
  readonly earnedValue: number
}

export interface PaybackSummary {
  readonly effectiveTuition: number
  readonly totalSections: number
  readonly tuitionPerSection: number
  readonly tuitionPerMinute: number
  readonly completedSections: number
  readonly skippedSections: number
  readonly ongoingClass: OngoingClassPayback | null
  readonly nextClassToday: ClassOccurrence | null
  readonly earnedTotal: number
  readonly wastedTotal: number
  readonly paybackPercent: number
  readonly todayOccurrences: readonly ClassOccurrence[]
  readonly courseBreakdown: readonly CourseValueBreakdown[]
}
