import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "react-hot-toast"
import { adminApi } from "@/lib/api"
import { Header } from "@/components/dashboard/Header"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { RotateCw, Search } from "lucide-react"
import { cn } from "@/lib/utils"
import { Link } from "react-router-dom"
import { PaymentSummaryCards } from "./payments/PaymentSummaryCards"
import { PaymentTransactionsTable } from "./payments/PaymentTransactionsTable"
import { PaymentRefundDialog } from "./payments/PaymentRefundDialog"
import { REFUND_STATUS, getRefundFeedback, isRefundProcessing } from "./payments/paymentConstants"

export default function PaymentManagement() {
  const [transactions, setTransactions] = useState([])
  const [summary, setSummary] = useState({
    totalRevenue: 0,
    todayRevenue: 0,
    pendingRefunds: 0,
    failedRefunds: 0,
  })
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [showRefundModal, setShowRefundModal] = useState(false)
  const [selectedTx, setSelectedTx] = useState(null)
  const [refunding, setRefunding] = useState(false)
  const refundInFlight = useRef(false)
  const fetchVersion = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 400)
    return () => clearTimeout(id)
  }, [searchTerm])

  const fetchTransactions = useCallback(async ({ background = false } = {}) => {
    const version = ++fetchVersion.current
    if (!background) setLoading(true)
    try {
      const params = { page: String(page), limit: String(pageSize) }
      if (debouncedSearch) params.search = debouncedSearch
      if (statusFilter !== "all") params.status = statusFilter
      const response = await adminApi.fetchTransactions(params)
      if (!response?.success) {
        throw new Error(response?.message || "Failed to fetch transactions")
      }
      if (version !== fetchVersion.current) return
      const payload = response.data || {}
      setTransactions(Array.isArray(payload.transactions) ? payload.transactions : [])
      if (payload.summary) {
        setSummary({
          totalRevenue: Number(payload.summary.totalRevenue) || 0,
          todayRevenue: Number(payload.summary.todayRevenue) || 0,
          pendingRefunds: Number(payload.summary.pendingRefunds) || 0,
          failedRefunds: Number(payload.summary.failedRefunds) || 0,
        })
      }
      const pag = payload.pagination || {}
      const t = Number(pag.total) || 0
      const pages = Math.max(1, Number(pag.pages) || 1)
      setTotal(t)
      setTotalPages(pages)
    } catch (err) {
      if (version === fetchVersion.current) toast.error(err.message || "Failed to fetch transactions", { id: "payments-refresh" })
    } finally {
      if (version === fetchVersion.current) setLoading(false)
    }
  }, [page, pageSize, debouncedSearch, statusFilter])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, statusFilter, pageSize])

  useEffect(() => {
    void fetchTransactions()
  }, [fetchTransactions])

  useEffect(() => {
    setPage((p) => Math.min(Math.max(1, p), totalPages))
  }, [totalPages])

  const hasOpenRefunds = transactions.some((transaction) =>
    isRefundProcessing(transaction.refundStatus) || transaction.refundStatus === REFUND_STATUS.FAILED || transaction.refundDeferred)
  useEffect(() => {
    if (!hasOpenRefunds) return
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void fetchTransactions({ background: true })
    }, 10000)
    return () => clearInterval(timer)
  }, [hasOpenRefunds, fetchTransactions])

  const handleRefund = async () => {
    if (!selectedTx || refundInFlight.current) return
    refundInFlight.current = true
    setRefunding(true)
    try {
      const response = await adminApi.processRefund(selectedTx._id)
      const feedback = getRefundFeedback(response)
      if (feedback.type === "error") toast.error(feedback.message)
      else if (feedback.type === "success") toast.success(feedback.message)
      else toast(feedback.message, { icon: "⏳", duration: 5000 })
      setShowRefundModal(false)
      setSelectedTx(null)
    } catch (err) {
      toast.error(err.message || "Refund failed")
    } finally {
      await fetchTransactions({ background: true })
      refundInFlight.current = false
      setRefunding(false)
    }
  }

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this transaction log?")) return
    try {
      await adminApi.deleteTransaction(id)
      toast.success("Transaction removed")
      fetchTransactions()
    } catch (err) {
      toast.error(err.message || "Delete failed")
    }
  }

  const safePage = Math.min(Math.max(1, page), totalPages)

  return (
    <div className="flex flex-col">
      <Header title="Payments" subtitle="Review transactions, revenue, and refunds" />

      <div className="flex-1 space-y-6 p-4 sm:p-6">
        <PaymentSummaryCards summary={summary} />
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4"><p className="min-w-0 flex-1 text-sm text-muted-foreground">Ride-pack purchases, reservation supplements and cancellation fees use distinct financial targets. Inspect original source allocations and reconcile V2 refunds through ride-plan finance operations. Collected pack cash is separate from payable driver earnings.</p><Button asChild variant="outline"><Link to="/dashboard/ride-plans/reports">Ride plan finance & refunds</Link></Button></div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by payment ID or order ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-10 pl-9"
            />
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-10 w-10 shrink-0"
              title="Refresh transactions"
              aria-label="Refresh transactions"
              disabled={loading}
              onClick={() => void fetchTransactions()}
            >
              <RotateCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </Button>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-10 w-full sm:w-44">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="success">Success</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
                <SelectItem value="refunded">Refunded</SelectItem>
                <SelectItem value="partial_refund">Partially refunded</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Card className="border-border bg-card">
          <CardContent className="p-0 sm:p-6">
            <PaymentTransactionsTable transactions={transactions} loading={loading} onDelete={handleDelete}
              onRefund={(transaction) => { setSelectedTx(transaction); setShowRefundModal(true) }} />

            <div className="px-4 pb-4 sm:px-6">
              <DataTablePagination
                totalItems={total}
                currentPage={safePage}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                itemLabel="transactions"
                loading={loading}
                totalPages={totalPages}
                hidden={loading || total === 0}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <PaymentRefundDialog open={showRefundModal} onOpenChange={setShowRefundModal}
        transaction={selectedTx} submitting={refunding} onConfirm={handleRefund} />
    </div>
  )
}
