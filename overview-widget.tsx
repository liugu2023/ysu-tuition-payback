import { useEffect, useState } from "react"
import { ChevronRight, Coins, Flame } from "lucide-react"
import type {
  DerivedComponentProps,
  ObservableSource,
  SlotComponent,
} from "@orahako/sdk"
import { Badge, Card, CardContent } from "@orahako/ui-primitives"
import type { TuitionPaybackDictionary } from "./dictionary"
import { computePaybackSummary } from "./payback-engine"
import { resolveEffectiveTuition, type TuitionPaybackState } from "./store"

export interface PaybackOverviewWidgetInject {
  readonly hooks: {
    readonly payback: ObservableSource<TuitionPaybackState>
  }
  readonly openPage: () => void
}

type PaybackOverviewWidgetProps = DerivedComponentProps<
  Record<string, never>,
  TuitionPaybackDictionary,
  undefined,
  undefined,
  PaybackOverviewWidgetInject
>

export const PaybackOverviewWidget: SlotComponent<PaybackOverviewWidgetProps> = (props) => {
  const { t, openPage } = props
  const payback = props.usePayback()
  const [now, setNow] = useState(() => new Date())

  const schedule = payback.scheduleData
  const effectiveTuition = resolveEffectiveTuition(payback)
  const summary = schedule
    ? computePaybackSummary(schedule, effectiveTuition, payback.skippedKeys, now)
    : null
  const inClass = Boolean(summary?.ongoingClass)

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), inClass ? 1000 : 30_000)
    return () => clearInterval(timer)
  }, [inClass])

  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={openPage}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          openPage()
        }
      }}
      className="cursor-pointer transition-colors hover:bg-muted/40"
    >
      <CardContent className="flex items-center justify-between gap-3 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            {inClass ? <Flame className="size-4" /> : <Coins className="size-4" />}
          </div>
          <div className="flex min-w-0 flex-col">
            <span className="text-sm font-medium text-foreground">{t("payback.widgetTitle")}</span>
            <span className="truncate text-xs text-muted-foreground">
              {summary?.ongoingClass
                ? t("payback.widgetInClass", {
                    name: summary.ongoingClass.occurrence.courseName,
                  })
                : summary && schedule
                  ? t("payback.widgetSummary", {
                      week: schedule.currentWeek,
                      perSec: summary.tuitionPerSection.toFixed(1),
                    })
                  : t("payback.widgetEmpty")}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {summary && (
            <Badge
              variant={inClass ? "default" : "secondary"}
              className="font-mono text-xs tabular-nums"
            >
              ¥{summary.earnedTotal.toFixed(2)} · {summary.paybackPercent.toFixed(0)}%
            </Badge>
          )}
          <ChevronRight className="size-4 text-muted-foreground" />
        </div>
      </CardContent>
    </Card>
  )
}
