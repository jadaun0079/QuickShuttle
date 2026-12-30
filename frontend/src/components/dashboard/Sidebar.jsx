import { Link, useLocation, useNavigate } from "react-router-dom"
import { cn } from "@/lib/utils"
import {
  LayoutDashboard,
  Bus,
  LayoutGrid,
  Route,
  Calendar,
  Ticket,
  Users,
  UserRound,
  LogOut,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  MessageSquare,
  Mail,
} from "lucide-react"
import { useState } from "react"

const navItems = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    title: "Bus Inventory",
    href: "/dashboard/buses",
    icon: Bus,
  },
  {
    title: "Seat layouts",
    href: "/dashboard/seat-layouts",
    icon: LayoutGrid,
  },
  {
    title: "Routes",
    href: "/dashboard/routes",
    icon: Route,
  },
  {
    title: "Trip Scheduling",
    href: "/dashboard/schedules",
    icon: Calendar,
  },
  {
    title: "Bookings",
    href: "/dashboard/bookings",
    icon: Ticket,
  },
  {
    title: "Users",
    href: "/dashboard/users",
    icon: UserRound,
  },
  {
    title: "Payments",
    href: "/dashboard/payments",
    icon: CreditCard,
  },
  { title: "Ride Plans", href: "/dashboard/ride-plans", icon: Ticket },
  { title: "Feedback", href: "/dashboard/feedback", icon: MessageSquare },
  { title: "Campaigns", href: "/dashboard/campaigns", icon: Mail },
  {
    title: "Drivers",
    href: "/dashboard/drivers",
    icon: Users,
  },
]

export function Sidebar({ mobileOpen = false, onMobileClose }) {
  const location = useLocation()
  const navigate = useNavigate()
  const pathname = location.pathname
  const [collapsed, setCollapsed] = useState(false)
  const compact = collapsed || mobileOpen

  const handleLogout = () => {
    localStorage.removeItem("token")
    localStorage.removeItem("user")
    navigate("/login")
    window.location.reload()
  }

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-40 flex h-dvh min-h-0 flex-col bg-[#003152] text-[#F8FAFC] shadow-2xl transition-all duration-300 max-lg:overflow-hidden lg:relative lg:inset-auto lg:z-20 lg:h-full lg:translate-x-0",
        mobileOpen ? "translate-x-0 w-20" : "-translate-x-full w-20 lg:translate-x-0",
        collapsed ? "lg:w-20" : "lg:w-64"
      )}
    >
      {/* Logo */}
      <div className={cn(
        "flex h-16 items-center justify-between border-b border-white/10 bg-accent",
        compact ? "px-3" : "px-6"
      )}>
        {!compact && (
          <Link to="/dashboard" className="flex items-center gap-3">
            <img 
              src="/logo.png" 
              alt="QuickShuttle Logo" 
              className="h-16 w-auto object-contain transition-transform hover:scale-105" 
            />
           </Link>
        )}
        {compact && (
          <div className="mx-auto flex h-10 items-center justify-center">
            <img 
              src="/logo.png" 
              alt="QuickShuttle Logo" 
              className="h-10 w-auto object-contain" 
            />
          </div>
        )}
      </div>


      {/* Toggle Button */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -right-3 top-24 z-30 hidden h-6 w-6 items-center justify-center rounded-full bg-[#addff1] text-[#003152] shadow-xl transition-transform hover:scale-110 active:scale-95 lg:flex"
      >
        {collapsed ? (
          <ChevronRight className="h-4 w-4" />
        ) : (
          <ChevronLeft className="h-4 w-4" />
        )}
      </button>

      {/* Navigation */}
      <nav className={cn(
        "hidden-scrollbar mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto pb-6",
        compact ? "px-3" : "p-4"
      )}>
        {navItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== "/dashboard" && pathname.startsWith(item.href))
          return (
            <Link
              key={item.href}
              to={item.href}
              onClick={onMobileClose}
              className={cn(
                "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-all duration-200 group relative",
                compact && "justify-center px-0",
                isActive
                  ? "bg-[#addff1] text-[#003152] shadow-lg shadow-sky-400/10"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              )}
            >
              <item.icon className={cn(
                "h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-110",
                isActive ? "text-[#003152]" : "text-slate-400 group-hover:text-[#addff1]"
              )} />
              {!compact && <span>{item.title}</span>}
            </Link>
          )
        })}
      </nav>

      {/* Footer */}
      <div className="shrink-0 border-t border-white/10 bg-[#003152] p-4">
        <button
          onClick={handleLogout}
          className={cn(
            "flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-300 transition-all hover:bg-white/5 hover:text-white group",
            compact && "justify-center px-0"
          )}
        >
          <LogOut className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1" />
          {!compact && <span>Logout</span>}
        </button>
      </div>
    </aside>
  )
}
