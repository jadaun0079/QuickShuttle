import React from "react";
import { Bed, BusFront, Clock3, ShieldCheck, SlidersHorizontal, Snowflake, Star, Wifi, Zap } from "lucide-react";
import SearchTripCard from "@/components/search/components/SearchTripCard";

function LoadingCards() {
  return (
    <div className="space-y-5">
      {[1, 2, 3].map((item) => (
        <div key={item} className="overflow-hidden rounded-2xl bg-white shadow-[0_2px_16px_rgba(0,49,82,0.06)]">
          <div className="relative p-5">
            <div className="absolute inset-y-0 left-0 w-[3px] rounded-l-2xl bg-gradient-to-b from-neutral-200 to-neutral-100" />
            <div className="mb-3 h-4 w-32 animate-pulse rounded-lg bg-neutral-100" />
            <div className="mb-4 h-5 w-48 animate-pulse rounded-lg bg-neutral-100" />
            <div className="h-10 animate-pulse rounded-xl bg-neutral-50" />
            <div className="mt-4 h-px bg-neutral-100" />
            <div className="mt-4 flex justify-between gap-3">
              <div className="h-8 w-40 animate-pulse rounded-lg bg-neutral-50" />
              <div className="h-11 w-28 animate-pulse rounded-xl bg-neutral-100" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function SortButton({ value, active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={() => onClick(value)}
      className={`px-2 py-1 text-sm font-semibold transition ${
        active ? "text-shuttle-dark" : "text-slate-500 hover:text-shuttle-dark"
      }`}
    >
      {children}
    </button>
  );
}

const iconFor = (option) => {
  const label = String(option?.label || "").toLowerCase();
  if (label.includes("sleeper")) return Bed;
  if (label.includes("wifi")) return Wifi;
  if (label.includes("charg")) return Zap;
  if (label.includes("ac")) return Snowflake;
  if (option?.kind === "seat") return ShieldCheck;
  if (option?.kind === "rating") return Star;
  if (option?.kind === "busType") return BusFront;
  return SlidersHorizontal;
};

function FilterBadge({ count }) {
  if (!count) return null;
  return (
    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-shuttle-dark text-[10px] text-shuttle-light">
      {count}
    </span>
  );
}

export default function SearchResults({
  loading,
  error,
  results,
  totalCount,
  sortBy,
  onSortChange,
  onBook,
  onOpenFilters,
  activeFilterCount,
  filters,
  topFilters,
  onQuickFilter,
}) {
  if (loading) {
    return (
      <div className="mt-6">
        <LoadingCards />
      </div>
    );
  }

  if (results.length > 0) {
    return (
      <div className="mt-5 space-y-5">
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:hidden">
          <button
            type="button"
            onClick={onOpenFilters}
            className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-shuttle-dark/10 bg-white px-3 text-sm font-black text-shuttle-dark shadow-sm"
          >
            <SlidersHorizontal size={16} />
            <FilterBadge count={activeFilterCount} />
          </button>
          {topFilters.map((option) => {
            const Icon = iconFor(option);
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onQuickFilter(option.id)}
                className={`flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-semibold shadow-sm ${
                  filters?.[option.id]
                    ? "border-shuttle-dark bg-shuttle-dark text-shuttle-light"
                    : "border-shuttle-dark/10 bg-white text-shuttle-dark"
                }`}
              >
                <Icon size={15} />
                {option.label}
                <span className={filters?.[option.id] ? "text-shuttle-light/80" : "text-slate-400"}>{option.count}</span>
              </button>
            );
          })}
        </div>

        <div className="sticky top-24 z-30 overflow-hidden rounded-2xl bg-white shadow-[0_4px_20px_rgba(0,49,82,0.10)]">
          <div className="flex items-center justify-between gap-3 px-4 py-3.5 md:px-5">
            <div>
              <p className="text-base font-black text-[#003152]">{results.length} buses found</p>
              <p className="text-[11px] font-semibold text-neutral-400">
                {totalCount} trip{totalCount === 1 ? "" : "s"} on this route
              </p>
            </div>
            <div className="hidden items-center gap-1 rounded-xl bg-[#f0f4f8] p-1 md:flex">
              {[["departure","Departure"],["arrival","Arrival"],["price","Price"]].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onSortChange(val)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    sortBy === val
                      ? "bg-[#003152] text-white shadow-sm"
                      : "text-neutral-500 hover:text-[#003152]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenFilters}
              className="flex h-9 items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-bold text-[#003152] md:hidden"
            >
              <SlidersHorizontal size={15} />
              <FilterBadge count={activeFilterCount} />
            </button>
          </div>
          <div className="border-t border-neutral-100 bg-[#f0f4f8] px-4 py-2 text-[11px] font-semibold text-neutral-500">
            Showing live bus options for your selected pickup and drop
          </div>
        </div>

        {totalCount > results.length && (
          <p className="px-1 text-sm font-semibold text-slate-500">
            Showing {results.length} of {totalCount} buses after filters.
          </p>
        )}

        <div className="space-y-4">
          {results.map((trip) => (
            <SearchTripCard key={trip.id} trip={trip} onBook={onBook} />
          ))}
        </div>
      </div>
    );
  }

  if (!error) {
    return (
      <div className="mt-6 overflow-hidden rounded-2xl bg-white shadow-[0_2px_16px_rgba(0,49,82,0.07)]">
        <div className="h-1 bg-gradient-to-r from-[#003152] via-[#addff1] to-[#2aa6cf]" />
        <div className="px-6 py-14 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f0f4f8]">
            <BusFront size={28} className="text-[#003152]/40" />
          </div>
          <p className="text-lg font-black text-[#003152]">No buses found</p>
          <p className="mt-1.5 text-sm font-medium text-neutral-400">Try a different date or city pair.</p>
        </div>
      </div>
    );
  }

  return null;
}
