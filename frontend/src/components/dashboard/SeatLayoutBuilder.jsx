import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Armchair,
  Ban,
  Bed,
  Bus,
  ChevronDown,
  Layers,
  LayoutGrid,
  RefreshCw,
  Sparkles,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { LayoutPatternForm } from "@/components/dashboard/seat-layout/LayoutPatternForm"
import {
  AISLE_COL,
  applyFlatTypesToDeckLegacy,
  applyFlatTypesToDeckWithPattern,
  countBookableOnBanks,
  createDeckFromPattern,
  inferPatternFromFlat,
  isSeatColumnActive,
  normalizeRowPattern,
  serializeFullLayout,
  shouldUseLegacyFlatMapping,
} from "@/components/dashboard/seat-layout/layoutBlueprintUtils"

function SeatTypeIcon({ variant, className }) {
  if (variant === "aisle") return null
  if (variant === "none") {
    return <Ban className={cn("h-[18px] w-[18px] shrink-0", className)} strokeWidth={2.25} aria-hidden />
  }
  if (variant === "sleeper") {
    return (
      <Bed className={cn("h-[18px] w-[26px] shrink-0", className)} strokeWidth={2} aria-hidden />
    )
  }
  return (
    <Armchair className={cn("h-[20px] w-[20px] shrink-0", className)} strokeWidth={2} aria-hidden />
  )
}

function DeckCanvas({ children }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-slate-50/95 via-background to-slate-100/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.6)] dark:from-slate-950/50 dark:via-background dark:to-slate-900/30">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-primary/0 via-primary/50 to-primary/0"
        aria-hidden
      />
      <div className="border-b border-border/40 bg-muted/30 px-3 py-3 text-center sm:px-4">
        <div className="mx-auto flex max-w-xs flex-col items-center gap-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            <Bus className="h-4 w-4 text-primary" aria-hidden />
            Front
          </div>
          <p className="text-[11px] text-muted-foreground">Towards engine / driver</p>
        </div>
      </div>
      <div className="px-2 py-4 sm:px-6">{children}</div>
      <div className="border-t border-border/40 bg-muted/20 px-3 py-3 text-center sm:px-4">
        <div className="flex flex-col items-center gap-0.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Rear
            <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
          </div>
          <p className="text-[11px] text-muted-foreground">Exit & luggage side</p>
        </div>
      </div>
    </div>
  )
}

function buildDisplayNumberMap(deckRows, pattern) {
  const pat = normalizeRowPattern(pattern, deckRows.length)
  let n = 0
  const map = new Map()
  deckRows.forEach((row, ri) => {
    const cfg = pat[ri] || { left: 2, right: 2 }
    for (let c = 0; c < cfg.left; c++) {
      const seat = row[c]
      if (seat.type === "seater" || seat.type === "sleeper") {
        n += 1
        map.set(seat.id, n)
      }
    }
    for (let c = 0; c < cfg.right; c++) {
      const seat = row[3 + c]
      if (seat.type === "seater" || seat.type === "sleeper") {
        n += 1
        map.set(seat.id, n)
      }
    }
  })
  return map
}

