import { useState, useEffect, useCallback, useMemo } from "react"
import { Link } from "react-router-dom"
import { adminApi } from "@/lib/api"
import { toast } from "react-hot-toast"
import { Header } from "@/components/dashboard/Header"
import { SeatLayoutBuilder } from "@/components/dashboard/SeatLayoutBuilder"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Plus, Pencil, Trash2, LayoutGrid, Eye, Layers, Bus, Loader2 } from "lucide-react"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { cn } from "@/lib/utils"

const EMPTY_FORM = {
  name: "",
  description: "",
  isShuttle: false,
  seatLayout: [],
  totalCapacity: 40,
  hasUpperDeck: false,
  layoutBlueprint: null,
}

function summarizeSeatTypes(seatLayout) {
  const arr = Array.isArray(seatLayout) ? seatLayout : []
  const seater = arr.filter((s) => s.type === "Seater").length
  const sleeper = arr.filter((s) => s.type === "Sleeper").length
  return { seater, sleeper }
}

function blueprintRowSummary(bp) {
  if (!bp?.lower?.length) return "—"
  const low = bp.lower.length
  const up = bp.upper?.length
  if (up) return `${low} lower · ${up} upper`
  return `${low} row bands`
}

function formatShortDate(iso) {
  if (!iso) return "—"
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  } catch {
    return "—"
  }
}

