import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { toast } from "react-hot-toast"
import { adminApi } from "@/lib/api"
import { Header } from "@/components/dashboard/Header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Mail, Search, Eye, Trash2, Globe, Smartphone } from "lucide-react"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"

const SOURCE_TABS = [
  { key: "all", label: "All", icon: Mail },
  { key: "website", label: "Website", icon: Globe },
  { key: "app", label: "Passenger App", icon: Smartphone },
]

const normalizeSource = (value) =>
  ["website", "app"].includes(value) ? value : "all"

function SourceBadge({ source }) {
  const isApp = source === "app"
  const Icon = isApp ? Smartphone : Globe
  return (
    <Badge
      variant="outline"
      className={
        isApp
          ? "gap-1 border-seat-seater/30 bg-seat-seater/10 text-seat-seater"
          : "gap-1 border-primary/30 bg-primary/10 text-primary"
      }
    >
      <Icon className="h-3 w-3" />
      {isApp ? "App" : "Website"}
    </Badge>
  )
}

export default function ContactInquiries() {
  const [searchParams, setSearchParams] = useSearchParams()
  const sourceFilter = normalizeSource(searchParams.get("source"))

  const [inquiries, setInquiries] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  })

  const [selectedInquiry, setSelectedInquiry] = useState(null)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, pageSize, sourceFilter])

  useEffect(() => {
    fetchInquiries()
  }, [currentPage, pageSize, searchTerm, sourceFilter])

  const handleSourceChange = (key) => {
    const next = new URLSearchParams(searchParams)
    if (key === "all") next.delete("source")
    else next.set("source", key)
    setSearchParams(next)
  }

  const fetchInquiries = async () => {
    try {
      setLoading(true)
      const response = await adminApi.getContactInquiries({
        page: currentPage,
        limit: pageSize,
        search: searchTerm.trim(),
        source: sourceFilter === "all" ? "" : sourceFilter,
      })

      if (response.success) {
        const nextPagination = response.pagination || {
          page: 1,
          limit: pageSize,
          total: 0,
          totalPages: 1,
        }

        setInquiries(response.data || [])
        setPagination(nextPagination)

        if (Number(nextPagination.page) !== currentPage) {
          setCurrentPage(Number(nextPagination.page) || 1)
        }
      }
    } catch (error) {
      console.error("Error fetching contact inquiries:", error)
      toast.error(error?.message || "Failed to fetch contact inquiries")
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteInquiry = async (id) => {
    const confirmed = window.confirm("Are you sure you want to delete this inquiry?")
    if (!confirmed) return

    try {
      const response = await adminApi.deleteContactInquiry(id)
      if (response.success) {
        toast.success("Contact inquiry deleted successfully")
        fetchInquiries()
      }
    } catch (error) {
      console.error("Error deleting contact inquiry:", error)
      toast.error(error?.message || "Failed to delete inquiry")
    }
  }

  const openPreview = (inquiry) => {
    setSelectedInquiry(inquiry)
    setIsPreviewOpen(true)
  }

  const total = Number(pagination.total) || 0
  const totalPages = Math.max(Number(pagination.totalPages) || 1, 1)
  const safeCurrentPage = Math.min(Math.max(Number(pagination.page) || 1, 1), totalPages)
  const hasData = useMemo(() => inquiries.length > 0, [inquiries])
  const formatSubmittedAt = (dateValue) => new Date(dateValue).toLocaleString()

  const activeTab = SOURCE_TABS.find((tab) => tab.key === sourceFilter) || SOURCE_TABS[0]
  const pageTitle =
    sourceFilter === "app"
      ? "Passenger App Reports"
      : sourceFilter === "website"
        ? "Website Enquiries"
        : "Contact Inquiries"
  const pageSubtitle =
    sourceFilter === "app"
      ? "Help & report messages submitted from the passenger mobile app"
      : sourceFilter === "website"
        ? "Enquiries submitted from the website contact page"
        : "All contact submissions from the website and the passenger app"

  return (
    <div className="flex flex-col">
      <Header title={pageTitle} subtitle={pageSubtitle} />

      <div className="flex-1 space-y-6 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name, email, subject..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-muted/40 p-1">
            {SOURCE_TABS.map((tab) => {
              const TabIcon = tab.icon
              const active = tab.key === sourceFilter
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleSourceChange(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <TabIcon className="h-4 w-4" />
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>

        <Card className="bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <activeTab.icon className="h-5 w-5" />
              {activeTab.key === "all" ? "Contact Leads" : activeTab.label}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 md:hidden">
              {loading ? (
                <div className="flex h-24 items-center justify-center">
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                </div>
              ) : !hasData ? (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No contact inquiries found.
                </div>
              ) : (
                inquiries.map((inquiry) => (
                  <Card key={inquiry._id} className="border-border/80 shadow-sm">
                    <CardContent className="space-y-4 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-foreground wrap-break-word">{inquiry.name}</p>
                            <SourceBadge source={inquiry.source} />
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground break-all">{inquiry.email}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => openPreview(inquiry)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => handleDeleteInquiry(inquiry._id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-2 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Phone</span>
                          <span className="font-medium break-all text-right">{inquiry.phone}</span>
                        </div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="pt-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Subject</span>
                          <Badge variant="outline" className="max-w-[65%] justify-end truncate">
                            {inquiry.subject}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Submitted: {formatSubmittedAt(inquiry.createdAt)}
                        </div>
                      </div>

                      <div className="rounded-md border border-border bg-muted/40 p-3">
                        <p className="text-sm wrap-break-word text-foreground">
                          {inquiry.message?.trim() || "No message provided"}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>

            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Message</TableHead>
                    <TableHead>Submitted At</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={8} className="h-24 text-center">
                        <div className="flex justify-center">
                          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : !hasData ? (
                    <TableRow>
                      <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                        No contact inquiries found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    inquiries.map((inquiry) => (
                      <TableRow key={inquiry._id}>
                        <TableCell className="max-w-45 truncate font-medium">{inquiry.name}</TableCell>
                        <TableCell><SourceBadge source={inquiry.source} /></TableCell>
                        <TableCell className="max-w-60 truncate">{inquiry.email}</TableCell>
                        <TableCell>{inquiry.phone}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="max-w-45 truncate">
                            {inquiry.subject}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-65 truncate text-sm text-muted-foreground">
                          {inquiry.message}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatSubmittedAt(inquiry.createdAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => openPreview(inquiry)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => handleDeleteInquiry(inquiry._id)}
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
              totalItems={total}
              currentPage={safeCurrentPage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="inquiries"
              loading={loading}
              totalPages={totalPages}
              hidden={loading || total === 0}
            />
          </CardContent>
        </Card>
      </div>

      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="max-h-[88vh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Contact Inquiry Details</DialogTitle>
          </DialogHeader>

          {selectedInquiry && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-md border border-border bg-muted/20 p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Name</p>
                  <p className="mt-1 font-medium wrap-break-word text-foreground">{selectedInquiry.name}</p>
                </div>
                <div className="rounded-md border border-border bg-muted/20 p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Phone</p>
                  <p className="mt-1 font-medium break-all text-foreground">{selectedInquiry.phone}</p>
                </div>
                <div className="rounded-md border border-border bg-muted/20 p-3 md:col-span-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Source</p>
                  <div className="mt-1"><SourceBadge source={selectedInquiry.source} /></div>
                </div>
                <div className="rounded-md border border-border bg-muted/20 p-3 md:col-span-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Email</p>
                  <p className="mt-1 font-medium break-all text-foreground">{selectedInquiry.email}</p>
                </div>
                <div className="rounded-md border border-border bg-muted/20 p-3 md:col-span-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Submitted</p>
                  <p className="mt-1 font-medium text-foreground">{formatSubmittedAt(selectedInquiry.createdAt)}</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Subject</p>
                <p className="mt-1 font-medium wrap-break-word text-foreground">{selectedInquiry.subject}</p>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Message</p>
                <div className="mt-2 rounded-md border border-border bg-muted/40 p-4">
                  <p className="text-sm whitespace-pre-wrap wrap-break-word text-foreground">
                    {selectedInquiry.message?.trim() || "No message provided"}
                  </p>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
