import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpDown,
  BatteryCharging,
  Bed,
  BusFront,
  Check,
  ChevronDown,
  Clock3,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Star,
  Sun,
  Sunrise,
  Sunset,
  Wifi,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const iconFor = (option) => {
  const label = String(option.label || "").toLowerCase();
  if (option.kind === "departure" || option.kind === "arrival") {
    if (label.includes("06:00")) return Sunrise;
    if (label.includes("12:00")) return Sun;
    if (label.includes("18:00")) return Sunset;
    return Moon;
  }
  if (label.includes("sleeper")) return Bed;
  if (label.includes("ac")) return Snowflake;
  if (label.includes("wifi")) return Wifi;
  if (label.includes("charg")) return BatteryCharging;
  if (option.kind === "rating") return Star;
  if (option.kind === "seat") return ShieldCheck;
  if (option.kind === "busType") return BusFront;
  return SlidersHorizontal;
};

function FilterOption({ option, active, onToggle }) {
  const Icon = iconFor(option);
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition ${
        active ? "bg-shuttle-light/35 text-shuttle-dark" : "text-slate-700 hover:bg-slate-50"
      }`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <Icon size={18} className={active ? "text-shuttle-dark" : "text-slate-500"} />
        <span>
          <span className="block text-sm font-bold leading-tight">{option.label}</span>
          {option.sub && <span className="text-xs text-slate-500">{option.sub}</span>}
        </span>
      </span>
      <span className="flex items-center gap-3">
        <span className="text-xs font-semibold text-slate-400">{option.count}</span>
        <span className={`h-5 w-5 rounded-md border ${active ? "border-shuttle-dark bg-shuttle-dark" : "border-slate-300 bg-white"}`} />
      </span>
    </button>
  );
}

function FeatureChips({ filters, topFilters, onToggle }) {
  if (!topFilters.length) return null;
  return (
    <div className="border-b border-slate-200 bg-linear-to-br from-shuttle-light/25 via-white to-slate-50 px-5 py-4">
      <p className="mb-3 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Bus features</p>
      <div className="flex flex-wrap gap-2">
        {topFilters.map((option) => {
          const Icon = iconFor(option);
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onToggle(option.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                filters[option.id]
                  ? "border-shuttle-dark bg-shuttle-dark text-shuttle-light shadow-md shadow-shuttle-dark/20"
                  : "border-slate-200 bg-white text-shuttle-dark hover:border-shuttle-dark/30"
              }`}
            >
              <Icon size={15} />
              {option.label}
              <span className={filters[option.id] ? "text-shuttle-light/80" : "text-slate-400"}>{option.count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FilterContent({ filters, groups, topFilters, totalTrips = 0, onToggle, onClear, showClear = true }) {
  const [openGroups, setOpenGroups] = useState({});

  return (
    <div>
      <div className="border-b border-slate-200 bg-white px-5 py-4">
        <button
          type="button"
          onClick={onClear}
          className="flex w-full items-center justify-between rounded-2xl border border-shuttle-dark/10 bg-shuttle-light/20 px-4 py-3 text-left transition hover:bg-shuttle-light/30"
        >
          <span>
            <span className="block text-sm font-black text-shuttle-dark">Show all trips</span>
            <span className="text-xs font-semibold text-slate-500">Clear chip filters · full list for your cities</span>
          </span>
          <span className="rounded-full bg-shuttle-dark px-3 py-1 text-xs font-black text-shuttle-light">{totalTrips}</span>
        </button>
      </div>
      <FeatureChips filters={filters} topFilters={topFilters} onToggle={onToggle} />
      {groups.length === 0 && (
        <div className="px-5 py-6 text-sm font-semibold text-slate-500">
          Search once to see live filters.
        </div>
      )}
      {groups.map((group) => (
        <div key={group.id} className="border-b border-slate-200 last:border-b-0">
          <button
            type="button"
            onClick={() => setOpenGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-slate-50"
          >
            <h3 className="text-base font-black leading-snug text-shuttle-dark">{group.title}</h3>
            <ChevronDown size={19} className={`shrink-0 text-shuttle-dark transition-transform ${(openGroups[group.id] ?? group.id === groups[0]?.id) ? "rotate-180" : ""}`} />
          </button>
          {(openGroups[group.id] ?? group.id === groups[0]?.id) && (
            <div className="space-y-1 px-3 pb-4">
              {group.options.map((option) => (
                <FilterOption
                  key={option.id}
                  option={option}
                  active={Boolean(filters[option.id])}
                  onToggle={() => onToggle(option.id)}
                />
              ))}
            </div>
          )}
        </div>
      ))}
      {showClear && (
        <div className="sticky bottom-0 border-t border-slate-200 bg-white px-5 py-4">
          <Button type="button" variant="outline" onClick={onClear} className="h-12 w-full rounded-full border-slate-300 bg-white text-base font-black text-shuttle-dark">
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
}

export function DesktopFilters(props) {
  return (
    <aside className="hidden lg:block">
      <div className="sticky top-28 max-h-[calc(100vh-8rem)] overflow-y-auto rounded-[1.25rem] border border-white/70 bg-white shadow-xl shadow-shuttle-dark/10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="bg-linear-to-br from-shuttle-dark via-[#0c5a77] to-[#2aa6cf] px-5 py-5 text-white">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/75">All trips · refine results</p>
          <h2 className="mt-1 text-2xl font-black leading-tight">Bus features & times</h2>
          <p className="mt-2 text-xs font-semibold text-white/80">
            Same idea as the passenger app home search — filter AC, Wi‑Fi, departure slot, and more.
          </p>
        </div>
        <FilterContent {...props} />
      </div>
    </aside>
  );
}

// ─── Icon mapping per group id ───────────────────────────────────────────────
const GROUP_ICONS = {
  departure: Sunrise,
  arrival: Sunset,
  busTypes: BusFront,
  features: Snowflake,
  seats: ShieldCheck,
  ratings: Star,
};

const SORT_OPTIONS = [
  { key: "departure", label: "Departure time (earliest first)" },
  { key: "price", label: "Price (low to high)" },
  { key: "arrival", label: "Arrival time" },
];

// ─── Left sidebar tab ─────────────────────────────────────────────────────────
function SideTab({ label, icon: Icon, active, hasActive, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative w-full px-3 py-[14px] text-left transition-colors ${
        active ? "bg-white" : "bg-slate-50 hover:bg-slate-100/80"
      }`}
    >
      {active && (
        <span className="absolute bottom-0 left-0 top-0 w-[3px] rounded-r-full bg-shuttle-dark" />
      )}
      {hasActive && !active && (
        <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-shuttle-dark/60" />
      )}
      <span className={`block text-[11.5px] font-bold leading-snug ${active ? "text-shuttle-dark" : "text-slate-500"}`}>
        {label}
      </span>
    </button>
  );
}

// ─── Right panel option row ───────────────────────────────────────────────────
function OptionRow({ option, active, onToggle }) {
  const Icon = iconFor(option);
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-3.5 transition-colors ${
        active ? "bg-shuttle-dark/6" : "hover:bg-slate-50"
      }`}
    >
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
        active ? "bg-shuttle-dark text-shuttle-light" : "bg-slate-100 text-slate-400"
      }`}>
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className={`block text-sm font-bold leading-tight ${active ? "text-shuttle-dark" : "text-slate-700"}`}>
          {option.label}
        </span>
        {option.sub && (
          <span className="text-xs font-semibold text-slate-400">{option.sub}</span>
        )}
      </span>
      <span className="mr-1 text-xs font-bold text-slate-400">{option.count}</span>
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-colors ${
        active
          ? "border-shuttle-dark bg-shuttle-dark"
          : "border-slate-300 bg-white"
      }`}>
        {active && <Check size={11} className="text-white" strokeWidth={3} />}
      </span>
    </button>
  );
}

// ─── Mobile bottom-sheet ─────────────────────────────────────────────────────
export function MobileFilterSheet({
  open,
  onClose,
  onApply,
  filters,
  groups,
  onToggle,
  onClear,
  sortBy,
  onSortChange,
}) {
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const sheetRef = useRef(null);

  // Reset to first tab each time sheet opens
  useEffect(() => {
    if (open) setActiveTabIdx(0);
  }, [open]);

  if (!open) return null;

  // Build tab list: "Sort by" first, then each filter group
  const tabs = [
    { id: "sort", label: "Sort by", icon: ArrowUpDown },
    ...groups.map((g) => ({
      id: g.id,
      label: g.title,
      icon: GROUP_ICONS[g.id] || SlidersHorizontal,
    })),
  ];

  // Whether a tab has any active filters
  const tabHasActive = (tabIdx) => {
    if (tabIdx === 0) return Boolean(sortBy && sortBy !== "departure");
    const group = groups[tabIdx - 1];
    if (!group) return false;
    return group.options.some((opt) => filters[opt.id]);
  };

  // Right-panel content
  const renderPanel = () => {
    if (activeTabIdx === 0) {
      return (
        <div className="p-3 space-y-1">
          {SORT_OPTIONS.map((opt) => {
            const selected = (sortBy || "departure") === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => onSortChange?.(opt.key)}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3.5 transition-colors ${
                  selected ? "bg-shuttle-dark/6" : "hover:bg-slate-50"
                }`}
              >
                <span className={`text-sm font-bold ${selected ? "text-shuttle-dark" : "text-slate-600"}`}>
                  {opt.label}
                </span>
                <span className={`h-5 w-5 rounded-full border-2 transition-colors ${
                  selected ? "border-shuttle-dark bg-shuttle-dark" : "border-slate-300"
                }`}>
                  {selected && (
                    <span className="flex h-full w-full items-center justify-center">
                      <span className="h-2 w-2 rounded-full bg-white" />
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    const group = groups[activeTabIdx - 1];
    if (!group || group.options.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <SlidersHorizontal size={32} className="mb-3 text-slate-200" />
          <p className="text-sm font-bold text-slate-400">No options yet</p>
          <p className="mt-1 text-xs text-slate-400">Search trips to see filters.</p>
        </div>
      );
    }

    return (
      <div className="p-3 space-y-1">
        {group.options.map((option) => (
          <OptionRow
            key={option.id}
            option={option}
            active={Boolean(filters[option.id])}
            onToggle={() => onToggle(option.id)}
          />
        ))}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-200 lg:hidden"
      style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className="absolute bottom-0 left-0 right-0 flex flex-col rounded-t-[1.375rem] bg-white shadow-2xl"
        style={{ maxHeight: "85dvh", animation: "qs-slide-up 0.22s cubic-bezier(0.32,0.72,0,1)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Header ── */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-[14px]">
          <h2 className="text-[15px] font-black text-slate-800">Sort and filter buses</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200"
          >
            <X size={17} strokeWidth={2.5} />
          </button>
        </div>

        {/* ── Two-panel body ── */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left sidebar */}
          <div className="w-[38%] max-w-[148px] shrink-0 overflow-y-auto border-r border-slate-100 bg-slate-50 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((tab, idx) => (
              <SideTab
                key={tab.id}
                label={tab.label}
                icon={tab.icon}
                active={activeTabIdx === idx}
                hasActive={tabHasActive(idx)}
                onClick={() => setActiveTabIdx(idx)}
              />
            ))}
          </div>

          {/* Right content */}
          <div className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {renderPanel()}
          </div>
        </div>

        {/* ── Bottom actions ── */}
        <div className="grid shrink-0 grid-cols-2 gap-3 border-t border-slate-100 bg-white px-4 py-3.5">
          <button
            type="button"
            onClick={onClear}
            className="h-12 rounded-full border-2 border-slate-200 text-sm font-black text-slate-700 transition hover:bg-slate-50"
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={onApply}
            className="h-12 rounded-full bg-shuttle-dark text-sm font-black text-shuttle-light shadow-lg shadow-shuttle-dark/25 transition hover:opacity-90 active:scale-[0.98]"
          >
            Apply
          </button>
        </div>
      </div>

      <style>{`
        @keyframes qs-slide-up {
          from { transform: translateY(100%); }
          to   { transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}
