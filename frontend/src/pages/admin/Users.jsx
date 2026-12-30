import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Mail, MapPin, Phone } from "lucide-react"
import toast from "react-hot-toast"
import { Header } from "@/components/dashboard/Header"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { adminApi, toPublicAssetUrl } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { LoadingSpinner } from "@/common/components/LoadingSpinner"
import { balanceAmount, UserPlanBalances } from "./users/UserPlanBalances"
import { WalletSettlementDialog } from "./users/WalletSettlementDialog"
import { PlanSettlementDialog } from "./users/PlanSettlementDialog"
import { UserFilters } from "./users/UserFilters"
import { UserSummaryCards } from "./users/UserSummaryCards"
import { useSettlementReport } from "./users/useSettlementReport"
import { currentMonth, currentPlans, DEFAULT_FILTERS, filterUsers, summarizeUsers } from "./users/userFilterUtils"

const statusStyles = {
  active: "border-seat-seater/20 bg-seat-seater/10 text-seat-seater",
  inactive: "border-muted bg-muted text-muted-foreground",
}

const initials = (name) => String(name || "User")
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0])
  .join("")
  .toUpperCase()

const joinedDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
}

export default function Users() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState({ ...DEFAULT_FILTERS })
  const [month, setMonth] = useState(currentMonth)
  const [reportRevision, setReportRevision] = useState(0)
  const report = useSettlementReport(month, reportRevision)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [canSettle, setCanSettle] = useState(false), [walletUserId, setWalletUserId] = useState(null)
  const [planPayment, setPlanPayment] = useState(null)
  const mounted = useRef(false)
  const fetching = useRef(false)

  const loadUsers = useCallback(async () => {
    if (fetching.current) return
    fetching.current = true
    setLoading(true)
    try {
      const response = await adminApi.getAllPassengers()
      if (!response.success) throw new Error(response.message || "Users could not be loaded.")
      if (mounted.current) {
        setUsers(Array.isArray(response.data) ? response.data : [])
        setCanSettle(response.permissions?.walletSettlement === true)
      }
    } catch (error) {
      if (mounted.current) toast.error(error.message || "Users could not be loaded.")
    } finally {
      fetching.current = false
      if (mounted.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    void loadUsers()
    return () => { mounted.current = false }
  }, [loadUsers])

  useEffect(() => setPage(1), [filters, month, pageSize])
  const reportRows = useMemo(() => new Map((report.data?.passengers || []).map(row => [row.userId, row])), [report.data])
  const filtered = useMemo(() => filterUsers(users.map(user => ({ ...user, periodSettlements: reportRows.get(user._id) })), filters), [filters, users, reportRows])
  const summary = useMemo(() => summarizeUsers(filtered), [filtered])
  const options = useMemo(() => ({
    cities: [...new Map(users.filter(user => user.city?.trim()).map(user => [`city:${user.city.trim().toLowerCase()}`, user.city.trim()])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    planNames: [...new Set(users.flatMap(user => currentPlans(user).map(plan => plan.name)))].filter(Boolean).sort().map(name => [`plan:${name}`, name]),
  }), [users])
  const refreshReport = useCallback(() => setReportRevision(value => value + 1), [])
  const refresh = useCallback(() => { void loadUsers(); refreshReport() }, [loadUsers, refreshReport])
  const tableLoading = loading || filters.payment !== 'all' && !report.data
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const walletUser = users.find(user => user._id === walletUserId)
  const planUser = users.find(user => user._id === planPayment?.userId)
  const openPlanPayment = useCallback((user, planId = '') => setPlanPayment({ userId: user._id, planId }), [])
  const planPaymentSaved = useCallback((id, result) => {
    if (mounted.current) setUsers(previous => previous.map(user => user._id === id ? { ...user, ridePlanSummary: result.ridePlanSummary, planSettlementSummary: result.planSettlementSummary } : user))
    refreshReport()
  }, [refreshReport])
  const paymentSaved = useCallback((id, result) => {
    if (mounted.current) setUsers(previous => previous.map(user => user._id === id ? { ...user, walletBalance: result.walletBalance, walletSettlementSummary: result.walletSettlementSummary } : user))
    refreshReport()
  }, [refreshReport])

  return (
    <div className="flex min-h-0 flex-col">
      <Header title="Users" subtitle="View registered passenger accounts" />
      <main className="flex-1 space-y-3 p-3 sm:p-4">
        <UserSummaryCards summary={summary} month={month} onMonthChange={setMonth} report={report} loading={loading} onRetry={refreshReport} awaitingPayments={filters.payment !== 'all' && !report.data} />
        <UserFilters filters={filters} onChange={setFilters} {...options} loading={loading} onRefresh={refresh} reportReady={Boolean(report.data)} />

        <Card className="gap-0 overflow-hidden rounded-2xl bg-card py-0">
          <CardHeader className="gap-0 border-b border-border px-4 pt-3 [.border-b]:pb-3"><CardTitle className="flex items-center justify-between text-lg"><span>Passenger users</span><Badge variant="outline">{tableLoading ? '…' : filtered.length} users</Badge></CardTitle></CardHeader>
          <CardContent className="p-3 sm:p-4">
            <div className="overflow-x-auto">
              <Table className="min-w-[1520px]">
                <TableHeader><TableRow><TableHead>User</TableHead><TableHead>Contact</TableHead><TableHead>City</TableHead><TableHead>Bookings</TableHead><TableHead>Wallet</TableHead><TableHead>Paid externally · all time</TableHead><TableHead>Plan purchases · all time</TableHead><TableHead>Unused plan value</TableHead><TableHead>Combined value</TableHead><TableHead>Joined</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>
                  {tableLoading ? <TableRow><TableCell colSpan={11} className="text-center">{report.error && !loading ? <p className="py-6 text-muted-foreground">Retry payment totals or reset the payment filter to view users.</p> : <LoadingSpinner label="Loading users…" />}</TableCell></TableRow>
                    : visible.length === 0 ? <TableRow><TableCell colSpan={11} className="h-24 text-center text-muted-foreground">No users found.</TableCell></TableRow>
                    : visible.map((user) => {
                      const active = user.isActive !== false
                      return <TableRow key={user._id}>
                        <TableCell><div className="flex items-center gap-3"><Avatar className="h-9 w-9"><AvatarImage src={toPublicAssetUrl(user.profilePhoto)} alt={`${user.name || "Passenger"} profile`} className="object-cover" /><AvatarFallback className="bg-primary text-primary-foreground">{initials(user.name)}</AvatarFallback></Avatar><span className="font-semibold">{user.name || "Unnamed user"}</span></div></TableCell>
                        <TableCell><div className="space-y-1"><div className="flex items-center gap-1.5 text-sm"><Phone className="h-3.5 w-3 text-muted-foreground" />{user.phone || "—"}</div><div className="flex items-center gap-1.5 text-sm text-muted-foreground"><Mail className="h-3.5 w-3" />{user.email || "No email"}</div></div></TableCell>
                        <TableCell><span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3 text-muted-foreground" />{user.city || "—"}</span></TableCell>
                        <TableCell className="font-semibold">{Number(user.bookingCount || 0).toLocaleString("en-IN")}</TableCell>
                        <TableCell><p className="font-semibold tabular-nums">{balanceAmount(user.walletBalance == null ? null : Math.round(user.walletBalance * 100))}</p>{canSettle && Number(user.walletBalance) > 0 && <Button variant="link" className="h-auto p-0 text-xs" onClick={() => setWalletUserId(user._id)} aria-label={`Record payment for ${user.name || 'passenger'}`}>Record payment</Button>}</TableCell>
                        <TableCell><p className="font-semibold tabular-nums">{balanceAmount((user.walletSettlementSummary?.amountPaise || 0) + (user.planSettlementSummary?.amountPaise || 0))}</p>{canSettle && user.walletSettlementSummary?.count > 0 && <Button variant="link" className="block h-auto p-0 text-xs" onClick={() => setWalletUserId(user._id)} aria-label={`View wallet payments for ${user.name || 'passenger'}`}>{user.walletSettlementSummary.count} wallet payments · History</Button>}{canSettle && user.planSettlementSummary?.count > 0 && <Button variant="link" className="block h-auto p-0 text-xs" onClick={() => openPlanPayment(user)} aria-label={`View plan payments for ${user.name || 'passenger'}`}>{user.planSettlementSummary.count} plan payments · History</Button>}</TableCell>
                        <TableCell>{user.planPurchaseSummary?.count > 0 ? <div className="space-y-1 text-xs text-muted-foreground"><p className="text-sm font-semibold text-foreground">{user.planPurchaseSummary.count} {user.planPurchaseSummary.count === 1 ? 'purchase' : 'purchases'}</p><p>Highest {balanceAmount(user.planPurchaseSummary.highestAmountPaise)}</p><p>Latest {joinedDate(user.planPurchaseSummary.latestPurchasedAt)}</p></div> : <span className="text-xs text-muted-foreground">No paid plan purchases</span>}</TableCell>
                        <TableCell><UserPlanBalances user={user} canSettle={canSettle} onRecordPayment={openPlanPayment} /></TableCell>
                        <TableCell className="font-semibold tabular-nums">{balanceAmount(user.walletBalance == null || !user.ridePlanSummary || user.ridePlanSummary.reviewRequired ? null : Math.round(user.walletBalance * 100) + user.ridePlanSummary.remainingValuePaise)}</TableCell>
                        <TableCell>{joinedDate(user.createdAt)}</TableCell>
                        <TableCell><Badge variant="outline" className={active ? statusStyles.active : statusStyles.inactive}>{active ? "Active" : "Inactive"}</Badge></TableCell>
                      </TableRow>
                    })}
                </TableBody>
              </Table>
            </div>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">Plan values cover current paid packs and Flexi passes, including reserved rides. Refunded amounts are excluded. These values are for manual review; existing refund rules apply.</p>
            <DataTablePagination totalItems={filtered.length} currentPage={safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="users" loading={tableLoading} hidden={tableLoading || filtered.length === 0} />
          </CardContent>
        </Card>
      </main>
      {canSettle && walletUser && <WalletSettlementDialog key={walletUser._id} user={walletUser} onClose={() => setWalletUserId(null)} onSaved={paymentSaved} />}
      {canSettle && planUser && <PlanSettlementDialog key={`${planUser._id}:${planPayment.planId}`} user={planUser} initialPlanId={planPayment.planId} onClose={() => setPlanPayment(null)} onSaved={planPaymentSaved} />}
    </div>
  )
}
