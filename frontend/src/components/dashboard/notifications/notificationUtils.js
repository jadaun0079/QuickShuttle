export const NOTIFICATION_TYPE = Object.freeze({
  CONTACT: "CONTACT_INQUIRY",
  SUPPORT: "SUPPORT_REQUEST",
})

export const NOTIFICATION_FILTER = Object.freeze({
  ALL: "ALL",
  CONTACT: NOTIFICATION_TYPE.CONTACT,
  SUPPORT: NOTIFICATION_TYPE.SUPPORT,
})

export const formatNotificationDate = (value, relative = false) => {
  if (!value) return "Date unavailable"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Date unavailable"

  if (relative) {
    const difference = Date.now() - date.getTime()
    const minutes = Math.floor(difference / 60000)
    if (minutes < 1) return "Just now"
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
}

export const isAppContact = (data) => data?.source === "app"

export const contactSourceLabel = (data) =>
  isAppContact(data) ? "Passenger app report" : "Website enquiry"

export const normalizeNotification = (type, data) => {
  if (!data?._id) return null
  const isContact = type === NOTIFICATION_TYPE.CONTACT
  const appContact = isContact && isAppContact(data)
  return {
    id: `${type}:${data._id}`,
    entityId: data._id,
    type,
    title:
      data.subject ||
      (isContact ? contactSourceLabel(data) : "Payment help request"),
    sender: isContact ? data.name : data.passengerSnapshot?.name || "Passenger",
    message: data.message || "No message provided",
    createdAt: data.createdAt,
    status: isContact ? (appContact ? "New app report" : "New enquiry") : data.status || "OPEN",
    data,
  }
}

export const mergeNotifications = (contacts = [], supportRequests = []) =>
  [
    ...contacts.map((item) => normalizeNotification(NOTIFICATION_TYPE.CONTACT, item)),
    ...supportRequests.map((item) => normalizeNotification(NOTIFICATION_TYPE.SUPPORT, item)),
  ]
    .filter(Boolean)
    .sort((first, second) => new Date(second.createdAt || 0) - new Date(first.createdAt || 0))

export const getReadStorageKey = () => {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "{}")
    return `admin-notification-reads:${user._id || user.id || "default"}`
  } catch (_) {
    return "admin-notification-reads:default"
  }
}

export const getReadAllBeforeStorageKey = () => {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "{}")
    return `admin-notification-read-before:${user._id || user.id || "default"}`
  } catch (_) {
    return "admin-notification-read-before:default"
  }
}

export const readStoredReadAllBefore = () => {
  try {
    const primaryKey = getReadAllBeforeStorageKey()
    const stored =
      localStorage.getItem(primaryKey) ||
      localStorage.getItem("admin-notification-read-before:default")
    if (!stored) return null
    const time = new Date(stored).getTime()
    return Number.isNaN(time) ? null : stored
  } catch (_) {
    return null
  }
}

export const saveReadAllBefore = (timestamp) => {
  try {
    const iso = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString()
    const primaryKey = getReadAllBeforeStorageKey()
    localStorage.setItem(primaryKey, iso)
    localStorage.setItem("admin-notification-read-before:default", iso)
  } catch (_) {
    // Read tracking is optional when browser storage is unavailable.
  }
}

export const readStoredNotificationIds = () => {
  try {
    const primaryKey = getReadStorageKey()
    const stored = JSON.parse(localStorage.getItem(primaryKey) || "[]")
    const fallback = JSON.parse(localStorage.getItem("admin-notification-reads:default") || "[]")
    const combined = [
      ...(Array.isArray(stored) ? stored : []),
      ...(Array.isArray(fallback) ? fallback : []),
    ]
    return new Set(combined)
  } catch (_) {
    return new Set()
  }
}

export const saveReadNotificationIds = (ids) => {
  try {
    const array = [...ids].slice(-500)
    const primaryKey = getReadStorageKey()
    localStorage.setItem(primaryKey, JSON.stringify(array))
    localStorage.setItem("admin-notification-reads:default", JSON.stringify(array))
  } catch (_) {
    // Read tracking is optional when browser storage is unavailable.
  }
}

export const isNotificationRead = (notification, readIds, readAllBefore) => {
  if (!notification) return true
  if (readIds && readIds.has(notification.id)) return true
  if (readAllBefore && notification.createdAt) {
    const itemTime = new Date(notification.createdAt).getTime()
    const cutoffTime = new Date(readAllBefore).getTime()
    if (!Number.isNaN(itemTime) && !Number.isNaN(cutoffTime) && itemTime <= cutoffTime) {
      return true
    }
  }
  return false
}
