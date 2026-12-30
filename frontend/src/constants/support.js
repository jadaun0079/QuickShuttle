export const SUPPORT_REQUEST_STATUS = Object.freeze({
  OPEN: "OPEN",
  IN_PROGRESS: "IN_PROGRESS",
  RESOLVED: "RESOLVED",
  CLOSED: "CLOSED",
})

export const SUPPORT_REQUEST_STATUS_LABELS = Object.freeze({
  [SUPPORT_REQUEST_STATUS.OPEN]: "Open",
  [SUPPORT_REQUEST_STATUS.IN_PROGRESS]: "In Progress",
  [SUPPORT_REQUEST_STATUS.RESOLVED]: "Resolved",
  [SUPPORT_REQUEST_STATUS.CLOSED]: "Closed",
})

export const SUPPORT_REQUEST_STATUS_STYLES = Object.freeze({
  [SUPPORT_REQUEST_STATUS.OPEN]: "border-chart-4/20 bg-chart-4/10 text-chart-4",
  [SUPPORT_REQUEST_STATUS.IN_PROGRESS]:
    "border-primary/20 bg-primary/10 text-primary",
  [SUPPORT_REQUEST_STATUS.RESOLVED]:
    "border-seat-seater/20 bg-seat-seater/10 text-seat-seater",
  [SUPPORT_REQUEST_STATUS.CLOSED]:
    "border-muted-foreground/20 bg-muted text-muted-foreground",
})
