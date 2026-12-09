import { defineStore } from "@orahako/sdk"
import type { PaybackMode, ScheduleSnapshot, TuitionSnapshot } from "./types"

export interface TuitionPaybackState {
  readonly tuitionData: TuitionSnapshot | null
  readonly scheduleData: ScheduleSnapshot | null
  readonly paybackMode: PaybackMode
  readonly includeDorm: boolean
  readonly customTuition: string
  readonly skippedKeys: readonly string[]
  readonly loading: boolean
  readonly error: string | null
}

export function resolveEffectiveTuition(state: TuitionPaybackState): number {
  const customNum = Number(state.customTuition.trim())
  if (state.customTuition.trim() !== "" && Number.isFinite(customNum) && customNum > 0) {
    return customNum
  }
  const annualBase =
    (state.tuitionData?.autoAnnualTuition ?? 0) +
    (state.includeDorm ? (state.tuitionData?.autoAnnualDorm ?? 0) : 0)
  if (annualBase <= 0) return 0
  return state.paybackMode === "semester" ? annualBase / 2 : annualBase
}

export const tuitionPaybackStore = defineStore({
  init: (): TuitionPaybackState => ({
    tuitionData: null,
    scheduleData: null,
    paybackMode: "semester",
    includeDorm: false,
    customTuition: "",
    skippedKeys: [],
    loading: false,
    error: null,
  }),
  persist: {
    key: "ysu-tuition-payback-v1",
    mode: "local",
    serialize: (state) => ({
      tuitionData: state.tuitionData,
      scheduleData: state.scheduleData,
      paybackMode: state.paybackMode,
      includeDorm: state.includeDorm,
      customTuition: state.customTuition,
      skippedKeys: state.skippedKeys,
    }),
    deserialize: (raw) => {
      if (typeof raw !== "object" || raw === null) return {}
      const obj = raw as Partial<TuitionPaybackState>
      return {
        tuitionData: obj.tuitionData ?? null,
        scheduleData: obj.scheduleData ?? null,
        paybackMode: obj.paybackMode === "year" ? "year" : "semester",
        includeDorm: Boolean(obj.includeDorm),
        customTuition: typeof obj.customTuition === "string" ? obj.customTuition : "",
        skippedKeys: Array.isArray(obj.skippedKeys)
          ? obj.skippedKeys.filter((k): k is string => typeof k === "string")
          : [],
      }
    },
  },
  actions: {
    setLoading(ctx, loading: boolean) {
      ctx.set((state) => ({ ...state, loading, error: loading ? null : state.error }))
    },
    setSnapshots(
      ctx,
      payload: {
        readonly tuitionData?: TuitionSnapshot | null
        readonly scheduleData?: ScheduleSnapshot | null
      }
    ) {
      ctx.set((state) => ({
        ...state,
        tuitionData:
          payload.tuitionData !== undefined ? payload.tuitionData : state.tuitionData,
        scheduleData:
          payload.scheduleData !== undefined ? payload.scheduleData : state.scheduleData,
        loading: false,
        error: null,
      }))
    },
    setError(ctx, error: string) {
      ctx.set((state) => ({ ...state, loading: false, error }))
    },
    setPaybackMode(ctx, paybackMode: PaybackMode) {
      ctx.set((state) => ({ ...state, paybackMode }))
    },
    setIncludeDorm(ctx, includeDorm: boolean) {
      ctx.set((state) => ({ ...state, includeDorm }))
    },
    setCustomTuition(ctx, customTuition: string) {
      ctx.set((state) => ({ ...state, customTuition }))
    },
    toggleSkipped(ctx, key: string) {
      ctx.set((state) => {
        const exists = state.skippedKeys.includes(key)
        const skippedKeys = exists
          ? state.skippedKeys.filter((k) => k !== key)
          : [...state.skippedKeys, key]
        return { ...state, skippedKeys }
      })
    },
    clearSkipped(ctx) {
      ctx.set((state) => ({ ...state, skippedKeys: [] }))
    },
  },
})

export type TuitionPaybackStoreInstance = ReturnType<typeof tuitionPaybackStore.create>
