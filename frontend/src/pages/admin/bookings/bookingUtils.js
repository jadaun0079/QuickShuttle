const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

export const normalizeStatus = (value) => String(value || "").trim().toLowerCase()

export const formatStatusLabel = (value, fallback) => {
  const normalized = normalizeStatus(value) || fallback
  return normalized ? `${normalized.charAt(0).toUpperCase()}${normalized.slice(1)}` : "Unavailable"
}

const getPointName = (point) => {
  if (!point) return ""
  if (typeof point === "string") return point
  return point.displayStopName || point.stopName || point.name || point.label || ""
}

export const getRoute = (booking) => {
  const route = booking?.scheduleId?.routeId || {}
  return {
    source: getPointName(route.source) || getPointName(booking?.boardingStop) || "Boarding point",
    destination: getPointName(route.destination) || getPointName(booking?.dropStop) || "Drop-off point",
  }
}

export const getSeatLabels = (booking) => {
  const seats = Array.isArray(booking?.seatNumbers) ? booking.seatNumbers : []
  return seats
    .map((seat) => seat?.seatNumber || seat?.number || seat)
    .filter(Boolean)
    .map(String)
}

export const getSeatSummary = (booking) => {
  const seats = getSeatLabels(booking)
  return seats.length ? seats.join(", ") : "No seats assigned"
}

export const getTripDate = (booking) =>
  booking?.journeyDate ||
  booking?.journeyInstanceId?.plannedDepartureTime ||
  booking?.journeyInstanceId?.date ||
  booking?.travelDate ||
  booking?.validFrom ||
  booking?.scheduleId?.departureDate ||
  booking?.createdAt

export const getBookingDate = (booking) => booking?.createdAt || getTripDate(booking)

export const formatDate = (value, includeTime = false) => {
  if (!value) return "Date unavailable"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Date unavailable"
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit", hour12: true } : {}),
  })
}

export const formatCurrency = (value) => currencyFormatter.format(Number(value) || 0)

export const getPassenger = (booking) => ({
  name: booking?.customerId?.name || booking?.passengerName || "Unknown passenger",
  phone: booking?.customerId?.phone || booking?.phone || "Phone unavailable",
  email: booking?.customerId?.email || booking?.email || "Email unavailable",
})
