import { useState, useEffect } from "react"
import { Link } from "react-router-dom"
import { adminApi } from "@/lib/api"
import { toast } from "react-hot-toast"
import { Header } from "@/components/dashboard/Header"
import { SeatLayoutBuilder } from "@/components/dashboard/SeatLayoutBuilder"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Plus, Pencil, Trash2, Bus, LayoutGrid, Layers, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"

const statusStyles = {
  active: "bg-seat-seater/10 text-seat-seater border-seat-seater/20",
  inactive: "bg-destructive/10 text-destructive border-destructive/20",
  maintenance: "bg-seat-sleeper/10 text-seat-sleeper border-seat-sleeper/20",
}

const INITIAL_BUS_FORM = {
  busName: "",
  busNumber: "",
  busType: "AC Seater",
  status: "active",
  totalCapacity: 40,
  amenities: "",
  seatLayout: [],
}

const BUS_TYPE_OPTIONS = [
  "AC Seater",
  "Non-AC Seater",
  "AC Sleeper",
  "Non-AC Sleeper",
  "AC Seater/Sleeper",
  "Non-AC Seater/Sleeper",
  "Volvo Multi-Axle",
]

const normalizeBusNumber = (value = "") =>
  value.replace(/\s+/g, "").toUpperCase()

const getBusSeatTypePreset = (busType) => {
  const value = String(busType || "").toLowerCase()
  if (value.includes("seater/sleeper")) return "mixed"
  if (value.includes("sleeper")) return "sleeper"
  return "seater"
}

