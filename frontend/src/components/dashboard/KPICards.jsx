import { Card, CardContent } from "@/components/ui/card"
import { IndianRupee, Ticket, Bus, Users, TrendingUp, TrendingDown } from "lucide-react"
import { cn } from "@/lib/utils"

function KPICard({ title, value, change, icon, iconBg }) {
  const hasChange = typeof change === "number"
  const isPositive = hasChange && change >= 0
  
  return (
    <Card className="bg-card">
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="mt-2 text-3xl font-bold text-foreground">{value}</p>
            {hasChange ? (
              <div className="mt-2 flex items-center gap-1">
                {isPositive ? (
                  <TrendingUp className="h-4 w-4 text-seat-seater" />
                ) : (
                  <TrendingDown className="h-4 w-4 text-destructive" />
                )}
                <span
                  className={cn(
                    "text-sm font-medium",
                    isPositive ? "text-seat-seater" : "text-destructive"
                  )}
                >
                  {isPositive ? "+" : ""}{change}%
                </span>
                <span className="text-sm text-muted-foreground">vs last week</span>
              </div>
            ) : null}
          </div>
          <div
            className={cn(
              "flex h-14 w-14 items-center justify-center rounded-xl",
              iconBg
            )}
          >
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function KPICards({ stats }) {
  const totalRevenue = Number(stats?.revenue?.total || 0)

  const kpis = [
    {
      title: "Total Revenue",
      value: `₹${totalRevenue.toLocaleString("en-IN")}`,
      icon: <IndianRupee className="h-6 w-6 text-primary-foreground" />,
      iconBg: "bg-primary",
    },
    {
      title: "Total Bookings",
      value: stats?.bookings?.total?.toLocaleString() || "0",
      icon: <Ticket className="h-6 w-6 text-white" />,
      iconBg: "bg-seat-seater",
    },
    {
      title: "Active Buses",
      value: stats?.buses?.active?.toLocaleString() || "0",
      icon: <Bus className="h-6 w-6 text-white" />,
      iconBg: "bg-seat-sleeper",
    },
    {
      title: "Available Drivers",
      value: stats?.drivers?.available?.toLocaleString() || "0",
      icon: <Users className="h-6 w-6 text-white" />,
      iconBg: "bg-chart-4",
    },
  ]

  return (
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
      {kpis.map((kpi) => (
        <KPICard key={kpi.title} {...kpi} />
      ))}
    </div>
  )
}
