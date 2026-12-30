export function LoadingSpinner({ label = 'Loading…' }) {
  return <div role="status" aria-label={label} className="flex min-h-48 flex-col items-center justify-center gap-3 py-8"><img src="/assets/loader.gif" width={80} height={80} alt="" className="h-20 w-20 object-contain" /><p className="text-sm text-muted-foreground">{label}</p></div>;
}
