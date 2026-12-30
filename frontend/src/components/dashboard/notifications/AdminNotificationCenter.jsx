import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { adminApi } from "@/lib/api"
import socket from "@/lib/socket"
import { NotificationDrawer } from "./NotificationDrawer"
import {
  NOTIFICATION_FILTER,
  NOTIFICATION_TYPE,
  isNotificationRead,
  mergeNotifications,
  normalizeNotification,
  readStoredNotificationIds,
  readStoredReadAllBefore,
  saveReadAllBefore,
  saveReadNotificationIds,
} from "./notificationUtils"

const REFRESH_INTERVAL_MS = 60 * 1000
const NOTIFICATION_PAGE_SIZE = 50

const fetchAllPages = async (loader) => {
  const firstPage = await loader({ page: 1, limit: NOTIFICATION_PAGE_SIZE })
  if (!firstPage?.success) throw new Error("Notification service returned an invalid response.")

  const totalPages = Math.max(Number(firstPage.pagination?.totalPages) || 1, 1)
  if (totalPages === 1) return firstPage.data || []

  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      loader({ page: index + 2, limit: NOTIFICATION_PAGE_SIZE })),
  )
  if (remainingPages.some((page) => !page?.success)) {
    throw new Error("Some notifications could not be loaded.")
  }
  return [firstPage, ...remainingPages].flatMap((page) => page.data || [])
}

export function AdminNotificationCenter() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notifications, setNotifications] = useState([])
  const [readIds, setReadIds] = useState(() => readStoredNotificationIds())
  const [readAllBefore, setReadAllBefore] = useState(() => readStoredReadAllBefore())
  const [selected, setSelected] = useState(null)
  const [filter, setFilter] = useState(NOTIFICATION_FILTER.ALL)

  const fetchReadStatus = useCallback(async () => {
    try {
      const res = await adminApi.getNotificationReadStatus()
      if (res?.success && res.data) {
        if (res.data.lastReadAt) {
          setReadAllBefore((prev) => {
            const serverTime = new Date(res.data.lastReadAt).getTime()
            const prevTime = prev ? new Date(prev).getTime() : 0
            const chosen = serverTime > prevTime ? res.data.lastReadAt : prev
            saveReadAllBefore(chosen)
            return chosen
          })
        }
        if (Array.isArray(res.data.readIds) && res.data.readIds.length) {
          setReadIds((prev) => {
            const next = new Set(prev)
            res.data.readIds.forEach((id) => next.add(id))
            saveReadNotificationIds(next)
            return next
          })
        }
      }
    } catch (_) {
      // Background sync failure handled gracefully with localStorage
    }
  }, [])

  const fetchNotifications = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      const [contacts, supportRequests] = await Promise.all([
        fetchAllPages(adminApi.getContactInquiries),
        fetchAllPages(adminApi.getSupportRequests),
        fetchReadStatus(),
      ])
      setNotifications(mergeNotifications(contacts, supportRequests))
    } catch (requestError) {
      setError(requestError?.message || "Please check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }, [fetchReadStatus])

  useEffect(() => {
    fetchNotifications()
    const refreshTimer = window.setInterval(fetchNotifications, REFRESH_INTERVAL_MS)
    return () => window.clearInterval(refreshTimer)
  }, [fetchNotifications])

  useEffect(() => {
    const handleLiveNotification = (payload) => {
      const notification = normalizeNotification(payload?.type, payload?.data)
      if (!notification) return
      setNotifications((current) => [
        notification,
        ...current.filter((item) => item.id !== notification.id),
      ])
    }

    const joinAdminRoom = () => socket.emit("admin:join")
    socket.on("connect", joinAdminRoom)
    socket.on("admin:notification", handleLiveNotification)
    if (!socket.connected) socket.connect()
    else joinAdminRoom()

    return () => {
      socket.off("connect", joinAdminRoom)
      socket.off("admin:notification", handleLiveNotification)
    }
  }, [])

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        if (selected) setSelected(null)
        else setOpen(false)
      }
    }
    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [open, selected])

  const unreadCount = useMemo(
    () =>
      notifications.filter(
        (notification) => !isNotificationRead(notification, readIds, readAllBefore),
      ).length,
    [notifications, readIds, readAllBefore],
  )

  const updateReadIds = useCallback((updater) => {
    setReadIds((current) => {
      const next = updater(new Set(current))
      saveReadNotificationIds(next)
      return next
    })
  }, [])

  const handleSelect = useCallback(
    (notification) => {
      updateReadIds((next) => {
        next.add(notification.id)
        return next
      })
      setSelected(notification)
      adminApi.markNotificationsRead({ id: notification.id }).catch(() => {})
    },
    [updateReadIds],
  )

  const handleMarkAllRead = useCallback(async () => {
    const nowIso = new Date().toISOString()
    const allIds = notifications.map((notification) => notification.id)

    setReadAllBefore(nowIso)
    saveReadAllBefore(nowIso)

    updateReadIds((next) => {
      allIds.forEach((id) => next.add(id))
      return next
    })

    try {
      await adminApi.markAllNotificationsRead({ lastReadAt: nowIso, ids: allIds })
    } catch (_) {
      // Local state is already updated
    }
  }, [notifications, updateReadIds])

  const handleOpenPage = useCallback(
    (notification) => {
      const route =
        notification.type === NOTIFICATION_TYPE.CONTACT
          ? "/dashboard/contact-queries"
          : "/dashboard/support-requests"
      setOpen(false)
      setSelected(null)
      navigate(route)
    },
    [navigate],
  )

  const handleOpen = () => {
    setOpen(true)
    setSelected(null)
    fetchNotifications()
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={`relative h-11 w-11 rounded-2xl border shadow-sm transition-all ${
          unreadCount > 0
            ? "border-primary/20 bg-primary/15 text-primary hover:bg-primary/20"
            : "border-border bg-muted/70 text-primary hover:bg-muted"
        }`}
        onClick={handleOpen}
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-destructive-foreground ring-2 ring-background">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      <NotificationDrawer
        open={open}
        loading={loading}
        error={error}
        notifications={notifications}
        readIds={readIds}
        readAllBefore={readAllBefore}
        selected={selected}
        filter={filter}
        onClose={() => setOpen(false)}
        onRefresh={fetchNotifications}
        onFilterChange={setFilter}
        onSelect={handleSelect}
        onBack={() => setSelected(null)}
        onMarkAllRead={handleMarkAllRead}
        onOpenPage={handleOpenPage}
      />
    </>
  )
}
