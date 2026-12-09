import { useEffect, useState } from "react"
import {
  BookOpen,
  Clock,
  Coins,
  Flame,
  Receipt,
  RefreshCw,
  RotateCcw,
  TrendingUp,
} from "lucide-react"
import type { SessionSnapshot } from "@orahako/academic-sdk"
import {
  isRouteActive,
  type DerivedComponentProps,
  type ObservableSource,
  type RouteLocation,
  type SlotComponent,
} from "@orahako/sdk"
import {
  Badge,
  Button,
  Card,
  CardContent,
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FilterChips,
  GroupedList,
  Input,
  Label,
  LoadingCards,
  Progress,
  SettingsSection,
  Switch,
  useErrorToast,
  useHaptics,
} from "@orahako/ui-primitives"
import type { TuitionPaybackDictionary } from "./dictionary"
import { computePaybackSummary, formatDurationMMSS } from "./payback-engine"
import {
  resolveEffectiveTuition,
  type TuitionPaybackState,
  type TuitionPaybackStoreInstance,
} from "./store"
import type { PaybackMode } from "./types"

export interface PaybackPageInject {
  readonly hooks: {
    readonly session: ObservableSource<SessionSnapshot>
    readonly payback: ObservableSource<TuitionPaybackState>
  }
  readonly paybackActions: TuitionPaybackStoreInstance["actions"]
  readonly refresh: () => Promise<void>
  readonly openLogin: () => void
}

export type PaybackPageProps = DerivedComponentProps<
  Record<string, never>,
  TuitionPaybackDictionary,
  undefined,
  undefined,
  PaybackPageInject
>

export interface PaybackHeaderActionsInject {
  readonly hooks: {
    readonly location: ObservableSource<RouteLocation>
    readonly payback: ObservableSource<TuitionPaybackState>
  }
  readonly refresh: () => Promise<void>
  readonly pluginId: string
}

type PaybackHeaderActionsProps = DerivedComponentProps<
  Record<string, never>,
  TuitionPaybackDictionary,
  undefined,
  undefined,
  PaybackHeaderActionsInject
>

export const PaybackHeaderActions: SlotComponent<PaybackHeaderActionsProps> = (props) => {
  const location = props.useLocation()
  const onPage = isRouteActive(location, "tuition-payback", props.pluginId)
  return onPage ? <PaybackHeaderRefresh {...props} /> : null
}

function PaybackHeaderRefresh({ t, usePayback, refresh }: PaybackHeaderActionsProps) {
  const payback = usePayback()
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="md:hidden"
      onClick={() => void refresh()}
      disabled={payback.loading}
      aria-label={t("payback.refresh")}
    >
      <RefreshCw className={cn(payback.loading && "animate-spin")} />
    </Button>
  )
}

