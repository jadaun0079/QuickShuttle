import * as Popover from "@radix-ui/react-popover";
import { Info, X } from "lucide-react";

export function FieldHelp({ label, children }) {
  if (!children) return null;
  return <Popover.Root><Popover.Trigger asChild><button type="button" aria-label={`Help: ${label}`} className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Info className="size-4" /></button></Popover.Trigger>
    <Popover.Portal><Popover.Content side="bottom" align="end" sideOffset={6} collisionPadding={16} className="z-[80] w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-xl">
      <div className="mb-2 flex items-center justify-between gap-3"><p className="font-semibold">{label}</p><Popover.Close aria-label="Close help" className="rounded p-1 focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></Popover.Close></div>
      <div className="space-y-2 whitespace-pre-line leading-relaxed text-muted-foreground">{children}</div><Popover.Arrow className="fill-popover" />
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
