import { useState, useEffect, useMemo } from "react";
import { adminApi } from "@/lib/api";
import { Header } from "@/components/dashboard/Header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Pencil, Trash2, Shield, Loader2, Search } from "lucide-react";
import { DataTablePagination } from "@/components/dashboard/DataTablePagination";
import { RidePlanPermissionFields } from "./RidePlanPermissionFields";

export default function StaffManagement() {
  const [staff, setStaff] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentStaff, setCurrentStaff] = useState(null);
  const [formData, setFormData] = useState({ name: "", email: "", phone: "", password: "", adminRole: "staff", isActive: true });
  const [message, setMessage] = useState({ type: "", text: "" });
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    fetchStaff();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, pageSize]);

  const fetchStaff = async () => {
    setLoading(true);
    try {
      const res = await adminApi.fetchStaffList();
      if (res.success) {
        setStaff(res.data);
      }
    } catch (error) {
      console.error("Failed to load staff list", error);
      setMessage({ type: "error", text: "Failed to load staff list." });
    } finally {
      setLoading(false);
    }
  };

  const openModal = (staffMember = null) => {
    if (staffMember) {
      setCurrentStaff(staffMember);
      setFormData({ 
        name: staffMember.name, 
        email: staffMember.email, 
        phone: staffMember.phone, 
        password: "", 
        adminRole: staffMember.adminRole || "staff", 
        isActive: staffMember.isActive,
        ridePlanPermissions: staffMember.ridePlanPermissions || [],
      });
    } else {
      setCurrentStaff(null);
      setFormData({ name: "", email: "", phone: "", password: "", adminRole: "staff", isActive: true });
    }
    setIsModalOpen(true);
  };

  const handleDialogOpenChange = (isOpen) => {
    setIsModalOpen(isOpen);
    if (!isOpen) setCurrentStaff(null);
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setActionLoading(true);
    try {
      if (currentStaff) {
        await adminApi.updateStaff(currentStaff._id, formData);
        alert("Staff updated successfully.");
      } else {
        await adminApi.createStaff(formData);
        alert("Staff member added successfully.");
      }
      setIsModalOpen(false);
      fetchStaff();
    } catch (error) {
      alert(error.message || "Action failed.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm("Are you sure you want to delete this staff member?")) {
      try {
        await adminApi.deleteStaff(id);
        alert("Staff deleted successfully.");
        fetchStaff();
      } catch (error) {
        alert(error.message || "Failed to delete staff.");
      }
    }
  };

  const filteredStaff = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.email?.toLowerCase().includes(q) ||
        String(s.phone || "").includes(searchTerm.trim()),
    );
  }, [staff, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedStaff = useMemo(
    () =>
      filteredStaff.slice(
        (safeCurrentPage - 1) * pageSize,
        safeCurrentPage * pageSize,
      ),
    [filteredStaff, safeCurrentPage, pageSize],
  );

  const handleToggleStatus = async (staffMember) => {
    try {
      await adminApi.updateStaff(staffMember._id, { isActive: !staffMember.isActive });
      fetchStaff();
    } catch (error) {
      alert(error.message || "Failed to update staff status.");
    }
  };

  return (
    <div className="flex flex-col">
      <Header title="Staff Management" subtitle="Manage dashboard operators" />
      <div className="flex-1 space-y-4 sm:space-y-6 p-4 sm:p-6">

        {message.text && (
          <div className={`p-4 rounded-lg border ${message.type === 'error' ? 'bg-destructive/10 text-destructive border-destructive/20' : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'}`}>
            {message.text}
          </div>
        )}

        <Card className="bg-card">
          <CardHeader className="flex flex-col gap-4 pb-4 px-4 sm:px-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
                <Shield className="h-5 w-5" />
                Staff Directory
              </CardTitle>

              <Dialog open={isModalOpen} onOpenChange={handleDialogOpenChange}>
              <DialogTrigger asChild>
                <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => openModal()}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Staff
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[450px]">
                <DialogHeader>
                  <DialogTitle>{currentStaff ? "Edit Staff" : "Add New Staff"}</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Name</Label>
                    <Input id="name" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input id="email" type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone</Label>
                    <Input id="phone" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Password {currentStaff && <span className="text-muted-foreground text-xs">(Leave blank to keep current)</span>}</Label>
                    <Input id="password" type="password" value={formData.password} onChange={e => setFormData({...formData, password: e.target.value})} required={!currentStaff} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="role">Role</Label>
                    <select 
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      value={formData.adminRole} 
                      onChange={e => setFormData({...formData, adminRole: e.target.value})}
                    >
                      <option value="staff">Staff</option>
                      <option value="superadmin">Superadmin</option>
                    </select>
                  </div>
                  <div className="flex flex-row items-center justify-between rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label>Login Access</Label>
                      <p className="text-xs text-muted-foreground">Allow user to log in to dashboard</p>
                    </div>
                    <Switch checked={formData.isActive} onCheckedChange={c => setFormData({...formData, isActive: c})} />
                  </div>
                  <RidePlanPermissionFields value={formData.ridePlanPermissions || []} disabled={actionLoading || formData.adminRole === "superadmin"} onChange={(ridePlanPermissions) => setFormData((old) => ({ ...old, ridePlanPermissions }))} />
                  <div className="flex justify-end gap-3 mt-6">
                    <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>Cancel</Button>
                    <Button type="submit" disabled={actionLoading}>
                      {actionLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      {currentStaff ? "Update" : "Create"}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
            </div>

            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by name, email, or phone..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
          </CardHeader>
          <CardContent className="p-0 sm:p-6">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                       <TableCell colSpan={5} className="h-24 text-center">
                          <Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" />
                       </TableCell>
                    </TableRow>
                  ) : staff.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        No staff members found.
                      </TableCell>
                    </TableRow>
                  ) : filteredStaff.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        No staff match the current search.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedStaff.map(s => (
                      <TableRow key={s._id}>
                        <TableCell className="font-medium">{s.name}</TableCell>
                        <TableCell className="max-w-[150px] truncate">{s.email}</TableCell>
                        <TableCell>
                          <Badge variant={s.adminRole === 'superadmin' ? "default" : "secondary"}>
                            {s.adminRole}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Switch disabled={s.adminRole === 'superadmin'} checked={s.isActive} onCheckedChange={() => handleToggleStatus(s)} />
                            <span className="hidden sm:inline text-sm font-medium">
                              {s.isActive ? "Allowed" : "Blocked"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button disabled={s.adminRole === 'superadmin'} variant="ghost" size="icon" className="h-8 w-8" onClick={() => openModal(s)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button disabled={s.adminRole === 'superadmin'} variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => handleDelete(s._id)}>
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

            <div className="px-4 pb-4 sm:px-6">
              <DataTablePagination
                totalItems={filteredStaff.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="staff"
                loading={loading}
                hidden={loading || filteredStaff.length === 0}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
