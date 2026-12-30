import { useCallback, useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { CircleCheckBig, IndianRupee, Search, Ticket, UsersRound } from "lucide-react"
import { adminApi } from "@/lib/api"
import { Header } from "@/components/dashboard/Header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DataTablePagination } from "@/components/dashboard/DataTablePagination"
import { BookingDetailsDialog } from "./bookings/BookingDetailsDialog"
import { BookingList } from "./bookings/BookingList"
import {
  BOOKING_STATUS,
  BOOKING_STATUS_OPTIONS,
  PAYMENT_STATUS,
  PAYMENT_STATUS_OPTIONS,
} from "./bookings/bookingConstants"
import { formatCurrency, normalizeStatus } from "./bookings/bookingUtils"

function SummaryCard({ icon: Icon, label, value, note }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-xs">{label}</p>
          <p className="mt-1 truncate text-lg font-black text-foreground sm:text-2xl">{value}</p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground sm:text-xs">{note}</p>
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:h-10 sm:w-10 sm:rounded-2xl">
          <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
        </span>
      </div>
    </div>
  )
}

export default function Bookings() {
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState(BOOKING_STATUS.ALL)
  const [paymentFilter, setPaymentFilter] = useState(PAYMENT_STATUS.ALL)
  const [selectedBooking, setSelectedBooking] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  useEffect(() => {
    let active = true
    const loadBookings = async () => {
      try {
        setLoading(true)
        const response = await adminApi.getAllBookings()
        if (active && response.success) {
          setBookings(Array.isArray(response.data) ? response.data : [])
        }
      } catch (error) {
        if (active) toast.error(error.message || "Bookings could not be loaded. Please try again.")
      } finally {
        if (active) setLoading(false)
      }
    }
    loadBookings()
    return () => { active = false }
  }, [])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, statusFilter, paymentFilter, pageSize])

  const filteredBookings = useMemo(() => {
    const query = searchTerm.trim().toLowerCase()
    return bookings.filter((booking) => {
      const customer = booking.customerId || {}
      const matchesSearch = !query || [booking.pnrNumber, customer.name, customer.phone]
        .some((value) => String(value || "").toLowerCase().includes(query))
      const matchesStatus = statusFilter === BOOKING_STATUS.ALL || normalizeStatus(booking.bookingStatus) === statusFilter
      const matchesPayment = paymentFilter === PAYMENT_STATUS.ALL || normalizeStatus(booking.paymentStatus) === paymentFilter
      return matchesSearch && matchesStatus && matchesPayment
    })
  }, [bookings, searchTerm, statusFilter, paymentFilter])

  const summary = useMemo(() => {
    const activeStatuses = [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.BOARDED]
    const confirmed = bookings.filter((booking) => activeStatuses.includes(normalizeStatus(booking.bookingStatus))).length
    const paid = bookings.filter((booking) => normalizeStatus(booking.paymentStatus) === PAYMENT_STATUS.COMPLETED)
    const revenue = paid.reduce((total, booking) => total + (Number(booking.totalAmount) || 0), 0)
    return { total: bookings.length, confirmed, revenue, passengers: bookings.reduce((total, booking) => total + Math.max(1, booking.seatNumbers?.length || 0), 0) }
  }, [bookings])

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, totalPages)
  const paginatedBookings = useMemo(
    () => filteredBookings.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize),
    [filteredBookings, safeCurrentPage, pageSize],
  )
  const hasFilters = Boolean(searchTerm.trim()) || statusFilter !== BOOKING_STATUS.ALL || paymentFilter !== PAYMENT_STATUS.ALL
  const viewBooking = useCallback((booking) => setSelectedBooking(booking), [])

  return (
    <div className="flex min-h-0 flex-col bg-gradient-to-b from-primary/5 via-background to-background">
      <Header title="Bookings" subtitle="Manage all bookings and reservations" />
      <main className="flex-1 space-y-4 p-3 sm:space-y-6 sm:p-6">
        <section className="grid grid-cols-2 gap-2.5 xl:grid-cols-4 xl:gap-4">
          <SummaryCard icon={Ticket} label="Total Bookings" value={summary.total.toLocaleString("en-IN")} note="All reservations" />
          <SummaryCard icon={CircleCheckBig} label="Confirmed" value={summary.confirmed.toLocaleString("en-IN")} note="Ready to travel" />
          <SummaryCard icon={UsersRound} label="Passengers" value={summary.passengers.toLocaleString("en-IN")} note="Booked seats" />
          <SummaryCard icon={IndianRupee} label="Paid Revenue" value={formatCurrency(summary.revenue)} note="Completed payments" />
        </section>

        <Card className="rounded-2xl border-border bg-card/95 shadow-sm">
          <CardContent className="p-3 sm:p-4">
            <div className="grid gap-3 lg:grid-cols-[minmax(260px,1fr)_180px_180px]">
              <label className="relative block">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search bookings" placeholder="Search by PNR, passenger or phone" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} className="h-11 rounded-xl bg-background pl-10" />
              </label>
              <Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger className="h-11 w-full rounded-xl"><SelectValue /></SelectTrigger><SelectContent>{BOOKING_STATUS_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select>
              <Select value={paymentFilter} onValueChange={setPaymentFilter}><SelectTrigger className="h-11 w-full rounded-xl"><SelectValue /></SelectTrigger><SelectContent>{PAYMENT_STATUS_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select>
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-3xl border-border bg-card shadow-sm">
          <CardHeader className="border-b border-border px-4 py-4 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-base font-black sm:text-xl"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Ticket className="h-4 w-4" /></span>All Bookings</CardTitle>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-bold text-muted-foreground">{filteredBookings.length} results</span>
            </div>
          </CardHeader>
          <CardContent className="p-3 sm:p-5">
            <BookingList bookings={paginatedBookings} loading={loading} hasFilters={hasFilters} onView={viewBooking} />
            <DataTablePagination totalItems={filteredBookings.length} currentPage={safeCurrentPage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="bookings" loading={loading} hidden={loading || filteredBookings.length === 0} />
          </CardContent>
        </Card>
      </main>

      <BookingDetailsDialog booking={selectedBooking} open={Boolean(selectedBooking)} onOpenChange={(open) => { if (!open) setSelectedBooking(null) }} />
    </div>
  )
}