export default function SeatLayoutTemplates() {
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [viewOpen, setViewOpen] = useState(false)
  const [viewRow, setViewRow] = useState(null)
  const [viewBuilderKey, setViewBuilderKey] = useState("view")
  const [editId, setEditId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [builderKey, setBuilderKey] = useState("new")
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const fetchTemplates = useCallback(async () => {
    try {
      setLoading(true)
      const res = await adminApi.getSeatLayoutTemplates()
      if (res.success) setTemplates(res.data || [])
    } catch (e) {
      toast.error(e.message || "Failed to load templates")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchTemplates()
  }, [fetchTemplates])

  useEffect(() => {
    setCurrentPage(1)
  }, [pageSize])

  const resetForm = () => {
    setForm(EMPTY_FORM)
    setEditId(null)
    setBuilderKey(`new-${Date.now()}`)
  }

  const openCreate = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEdit = (row) => {
    setEditId(row._id)
    setForm({
      name: row.name || "",
      description: row.description || "",
      isShuttle: Boolean(row.isShuttle),
      seatLayout: Array.isArray(row.seatLayout) ? row.seatLayout : [],
      totalCapacity: row.totalCapacity || 40,
      hasUpperDeck: Boolean(row.hasUpperDeck),
      layoutBlueprint: row.layoutBlueprint ?? null,
    })
    setBuilderKey(`edit-${row._id}-${Date.now()}`)
    setDialogOpen(true)
  }

  const openView = (row) => {
    setViewRow(row)
    setViewBuilderKey(`view-${row._id}-${Date.now()}`)
    setViewOpen(true)
  }

  const handleDialogChange = (open) => {
    if (!open && saving) return
    setDialogOpen(open)
    if (!open) resetForm()
  }

  const handleSave = async () => {
    if (saving) return
    if (!form.name.trim()) {
      toast.error("Template name is required")
      return
    }
    if (form.isShuttle) {
      if (!(Number(form.totalCapacity) > 0)) {
        toast.error("Enter the total ticket capacity for the shuttle")
        return
      }
    } else if (!Array.isArray(form.seatLayout) || form.seatLayout.length === 0) {
      toast.error("Generate a seat layout before saving")
      return
    }

    const payload = form.isShuttle
      ? {
          name: form.name.trim(),
          description: form.description.trim(),
          isShuttle: true,
          seatLayout: [],
          totalCapacity: Number(form.totalCapacity) || 0,
          hasUpperDeck: false,
          layoutBlueprint: null,
        }
      : {
          name: form.name.trim(),
          description: form.description.trim(),
          isShuttle: false,
          seatLayout: form.seatLayout,
          totalCapacity: Number(form.totalCapacity) || 0,
          hasUpperDeck: Boolean(form.hasUpperDeck),
          layoutBlueprint: form.layoutBlueprint ?? null,
        }

    try {
      setSaving(true)
      if (editId) {
        await adminApi.updateSeatLayoutTemplate(editId, payload)
        toast.success("Template updated")
      } else {
        await adminApi.createSeatLayoutTemplate(payload)
        toast.success("Template created")
      }
      setDialogOpen(false)
      resetForm()
      fetchTemplates()
    } catch (e) {
      toast.error(e.message || "Save failed")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this layout template?")) return
    try {
      await adminApi.deleteSeatLayoutTemplate(id)
      toast.success("Template deleted")
      fetchTemplates()
    } catch (e) {
      toast.error(e.message || "Delete failed")
    }
  }

  const totalPages = Math.max(1, Math.ceil(templates.length / pageSize))
  const safePage = Math.min(currentPage, totalPages)
  const slice = templates.slice((safePage - 1) * pageSize, safePage * pageSize)

  const tableColSpan = 9

  const viewPreviewTitle = useMemo(() => {
    if (!viewRow?.name) return "Layout preview"
    return viewRow.name
  }, [viewRow])

  return (
    <div className="flex flex-col">
      <Header
        title="Seat layouts"
        subtitle="Reusable cabin templates — assign when creating buses"
      />
      <div className="flex-1 space-y-6 p-4 sm:p-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-gradient-to-br from-primary/[0.07] via-card to-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Design lower and upper decks with row patterns (1+2, 2+2, etc.). Each bus can attach one template so fleet
            layouts stay accurate.{" "}
            <Link to="/dashboard/buses" className="font-medium text-primary underline-offset-4 hover:underline">
              Assign on buses
            </Link>
            .
          </p>
          <Button
            type="button"
            className="h-11 w-full shrink-0 gap-2 bg-primary text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90 sm:w-auto"
            onClick={openCreate}
          >
            <Plus className="h-4 w-4" />
            New layout template
          </Button>
        </div>

        {/* Create / Edit — wide modal */}
        <Dialog open={dialogOpen} onOpenChange={handleDialogChange}>
          <DialogContent
            showCloseButton
            className={cn(
              "flex max-h-[min(96dvh,920px)] w-[calc(100vw-0.75rem)] max-w-[min(100vw,90rem)] flex-col gap-0 overflow-hidden",
              "rounded-2xl border-0 p-0 shadow-2xl sm:mx-auto sm:max-h-[min(92vh,920px)] sm:border sm:border-border/60",
            )}
          >
            <div className="shrink-0 border-b border-border/60 bg-gradient-to-br from-primary/20 via-primary/5 to-background px-4 py-5 sm:px-8 sm:py-6">
              <DialogHeader className="space-y-2 text-left">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary shadow-inner ring-1 ring-primary/20">
                    <LayoutGrid className="h-6 w-6" strokeWidth={2} aria-hidden />
                  </div>
                  <div>
                    <DialogTitle className="text-xl font-semibold tracking-tight sm:text-2xl">
                      {editId ? "Edit seat layout template" : "Create seat layout template"}
                    </DialogTitle>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Name it, set row plans, rebuild the grid, then tap seats for seater / sleeper.
                    </p>
                  </div>
                </div>
              </DialogHeader>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/20 px-4 py-5 sm:px-8 sm:py-6">
              <div className="mx-auto max-w-6xl space-y-6">
                <Card className="border-border/60 shadow-sm">
                  <CardContent className="space-y-4 p-4 sm:p-6">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Basics</p>
                    <div className="grid gap-4 lg:grid-cols-2">
                      <div className="space-y-2 lg:col-span-2">
                        <Label htmlFor="tmpl-name">Template name</Label>
                        <Input
                          id="tmpl-name"
                          placeholder="e.g. Volvo 45 — AC Sleeper"
                          value={form.name}
                          onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                          className="h-12 text-base"
                        />
                      </div>
                      <div className="space-y-2 lg:col-span-2">
                        <Label htmlFor="tmpl-desc">Description (optional)</Label>
                        <Input
                          id="tmpl-desc"
                          placeholder="Internal notes for your team"
                          value={form.description}
                          onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                          className="h-12"
                        />
                      </div>

                      {/* Shuttle mode toggle — no seat selection for passengers */}
                      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/60 bg-background p-4 shadow-sm lg:col-span-2">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary"
                          checked={form.isShuttle}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, isShuttle: e.target.checked }))
                          }
                        />
                        <span className="flex flex-col gap-0.5">
                          <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                            <Bus className="h-4 w-4 text-primary" aria-hidden />
                            Shuttle layout (no seat selection)
                          </span>
                          <span className="text-xs text-muted-foreground">
                            Passengers just pick how many tickets to book — no seat map. Buses using
                            this layout skip seat selection in the passenger and driver apps. Only the
                            total ticket capacity below is used.
                          </span>
                        </span>
                      </label>
                    </div>
                  </CardContent>
                </Card>

                {form.isShuttle ? (
                  <Card className="overflow-hidden border-border/60 shadow-sm">
                    <div className="flex items-center gap-3 border-b border-border/50 bg-gradient-to-r from-primary/[0.08] via-card to-card px-4 py-4 sm:px-6">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/15">
                        <Bus className="h-5 w-5" strokeWidth={2} aria-hidden />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">Shuttle capacity</p>
                        <p className="text-xs text-muted-foreground">
                          Open seating — passengers book by ticket count, no seat map.
                        </p>
                      </div>
                    </div>
                    <CardContent className="space-y-4 p-4 sm:p-6">
                      <div className="space-y-2 sm:max-w-xs">
                        <Label htmlFor="tmpl-capacity">Total ticket capacity</Label>
                        <div className="flex items-stretch gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            className="h-12 w-12 shrink-0 text-lg font-bold"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                totalCapacity: String(Math.max(1, (Number(p.totalCapacity) || 0) - 1)),
                              }))
                            }
                          >
                            −
                          </Button>
                          <Input
                            id="tmpl-capacity"
                            type="number"
                            min={1}
                            inputMode="numeric"
                            placeholder="e.g. 40"
                            value={form.totalCapacity}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                totalCapacity: e.target.value.replace(/\D/g, ""),
                              }))
                            }
                            className="h-12 flex-1 text-center text-lg font-bold tabular-nums"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            className="h-12 w-12 shrink-0 text-lg font-bold"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                totalCapacity: String((Number(p.totalCapacity) || 0) + 1),
                              }))
                            }
                          >
                            +
                          </Button>
                        </div>
                      </div>
                      <div className="flex items-start gap-2 rounded-lg bg-primary/[0.06] px-3 py-2.5 text-xs text-muted-foreground">
                        <Bus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                        <span>
                          Tickets sold are capped at this number. There is no seat grid for a shuttle —
                          passengers sit or stand anywhere.
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <SeatLayoutBuilder
                    key={builderKey}
                    initialSeatLayout={form.seatLayout}
                    initialCapacity={form.totalCapacity}
                    initialLayoutBlueprint={form.layoutBlueprint}
                    onLayoutChange={(payload) => {
                      setForm((prev) => ({
                        ...prev,
                        seatLayout: payload?.seatLayout || [],
                        totalCapacity: payload?.totalCapacity ?? prev.totalCapacity,
                        hasUpperDeck: Boolean(payload?.hasUpperDeck),
                        layoutBlueprint: payload?.layoutBlueprint ?? prev.layoutBlueprint,
                      }))
                    }}
                  />
                )}

                <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end sm:gap-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full sm:w-auto"
                    disabled={saving}
                    onClick={() => handleDialogChange(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    className="h-11 w-full gap-2 bg-primary text-primary-foreground sm:w-auto"
                    onClick={handleSave}
                    disabled={saving}
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        {editId ? "Saving…" : "Creating…"}
                      </>
                    ) : editId ? (
                      "Save changes"
                    ) : (
                      "Save template"
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* View-only preview */}
        <Dialog
          open={viewOpen}
          onOpenChange={(o) => {
            setViewOpen(o)
            if (!o) setViewRow(null)
          }}
        >
          <DialogContent
            showCloseButton
            className={cn(
              "flex max-h-[min(92dvh,880px)] w-[calc(100vw-0.75rem)] max-w-[min(100vw,72rem)] flex-col gap-0 overflow-hidden",
              "rounded-2xl border border-border/60 p-0 shadow-2xl",
            )}
          >
            <div className="shrink-0 border-b border-border/60 bg-muted/30 px-4 py-4 sm:px-6">
              <DialogHeader className="text-left">
                <DialogTitle className="flex items-center gap-2 text-lg sm:text-xl">
                  <Eye className="h-5 w-5 text-primary" aria-hidden />
                  View layout — {viewRow?.name || "Template"}
                </DialogTitle>
                {viewRow?.description ? (
                  <p className="mt-2 text-sm text-muted-foreground">{viewRow.description}</p>
                ) : null}
              </DialogHeader>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/15 px-3 py-4 sm:px-6">
              {viewRow ? (
                viewRow.isShuttle ? (
                  <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-primary/20 bg-primary/[0.05] px-6 py-12 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                      <Bus className="h-7 w-7" aria-hidden />
                    </div>
                    <p className="text-lg font-semibold text-foreground">Shuttle layout</p>
                    <p className="text-sm text-muted-foreground">
                      No seat map — passengers book by ticket quantity.
                    </p>
                    <Badge variant="secondary" className="mt-1 font-medium">
                      {viewRow.totalCapacity} ticket capacity
                    </Badge>
                  </div>
                ) : (
                  <SeatLayoutBuilder
                    key={viewBuilderKey}
                    readOnly
                    previewTitle={viewPreviewTitle}
                    initialSeatLayout={viewRow.seatLayout || []}
                    initialCapacity={viewRow.totalCapacity || 40}
                    initialLayoutBlueprint={viewRow.layoutBlueprint ?? null}
                  />
                )
              ) : null}
            </div>
          </DialogContent>
        </Dialog>

        <Card className="overflow-hidden border-border/60 bg-card shadow-md">
          <CardHeader className="border-b border-border/50 bg-gradient-to-r from-muted/40 to-transparent pb-4">
            <CardTitle className="flex flex-col gap-1 text-lg font-semibold sm:flex-row sm:items-center sm:gap-3">
              <span className="inline-flex items-center gap-2">
                <LayoutGrid className="h-5 w-5 text-primary" />
                Saved templates
              </span>
              <Badge variant="secondary" className="w-fit font-normal">
                {templates.length} total
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 sm:p-4">
            {/* Mobile cards */}
            <div className="space-y-3 p-4 sm:hidden">
              {loading ? (
                <div className="py-12 text-center text-sm text-muted-foreground">Loading…</div>
              ) : templates.length === 0 ? (
                <div className="py-12 text-center text-sm text-muted-foreground">No templates yet.</div>
              ) : (
                slice.map((row) => {
                  const { seater, sleeper } = summarizeSeatTypes(row.seatLayout)
                  return (
                    <Card
                      key={row._id}
                      className="overflow-hidden border-border/60 shadow-sm transition-shadow hover:shadow-md"
                    >
                      <CardContent className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-foreground">{row.name}</p>
                              {row.isShuttle ? (
                                <Badge className="gap-1 bg-primary/15 text-primary hover:bg-primary/15">
                                  <Bus className="h-3 w-3" />
                                  Shuttle
                                </Badge>
                              ) : null}
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              {row.description?.trim() || "No description"}
                            </p>
                          </div>
                          <Badge className="shrink-0">
                            {row.totalCapacity} {row.isShuttle ? "tickets" : "seats"}
                          </Badge>
                        </div>
                        {row.isShuttle ? (
                          <div className="rounded-lg bg-primary/[0.06] px-2 py-2 text-xs">
                            <span className="text-muted-foreground">Booking mode</span>
                            <p className="font-semibold text-foreground">Shuttle — no seat selection</p>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-lg bg-muted/50 px-2 py-2">
                              <span className="text-muted-foreground">Seater</span>
                              <p className="font-semibold text-foreground">{seater}</p>
                            </div>
                            <div className="rounded-lg bg-muted/50 px-2 py-2">
                              <span className="text-muted-foreground">Sleeper</span>
                              <p className="font-semibold text-foreground">{sleeper}</p>
                            </div>
                            <div className="col-span-2 rounded-lg bg-muted/50 px-2 py-2">
                              <span className="text-muted-foreground">Decks / rows</span>
                              <p className="font-medium text-foreground">
                                {row.hasUpperDeck ? "Lower + Upper" : "Lower only"} · {blueprintRowSummary(row.layoutBlueprint)}
                              </p>
                            </div>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 border-t border-border/40 pt-3">
                          <Button type="button" size="sm" className="gap-1.5 bg-primary/90" onClick={() => openView(row)}>
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Button>
                          <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => openEdit(row)}>
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="ml-auto text-destructive hover:text-destructive"
                            onClick={() => handleDelete(row._id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })
              )}
            </div>

            {/* Desktop table */}
            <div className="hidden sm:block">
              <div className="overflow-x-auto rounded-xl border border-border/40">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border/60 bg-muted/50 hover:bg-muted/50">
                      <TableHead className="min-w-[140px] font-semibold">Template</TableHead>
                      <TableHead className="min-w-[100px] text-center font-semibold">Capacity</TableHead>
                      <TableHead className="min-w-[88px] text-center font-semibold">Seater</TableHead>
                      <TableHead className="min-w-[88px] text-center font-semibold">Sleeper</TableHead>
                      <TableHead className="min-w-[120px] font-semibold">Decks</TableHead>
                      <TableHead className="min-w-[140px] font-semibold">Row plan</TableHead>
                      <TableHead className="min-w-[100px] font-semibold text-muted-foreground">Created</TableHead>
                      <TableHead className="min-w-[100px] font-semibold text-muted-foreground">Updated</TableHead>
                      <TableHead className="min-w-[200px] text-right font-semibold">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={tableColSpan} className="h-28 text-center text-muted-foreground">
                          Loading…
                        </TableCell>
                      </TableRow>
                    ) : templates.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={tableColSpan} className="h-28 text-center text-muted-foreground">
                          No templates yet. Create one to use on buses.
                        </TableCell>
                      </TableRow>
                    ) : (
                      slice.map((row) => {
                        const { seater, sleeper } = summarizeSeatTypes(row.seatLayout)
                        return (
                          <TableRow
                            key={row._id}
                            className="border-border/40 transition-colors hover:bg-muted/30"
                          >
                            <TableCell>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-foreground">{row.name}</span>
                                {row.isShuttle ? (
                                  <Badge className="gap-1 bg-primary/15 text-primary hover:bg-primary/15">
                                    <Bus className="h-3 w-3" />
                                    Shuttle
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="mt-0.5 line-clamp-2 max-w-[240px] text-xs text-muted-foreground">
                                {row.description?.trim() || "—"}
                              </p>
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge variant="outline" className="tabular-nums font-semibold">
                                {row.totalCapacity}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center tabular-nums text-foreground">
                              {row.isShuttle ? "—" : seater}
                            </TableCell>
                            <TableCell className="text-center tabular-nums text-foreground">
                              {row.isShuttle ? "—" : sleeper}
                            </TableCell>
                            <TableCell>
                              {row.isShuttle ? (
                                <Badge variant="secondary" className="gap-1 font-normal">
                                  <Bus className="h-3 w-3 opacity-80" />
                                  No seats
                                </Badge>
                              ) : (
                                <Badge
                                  variant={row.hasUpperDeck ? "default" : "secondary"}
                                  className="font-normal"
                                >
                                  {row.hasUpperDeck ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Layers className="h-3 w-3 opacity-80" />
                                      Lower + Upper
                                    </span>
                                  ) : (
                                    "Lower only"
                                  )}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="max-w-[180px] text-xs leading-snug text-muted-foreground">
                              {row.isShuttle ? "Ticket only" : blueprintRowSummary(row.layoutBlueprint)}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {formatShortDate(row.createdAt)}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {formatShortDate(row.updatedAt)}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  className="gap-1 shadow-sm"
                                  onClick={() => openView(row)}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  View
                                </Button>
                                <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => openEdit(row)}>
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => handleDelete(row._id)}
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

            <div className="px-4 pb-4 pt-2 sm:px-0 sm:pb-0">
              <DataTablePagination
                totalItems={templates.length}
                currentPage={safePage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="templates"
                loading={loading}
                hidden={loading || templates.length === 0}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
