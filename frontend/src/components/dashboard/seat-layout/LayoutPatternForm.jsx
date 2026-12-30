import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { Columns2, GitBranchPlus, LayoutTemplate, Minus, Plus, Rows } from "lucide-react"

function RowPatternRow({ rowIndex, cfg, onChange, disabled }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-border/60 bg-card p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4",
      )}
    >
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:w-24">
        <Rows className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Row {rowIndex + 1}
      </div>
      <div className="grid flex-1 grid-cols-2 gap-3 sm:max-w-md">
        <div className="space-y-1.5">
          <Label className="text-[11px] text-muted-foreground">Left of aisle</Label>
          <select
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={cfg.left}
            disabled={disabled}
            onChange={(e) =>
              onChange(rowIndex, {
                ...cfg,
                left: Number(e.target.value),
              })
            }
          >
            <option value={1}>1 column (single)</option>
            <option value={2}>2 columns (double)</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11px] text-muted-foreground">Right of aisle</Label>
          <select
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={cfg.right}
            disabled={disabled}
            onChange={(e) =>
              onChange(rowIndex, {
                ...cfg,
                right: Number(e.target.value),
              })
            }
          >
            <option value={1}>1 column (single)</option>
            <option value={2}>2 columns (double)</option>
          </select>
        </div>
      </div>
    </div>
  )
}

/**
 * Form: rows front→back, each row left/right width (1–2). Mobile-first.
 */
export function LayoutPatternForm({
  title,
  pattern,
  onPatternChange,
  onAddRow,
  onRemoveRow,
  onPreset,
  disabled,
  syncUpperLength,
  showSyncHint,
}) {
  const safePattern = Array.isArray(pattern) && pattern.length > 0 ? pattern : [{ left: 2, right: 2 }]

  const updateRow = (idx, next) => {
    const copy = safePattern.map((r, i) => (i === idx ? next : r))
    onPatternChange(copy)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Each row is one band (front → back). Pick 1 or 2 seat-columns on each side — e.g.{" "}
            <span className="font-medium text-foreground">1 column left + 2 right</span> (common), or 2+1, 1-1, 2-2.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={disabled}
            onClick={() => onPreset("all22")}
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
            All 2-2
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={disabled}
            onClick={() => onPreset("all11")}
          >
            <Columns2 className="h-3.5 w-3.5" />
            All 1-1
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="gap-1.5 font-medium"
            disabled={disabled}
            onClick={() => onPreset("left12")}
            title="One seat column on the left, double on the right (aisle)"
          >
            1 + 2 (L→R)
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="gap-1.5 font-medium"
            disabled={disabled}
            onClick={() => onPreset("left21")}
            title="Double on the left, one column on the right"
          >
            2 + 1 (L→R)
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={disabled}
            onClick={() => onPreset("alternate")}
          >
            <GitBranchPlus className="h-3.5 w-3.5" />
            1-1 / 2-2
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-y border-border/50 py-3">
        <Button type="button" size="sm" variant="secondary" className="gap-1" disabled={disabled} onClick={onAddRow}>
          <Plus className="h-4 w-4" />
          Add row
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="gap-1 text-muted-foreground"
          disabled={disabled || safePattern.length <= 1}
          onClick={onRemoveRow}
        >
          <Minus className="h-4 w-4" />
          Remove last row
        </Button>
        {showSyncHint ? (
          <span className="text-xs text-muted-foreground sm:ml-auto">{syncUpperLength}</span>
        ) : null}
      </div>

      <div className="max-h-[min(50vh,420px)] space-y-2 overflow-y-auto pr-1">
        {safePattern.map((cfg, idx) => (
          <RowPatternRow
            key={`row-${idx}-${cfg.left}-${cfg.right}`}
            rowIndex={idx}
            cfg={cfg}
            disabled={disabled}
            onChange={updateRow}
          />
        ))}
      </div>
    </div>
  )
}