export function SeatLayoutBuilder({
  onLayoutChange,
  initialSeatLayout = [],
  initialCapacity = 40,
  initialLayoutBlueprint = null,
  seatTypePreset = "seater",
  readOnly = false,
  previewTitle,
}) {
  const hydrated = useRef(false)
  const lowerPatternRef = useRef(null)
  const upperPatternRef = useRef(null)
  const [lowerPattern, setLowerPattern] = useState(() => normalizeRowPattern(null, 10))
  const [upperPattern, setUpperPattern] = useState(() => normalizeRowPattern(null, 10))
  const [hasUpperDeck, setHasUpperDeck] = useState(false)
  const [lowerDeck, setLowerDeck] = useState([])
  const [upperDeck, setUpperDeck] = useState([])

  const emitLayout = useCallback(
    (nextLower, nextUpper, upperOn, lp, up) => {
      const { seatLayout, totalCapacity } = serializeFullLayout(nextLower, nextUpper, upperOn, lp, up)
      onLayoutChange?.({
        seatLayout,
        totalCapacity,
        hasUpperDeck: upperOn,
        layoutBlueprint: {
          lower: lp,
          upper: upperOn ? up : [],
        },
      })
    },
    [onLayoutChange],
  )

  const lowerStats = useMemo(
    () => countBookableOnBanks(lowerDeck, lowerPattern),
    [lowerDeck, lowerPattern],
  )
  const upperStats = useMemo(
    () => countBookableOnBanks(upperDeck, upperPattern),
    [upperDeck, upperPattern],
  )

  lowerPatternRef.current = lowerPattern
  upperPatternRef.current = upperPattern

  const normalizedSeatTypePreset = useMemo(() => {
    if (seatTypePreset === "sleeper" || seatTypePreset === "mixed") return seatTypePreset
    return "seater"
  }, [seatTypePreset])

  const createDeckWithPreset = useCallback(
    (deckPrefix, pattern, deckKey, upperOn = hasUpperDeck) => {
      const defaultType =
        normalizedSeatTypePreset === "sleeper" ||
        (normalizedSeatTypePreset === "mixed" && deckKey === "upper")
          ? "sleeper"
          : "seater"
      const deck = createDeckFromPattern(deckPrefix, pattern, defaultType)

      if (normalizedSeatTypePreset !== "mixed" || deckKey === "upper" || upperOn) {
        return deck
      }

      const pat = normalizeRowPattern(pattern, deck.length)
      return deck.map((row, rowIndex) => {
        const cfg = pat[rowIndex] || { left: 2, right: 2 }
        return row.map((seat, colIndex) => {
          if (seat.type === "aisle" || !isSeatColumnActive(colIndex, cfg)) return seat
          return {
            ...seat,
            type: (rowIndex + colIndex) % 2 === 0 ? "seater" : "sleeper",
          }
        })
      })
    },
    [hasUpperDeck, normalizedSeatTypePreset],
  )

  useEffect(() => {
    if (hydrated.current) return

    const hasUpper = Array.isArray(initialSeatLayout)
      ? initialSeatLayout.some((item) => item?.deck === "Upper")
      : false

    let lowPat =
      initialLayoutBlueprint?.lower && initialLayoutBlueprint.lower.length > 0
        ? normalizeRowPattern(initialLayoutBlueprint.lower)
        : inferPatternFromFlat(initialSeatLayout, "Lower")

    if (!lowPat || lowPat.length === 0) {
      lowPat = normalizeRowPattern(null, Math.max(6, Math.ceil(Number(initialCapacity) / 4) || 10))
    }

    setLowerPattern(lowPat)
    let lDeck = createDeckWithPreset("L", lowPat, "lower", hasUpper)
    if (Array.isArray(initialSeatLayout) && initialSeatLayout.length > 0) {
      if (shouldUseLegacyFlatMapping(lDeck, initialSeatLayout, "Lower", lowPat)) {
        lDeck = applyFlatTypesToDeckLegacy(lDeck, initialSeatLayout, "Lower")
      } else {
        lDeck = applyFlatTypesToDeckWithPattern(lDeck, initialSeatLayout, "Lower", lowPat)
      }
    }
    setLowerDeck(lDeck)

    setHasUpperDeck(hasUpper)

    let upPat =
      initialLayoutBlueprint?.upper && initialLayoutBlueprint.upper.length > 0
        ? normalizeRowPattern(initialLayoutBlueprint.upper)
        : inferPatternFromFlat(initialSeatLayout, "Upper")

    if (hasUpper) {
      if (!upPat || upPat.length === 0) {
        upPat = normalizeRowPattern(null, lowPat.length)
      }
      setUpperPattern(upPat)
      let uDeck = createDeckWithPreset("U", upPat, "upper", hasUpper)
      if (Array.isArray(initialSeatLayout) && initialSeatLayout.length > 0) {
        if (shouldUseLegacyFlatMapping(uDeck, initialSeatLayout, "Upper", upPat)) {
          uDeck = applyFlatTypesToDeckLegacy(uDeck, initialSeatLayout, "Upper")
        } else {
          uDeck = applyFlatTypesToDeckWithPattern(uDeck, initialSeatLayout, "Upper", upPat)
        }
      }
      setUpperDeck(uDeck)
    } else {
      setUpperPattern(normalizeRowPattern(null, lowPat.length))
      setUpperDeck([])
    }

    hydrated.current = true
  }, [initialSeatLayout, initialCapacity, initialLayoutBlueprint, createDeckWithPreset])

  useEffect(() => {
    if (readOnly) return
    if (!hydrated.current) return
    if (lowerDeck.length === 0) return
    emitLayout(
      lowerDeck,
      upperDeck,
      hasUpperDeck,
      lowerPatternRef.current,
      upperPatternRef.current,
    )
  }, [readOnly, lowerDeck, upperDeck, hasUpperDeck, emitLayout])

  const rebuildFromPatterns = useCallback(() => {
    const nextLower = createDeckWithPreset("L", lowerPattern, "lower", hasUpperDeck)
    setLowerDeck(nextLower)
    if (hasUpperDeck) {
      const nextUpper = createDeckWithPreset("U", upperPattern, "upper", hasUpperDeck)
      setUpperDeck(nextUpper)
    } else {
      setUpperDeck([])
    }
  }, [lowerPattern, upperPattern, hasUpperDeck, createDeckWithPreset])

  const applyLowerPreset = (kind) => {
    const len = lowerPattern.length > 0 ? lowerPattern.length : 10
    let next = []
    if (kind === "all22") {
      next = Array.from({ length: len }, () => ({ left: 2, right: 2 }))
    } else if (kind === "all11") {
      next = Array.from({ length: len }, () => ({ left: 1, right: 1 }))
    } else if (kind === "left12") {
      next = Array.from({ length: len }, () => ({ left: 1, right: 2 }))
    } else if (kind === "left21") {
      next = Array.from({ length: len }, () => ({ left: 2, right: 1 }))
    } else {
      next = Array.from({ length: len }, (_, i) =>
        i % 2 === 0 ? { left: 1, right: 1 } : { left: 2, right: 2 },
      )
    }
    setLowerPattern(next)
  }

  const applyUpperPreset = (kind) => {
    const len = upperPattern.length > 0 ? upperPattern.length : lowerPattern.length || 10
    let next = []
    if (kind === "all22") {
      next = Array.from({ length: len }, () => ({ left: 2, right: 2 }))
    } else if (kind === "all11") {
      next = Array.from({ length: len }, () => ({ left: 1, right: 1 }))
    } else if (kind === "left12") {
      next = Array.from({ length: len }, () => ({ left: 1, right: 2 }))
    } else if (kind === "left21") {
      next = Array.from({ length: len }, () => ({ left: 2, right: 1 }))
    } else {
      next = Array.from({ length: len }, (_, i) =>
        i % 2 === 0 ? { left: 1, right: 1 } : { left: 2, right: 2 },
      )
    }
    setUpperPattern(next)
  }

  const cycleSeatType = (deckKey, rowIndex, colIndex) => {
    if (readOnly) return
    if (colIndex === AISLE_COL) return

    const setDeck = deckKey === "lower" ? setLowerDeck : setUpperDeck
    const current = deckKey === "lower" ? lowerDeck : upperDeck
    const newDeck = current.map((row, rIdx) => {
      if (rIdx !== rowIndex) return row
      return row.map((seat, cIdx) => {
        if (cIdx === colIndex) {
          const order = ["seater", "sleeper", "none"]
          const ix = order.indexOf(seat.type)
          const nextType = order[ix === -1 ? 0 : (ix + 1) % order.length]
          return { ...seat, type: nextType }
        }
        return seat
      })
    })

    setDeck(newDeck)
  }

  const getSeatStyles = (type, isAisle) => {
    if (isAisle) {
      return "border-2 border-dashed border-muted-foreground/25 bg-gradient-to-b from-muted/15 via-muted/35 to-muted/15"
    }
    switch (type) {
      case "seater":
        return cn(
          "border-seat-seater/30 bg-gradient-to-b from-seat-seater via-emerald-500 to-emerald-700",
          "text-white shadow-md shadow-emerald-900/25 ring-1 ring-inset ring-white/30",
          "hover:brightness-[1.05] active:scale-[0.96]",
        )
      case "sleeper":
        return cn(
          "border-blue-500/25 bg-gradient-to-b from-seat-sleeper via-blue-500 to-blue-800",
          "text-white shadow-md shadow-blue-900/30 ring-1 ring-inset ring-white/25",
          "hover:brightness-[1.05] active:scale-[0.96]",
        )
      case "none":
        return cn(
          "border-border/80 bg-gradient-to-b from-muted to-muted/70 text-muted-foreground shadow-sm",
          "ring-1 ring-inset ring-black/5 dark:ring-white/10",
        )
      default:
        return "bg-muted"
    }
  }

  const renderDeck = (deck, deckKey) => {
    const pattern = deckKey === "lower" ? lowerPattern : upperPattern
    const pat = normalizeRowPattern(pattern, deck.length)
    const numMap = buildDisplayNumberMap(deck, pattern)
    return (
      <div className="space-y-3">
        {deck.map((row, rowIndex) => {
          const cfgRow = pat[rowIndex] || { left: 2, right: 2 }
          return (
          <div key={rowIndex} className="flex justify-center gap-1.5 sm:gap-2.5">
            {row.map((seat, colIndex) => {
              const isAisle = colIndex === AISLE_COL || seat.type === "aisle"
              if (!isAisle && !isSeatColumnActive(colIndex, cfgRow)) {
                return null
              }
              const glyphVariant = isAisle
                ? "aisle"
                : seat.type === "none"
                  ? "none"
                  : seat.type === "sleeper"
                    ? "sleeper"
                    : "seater"
              const displayNum = numMap.get(seat.id) ?? null

              const isSleeper = !isAisle && seat.type === "sleeper"
              const isSeater = !isAisle && seat.type === "seater"

              const cellClassName = cn(
                    "group flex flex-col items-center justify-center gap-0.5 rounded-2xl border-2 transition-all duration-200 ease-out",
                    !readOnly &&
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                    isAisle
                      ? "h-14 w-6 min-w-[1.25rem] cursor-default rounded-xl sm:h-14 sm:w-7"
                      : isSleeper
                        ? "min-h-[7rem] min-w-[3.25rem] gap-1.5 px-2 py-2 sm:min-h-[7.5rem] sm:min-w-[3.5rem]"
                        : isSeater
                          ? "h-14 min-h-[3.5rem] w-[2.75rem] gap-1 px-1.5 py-1.5 sm:h-14 sm:w-[3rem]"
                          : "min-h-[3.5rem] w-[2.75rem] gap-1 px-1.5 py-1.5 sm:w-[3rem]",
                    getSeatStyles(seat.type, isAisle),
                    readOnly && !isAisle && "pointer-events-none select-none",
                  )

              const titleText = isAisle
                ? "Aisle"
                : readOnly
                  ? `${seat.type}`
                  : `Tap to cycle: ${seat.type} → ${
                      seat.type === "seater"
                        ? "sleeper (2× height)"
                        : seat.type === "sleeper"
                          ? "blocked"
                          : "seater"
                    }`

              if (readOnly && !isAisle) {
                return (
                  <div
                    key={seat.id}
                    className={cellClassName}
                    title={titleText}
                    role="img"
                    aria-label={titleText}
                  >
                    <>
                      {displayNum != null ? (
                        <span className="text-[11px] font-extrabold leading-none tabular-nums tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                          {displayNum}
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold uppercase text-muted-foreground">—</span>
                      )}
                      <SeatTypeIcon variant={glyphVariant} />
                    </>
                  </div>
                )
              }

              return (
                <button
                  key={seat.id}
                  type="button"
                  onClick={() => !isAisle && cycleSeatType(deckKey, rowIndex, colIndex)}
                  disabled={isAisle}
                  className={cellClassName}
                  title={titleText}
                >
                  {isAisle ? (
                    <div className="pointer-events-none flex h-full flex-col items-center justify-center gap-1 py-2 opacity-50">
                      <span className="h-full min-h-[24px] w-px bg-gradient-to-b from-transparent via-muted-foreground/35 to-transparent" />
                    </div>
                  ) : (
                    <>
                      {displayNum != null ? (
                        <span className="text-[11px] font-extrabold leading-none tabular-nums tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                          {displayNum}
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold uppercase text-muted-foreground">—</span>
                      )}
                      <SeatTypeIcon variant={glyphVariant} />
                    </>
                  )}
                </button>
              )
            })}
          </div>
          )
        })}
      </div>
    )
  }

  const totalBookable = lowerStats.total + (hasUpperDeck ? upperStats.total : 0)

  return (
    <Card className="overflow-hidden border-border/60 bg-card shadow-lg shadow-black/[0.04] ring-1 ring-black/[0.03] dark:shadow-black/20 dark:ring-white/[0.06]">
      <CardHeader className="space-y-2 border-b border-border/50 bg-gradient-to-r from-background via-muted/20 to-background pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-inner ring-1 ring-primary/15">
              <LayoutGrid className="h-5 w-5" strokeWidth={2} aria-hidden />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                {readOnly ? previewTitle || "Layout preview" : "Seat layout designer"}
              </CardTitle>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {readOnly
                  ? "Lower and upper decks as saved — seats are not editable here."
                  : "Set rows and left/right width, rebuild the grid, then tap seats — seater vs sleeper (sleeper uses 2× vertical space like a berth)."}
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-3 rounded-xl border border-primary/15 bg-primary/[0.06] p-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Total seats</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{totalBookable}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Lower · L / R</p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {lowerStats.total} total · <span className="text-muted-foreground">Left {lowerStats.left}</span> ·{" "}
              <span className="text-muted-foreground">Right {lowerStats.right}</span>
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Upper · L / R</p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {hasUpperDeck ? (
                <>
                  {upperStats.total} total · <span className="text-muted-foreground">L {upperStats.left}</span> ·{" "}
                  <span className="text-muted-foreground">R {upperStats.right}</span>
                </>
              ) : (
                <span className="text-muted-foreground">Upper deck off</span>
              )}
            </p>
          </div>
        </div>
      </CardHeader>

      <CardContent className={cn("space-y-8 pt-6 sm:pt-8", readOnly && "space-y-6 pt-4 sm:pt-6")}>
        {!readOnly ? (
        <div className="rounded-2xl border border-border/60 bg-muted/25 p-4 sm:p-5">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/60 bg-background p-4 shadow-sm sm:items-center">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary sm:mt-0"
              checked={hasUpperDeck}
              onChange={(e) => {
                const on = e.target.checked
                setHasUpperDeck(on)
                if (!on) {
                  setUpperDeck([])
                } else {
                  const up = normalizeRowPattern(null, lowerPattern.length || 10)
                  setUpperPattern(up)
                  const uDeck = createDeckWithPreset("U", up, "upper", true)
                  setUpperDeck(uDeck)
                }
              }}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-foreground">Upper deck</span>
              <span className="text-xs text-muted-foreground">
                Separate row plan for upper (often sleepers). Lower and upper can differ.
              </span>
            </span>
          </label>
        </div>
        ) : null}

        {!readOnly ? (
        <div className="space-y-6">
          <LayoutPatternForm
            title="Lower deck — row plan"
            pattern={lowerPattern}
            onPatternChange={setLowerPattern}
            onAddRow={() =>
              setLowerPattern((p) => [...(p.length ? p : [{ left: 2, right: 2 }]), { left: 2, right: 2 }])
            }
            onRemoveRow={() => setLowerPattern((p) => (p.length > 1 ? p.slice(0, -1) : p))}
            onPreset={applyLowerPreset}
            disabled={false}
            showSyncHint={false}
          />

          {hasUpperDeck ? (
            <LayoutPatternForm
              title="Upper deck — row plan"
              pattern={upperPattern}
              onPatternChange={setUpperPattern}
              onAddRow={() =>
                setUpperPattern((p) => [...(p.length ? p : [{ left: 2, right: 2 }]), { left: 2, right: 2 }])
              }
              onRemoveRow={() => setUpperPattern((p) => (p.length > 1 ? p.slice(0, -1) : p))}
              onPreset={applyUpperPreset}
              disabled={false}
              showSyncHint
              syncUpperLength={
                upperPattern.length !== lowerPattern.length
                  ? `Tip: lower has ${lowerPattern.length} rows · upper has ${upperPattern.length} — counts can differ.`
                  : `Rows match lower (${lowerPattern.length}).`
              }
            />
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              className="h-11 w-full gap-2 bg-primary font-semibold shadow-md shadow-primary/25 hover:bg-primary/90 sm:w-auto"
              onClick={() => rebuildFromPatterns()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              Rebuild grid from row plan
            </Button>
            <p className="text-xs text-muted-foreground sm:max-w-md">
              Resets seat types from the selected bus type. If lower/upper row counts differ, each deck keeps its own plan.
            </p>
          </div>
        </div>
        ) : null}

        {!readOnly ? (
        <div className="rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-3 py-3 text-xs leading-relaxed sm:px-4">
          <p className="font-semibold text-foreground">Independent seat control</p>
          <p className="mt-1 text-muted-foreground">
            Tap any visible seat to set it as seater, sleeper, or blocked. Seats beside a sleeper stay unchanged unless you manually edit them. Single-column sides (1+2 / 2+1) only show that column; extra grid slots are hidden and omitted from saved layout.
          </p>
        </div>
        ) : null}

        {!readOnly ? (
        <div>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Seat types</p>
          <div className="flex flex-wrap gap-3">
            <div className="flex flex-1 min-w-[240px] items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-emerald-500/20 bg-gradient-to-b from-seat-seater via-emerald-500 to-emerald-700 text-white shadow-lg ring-1 ring-inset ring-white/25">
                <span className="text-[10px] font-extrabold">01</span>
                <Armchair className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2} aria-hidden />
              </div>
              <div className="flex min-w-0 flex-col justify-center py-0.5">
                <p className="text-sm font-semibold text-foreground">Seater</p>
                <p className="mt-0.5 text-xs leading-tight text-muted-foreground">Base height · 1× unit</p>
              </div>
            </div>
            <div className="flex flex-1 min-w-[240px] items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-blue-500/20 bg-gradient-to-b from-seat-sleeper via-blue-500 to-blue-800 text-white shadow-lg ring-1 ring-inset ring-white/20">
                <span className="text-[10px] font-extrabold">02</span>
                <Bed className="h-4 w-5 sm:h-5 sm:w-6" strokeWidth={2} aria-hidden />
              </div>
              <div className="flex min-w-0 flex-col justify-center py-0.5">
                <p className="text-sm font-semibold text-foreground">Sleeper</p>
                <p className="mt-0.5 text-xs leading-tight text-muted-foreground">≈ 2× seater height (berth)</p>
              </div>
            </div>
            <div className="flex flex-1 min-w-[240px] items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-gradient-to-b from-muted to-muted/80 text-muted-foreground shadow-inner">
                <span className="text-[10px] font-bold">—</span>
                <Ban className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.25} aria-hidden />
              </div>
              <div className="flex min-w-0 flex-col justify-center py-0.5">
                <p className="text-sm font-semibold text-foreground">Blocked</p>
                <p className="mt-0.5 text-xs leading-tight text-muted-foreground">Galley / wheel arch</p>
              </div>
            </div>
          </div>
        </div>
        ) : null}

        {lowerDeck.length > 0 ? (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Cabin preview</p>
              {!readOnly ? (
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Tap a seat to cycle type
              </div>
              ) : (
              <span className="text-[11px] text-muted-foreground">Preview only</span>
              )}
            </div>
            <Tabs defaultValue="lower" className="w-full">
              <TabsList className="grid h-11 w-full grid-cols-2 gap-1 rounded-full border border-border/60 bg-muted/50 p-1 sm:h-12">
                <TabsTrigger
                  value="lower"
                  className="rounded-full gap-2 text-sm font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm"
                >
                  <Layers className="h-4 w-4 opacity-70" aria-hidden />
                  Lower
                </TabsTrigger>
                <TabsTrigger
                  value="upper"
                  disabled={!hasUpperDeck || upperDeck.length === 0}
                  className="rounded-full gap-2 text-sm font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm disabled:opacity-40"
                >
                  <Layers className="h-4 w-4 opacity-70" aria-hidden />
                  Upper
                </TabsTrigger>
              </TabsList>
              <TabsContent value="lower" className="mt-4 outline-none sm:mt-5">
                <DeckCanvas>{renderDeck(lowerDeck, "lower")}</DeckCanvas>
              </TabsContent>
              <TabsContent value="upper" className="mt-4 outline-none sm:mt-5">
                <DeckCanvas>{renderDeck(upperDeck, "upper")}</DeckCanvas>
              </TabsContent>
            </Tabs>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
            {readOnly
              ? "No layout data."
              : (
                <>
                  Choose row counts and tap <strong className="text-foreground">Rebuild grid from row plan</strong>.
                </>
              )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
