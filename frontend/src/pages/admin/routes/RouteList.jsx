import { useCallback, useEffect, useMemo, useState } from "react"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { CopyActionButton } from "@/components/dashboard/CopyActionButton"
import { useNavigate } from "react-router-dom"
import { adminApi } from "@/lib/api"
import { Header } from "@/components/dashboard/Header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Plus, Pencil, Trash2, Route, MapPin, Search, IndianRupee, LineChart, ArrowLeftRight } from "lucide-react"
import { toast } from "react-hot-toast"
import { cn } from "@/lib/utils"
import {
  displayStartName,
  displayEndName,
  displayTotalStops,
  getRouteTotalFareCaption,
  getRouteTotalFareInr,
} from "./routeUtils"
import { RouteMapPreviewDialog } from "./RouteMapPreviewDialog"
import { ReverseRouteDialog } from "./ReverseRouteDialog"

import { RideEligibilityToggle } from "../ridePlans/RideEligibilityToggle"
import { useRidePlanAccess } from "../ridePlans/useRidePlanAccess"
import { mergeRouteEligibility } from "../ridePlans/eligibilityState"

const statusStyles = {
  active: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400",
  inactive: "bg-muted text-muted-foreground border-border",
}

export default function RouteList() {
  const navigate = useNavigate()
  const rideAccess = useRidePlanAccess()
  const applyEligibility = useCallback((change) => setRoutes((rows) => mergeRouteEligibility(rows, change)), [])
  const [routes, setRoutes] = useState([])
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [previewRoute, setPreviewRoute] = useState(null)
  const [reverseDialogOpen, setReverseDialogOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const fetchRoutes = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getAllRoutes()
      if (res.success) setRoutes(res.data || [])
      else toast.error(res.message || "Failed to load routes")
    } catch (e) {
      toast.error(e.message || "Failed to load routes")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRoutes()
  }, [])

  const filteredRoutes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return routes.filter((route) => {
      if (statusFilter === "active" && route.isActive === false) return false
      if (statusFilter === "inactive" && route.isActive !== false) return false
      if (!q) return true
      const start = displayStartName(route).toLowerCase()
      const end = displayEndName(route).toLowerCase()
      const name = (route.routeName || "").toLowerCase()
      return name.includes(q) || start.includes(q) || end.includes(q)
    })
  }, [routes, searchTerm, statusFilter])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, statusFilter, pageSize])

  const totalPages = Math.max(1, Math.ceil(filteredRoutes.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, totalPages)
  const paginatedRoutes = useMemo(
    () =>
      filteredRoutes.slice(
        (safeCurrentPage - 1) * pageSize,
        safeCurrentPage * pageSize,
      ),
    [filteredRoutes, safeCurrentPage, pageSize],
  )

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await adminApi.deleteRoute(deleteTarget._id)
      toast.success("Route deleted")
      setDeleteTarget(null)
      fetchRoutes()
    } catch (e) {
      toast.error(e.message || "Delete failed")
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <Header
        title="Route management"
        subtitle="Define stops on the map, set cumulative fares per point, and manage polylines for tracking."
      />

      <div className="flex-1 space-y-6 p-4 sm:p-6">
        <Card className="bg-card">
        <CardHeader className="flex flex-col gap-4 border-b border-border sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Route className="h-5 w-5" />
              </span>
              All routes
            </CardTitle>
            <CardDescription>
              {filteredRoutes.length} of {routes.length} shown · search by name or stop
            </CardDescription>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button
              type="button"
              variant="outline"
              className="w-full shrink-0 sm:w-auto"
              onClick={() => setReverseDialogOpen(true)}
              disabled={loading || routes.length === 0}
            >
              <ArrowLeftRight className="mr-2 h-4 w-4" />
              Reverse route
            </Button>
            <Button
              className="w-full shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto"
              onClick={() => navigate("/dashboard/routes/new")}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add new route
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search by route name, start, or end…"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[180px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active only</SelectItem>
                <SelectItem value="inactive">Inactive only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="min-w-[140px] font-semibold">Route</TableHead>
                    <TableHead className="min-w-[120px] font-semibold">Start</TableHead>
                    <TableHead className="min-w-[120px] font-semibold">End</TableHead>
                    <TableHead className="w-[88px] text-center font-semibold">Stops</TableHead>
                    <TableHead className="min-w-[110px] text-right font-semibold">Total fare</TableHead>
                    <TableHead className="w-[100px] text-center font-semibold">Path</TableHead>
                    <TableHead className="w-[100px] text-center font-semibold">Status</TableHead>
                    <TableHead className="min-w-[130px] text-center font-semibold">Ride Packs</TableHead>
                    <TableHead className="w-[120px] text-right font-semibold">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={9} className="py-16 text-center text-muted-foreground">
                        Loading routes…
                      </TableCell>
                    </TableRow>
                  ) : filteredRoutes.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="py-16 text-center text-muted-foreground">
                        {routes.length === 0
                          ? "No routes yet. Create one to connect schedules and bookings."
                          : "No routes match your filters."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedRoutes.map((route) => {
                      const hasPoly = Boolean(route.polylineData && String(route.polylineData).trim())
                      const active = route.isActive !== false
                      const totalFare = getRouteTotalFareInr(route)
                      const fareLabel =
                        totalFare != null && Number.isFinite(totalFare)
                          ? `₹${Math.round(totalFare).toLocaleString("en-IN")}`
                          : "—"
                      return (
                        <TableRow
                          key={route._id}
                          role="button"
                          tabIndex={0}
                          className="cursor-pointer border-border/60 transition-colors hover:bg-muted/30"
                          onClick={() => setPreviewRoute(route)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault()
                              setPreviewRoute(route)
                            }
                          }}
                        >
                          <TableCell className="align-middle font-medium">{route.routeName}</TableCell>
                          <TableCell className="align-middle text-muted-foreground">
                            <span className="inline-flex max-w-[200px] items-start gap-1.5">
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                              <span className="line-clamp-2 text-sm">{displayStartName(route)}</span>
                            </span>
                          </TableCell>
                          <TableCell className="align-middle text-muted-foreground">
                            <span className="inline-flex max-w-[200px] items-start gap-1.5">
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              <span className="line-clamp-2 text-sm">{displayEndName(route)}</span>
                            </span>
                          </TableCell>
                          <TableCell className="text-center align-middle">
                            <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-md bg-muted px-2 text-sm font-semibold tabular-nums">
                              {displayTotalStops(route)}
                            </span>
                          </TableCell>
                          <TableCell className="text-right align-middle">
                            <span className="inline-flex flex-col items-end gap-0.5">
                              <span className="inline-flex items-center justify-end gap-0.5 text-sm font-semibold tabular-nums text-foreground">
                                {totalFare != null && Number.isFinite(totalFare) ? (
                                  <>
                                    <IndianRupee className="h-3.5 w-3.5 text-muted-foreground" />
                                    {fareLabel}
                                  </>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </span>
                              <span className="max-w-[140px] text-right text-[10px] font-normal leading-tight text-muted-foreground">
                                {getRouteTotalFareCaption(route)}
                              </span>
                            </span>
                          </TableCell>
                          <TableCell className="text-center align-middle">
                            {hasPoly ? (
                              <Badge variant="outline" className="gap-1 border-primary/30 bg-primary/5 text-xs font-normal">
                                <LineChart className="h-3 w-3" />
                                Map path
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-center align-middle">
                            <Badge
                              variant="outline"
                              className={cn("text-xs font-medium", active ? statusStyles.active : statusStyles.inactive)}
                            >
                              {active ? "Active" : "Inactive"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-center align-middle">
                            <RideEligibilityToggle record={route} kind="route" canEdit={rideAccess.can("ride_catalogue_edit")} onSaved={applyEligibility} />
                          </TableCell>
                          <TableCell
                            className="text-right align-middle"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <div className="flex justify-end gap-1.5">
                              <CopyActionButton
                                variant="outline"
                                className="h-8 w-8 shrink-0"
                                label={`Copy route ${route.routeName}`}
                                onCopy={() => adminApi.copyRoute(route._id)}
                                onCopied={() => fetchRoutes()}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => navigate(`/dashboard/routes/${route._id}/edit`)}
                                aria-label="Edit route"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:bg-destructive/10"
                                onClick={() => setDeleteTarget(route)}
                                aria-label="Delete route"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          <DataTablePagination
            totalItems={filteredRoutes.length}
            currentPage={safeCurrentPage}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemLabel="routes"
            loading={loading}
            hidden={loading || filteredRoutes.length === 0}
          />
        </CardContent>
      </Card>

      <RouteMapPreviewDialog
        route={previewRoute}
        open={!!previewRoute}
        onOpenChange={(open) => !open && setPreviewRoute(null)}
      />

      <ReverseRouteDialog
        open={reverseDialogOpen}
        onOpenChange={setReverseDialogOpen}
        routes={routes}
        onCreated={() => fetchRoutes()}
      />

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete route</DialogTitle>
            <DialogDescription>
              This will remove{" "}
              <span className="font-medium text-foreground">{deleteTarget?.routeName}</span> and cannot be undone.
              Schedules referencing it may need to be updated separately.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