export default function Buses() {
  const [buses, setBuses] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [isEditMode, setIsEditMode] = useState(false)
  const [editingBusId, setEditingBusId] = useState(null)
  const [layoutBuilderKey, setLayoutBuilderKey] = useState("new")
  const [busForm, setBusForm] = useState(INITIAL_BUS_FORM)
  const [savingBus, setSavingBus] = useState(false)
  const [layoutTemplates, setLayoutTemplates] = useState([])
  /** template = pick saved cabin layout; custom = SeatLayoutBuilder */
  const [layoutMode, setLayoutMode] = useState("custom")
  const [selectedTemplateId, setSelectedTemplateId] = useState("")

  useEffect(() => {
    fetchBuses()
  }, [])

  useEffect(() => {
    adminApi
      .getSeatLayoutTemplates()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) setLayoutTemplates(res.data)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, statusFilter, pageSize])

  const fetchBuses = async () => {
    try {
      setLoading(true)
      const response = await adminApi.getAllBuses()
      if (response.success) {
        setBuses(response.data)
      }
    } catch (err) {
      console.error("Error fetching buses:", err)
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async (id) => {
    if (window.confirm("Are you sure you want to delete this bus?")) {
      try {
        await adminApi.deleteBus(id)
        toast.success("Bus deleted successfully")
        fetchBuses()
      } catch (err) {
        console.error("Error deleting bus:", err)
        toast.error(err.message || "Failed to delete bus")
      }
    }
  }

  const resetDialogState = () => {
    setBusForm(INITIAL_BUS_FORM)
    setIsEditMode(false)
    setEditingBusId(null)
    setLayoutBuilderKey(`new-${Date.now()}`)
    setLayoutMode("custom")
    setSelectedTemplateId("")
  }

  const handleDialogOpenChange = (open) => {
    if (!open && savingBus) return
    setIsAddDialogOpen(open)
    if (!open) {
      resetDialogState()
    }
  }

  const handleAddBusClick = () => {
    resetDialogState()
    setIsAddDialogOpen(true)
  }

  const handleEditClick = (bus) => {
    const normalizedStatus = bus.status || (bus.isActive ? "active" : "inactive")

    setIsEditMode(true)
    setEditingBusId(bus._id)
    const tmpl = bus.seatLayoutTemplate
    const tmplId =
      tmpl && typeof tmpl === "object"
        ? tmpl._id
        : tmpl || ""

    if (tmplId) {
      setLayoutMode("template")
      setSelectedTemplateId(String(tmplId))
    } else {
      setLayoutMode("custom")
      setSelectedTemplateId("")
    }

    setBusForm({
      busName: bus.busName || "",
      busNumber: normalizeBusNumber(bus.busNumber),
      busType: bus.busType || "AC Seater",
      status: normalizedStatus,
      totalCapacity: bus.totalCapacity || 40,
      amenities: Array.isArray(bus.amenities) ? bus.amenities.join(", ") : "",
      seatLayout: Array.isArray(bus.seatLayout) ? bus.seatLayout : [],
    })
    setLayoutBuilderKey(`edit-${bus._id}-${Date.now()}`)
    setIsAddDialogOpen(true)
  }

  const handleBusTypeChange = (value) => {
    setBusForm((prev) => {
      const shouldResetCustomLayout =
        layoutMode === "custom" && (!isEditMode || !Array.isArray(prev.seatLayout) || prev.seatLayout.length === 0)

      return {
        ...prev,
        busType: value,
        ...(shouldResetCustomLayout ? { seatLayout: [] } : {}),
      }
    })

    if (layoutMode === "custom" && !isEditMode) {
      setLayoutBuilderKey(`type-${value}-${Date.now()}`)
    }
  }

  const handleSaveBus = async () => {
    if (savingBus) return
    if (layoutMode === "template" && !selectedTemplateId) {
      toast.error("Choose a seat layout template or switch to custom layout.")
      return
    }
    try {
      setSavingBus(true)
      const amenities = busForm.amenities.split(",").map((a) => a.trim()).filter(Boolean)

      const data = {
        busName: busForm.busName,
        busNumber: normalizeBusNumber(busForm.busNumber),
        busType: busForm.busType,
        status: busForm.status,
        amenities,
      }

      if (layoutMode === "template" && selectedTemplateId) {
        const tmpl = layoutTemplates.find((t) => t._id === selectedTemplateId)
        data.seatLayoutTemplateId = selectedTemplateId
        data.totalCapacity = tmpl?.totalCapacity ?? (Number(busForm.totalCapacity) || 0)
      } else {
        data.totalCapacity = Number(busForm.totalCapacity) || 0
        data.seatLayout = Array.isArray(busForm.seatLayout) ? busForm.seatLayout : []
        data.seatLayoutTemplateId = null
      }

      const response = isEditMode
        ? await adminApi.updateBus(editingBusId, data)
        : await adminApi.addBus(data)

      if (response.success) {
        setIsAddDialogOpen(false)
        resetDialogState()
        toast.success(isEditMode ? "Bus updated successfully" : "Bus added successfully")
        fetchBuses()
      }
    } catch (err) {
      console.error("Error saving bus:", err)
      toast.error(err.message || "Failed to save bus")
    } finally {
      setSavingBus(false)
    }
  }

  const filteredBuses = buses.filter((bus) => {
    const query = searchTerm.trim().toLowerCase()
    const searchableAmenity = Array.isArray(bus.amenities)
      ? bus.amenities.join(" ").toLowerCase()
      : ""

    const matchesSearch =
      query.length === 0 ||
      bus.busName?.toLowerCase().includes(query) ||
      bus.busNumber?.toLowerCase().includes(query) ||
      bus.busType?.toLowerCase().includes(query) ||
      searchableAmenity.includes(query)

    const backendStatus = bus.status?.toLowerCase()
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && (backendStatus === "active" || (!backendStatus && bus.isActive === true))) ||
      (statusFilter === "inactive" && (backendStatus === "inactive" || (!backendStatus && bus.isActive === false))) ||
      (statusFilter === "maintenance" && backendStatus === "maintenance")

    return matchesSearch && matchesStatus
  })

  const totalPages = Math.max(1, Math.ceil(filteredBuses.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, totalPages)
  const paginatedBuses = filteredBuses.slice(
    (safeCurrentPage - 1) * pageSize,
    safeCurrentPage * pageSize
  )

  return (
    <div className="flex flex-col">
      <Header title="Bus Inventory" subtitle="Manage your fleet" />
      <div className="flex-1 space-y-6 p-6">
        {/* Actions */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Input
              placeholder="Search buses..."
              className="w-full sm:w-64 lg:w-72"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="maintenance">Maintenance</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Dialog open={isAddDialogOpen} onOpenChange={handleDialogOpenChange}>
            <DialogTrigger asChild>
              <Button
                className="w-full cursor-pointer bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto"
                onClick={handleAddBusClick}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Bus
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-[95vw] lg:max-w-6xl max-h-[95vh] overflow-y-auto overflow-x-hidden rounded-[24px] border border-white/20 bg-slate-50 shadow-[0_0_40px_-15px_rgba(0,0,0,0.2)] sm:p-8">
              <DialogHeader className="mb-2">
                <DialogTitle className="text-2xl font-black tracking-tight text-slate-900 md:text-3xl">
                  {isEditMode ? "Edit Bus Details" : "Add New Bus"}
                </DialogTitle>
                <p className="mt-1 text-sm font-medium text-slate-500">
                  Configure vehicle identity, classification, and seat layout.
                </p>
              </DialogHeader>
              <div className="space-y-8">
                {/* Bus Details Form */}
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200/60 bg-white p-5 shadow-sm sm:p-6">
                    <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                        <Bus className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-slate-800">Identity & Classification</h3>
                        <p className="text-xs text-slate-500">Basic details for this vehicle</p>
                      </div>
                    </div>
                    
                    <div className="space-y-5">
                      <div className="grid gap-5 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="name" className="text-xs font-bold uppercase tracking-wider text-slate-500">Bus Name</Label>
                          <Input
                            id="name"
                            placeholder="e.g. Volvo Air"
                            className="h-11 rounded-xl border-slate-200 bg-slate-50/50 px-4 text-sm font-medium shadow-none transition-all hover:bg-slate-50 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
                            value={busForm.busName}
                            onChange={(e) =>
                              setBusForm({ ...busForm, busName: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="registration" className="text-xs font-bold uppercase tracking-wider text-slate-500">Registration</Label>
                          <Input
                            id="registration"
                            placeholder="MH-01-AB-1234"
                            className="h-11 rounded-xl border-slate-200 bg-slate-50/50 px-4 text-sm font-medium shadow-none transition-all hover:bg-slate-50 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
                            value={busForm.busNumber}
                            onChange={(e) =>
                              setBusForm({
                                ...busForm,
                                busNumber: normalizeBusNumber(e.target.value),
                              })
                            }
                          />
                        </div>
                      </div>

                      <div className="grid gap-5 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="type" className="text-xs font-bold uppercase tracking-wider text-slate-500">Bus Type</Label>
                          <Select
                            value={busForm.busType}
                            onValueChange={handleBusTypeChange}
                          >
                            <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-slate-50/50 px-4 text-sm font-medium shadow-none transition-all hover:bg-slate-50 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10">
                              <SelectValue placeholder="Select type" />
                            </SelectTrigger>
                            <SelectContent className="rounded-xl border-slate-200 shadow-xl">
                              {BUS_TYPE_OPTIONS.map((option) => (
                                <SelectItem key={option} value={option}>{option}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="status" className="text-xs font-bold uppercase tracking-wider text-slate-500">Status</Label>
                          <Select
                            value={busForm.status}
                            onValueChange={(value) =>
                              setBusForm({ ...busForm, status: value })
                            }
                          >
                            <SelectTrigger id="status" className="h-11 rounded-xl border-slate-200 bg-slate-50/50 px-4 text-sm font-medium shadow-none transition-all hover:bg-slate-50 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10">
                              <SelectValue placeholder="Select status" />
                            </SelectTrigger>
                            <SelectContent className="rounded-xl border-slate-200 shadow-xl">
                              <SelectItem value="active">Active</SelectItem>
                              <SelectItem value="inactive">Inactive</SelectItem>
                              <SelectItem value="maintenance">Maintenance</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      
                      <div className="space-y-2">
                        <Label htmlFor="amenities" className="text-xs font-bold uppercase tracking-wider text-slate-500">Amenities (comma-separated)</Label>
                        <Input
                          id="amenities"
                          placeholder="WiFi, Charging Point, Blankets, Water Bottle"
                          className="h-11 rounded-xl border-slate-200 bg-slate-50/50 px-4 text-sm font-medium shadow-none transition-all hover:bg-slate-50 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
                          value={busForm.amenities}
                          onChange={(e) =>
                            setBusForm({ ...busForm, amenities: e.target.value })
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200/60 bg-white p-5 shadow-sm sm:p-6">
                    <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <LayoutGrid className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-slate-800">Cabin Source</h3>
                        <p className="text-xs text-slate-500">Select layout template or build custom</p>
                      </div>
                    </div>
                    
                    <div className="space-y-6">
                      <div className="space-y-3">
                        <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">Select Mode</Label>
                        <div className="grid grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => { setLayoutMode("template"); setSelectedTemplateId(""); }}
                            className={cn(
                              "flex flex-col items-center justify-center gap-2 rounded-xl border-2 p-4 transition-all",
                              layoutMode === "template" 
                                ? "border-emerald-500 bg-emerald-50/50 text-emerald-700 shadow-sm" 
                                : "border-slate-100 bg-slate-50 text-slate-500 hover:border-slate-200 hover:bg-slate-100"
                            )}
                          >
                            <Layers className="h-6 w-6" />
                            <span className="text-sm font-semibold">Saved Template</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { setLayoutMode("custom"); setSelectedTemplateId(""); }}
                            className={cn(
                              "flex flex-col items-center justify-center gap-2 rounded-xl border-2 p-4 transition-all",
                              layoutMode === "custom" 
                                ? "border-emerald-500 bg-emerald-50/50 text-emerald-700 shadow-sm" 
                                : "border-slate-100 bg-slate-50 text-slate-500 hover:border-slate-200 hover:bg-slate-100"
                            )}
                          >
                            <LayoutGrid className="h-6 w-6" />
                            <span className="text-sm font-semibold">Custom Layout</span>
                          </button>
                        </div>
                      </div>

                      {layoutMode === "template" && (
                        <div className="animate-in fade-in slide-in-from-top-2 space-y-2 rounded-xl bg-slate-50/80 p-4 border border-slate-100">
                          <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">Choose Template</Label>
                          <Select
                            value={selectedTemplateId}
                            onValueChange={(id) => {
                              setSelectedTemplateId(id)
                              const t = layoutTemplates.find((x) => x._id === id)
                              if (t) {
                                setBusForm((p) => ({
                                  ...p,
                                  totalCapacity: t.totalCapacity,
                                  seatLayout: t.seatLayout || [],
                                }))
                              }
                            }}
                          >
                            <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-white px-4 text-sm font-medium shadow-sm transition-all focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10">
                              <SelectValue placeholder="Select a saved template..." />
                            </SelectTrigger>
                            <SelectContent className="rounded-xl border-slate-200 shadow-xl">
                              {layoutTemplates.map((t) => (
                                <SelectItem key={t._id} value={t._id}>
                                  {t.name} <span className="text-slate-400">— {t.totalCapacity} seats</span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="mt-2 text-[12px] font-medium text-slate-500">
                            {layoutTemplates.length === 0 ? (
                              <>
                                No templates yet —{" "}
                                <Link
                                  to="/dashboard/seat-layouts"
                                  className="font-bold text-emerald-600 underline-offset-2 hover:underline"
                                >
                                  create one first
                                </Link>
                              </>
                            ) : (
                              <>
                                <Link
                                  to="/dashboard/seat-layouts"
                                  className="font-bold text-emerald-600 hover:underline"
                                >
                                  Manage layout templates
                                </Link>
                              </>
                            )}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {layoutMode === "custom" ? (
                  <SeatLayoutBuilder
                    key={layoutBuilderKey}
                    initialSeatLayout={busForm.seatLayout}
                    initialCapacity={busForm.totalCapacity}
                    seatTypePreset={getBusSeatTypePreset(busForm.busType)}
                    onLayoutChange={(layoutPayload) => {
                      setBusForm((prev) => ({
                        ...prev,
                        seatLayout: layoutPayload?.seatLayout || [],
                        totalCapacity: layoutPayload?.totalCapacity || prev.totalCapacity,
                      }))
                    }}
                  />
                ) : null}

                <div className="flex justify-end gap-4">
                  <Button
                    variant="outline"
                    className="cursor-pointer"
                    disabled={savingBus}
                    onClick={() => handleDialogOpenChange(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleSaveBus}
                    disabled={savingBus}
                    className="cursor-pointer gap-2 bg-primary text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-70"
                  >
                    {savingBus ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        {isEditMode ? "Updating…" : "Saving…"}
                      </>
                    ) : isEditMode ? (
                      "Update Bus"
                    ) : (
                      "Save Bus"
                    )}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Bus List */}
        <Card className="bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <Bus className="h-5 w-5" />
              Fleet Overview
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bus Name</TableHead>
                  <TableHead>Registration</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Capacity</TableHead>
                  <TableHead>Layout</TableHead>
                  <TableHead>Amenities</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-24 text-center">
                      <div className="flex justify-center">
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent"></div>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : buses.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                      No buses found in the fleet.
                    </TableCell>
                  </TableRow>
                ) : filteredBuses.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                      No buses match the current search/filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedBuses.map((bus) => {
                    const normalizedStatus = bus.status || (bus.isActive ? "active" : "inactive")
                    return (
                  <TableRow key={bus._id}>
                    <TableCell className="font-medium">{bus.busName}</TableCell>
                    <TableCell>{bus.busNumber}</TableCell>
                    <TableCell>{bus.busType}</TableCell>
                    <TableCell>{bus.totalCapacity} seats</TableCell>
                    <TableCell className="max-w-[140px]">
                      {bus.seatLayoutTemplate &&
                      typeof bus.seatLayoutTemplate === "object" &&
                      bus.seatLayoutTemplate.name ? (
                        <Badge variant="secondary" className="truncate font-normal">
                          {bus.seatLayoutTemplate.name}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">Custom</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {bus.amenities?.slice(0, 2).map((amenity) => (
                          <Badge
                            key={amenity}
                            variant="outline"
                            className="text-xs"
                          >
                            {amenity}
                          </Badge>
                        ))}
                        {bus.amenities?.length > 2 && (
                          <Badge variant="outline" className="text-xs">
                            +{bus.amenities.length - 2}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn("capitalize", statusStyles[normalizedStatus])}
                      >
                        {normalizedStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="icon" onClick={() => handleEditClick(bus)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleDelete(bus._id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>

            <DataTablePagination
              totalItems={filteredBuses.length}
              currentPage={safeCurrentPage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="buses"
              loading={loading}
              hidden={loading || filteredBuses.length === 0}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
