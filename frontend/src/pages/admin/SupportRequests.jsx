import { useCallback, useEffect, useState } from "react"
import { toast } from "react-hot-toast"
import { Eye, Filter, LifeBuoy, Search } from "lucide-react"
import { Header } from "@/components/dashboard/Header"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { SupportRequestDetailsDialog } from "@/components/dashboard/SupportRequestDetailsDialog"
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
import { adminApi } from "@/lib/api"
import {
  SUPPORT_REQUEST_STATUS,
  SUPPORT_REQUEST_STATUS_LABELS,
} from "@/constants/support"

const ALL_STATUS = "ALL"
const SEARCH_DEBOUNCE_MS = 400

const formatDate = (value) => {
  if (!value) return "-"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "-"
  return date.toLocaleString("en-IN")
}

const formatAmount = (value) => `Rs. ${Number(value || 0).toLocaleString("en-IN")}`

const stopName = (stop) => stop?.displayStopName || stop?.name || stop?.stopName || stop?.city || "-"

export default function SupportRequests() {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState(ALL_STATUS)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  })
  const [selectedRequest, setSelectedRequest] = useState(null)
  const [statusUpdatingId, setStatusUpdatingId] = useState(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim())
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [searchTerm])

  const fetchRequests = useCallback(async () => {
    try {
      setLoading(true)
      const response = await adminApi.getSupportRequests({
        page: currentPage,
        limit: pageSize,
        search: debouncedSearch,
        status: statusFilter === ALL_STATUS ? "" : statusFilter,
      })

      if (!response?.success) {
        throw new Error(response?.message || "Failed to fetch support requests")
      }

      const nextPagination = response.pagination || {
        page: 1,
        limit: pageSize,
        total: 0,
        totalPages: 1,
      }
      setRequests(Array.isArray(response.data) ? response.data : [])
      setPagination(nextPagination)
      if (Number(nextPagination.page) !== currentPage) {
        setCurrentPage(Number(nextPagination.page) || 1)
      }
    } catch (error) {
      toast.error(error?.message || "Failed to fetch support requests")
    } finally {
      setLoading(false)
    }
  }, [currentPage, pageSize, debouncedSearch, statusFilter])

  useEffect(() => {
    setCurrentPage(1)
  }, [debouncedSearch, statusFilter, pageSize])

  useEffect(() => {
    fetchRequests()
  }, [fetchRequests])

  const handleRequestUpdated = useCallback((updated) => {
    if (!updated?._id) return
    setSelectedRequest(updated)
    setRequests((prev) => prev.map((r) => (r._id === updated._id ? updated : r)))
  }, [])

  const handleRowStatusChange = useCallback(
    async (request, nextStatus) => {
      if (!request?._id || nextStatus === request.status) return
      try {
        setStatusUpdatingId(request._id)
        const res = await adminApi.updateSupportRequestStatus(request._id, {
          status: nextStatus,
        })
        if (!res?.success) {
          throw new Error(res?.message || "Could not update status")
        }
        toast.success("Status updated")
        setRequests((prev) => prev.map((r) => (r._id === request._id ? res.data : r)))
        setSelectedRequest((prev) => (prev?._id === request._id ? res.data : prev))
      } catch (err) {
        toast.error(err?.message || "Update failed")
      } finally {
        setStatusUpdatingId(null)
      }
    },
    [],
  )

  const total = Number(pagination.total) || 0
  const totalPages = Math.max(Number(pagination.totalPages) || 1, 1)
  const page = Math.min(Math.max(Number(pagination.page) || 1, 1), totalPages)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header
        title="Need Help & Support"
        subtitle="Payment-linked passenger support requests"
      />

      <div className="flex-1 space-y-5 p-4 sm:p-6">
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="space-y-1 pb-4">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <Filter className="h-4 w-4 text-muted-foreground" />
              Filters & search
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Search by payment ID, order ID, phone, PNR, route, driver, message, or Mongo IDs.
            </p>
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:gap-6">
              <div className="min-w-0 flex-1 space-y-2">
                <Label htmlFor="support-search" className="text-xs font-medium text-muted-foreground">
                  Search
                </Label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="support-search"
                    placeholder="Payment ID, phone, PNR, transaction ID..."
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
              <div className="w-full space-y-2 lg:w-56 lg:shrink-0">
                <Label htmlFor="support-status" className="text-xs font-medium text-muted-foreground">
                  Status
                </Label>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger id="support-status" className="w-full">
                    <SelectValue placeholder="Filter status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_STATUS}>All status</SelectItem>
                    {Object.values(SUPPORT_REQUEST_STATUS).map((status) => (
                      <SelectItem key={status} value={status}>
                        {SUPPORT_REQUEST_STATUS_LABELS[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <LifeBuoy className="h-5 w-5" />
              Support requests
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Desktop table */}
            <div className="hidden overflow-x-auto rounded-lg border border-border/60 md:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="whitespace-nowrap">Passenger</TableHead>
                    <TableHead className="whitespace-nowrap">Subject</TableHead>
                    <TableHead className="whitespace-nowrap">Payment</TableHead>
                    <TableHead className="min-w-[140px]">Trip</TableHead>
                    <TableHead className="whitespace-nowrap">Driver</TableHead>
                    <TableHead className="whitespace-nowrap">Amount</TableHead>
                    <TableHead className="min-w-[160px] whitespace-nowrap">Status</TableHead>
                    <TableHead className="whitespace-nowrap">Submitted</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={9} className="h-24 text-center">
                        <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                      </TableCell>
                    </TableRow>
                  ) : requests.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                        No support requests found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    requests.map((request) => (
                      <TableRow key={request._id}>
                        <TableCell>
                          <p className="font-medium">{request.passengerSnapshot?.name || "-"}</p>
                          <p className="text-xs text-muted-foreground">
                            {request.passengerSnapshot?.phone || "-"}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-[160px]">
                          <p className="line-clamp-2 text-sm">{request.subject || "-"}</p>
                        </TableCell>
                        <TableCell className="max-w-48">
                          <p className="truncate font-mono text-xs">
                            {request.paymentSnapshot?.providerTransactionId ||
                              request.paymentSnapshot?.merchantTransactionId ||
                              request.paymentSnapshot?.transactionId}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-56">
                          <p className="truncate font-medium">
                            {request.tripSnapshot?.routeName || "-"}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {stopName(request.tripSnapshot?.source)} →{" "}
                            {stopName(request.tripSnapshot?.destination)}
                          </p>
                        </TableCell>
                        <TableCell>{request.tripSnapshot?.driver?.name || "-"}</TableCell>
                        <TableCell>{formatAmount(request.paymentSnapshot?.amount)}</TableCell>
                        <TableCell className="align-middle">
                          <Select
                            value={request.status}
                            disabled={statusUpdatingId === request._id}
                            onValueChange={(value) => handleRowStatusChange(request, value)}
                          >
                            <SelectTrigger className="h-9 w-full min-w-[140px] max-w-[180px] bg-background text-left text-sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Object.values(SUPPORT_REQUEST_STATUS).map((s) => (
                                <SelectItem key={s} value={s}>
                                  {SUPPORT_REQUEST_STATUS_LABELS[s]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(request.createdAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setSelectedRequest(request)}
                            aria-label="View details"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile cards */}
            <div className="space-y-3 md:hidden">
              {loading ? (
                <div className="flex justify-center py-12">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                </div>
              ) : requests.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No support requests found.
                </p>
              ) : (
                requests.map((request) => (
                  <div
                    key={request._id}
                    className="rounded-lg border border-border bg-card p-4 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground">
                          {request.passengerSnapshot?.name || "—"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {request.passengerSnapshot?.phone || "—"}
                        </p>
                      </div>
                      <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[180px]">
                        <Label className="text-[11px] text-muted-foreground">Status</Label>
                        <Select
                          value={request.status}
                          disabled={statusUpdatingId === request._id}
                          onValueChange={(value) => handleRowStatusChange(request, value)}
                        >
                          <SelectTrigger className="h-9 w-full bg-background">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.values(SUPPORT_REQUEST_STATUS).map((s) => (
                              <SelectItem key={s} value={s}>
                                {SUPPORT_REQUEST_STATUS_LABELS[s]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">
                      {request.subject || "Support request"}
                    </p>
                    <p className="mt-1 truncate font-mono text-[11px] text-foreground">
                      {request.paymentSnapshot?.providerTransactionId ||
                        request.paymentSnapshot?.merchantTransactionId ||
                        request.paymentSnapshot?.transactionId ||
                        "—"}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                      <span className="truncate">
                        {request.tripSnapshot?.routeName || "—"} ·{" "}
                        {formatAmount(request.paymentSnapshot?.amount)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setSelectedRequest(request)}
                      >
                        <Eye className="mr-1.5 h-3.5 w-3.5" />
                        View
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <DataTablePagination
              totalItems={total}
              currentPage={page}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="support requests"
              loading={loading}
              totalPages={totalPages}
              hidden={loading || total === 0}
            />
          </CardContent>
        </Card>
      </div>

      <SupportRequestDetailsDialog
        request={selectedRequest}
        onClose={() => setSelectedRequest(null)}
        onRequestUpdated={handleRequestUpdated}
      />
    </div>
  )
}
