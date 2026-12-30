import { Link } from "react-router-dom"
import {
  BadgePercent,
  ChevronDown,
  ChevronUp,
  Smartphone,
  Mail,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

const actionCards = [
  {
    title: "Website Enquiries",
    href: "/dashboard/contact-queries?source=website",
    icon: Mail,
    countKey: "contactLeads",
    caption: "Website contact page",
    accentClass: "bg-primary/10 text-primary",
  },
  {
    title: "Passenger App Reports",
    href: "/dashboard/contact-queries?source=app",
    icon: Smartphone,
    countKey: "appReports",
    caption: "In-app help & reports",
    accentClass: "bg-seat-seater/10 text-seat-seater",
  },
  {
    title: "Offers",
    href: "/dashboard/offers",
    icon: BadgePercent,
    countKey: "offers",
    caption: "Promo campaigns",
    accentClass: "bg-chart-4/10 text-chart-4",
  },
]

export function DashboardActionCards({ stats, open, onToggle }) {
  const engagement = stats?.engagement || {}

  return (
    <Card className="overflow-hidden border-border/80 bg-card">
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Quick Actions
            </p>
            <h2 className="text-xl font-bold text-foreground">
              Leads, support, and campaigns
            </h2>
          </div>
          <Button type="button" variant="outline" onClick={onToggle}>
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {open ? "Hide Cards" : "Open Cards"}
          </Button>
        </div>

        {open ? (
          <div className="grid gap-4 md:grid-cols-3">
            {actionCards.map((card) => {
              const Icon = card.icon
              const count = Number(engagement[card.countKey] || 0)

              return (
                <Link
                  key={card.href}
                  to={card.href}
                  className="group rounded-xl border border-border bg-background p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">
                        {card.caption}
                      </p>
                      <p className="mt-2 text-2xl font-bold text-foreground">
                        {count.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div className={`rounded-lg p-3 ${card.accentClass}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                  </div>
                  <p className="mt-5 text-sm font-semibold text-foreground group-hover:text-primary">
                    {card.title}
                  </p>
                </Link>
              )
            })}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
