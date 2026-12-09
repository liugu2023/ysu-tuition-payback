import { Coins } from "lucide-react"
import { definePlugin, validatePluginManifest } from "@orahako/sdk"
import type { ProviderRuntimeService, SessionService } from "@orahako/academic-sdk"
import manifestJson from "./manifest.json"
import { tuitionPaybackDictionary } from "./dictionary"
import { fetchEpayTuitionSnapshot } from "./epay-protocol"
import { PaybackOverviewWidget, type PaybackOverviewWidgetInject } from "./overview-widget"
import {
  PaybackHeaderActions,
  PaybackPage,
  type PaybackHeaderActionsInject,
  type PaybackPageInject,
} from "./page"
import { tuitionPaybackStore } from "./store"
import type { ScheduleSnapshot, TuitionSnapshot } from "./types"

export const PLUGIN_ID = "ysu.tuition-payback"
const YSU_SCHOOL_ID = "ysu"
const CACHE_TTL_MS = 6 * 60 * 60 * 1000

const manifest = validatePluginManifest(manifestJson)

const plugin = definePlugin({
  manifest,
  inject: ["storage", "i18n", "ui", "slots", "router", "session", "provider"] as const,
  apply(ctx) {
    const { storage, i18n, ui, slots, router } = ctx
    const session = ctx.session as unknown as SessionService
    const provider = ctx.provider as unknown as ProviderRuntimeService

    i18n.register(tuitionPaybackDictionary)

    let disposed = false
    const store = tuitionPaybackStore.create(storage)

    const loadScheduleSnapshot = async (): Promise<ScheduleSnapshot> => {
      const active = provider.getSnapshot().provider ?? (await provider.initialize())
      const timetable = active?.slices?.timetable
      if (!timetable) {
        throw new Error("当前学校教务未提供课表服务")
      }
      const [courses, periods, weekInfo] = await Promise.all([
        timetable.getSchedule({ includeLabSchedule: true }),
        timetable.getClassPeriods ? timetable.getClassPeriods().catch(() => []) : Promise.resolve([]),
        timetable.getCurrentWeek
          ? timetable.getCurrentWeek().catch(() => null)
          : Promise.resolve(null),
      ])
      const jsDay = new Date().getDay()
      return {
        semester: weekInfo?.semester ?? "",
        currentWeek: weekInfo?.week ?? 1,
        weekDay: weekInfo?.weekday ?? (jsDay === 0 ? 7 : jsDay),
        courses,
        periods,
        fetchedAt: Date.now(),
      }
    }

    const loadTuitionSnapshot = async (): Promise<TuitionSnapshot> => {
      const active = provider.getSnapshot().provider ?? (await provider.initialize())
      const cas = active?.slices?.cas
      if (!cas) {
        throw new Error("当前学校提供程序不支持 CAS 单点票据换取")
      }
      return fetchEpayTuitionSnapshot(cas, session)
    }

    const refresh = async (): Promise<void> => {
      if (disposed) return
      const snap = session.getSnapshot()
      if (!snap.isAuthenticated || snap.activeSchoolId !== YSU_SCHOOL_ID) return
      if (store.source.getSnapshot().loading) return
      store.actions.setLoading(true)

      const [tuitionRes, scheduleRes] = await Promise.allSettled([
        loadTuitionSnapshot(),
        loadScheduleSnapshot(),
      ])

      if (disposed) return

      const nextTuition: TuitionSnapshot | undefined =
        tuitionRes.status === "fulfilled" ? tuitionRes.value : undefined
      const nextSchedule: ScheduleSnapshot | undefined =
        scheduleRes.status === "fulfilled" ? scheduleRes.value : undefined

      if (nextTuition || nextSchedule) {
        store.actions.setSnapshots({
          ...(nextTuition ? { tuitionData: nextTuition } : {}),
          ...(nextSchedule ? { scheduleData: nextSchedule } : {}),
        })
      }

      if (tuitionRes.status === "rejected" && scheduleRes.status === "rejected") {
        const msg =
          scheduleRes.reason instanceof Error
            ? scheduleRes.reason.message
            : String(scheduleRes.reason)
        store.actions.setError(msg)
      } else if (tuitionRes.status === "rejected" && !store.source.getSnapshot().tuitionData) {
        const msg =
          tuitionRes.reason instanceof Error
            ? tuitionRes.reason.message
            : String(tuitionRes.reason)
        store.actions.setError(msg)
      }
    }

    const maybeAutoRefresh = (): void => {
      if (disposed) return
      const snap = session.getSnapshot()
      if (!snap.isAuthenticated || snap.activeSchoolId !== YSU_SCHOOL_ID) return
      const state = store.source.getSnapshot()
      const now = Date.now()
      const tuitionStale = !state.tuitionData || now - state.tuitionData.fetchedAt > CACHE_TTL_MS
      const scheduleStale = !state.scheduleData || now - state.scheduleData.fetchedAt > CACHE_TTL_MS
      if ((tuitionStale || scheduleStale) && !state.loading) {
        void refresh()
      }
    }

    const unsubscribeSession = session.subscribe(() => {
      maybeAutoRefresh()
    })

    const unsubscribeProvider = provider.state.subscribe(() => {
      if (provider.getSnapshot().status === "ready") {
        maybeAutoRefresh()
      }
    })

    maybeAutoRefresh()

    ui.registerPage(
      {
        id: "index",
        route: "tuition-payback",
        title: "学费回本",
        titleKey: "payback.title",
        dictionary: tuitionPaybackDictionary,
        pullRefresh: { onRefresh: refresh },
        inject: (): PaybackPageInject => ({
          hooks: {
            session: session.state,
            payback: store.source,
          },
          paybackActions: store.actions,
          refresh,
          openLogin: () => {
            router.push({ route: "login" })
          },
        }),
      },
      PaybackPage
    )

    ui.registerNavigation({
      id: "tuition-payback",
      title: "学费回本",
      titleKey: "payback.nav",
      page: "index",
      icon: Coins,
      group: "campus",
      order: 39,
    })

    slots.inject("shell.header.actions", () =>
      slots.register(
        {
          id: "ysu-tuition-payback-header-actions",
          slot: "shell.header.actions",
          dictionary: tuitionPaybackDictionary,
          inject: (): PaybackHeaderActionsInject => ({
            hooks: {
              location: router.current,
              payback: store.source,
            },
            refresh,
            pluginId: PLUGIN_ID,
          }),
        },
        PaybackHeaderActions
      )
    )

    slots.inject("overview.widgets", () =>
      slots.register(
        {
          id: "ysu-tuition-payback-overview-widget",
          slot: "overview.widgets",
          dictionary: tuitionPaybackDictionary,
          order: 39,
          inject: (): PaybackOverviewWidgetInject => ({
            hooks: {
              payback: store.source,
            },
            openPage: () => {
              router.push({ route: "tuition-payback" })
            },
          }),
        },
        PaybackOverviewWidget
      )
    )

    ctx.effect(() => () => {
      disposed = true
      unsubscribeSession()
      unsubscribeProvider()
      store.dispose()
    })
  },
})

export const definition = plugin
export default plugin
