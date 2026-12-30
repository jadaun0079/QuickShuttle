import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

/** Page size choices used across admin dashboard data tables */
export const ADMIN_TABLE_PAGE_SIZES = [5, 10, 20]

/**
 * Shared footer for admin list tables (client- or server-paginated).
 * Hide when `totalItems` is 0 or `hidden` is true.
 */
export function DataTablePagination({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = "rows",
  loading = false,
  /** When set (e.g. server total page count), overrides Math.ceil(totalItems / pageSize) */
  totalPages: totalPagesOverride,
  showPageSize = true,
  hidden = false,
  className,
}) {
  const total = Number(totalItems) || 0
  const size = Math.max(1, Number(pageSize) || 10)
  const page = Math.max(1, Number(currentPage) || 1)
  const derivedPages = Math.max(1, Math.ceil(total / size) || 1)
  const totalPages =
    totalPagesOverride != null && Number.isFinite(Number(totalPagesOverride))
      ? Math.max(1, Number(totalPagesOverride))
      : derivedPages

  const from = total === 0 ? 0 : (page - 1) * size + 1
  const to = total === 0 ? 0 : Math.min(page * size, total)

  if (hidden || total === 0) return null

  const navDisabled = loading
  const atFirst = page <= 1
  const atLast = page >= totalPages

  return (
    <div
      className={cn(
        "mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="text-sm text-muted-foreground">
        Showing {from} to {to} of {total} {itemLabel}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {showPageSize && onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Rows:</span>
            <Select
              value={String(size)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
              disabled={navDisabled}
            >
              <SelectTrigger className="h-8 w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADMIN_TABLE_PAGE_SIZES.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={navDisabled || atFirst}
          >
            Prev
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            disabled={navDisabled || atLast}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  )
}
