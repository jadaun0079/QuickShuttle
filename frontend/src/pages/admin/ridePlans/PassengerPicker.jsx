import { useEffect, useRef, useState } from "react";
import { ridePlansApi } from "@/lib/api";
import { Field } from "./RidePlanShared";
import { Search, X, User, ChevronDown, Loader2 } from "lucide-react";

export function PassengerPicker({ label = "Passenger", value, onChange, help }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [passengers, setPassengers] = useState([]);
  const [selectedLabel, setSelectedLabel] = useState("");
  const containerRef = useRef(null);

  // Close when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  // Fetch / Hydrate selected passenger label if value exists
  useEffect(() => {
    if (!value) {
      setSelectedLabel("");
      return;
    }
    let active = true;
    ridePlansApi
      .lookups({ type: "passengers", ids: value, limit: 1 })
      .then((res) => {
        if (!active) return;
        const item = res.data?.selected?.[0] || res.data?.items?.[0];
        if (item) {
          setSelectedLabel(item.label || `${item.name} · ${item.phone}`);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value]);

  // Search passengers when dropdown is open or query changes
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      ridePlansApi
        .lookups({ type: "passengers", q: query.trim(), limit: 25 })
        .then((res) => {
          if (!active) return;
          setPassengers(res.data?.items || []);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    }, query ? 250 : 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  const selectPassenger = (item) => {
    if (!item) {
      setSelectedLabel("");
      onChange("");
    } else {
      setSelectedLabel(item.label || `${item.name} · ${item.phone}`);
      onChange(String(item.value), item);
    }
    setOpen(false);
    setQuery("");
  };

  return (
    <Field label={label} help={help}>
      <div ref={containerRef} className="relative min-w-0">
        {/* Trigger Button - identical height to Choice and Input */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setOpen((prev) => !prev)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpen((prev) => !prev);
            }
          }}
          className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-900"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
            <User className="size-4 shrink-0 text-muted-foreground" />
            {selectedLabel ? (
              <span className="truncate font-medium text-foreground">{selectedLabel}</span>
            ) : (
              <span className="truncate text-muted-foreground">All passengers (or search)</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {value && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectPassenger(null);
                }}
                className="rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 text-muted-foreground hover:text-foreground"
                aria-label="Clear passenger"
              >
                <X className="size-3.5" />
              </button>
            )}
            <ChevronDown className="size-4 text-muted-foreground" />
          </div>
        </div>

        {/* Floating Dropdown */}
        {open && (
          <div className="absolute left-0 top-full z-50 mt-1.5 w-full min-w-[280px] rounded-lg border border-border bg-popover p-2 shadow-xl animate-in fade-in-0 zoom-in-95">
            {/* Search Input */}
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <input
                type="search"
                autoFocus
                placeholder="Search name or phone..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* All Passengers Option */}
            <button
              type="button"
              onClick={() => selectPassenger(null)}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <span>All passengers (clear filter)</span>
              {!value && <span className="text-primary font-bold">✓</span>}
            </button>

            {/* List */}
            <div className="mt-1 max-h-52 overflow-y-auto space-y-0.5">
              {loading ? (
                <div className="flex items-center justify-center py-4 text-xs text-muted-foreground gap-2">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Searching passengers...</span>
                </div>
              ) : passengers.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  No matching passengers found.
                </p>
              ) : (
                passengers.map((p) => {
                  const isSelected = String(p.value) === String(value);
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => selectPassenger(p)}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-primary/10 text-primary font-semibold"
                          : "hover:bg-muted text-foreground"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-medium">{p.name || "Passenger"}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {p.phone} {p.email ? `· ${p.email}` : ""}
                        </p>
                      </div>
                      {isSelected && <span className="font-bold">✓</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </Field>
  );
}

