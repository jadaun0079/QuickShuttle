import { useState, useEffect } from "react"
import { adminApi } from "@/lib/api"
import { toast } from "react-hot-toast"
import { Header } from "@/components/dashboard/Header"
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
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Plus, Pencil, Trash2, Users, Search, Phone, Mail } from "lucide-react"
import { cn } from "@/lib/utils"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"

const statusStyles = {
  true: "bg-seat-seater/10 text-seat-seater border-seat-seater/20",
  false: "bg-muted text-muted-foreground border-muted",
}

export default function Drivers() {
  const [drivers, setDrivers] = useState([])
  const [loading, setLoading] = useState(true)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [driverForm, setDriverForm] = useState({
    name: "",
    phone: "",
    email: "",
    password: "",
    licenseNumber: "",
    isAvailable: true,
  })

  // Edit State
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [editingDriver, setEditingDriver] = useState(null)
  const [editForm, setEditForm] = useState({
    name: "",
    phone: "",
    email: "",
    licenseNumber: "",
    isAvailable: true,
  })

  useEffect(() => {
    fetchDrivers()
  }, [])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, statusFilter, pageSize])

  const fetchDrivers = async () => {
    try {
      setLoading(true)
      const response = await adminApi.getAllDrivers()
      if (response.success) {
        setDrivers(response.data)
      }
    } catch (err) {
      console.error("Error fetching drivers:", err)
    } finally {
      setLoading(false)
    }
  }

  const handleAddDriver = async () => {
    // Frontend validations
    if (!driverForm.name.trim() || !driverForm.phone.trim() || !driverForm.password.trim()) {
      toast.error("Name, Phone, and Password are required fields")
      return
    }

    if (driverForm.phone.length !== 10) {
      toast.error("Phone number must be exactly 10 digits")
      return
    }

    if (driverForm.email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(driverForm.email)) {
        toast.error("Please enter a valid email address")
        return
      }
    }

    try {
      const response = await adminApi.addDriver(driverForm)
      if (response.success) {
        setIsAddDialogOpen(false)
        setDriverForm({
          name: "",
          phone: "",
          email: "",
          password: "",
          licenseNumber: "",
          isAvailable: true,
        })
        toast.success("Driver added successfully")
        fetchDrivers()
      }
    } catch (err) {
      console.error("Error adding driver:", err)
      toast.error(err.message || "Failed to add driver")
    }
  }

  const handleEditClick = (driver) => {
    setEditingDriver(driver)
    setEditForm({
      name: driver.name,
      phone: driver.phone,
      email: driver.email || "",
      licenseNumber: driver.driverDetails?.licenseNumber || "",
      isAvailable: driver.driverDetails?.isAvailable ?? true,
    })
    setIsEditDialogOpen(true)
  }

  const handleUpdateDriver = async () => {
    // Frontend validations
    if (!editForm.name.trim() || !editForm.phone.trim()) {
      toast.error("Name and Phone are required fields")
      return
    }

    if (editForm.phone.length !== 10) {
      toast.error("Phone number must be exactly 10 digits")
      return
    }

    if (editForm.email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(editForm.email)) {
        toast.error("Please enter a valid email address")
        return
      }
    }

    try {
      const response = await adminApi.updateDriver(editingDriver._id, editForm)
      if (response.success) {
        setIsEditDialogOpen(false)
        toast.success("Driver updated successfully")
        fetchDrivers()
      }
    } catch (err) {
      console.error("Error updating driver:", err)
      toast.error(err.message || "Failed to update driver")
    }
  }

  const handleDeleteDriver = async (id) => {
    if (!window.confirm("Are you sure you want to delete this driver?")) return
    try {
      const response = await adminApi.deleteDriver(id)
      if (response.success) {
        toast.success("Driver deleted successfully")
        fetchDrivers()
      }
    } catch (err) {
      console.error("Error deleting driver:", err)
      toast.error(err.message || "Failed to delete driver")
    }
  }

  const filteredDrivers = drivers.filter((driver) => {
    const q = searchTerm.trim().toLowerCase()
    const matchesSearch =
      q.length === 0 ||
      driver.name?.toLowerCase().includes(q) ||
      driver.phone?.includes(searchTerm.trim()) ||
      driver.driverDetails?.licenseNumber?.toLowerCase().includes(q)

    const avail = driver.driverDetails?.isAvailable
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "available" && avail === true) ||
      (statusFilter === "unavailable" && avail === false)

    return matchesSearch && matchesStatus
  })

  const totalPages = Math.max(1, Math.ceil(filteredDrivers.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, totalPages)
  const paginatedDrivers = filteredDrivers.slice(
    (safeCurrentPage - 1) * pageSize,
    safeCurrentPage * pageSize,
  )

  const getInitials = (name) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
  }

  return (
    <div className="flex flex-col">
      <Header title="Drivers" subtitle="Manage your driver team" />
      <div className="flex-1 space-y-6 p-4 sm:p-6">
        {/* Actions */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs lg:max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search drivers..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="available">Available</SelectItem>
                <SelectItem value="unavailable">Unavailable</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button className="w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto">
                <Plus className="mr-2 h-4 w-4" />
                Add Driver
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
              <DialogHeader>
                <DialogTitle>Add New Driver</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="name">Full Name</Label>
                    <Input
                      id="name"
                      placeholder="Enter full name"
                      value={driverForm.name}
                      onChange={(e) =>
                        setDriverForm({ ...driverForm, name: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone Number</Label>
                    <Input
                      id="phone"
                      type="tel"
                      maxLength={10}
                      placeholder="Enter 10 digit phone number"
                      value={driverForm.phone}
                      onChange={(e) => {
                        const numericValue = e.target.value.replace(/\D/g, "")
                        setDriverForm({ ...driverForm, phone: numericValue })
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">Email Address</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="driver@email.com"
                      value={driverForm.email}
                      onChange={(e) =>
                        setDriverForm({ ...driverForm, email: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Login Password</Label>
                    <Input
                      id="password"
                      type="password"
                      placeholder="Min 6 characters"
                      value={driverForm.password}
                      onChange={(e) =>
                        setDriverForm({ ...driverForm, password: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="license">License Number</Label>
                    <Input
                      id="license"
                      placeholder="DL-XXXX-XXXXXX"
                      value={driverForm.licenseNumber}
                      onChange={(e) =>
                        setDriverForm({
                          ...driverForm,
                          licenseNumber: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="available">Account Availability</Label>
                    <Select
                      value={driverForm.isAvailable.toString()}
                      onValueChange={(val) =>
                        setDriverForm({ ...driverForm, isAvailable: val === "true" })
                      }
                    >
                      <SelectTrigger id="available">
                        <SelectValue placeholder="Select availability" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">Available</SelectItem>
                        <SelectItem value="false">Unavailable</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="outline"
                    onClick={() => setIsAddDialogOpen(false)}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  <Button onClick={handleAddDriver} className="w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto">
                    Add Driver
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

          {/* Edit Driver Dialog */}
          <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
            <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
              <DialogHeader>
                <DialogTitle>Edit Driver</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="edit-name">Full Name</Label>
                    <Input
                      id="edit-name"
                      placeholder="Enter full name"
                      value={editForm.name}
                      onChange={(e) =>
                        setEditForm({ ...editForm, name: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-phone">Phone Number</Label>
                    <Input
                      id="edit-phone"
                      type="tel"
                      maxLength={10}
                      placeholder="Enter 10 digit phone number"
                      value={editForm.phone}
                      onChange={(e) => {
                        const numericValue = e.target.value.replace(/\D/g, "")
                        setEditForm({ ...editForm, phone: numericValue })
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-email">Email Address</Label>
                    <Input
                      id="edit-email"
                      type="email"
                      placeholder="driver@email.com"
                      value={editForm.email}
                      onChange={(e) =>
                        setEditForm({ ...editForm, email: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-license">License Number</Label>
                    <Input
                      id="edit-license"
                      placeholder="DL-XXXX-XXXXXX"
                      value={editForm.licenseNumber}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          licenseNumber: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="edit-available">Account Availability</Label>
                    <Select
                      value={editForm.isAvailable.toString()}
                      onValueChange={(val) =>
                        setEditForm({ ...editForm, isAvailable: val === "true" })
                      }
                    >
                      <SelectTrigger id="edit-available">
                        <SelectValue placeholder="Select availability" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">Available</SelectItem>
                        <SelectItem value="false">Unavailable</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="outline"
                    onClick={() => setIsEditDialogOpen(false)}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  <Button onClick={handleUpdateDriver} className="w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto">
                    Update Driver
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Drivers Table */}
        <Card className="bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <Users className="h-5 w-5" />
              Driver Roster
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 sm:p-6">
            <div className="overflow-x-auto">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Driver</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>License</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center">
                        <div className="flex justify-center">
                          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent"></div>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : drivers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        No drivers found in the team.
                      </TableCell>
                    </TableRow>
                  ) : filteredDrivers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        No drivers match the current search or filter.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedDrivers.map((driver) => (
                      <TableRow key={driver._id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-10 w-10">
                              <AvatarFallback className="bg-primary text-primary-foreground">
                                {getInitials(driver.name)}
                              </AvatarFallback>
                            </Avatar>
                            <span className="font-medium">{driver.name}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <div className="flex items-center gap-1 text-sm">
                              <Phone className="h-3 w-3 text-muted-foreground" />
                              {driver.phone}
                            </div>
                            <div className="flex items-center gap-1 text-sm text-muted-foreground">
                              <Mail className="h-3 w-3" />
                              {driver.email || "No email"}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <p className="font-mono text-sm">{driver.driverDetails?.licenseNumber || "N/A"}</p>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn("capitalize", statusStyles[driver.driverDetails?.isAvailable])}
                          >
                            {driver.driverDetails?.isAvailable ? "Available" : "Unavailable"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleEditClick(driver)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive hover:text-destructive"
                              onClick={() => handleDeleteDriver(driver._id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            <DataTablePagination
              totalItems={filteredDrivers.length}
              currentPage={safeCurrentPage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="drivers"
              loading={loading}
              hidden={loading || filteredDrivers.length === 0}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
