import { Bell, CheckCheck, LifeBuoy, Mail, RefreshCw, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { NotificationDetails } from "./NotificationDetails"
import {
  NOTIFICATION_FILTER,
  NOTIFICATION_TYPE,
  contactSourceLabel,
  formatNotificationDate,
  isNotificationRead,
} from "./notificationUtils"

const filters = [
  { value: NOTIFICATION_FILTER.ALL, label: "All" },
  { value: NOTIFICATION_FILTER.CONTACT, label: "Enquiries" },
  { value: NOTIFICATION_FILTER.SUPPORT, label: "Payment help" },
]

function LoadingList() {
  return (
    <div className="space-y-3 p-4 sm:p-5">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="animate-pulse rounded-2xl border border-border p-4">
          <div className="h-3 w-24 rounded bg-muted" />
          <div className="mt-3 h-4 w-3/4 rounded bg-muted" />
          <div className="mt-2 h-3 w-full rounded bg-muted" />
        </div>
      ))}
    </div>
  )
}

function NotificationItem({ notification, unread, onClick }) {
  const isContact = notification.type === NOTIFICATION_TYPE.CONTACT
  const Icon = isContact ? Mail : LifeBuoy

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative w-full rounded-2xl border p-4 text-left transition hover:border-primary/30 hover:bg-muted/30",
        unread ? "border-primary/20 bg-primary/5" : "border-border bg-background",
      )}
    >
      {unread && <span className="absolute right-3 top-3 h-2 w-2 rounded-full bg-primary" />}
      <div className="flex min-w-0 gap-3 pr-3">
        <span className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          isContact ? "bg-primary/10 text-primary" : "bg-seat-seater/10 text-seat-seater",
        )}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-sm font-semibold text-foreground">{notification.title}</p>
          </div>
          <p className="mt-1 truncate text-xs font-medium text-muted-foreground">{notification.sender}</p>
          <p className="mt-2 line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{notification.message}</p>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Badge variant="outline" className="rounded-full px-2 py-0.5 text-[9px] font-semibold">
              {isContact ? contactSourceLabel(notification.data) : "Payment help"}
            </Badge>
            <span className="shrink-0 text-[10px] text-muted-foreground">{formatNotificationDate(notification.createdAt, true)}</span>
          </div>
        </div>
      </div>
    </button>
  )
}

export function NotificationDrawer({
  open,
  loading,
  error,
  notifications,
  readIds,
  readAllBefore,
  selected,
  filter,
  onClose,
  onRefresh,
  onFilterChange,
  onSelect,
  onBack,
  onMarkAllRead,
  onOpenPage,
}) {
  if (!open) return null

  const visibleNotifications = filter === NOTIFICATION_FILTER.ALL
    ? notifications
    : notifications.filter((notification) => notification.type === filter)
  const unreadCount = notifications.filter(
    (notification) => !isNotificationRead(notification, readIds, readAllBefore),
  ).length

  return (
    <div className="fixed inset-0 z-[80]">
      <button type="button" aria-label="Close notifications" onClick={onClose} className="absolute inset-0 bg-foreground/35 backdrop-blur-[1px]" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Admin notifications"
        className="animate-in slide-in-from-right absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-border bg-background shadow-2xl duration-300"
      >
        {selected ? (
          <NotificationDetails notification={selected} onBack={onBack} onOpenPage={() => onOpenPage(selected)} />
        ) : (
          <>
            <div className="shrink-0 border-b border-border bg-gradient-to-br from-primary/10 via-background to-background px-4 pb-4 pt-5 sm:px-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                    <Bell className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-foreground">Notifications</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">{unreadCount} unread · {notifications.length} total</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full" onClick={onRefresh} disabled={loading} aria-label="Refresh notifications">
                    <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full" onClick={onClose} aria-label="Close notifications">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
                {filters.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => onFilterChange(item.value)}
                    className={cn(
                      "rounded-lg px-2 py-2 text-xs font-semibold transition",
                      filter === item.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {loading && !notifications.length ? (
                <LoadingList />
              ) : error && !notifications.length ? (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <Bell className="h-9 w-9 text-muted-foreground" />
                  <p className="mt-3 text-sm font-semibold text-foreground">Could not load notifications</p>
                  <p className="mt-1 text-xs text-muted-foreground">{error}</p>
                  <Button variant="outline" size="sm" className="mt-4" onClick={onRefresh}>Try again</Button>
                </div>
              ) : visibleNotifications.length ? (
                <div className="space-y-3 p-4 sm:p-5">
                  {visibleNotifications.map((notification) => (
                    <NotificationItem
                      key={notification.id}
                      notification={notification}
                      unread={!isNotificationRead(notification, readIds, readAllBefore)}
                      onClick={() => onSelect(notification)}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><CheckCheck className="h-6 w-6" /></span>
                  <p className="mt-4 text-sm font-semibold text-foreground">You’re all caught up</p>
                  <p className="mt-1 text-xs text-muted-foreground">No notifications in this category.</p>
                </div>
              )}
            </div>

            <div className="shrink-0 border-t border-border bg-background p-4 sm:px-5">
              <Button
                variant={unreadCount > 0 ? "default" : "outline"}
                className="w-full"
                onClick={onMarkAllRead}
                disabled={!unreadCount}
              >
                <CheckCheck className={cn("h-4 w-4", !unreadCount && "text-muted-foreground")} />
                {unreadCount > 0 ? `Mark all as read (${unreadCount})` : "All notifications marked as read"}
              </Button>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
