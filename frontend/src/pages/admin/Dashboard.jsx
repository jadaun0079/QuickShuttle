import { useCallback, useEffect, useState } from "react"
import { Header } from "@/components/dashboard/Header"
import { KPICards } from "@/components/dashboard/KPICards"
import { BookingChart } from "@/components/dashboard/BookingChart"
import { RecentBookings } from "@/components/dashboard/RecentBookings"
import { DashboardActionCards } from "@/components/dashboard/DashboardActionCards"
import { adminApi } from "@/lib/api"

const DEFAULT_FILTERS = {
  trendRange: "week",
  paymentStatus: "all",
}

export default function Dashboard() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [actionsOpen, setActionsOpen] = useState(false)

  useEffect(() => {
    let cancelled = false

    const fetchDashboardData = async () => {
      try {
        setLoading(true)
        setError(null)
        const response = await adminApi.getDashboardStats(filters)
        if (!cancelled && response.success) {
          setStats(response.data)
        }
      } catch (err) {
        if (!cancelled) setError(err.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchDashboardData()

    return () => {
      cancelled = true
    }
  }, [filters])

  const handleFilterChange = useCallback((key, value) => {
    setFilters((current) => ({ ...current, [key]: value }))
  }, [])

  return (
    <div className="flex flex-col">
      <Header title="Dashboard" subtitle="Welcome back, Admin" />
      <div className="flex-1 space-y-6 p-4 sm:p-6">
        {loading ? (
          <div className="flex h-40 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
          </div>
        ) : error ? (
          <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
            Error loading dashboard data: {error}
          </div>
        ) : (
          <>
            <KPICards stats={stats} />
            <DashboardActionCards
              stats={stats}
              open={actionsOpen}
              onToggle={() => setActionsOpen((current) => !current)}
            />
            <div className="grid gap-6 xl:grid-cols-5">
              <div className="xl:col-span-3">
                <BookingChart
                  filters={filters}
                  trend={stats?.trend}
                  payments={stats?.payments}
                  onFilterChange={handleFilterChange}
                />
              </div>
              <div className="xl:col-span-2">
                <RecentBookings />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