function money(val: number, digits = 2): string {
  return val.toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export const PaybackPage: SlotComponent<PaybackPageProps> = (props) => {
  const { t, paybackActions, refresh, openLogin } = props
  const session = props.useSession()
  const payback = props.usePayback()
  const performHaptic = useHaptics()

  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  useErrorToast(
    payback.error ? new Error(payback.error) : undefined,
    t("payback.loadFailed", { message: payback.error ?? "" })
  )

  const schedule = payback.scheduleData
  const tuition = payback.tuitionData

  if (!session.isAuthenticated && !schedule && !tuition) {
    return (
      <div data-tuition-payback-unauth="">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Coins />
            </EmptyMedia>
            <EmptyTitle>{t("payback.loginRequiredTitle")}</EmptyTitle>
            <EmptyDescription>{t("payback.loginRequiredDesc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" onClick={openLogin}>
              {t("payback.goToLogin")}
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }

  if (payback.loading && !schedule) {
    return (
      <div className="flex flex-col gap-4" data-tuition-payback-loading="">
        <LoadingCards count={1} className="h-44" />
        <LoadingCards count={3} className="h-16" />
      </div>
    )
  }

  if (!schedule) {
    return (
      <div data-tuition-payback-empty="">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Coins />
            </EmptyMedia>
            <EmptyTitle>{t("payback.title")}</EmptyTitle>
            <EmptyDescription>{payback.error || t("payback.emptyDesc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" variant="outline" onClick={() => void refresh()}>
              <RefreshCw data-icon="inline-start" />
              {t("payback.refresh")}
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }

  const effectiveTuition = resolveEffectiveTuition(payback)
  const summary = computePaybackSummary(schedule, effectiveTuition, payback.skippedKeys, now)

  const rankLabel =
    summary.skippedSections === 0
      ? t("payback.rankPerfect")
      : summary.wastedTotal < 60
        ? t("payback.rankGood")
        : summary.wastedTotal < 200
          ? t("payback.rankWarn")
          : t("payback.rankCharity")

  return (
    <div className="flex flex-col gap-5" data-tuition-payback-page="">
      <div className="hidden items-center justify-end gap-2 md:flex">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={payback.loading}
          onClick={() => void refresh()}
        >
          <RefreshCw
            className={cn("size-4", payback.loading && "animate-spin")}
            data-icon="inline-start"
          />
          {t("payback.refresh")}
        </Button>
      </div>

      {/* Hero Live Counter Card */}
      <Card>
        <CardContent className="flex flex-col gap-4 py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("payback.earnedLabel")}</span>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-3xl font-bold tracking-tight tabular-nums text-foreground">
                  ¥{money(summary.earnedTotal)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t("payback.ofTotal", { total: money(summary.effectiveTuition, 0) })}
                </span>
              </div>
            </div>
            <Badge
              variant={summary.skippedSections === 0 ? "default" : "secondary"}
              className="shrink-0 rounded-full px-2.5 text-xs"
            >
              {rankLabel}
            </Badge>
          </div>

          <div className="flex flex-col gap-1.5">
            <Progress value={summary.paybackPercent} className="h-2" />
            <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
              <span>{t("payback.progressLabel", { pct: summary.paybackPercent.toFixed(1) })}</span>
              <span>
                {t("payback.perSection", { val: money(summary.tuitionPerSection) })} ·{" "}
                {t("payback.perDoubleSection", { val: money(summary.tuitionPerSection * 2) })}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-muted/60 px-3.5 py-2.5">
              <div className="text-[11px] text-muted-foreground">{t("payback.completedLabel")}</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-foreground">
                {t("payback.sectionsUnit", { count: summary.completedSections })}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  / {summary.totalSections}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-muted/60 px-3.5 py-2.5">
              <div className="text-[11px] text-muted-foreground">{t("payback.wastedLabel")}</div>
              <div
                className={cn(
                  "mt-0.5 font-mono text-base font-semibold tabular-nums",
                  summary.wastedTotal > 0 ? "text-destructive" : "text-muted-foreground"
                )}
              >
                ¥{money(summary.wastedTotal)}
              </div>
            </div>
          </div>

          {/* Live Ongoing Class Strip */}
          {summary.ongoingClass ? (
            <div className="flex flex-col gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Flame className="size-4 shrink-0 text-primary" />
                  <span className="truncate text-sm font-semibold text-foreground">
                    {summary.ongoingClass.occurrence.courseName}
                  </span>
                </div>
                <Badge variant="default" className="shrink-0 rounded-full text-[11px] tabular-nums">
                  {t("payback.liveRate", {
                    rate: (summary.ongoingClass.perSecondRate * 60).toFixed(2),
                  })}
                </Badge>
              </div>
              <Progress value={summary.ongoingClass.progress * 100} className="h-1.5" />
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="font-mono font-medium text-primary">
                  +¥{money(summary.ongoingClass.earnedSoFar)} / ¥
                  {money(summary.ongoingClass.occurrence.tuitionValue)}
                </span>
                <span className="text-muted-foreground">
                  {t("payback.liveElapsed", {
                    elapsed: formatDurationMMSS(summary.ongoingClass.elapsedSeconds),
                    remaining: formatDurationMMSS(summary.ongoingClass.remainingSeconds),
                  })}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
              <Clock className="size-3.5 shrink-0" />
              <span className="truncate">
                {summary.nextClassToday
                  ? t("payback.nextClassToday", {
                      name: summary.nextClassToday.courseName,
                      time: summary.nextClassToday.startTimeText,
                      val: money(summary.nextClassToday.tuitionValue),
                    })
                  : t("payback.noMoreToday")}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Today's Classes + Skip Tracker */}
      <SettingsSection title={t("payback.todaySection")}>
        {summary.todayOccurrences.length === 0 ? (
          <Card>
            <CardContent className="py-4 text-center text-xs text-muted-foreground">
              {t("payback.todayEmpty")}
            </CardContent>
          </Card>
        ) : (
          <GroupedList inset="edge">
            {summary.todayOccurrences.map((occ) => {
              const statusText = occ.skipped
                ? t("payback.statusSkipped")
                : occ.status === "ongoing"
                  ? t("payback.statusOngoing")
                  : occ.status === "past"
                    ? t("payback.statusPast")
                    : t("payback.statusUpcoming")
              return (
                <div
                  key={occ.key}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "truncate text-sm font-medium",
                          occ.skipped && "line-through text-muted-foreground"
                        )}
                      >
                        {occ.courseName}
                      </span>
                      <Badge
                        variant={
                          occ.skipped
                            ? "destructive"
                            : occ.status === "ongoing"
                              ? "default"
                              : "secondary"
                        }
                        className="shrink-0 text-[10px]"
                      >
                        {statusText}
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {occ.startTimeText}–{occ.endTimeText}
                      {occ.classroom ? ` · ${occ.classroom}` : ""}
                      {" · "}¥{money(occ.tuitionValue)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant={occ.skipped ? "outline" : "ghost"}
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      performHaptic("tap")
                      paybackActions.toggleSkipped(occ.key)
                    }}
                  >
                    {occ.skipped ? t("payback.undoSkip") : t("payback.markSkip")}
                  </Button>
                </div>
              )
            })}
          </GroupedList>
        )}
      </SettingsSection>

      {/* Course Value Ranking */}
      {summary.courseBreakdown.length > 0 && (
        <SettingsSection title={t("payback.rankingSection")}>
          <GroupedList inset="edge">
            {summary.courseBreakdown.map((course, idx) => {
              const pct = course.totalValue > 0 ? (course.earnedValue / course.totalValue) * 100 : 0
              return (
                <div key={course.name} className="flex flex-col gap-1.5 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="truncate text-sm font-medium">{course.name}</span>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                      ¥{money(course.totalValue)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                    <span>
                      {t("payback.courseSections", {
                        total: course.totalSections,
                        done: course.completedSections,
                      })}
                    </span>
                    <span className="font-mono">¥{money(course.earnedValue)}</span>
                  </div>
                  <Progress value={Math.min(100, pct)} className="h-1" />
                </div>
              )
            })}
          </GroupedList>
        </SettingsSection>
      )}

      {/* Tuition Source & Settings */}
      <SettingsSection title={t("payback.sourceSection")}>
        <GroupedList inset="edge">
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Receipt className="size-4 shrink-0" />
              <span>{t("payback.sourceBill")}</span>
            </div>
            <span className="truncate text-right text-xs font-medium tabular-nums">
              {tuition && tuition.autoAnnualTuition > 0
                ? `${tuition.sourcePayName} · ¥${money(tuition.autoAnnualTuition)}`
                : t("payback.sourceNone")}
            </span>
          </div>

          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="text-xs text-muted-foreground">{t("payback.modeLabel")}</span>
            <FilterChips
              value={payback.paybackMode}
              onChange={(val) => {
                performHaptic("segmentTick")
                paybackActions.setPaybackMode(val as PaybackMode)
              }}
              items={[
                { value: "semester", label: t("payback.modeSemester") },
                { value: "year", label: t("payback.modeYear") },
              ]}
            />
          </div>

          {tuition && tuition.autoAnnualDorm > 0 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex flex-col">
                <span className="text-sm">{t("payback.includeDorm")}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t("payback.includeDormDesc", { amount: money(tuition.autoAnnualDorm, 0) })}
                </span>
              </div>
              <Switch
                checked={payback.includeDorm}
                onCheckedChange={(v) => {
                  performHaptic("tap")
                  paybackActions.setIncludeDorm(v)
                }}
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5 px-4 py-3">
            <Label htmlFor="custom-tuition" className="text-xs text-muted-foreground">
              {t("payback.customTuitionLabel")}
            </Label>
            <Input
              id="custom-tuition"
              inputMode="decimal"
              placeholder={t("payback.customTuitionPlaceholder")}
              value={payback.customTuition}
              onChange={(e) => paybackActions.setCustomTuition(e.target.value)}
            />
          </div>

          {payback.skippedKeys.length > 0 && (
            <div className="px-4 py-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  performHaptic("tap")
                  paybackActions.clearSkipped()
                }}
              >
                <RotateCcw className="size-3.5" data-icon="inline-start" />
                {t("payback.clearSkipped")}
              </Button>
            </div>
          )}
        </GroupedList>
      </SettingsSection>
    </div>
  )
}
