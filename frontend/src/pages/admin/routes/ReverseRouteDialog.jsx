import { useEffect, useMemo, useState } from "react"
import { ArrowLeftRight, Loader2, MapPin } from "lucide-react"
import { adminApi } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "react-hot-toast"
import { displayEndName, displayStartName, displayTotalStops } from "./routeUtils"

function defaultReverseName(route) {
  const base = String(route?.routeName || "Route").trim()
  return base ? `${base} · Return` : "Return route"
}

export function ReverseRouteDialog({ open, onOpenChange, routes = [], onCreated }) {
  const [selectedId, setSelectedId] = useState("")
  const [routeName, setRouteName] = useState("")
  const [creating, setCreating] = useState(false)

  const selectedRoute = useMemo(
    () => routes.find((route) => String(route._id) === String(selectedId)) || null,
    [routes, selectedId],
  )

  useEffect(() => {
    if (!open) {
      setSelectedId("")
      setRouteName("")
      setCreating(false)
      return
    }
  }, [open])

  useEffect(() => {
    if (selectedRoute) setRouteName(defaultReverseName(selectedRoute))
    else setRouteName("")
  }, [selectedRoute])

  const reverseStart = selectedRoute ? displayEndName(selectedRoute) : "—"
  const reverseEnd = selectedRoute ? displayStartName(selectedRoute) : "—"
  const stopCount = selectedRoute ? displayTotalStops(selectedRoute) : 0

  const handleCreate = async () => {
    if (!selectedId) {
      toast.error("Select a route to reverse.")
      return
    }
    const name = String(routeName || "").trim()
    if (!name) {
      toast.error("Enter a name for the reverse route.")
      return
    }
    if (stopCount < 2) {
      toast.error("Selected route must have at least two stops.")
      return
    }

    setCreating(true)
    try {
      const res = await adminApi.createReverseRoute(selectedId, { routeName: name })
      if (!res.success) {
        toast.error(res.message || "Failed to create reverse route")
        return
      }
      toast.success("Reverse route created")
      onOpenChange(false)
      onCreated?.(res.data)
    } catch (e) {
      toast.error(e.message || "Failed to create reverse route")
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-primary" />
            Create reverse route
          </DialogTitle>
          <DialogDescription>
            Stops reverse last→first. Google Maps location and display name stay the same;
            time and distance between stops flip with the order.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="reverse-source-route">Select route</Label>
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger id="reverse-source-route" className="w-full">
                <SelectValue placeholder="Choose a route…" />
              </SelectTrigger>
              <SelectContent>
                {routes.map((route) => (
                  <SelectItem key={route._id} value={String(route._id)}>
                    {route.routeName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reverse-route-name">New route name</Label>
            <Input
              id="reverse-route-name"
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              placeholder="Enter reverse route name"
              disabled={!selectedRoute}
            />
          </div>

          {selectedRoute && (
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Preview · {stopCount} stops
              </p>
              <div className="flex flex-col gap-2">
                <span className="inline-flex items-start gap-1.5 text-foreground">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    <span className="text-muted-foreground">Start: </span>
                    {reverseStart}
                  </span>
                </span>
                <span className="inline-flex items-start gap-1.5 text-foreground">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <span className="text-muted-foreground">End: </span>
                    {reverseEnd}
                  </span>
                </span>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={creating}
          >
            Cancel
          </Button>
          <Button type="button" onClick={handleCreate} disabled={creating || !selectedId}>
            {creating ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating…
              </>
            ) : (
              "Create"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
