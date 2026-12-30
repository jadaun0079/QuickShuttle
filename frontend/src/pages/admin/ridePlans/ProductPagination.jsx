import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function ProductPagination({
  itemCount,
  pageIndex,
  hasPrevious,
  hasNext,
  loading,
  onPrevious,
  onNext,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-3.5 shadow-xs">
      <div className="text-sm text-muted-foreground">
        Showing <span className="font-semibold text-foreground">{itemCount}</span> plans · Page{" "}
        <span className="font-semibold text-foreground">{pageIndex}</span>
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={loading || !hasPrevious}
          onClick={onPrevious}
          className="flex items-center gap-1.5 border-slate-200 hover:bg-slate-100 text-xs font-medium"
        >
          <ChevronLeft className="size-4" />
          <span>Previous</span>
        </Button>
        <div className="flex min-w-[2.25rem] h-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-bold text-foreground">
          {pageIndex}
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={loading || !hasNext}
          onClick={onNext}
          className="flex items-center gap-1.5 border-slate-200 hover:bg-slate-100 text-xs font-medium"
        >
          <span>Next</span>
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

