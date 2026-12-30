import { useCallback, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { ArrowLeft, ArrowRight, ChevronDown, Loader2, Save } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { RouteEditorHeader } from "./RouteEditorHeader"
import { RouteMapPanel } from "./RouteMapPanel"
import { RouteStopsSection } from "./RouteStopsSection"
import { RouteFaresSection } from "./RouteFaresSection"
import { RouteRidePlanFields } from "../RouteRidePlanFields"
import { CommuteFareMatrix } from "../CommuteFareMatrix"
import { RouteTotalTimeBadge } from "../RouteTotalTimeBadge"
import { routeActionClass, routeInputClass, routePanelClass } from "./routeFormStyles"

export function RouteFormView({ loading, isEdit, onBack, onSubmit, routeName, setRouteName, stops, saving,
  fareFromStart, commutePlansEnabled, ridePlanEligible, setRidePlanEligible, ridePlanDetails, setRidePlanDetails,
  commuteFaresByPair, setCommutePlansEnabled, updateCommuteFare, copyFirstCommuteFaresToAll, setCommuteFaresByPair,
  polylineData, setPolylineData, stopProps, mapProps }) {
  const [step, setStep] = useState(1)
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("all")
  const topRef = useRef(null)
  const routeStepRef = useRef(null)
  const clearFilters = useCallback(() => {
    if (!query && scope === "all") return
    flushSync(() => { setQuery(""); setScope("all") })
  }, [query, scope])
  const changeStep = (next) => {
    if (next === 2) {
      clearFilters()
      const fields = routeStepRef.current?.querySelectorAll("input, select, textarea") || []
      for (const field of fields) {
        if (!field.reportValidity()) return
      }
    }
    setStep(next)
    topRef.current?.scrollIntoView({ block: "start" })
  }
  const showInvalidField = (event) => {
    clearFilters()
    const next = routeStepRef.current?.contains(event.target) ? 1 : 2
    flushSync(() => setStep(next))
  }
  const submit = (event) => {
    if (step === 1) {
      event.preventDefault()
      changeStep(2)
      return
    }
    onSubmit(event)
  }

  return <div ref={topRef} className="min-h-full min-w-0 scroll-mt-4 bg-background p-4 sm:p-5 lg:p-6">
    <div className="mx-auto max-w-[1520px] space-y-4">
      <RouteEditorHeader isEdit={isEdit} onBack={onBack} />
      {loading ? <div role="status" className={`${routePanelClass} flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground`}><Loader2 className="h-5 w-5 animate-spin" />Loading route…</div> :
      <form onSubmit={submit} onInvalidCapture={showInvalidField} className="min-w-0 space-y-4">
        <nav aria-label="Route setup steps" className="grid grid-cols-2 gap-2 rounded-xl border border-border/80 bg-card p-1.5">
          {[[1, "Route & stops"], [2, "Fare & ride plans"]].map(([number, label]) =>
            <Button key={number} type="button" variant="ghost" aria-current={step === number ? "step" : undefined}
              aria-controls={`route-step-${number}`} disabled={saving} onClick={() => changeStep(number)}
              className={cn("h-11 min-w-0 justify-start gap-2 rounded-lg px-2 text-xs sm:px-3 sm:text-sm", step === number ? "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : "text-muted-foreground")}>
              <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold", step === number ? "bg-primary-foreground/15" : "bg-muted")}>{number}</span>
              <span className="min-w-0 whitespace-normal text-left">{label}</span>
            </Button>)}
        </nav>

        <div ref={routeStepRef} id="route-step-1" hidden={step !== 1}>
          <div className="min-w-0 space-y-4">
            <section id="route-details" className={`${routePanelClass} p-4`}>
              <h2 className="mb-3 text-sm font-semibold">Route details</h2>
              <div className="grid items-center gap-2 sm:grid-cols-[100px_minmax(0,1fr)]">
                <Label htmlFor="routeName" className="text-xs font-medium">Route name<span className="ml-1 text-destructive" aria-hidden="true">*</span></Label>
                <Input id="routeName" value={routeName} onChange={(event) => setRouteName(event.target.value)} placeholder="e.g. Airport ↔ City shuttle" required className={routeInputClass} />
              </div>
            </section>
            <RouteMapPanel {...mapProps} stops={stops} />
            <RouteStopsSection {...stopProps} stops={stops} saving={saving} query={query} setQuery={setQuery} scope={scope} setScope={setScope} clearFilters={clearFilters} />
            <details className={`${routePanelClass} group p-3 text-xs`}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">Encoded polyline (optional)<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></summary>
              <Label htmlFor="route-polyline" className="sr-only">Encoded polyline</Label>
              <textarea id="route-polyline" className={`${routeInputClass} mt-2 min-h-20 resize-y py-3 font-mono text-xs`} value={polylineData} onChange={(event) => setPolylineData(event.target.value)} placeholder="Google encoded polyline…" />
            </details>
          </div>
        </div>

        <div id="route-step-2" hidden={step !== 2}>
          <div id="route-pricing" className="min-w-0 space-y-4">
            <CommuteFareMatrix enabled={commutePlansEnabled} stops={stops} rows={commuteFaresByPair} disabled={saving} onEnabledChange={setCommutePlansEnabled} onFareChange={updateCommuteFare} onCopyFirstToAll={copyFirstCommuteFaresToAll} onZoneFaresApply={setCommuteFaresByPair} />
            <RouteFaresSection stops={stops} saving={saving} fareFromStart={fareFromStart} setFareFromStart={stopProps.setFareFromStart}
              commutePlansEnabled={commutePlansEnabled} updateStop={stopProps.updateStop} copyFirstStopFareToAll={stopProps.copyFirstStopFareToAll} />
            <RouteRidePlanFields enabled={ridePlanEligible} onEnabledChange={setRidePlanEligible} value={ridePlanDetails} onChange={setRidePlanDetails} disabled={saving} />
          </div>
        </div>

        <div className="sticky bottom-0 z-30 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-sm backdrop-blur-md sm:mx-0 sm:rounded-xl sm:border">
          <RouteTotalTimeBadge stops={stops} />
          <div className="flex w-full gap-2 sm:w-auto">
            <Button type="button" variant="outline" disabled={saving} className={`${routeActionClass} flex-1 sm:flex-none`} onClick={step === 1 ? onBack : () => changeStep(1)}>
              {step === 2 ? <ArrowLeft className="h-4 w-4" /> : null}{step === 1 ? "Cancel" : "Previous"}
            </Button>
            {step === 1 ? <Button key="next" type="button" onClick={() => changeStep(2)} className={`${routeActionClass} flex-1 sm:min-w-40 sm:flex-none`}>Next<ArrowRight className="h-4 w-4" /></Button> :
              <Button key="save" type="submit" disabled={saving} onClick={clearFilters} className={`${routeActionClass} flex-1 sm:min-w-40 sm:flex-none`}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? "Saving…" : isEdit ? "Update route" : "Create route"}
              </Button>}
          </div>
        </div>
      </form>}
    </div>
  </div>
}
