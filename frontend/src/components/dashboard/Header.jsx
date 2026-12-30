import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Menu, Search, Settings as SettingsIcon, Shield, User, X } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useDashboardSidebar } from "@/layouts/DashboardLayout"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { AdminNotificationCenter } from "@/components/dashboard/notifications/AdminNotificationCenter"

export function Header({ title, subtitle }) {
  const navigate = useNavigate();
  const { mobileSidebarOpen, toggleMobileSidebar } = useDashboardSidebar();
  const [userName, setUserName] = useState("Admin");
  const [initials, setInitials] = useState("AD");

  useEffect(() => {
    try {
      const userStr = localStorage.getItem("user");
      if (userStr) {
        const user = JSON.parse(userStr);
        if (user.name) {
          setUserName(user.name);
          const nameParts = user.name.split(" ");
          if (nameParts.length > 1) {
            setInitials((nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase());
          } else {
            setInitials(nameParts[0].substring(0, 2).toUpperCase());
          }
        }
      }
    } catch(e) {}
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/login");
    window.location.reload();
  };
  return (
    <header className="flex min-h-16 items-center justify-between border-b border-border bg-card px-4 md:px-6 py-2 sm:py-0">
      <div className="mr-4 flex min-w-0 items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleMobileSidebar}
          aria-label={mobileSidebarOpen ? "Close sidebar" : "Open sidebar"}
          aria-expanded={mobileSidebarOpen}
          className="h-10 w-10 shrink-0 rounded-2xl border border-border bg-muted text-primary shadow-sm hover:bg-primary/10 lg:hidden"
        >
          {mobileSidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
        <div className="flex min-w-0 flex-col justify-center">
          <h1 className="truncate text-lg font-semibold text-foreground md:text-xl">{title}</h1>
          {subtitle && (
            <p className="line-clamp-1 text-[10px] text-muted-foreground md:text-sm">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
        {/* Search */}
        <div className="relative hidden md:block">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search..."
            className="w-64 bg-background pl-9"
          />
        </div>

        <AdminNotificationCenter />

        {/* User Menu */}
        <DropdownMenu>
          <DropdownMenuTrigger className="flex items-center gap-2 px-3 py-2 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer outline-none border-none bg-transparent">
            <Avatar className="h-8 w-8">
              <AvatarFallback className="bg-primary text-primary-foreground font-semibold">
                {initials}
              </AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium md:block">{userName}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>My Account ({userName})</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/dashboard/settings/profile')} className="cursor-pointer">
              <User className="mr-2 h-4 w-4" />
              My Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/dashboard/settings/system')} className="cursor-pointer">
              <SettingsIcon className="mr-2 h-4 w-4" />
              System Preferences
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/dashboard/settings/staff')} className="cursor-pointer">
              <Shield className="mr-2 h-4 w-4" />
              Staff Management
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive cursor-pointer" onClick={handleLogout}>
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
