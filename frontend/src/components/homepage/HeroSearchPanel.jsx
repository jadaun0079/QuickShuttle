import React, { useCallback, useMemo, useRef } from "react";
import {
  ArrowLeftRight,
  ArrowUpDown,
  Building2,
  Calendar,
  ChevronRight,
  MapPin,
  Navigation2,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatIsoDateToDmy,
  todayISO,
  tomorrowISO,
} from "@/utils/publicRouteData";

function useUpcomingDates(count = 8) {
  return useMemo(() => {
    const today = new Date();
    return Array.from({ length: count }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const iso = d.toISOString().split("T")[0];
      return {
        iso,
        day: d.getDate(),
        dayName: d.toLocaleDateString("en-IN", { weekday: "short" }),
        isToday: i === 0,
      };
    });
  }, [count]);
}

const ICON_GREY = "h-[17px] w-[17px] shrink-0 text-neutral-400";

function CityDropdown({ items, emptyLabel, onSelect, title }) {
  return (
    <div className="absolute left-0 right-0 top-full z-[200] mt-1 max-h-72 overflow-y-auto rounded-xl border border-neutral-100 bg-white py-2 shadow-2xl hidden-scrollbar">
      <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-neutral-400">
        {title}
      </p>
      {items.length > 0 ? (
        items.map((item) => (
          <button
            key={item.city}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(item);
            }}
            className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-neutral-50 focus:bg-neutral-50 focus:outline-none"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-50 text-neutral-400">
              <Building2 className="h-4 w-4" strokeWidth={2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-neutral-900">{item.city}</span>
              <span className="mt-0.5 block truncate text-xs text-neutral-400">
                {item.summary || item.points?.[0] || "Boarding points"}
              </span>
            </span>
          </button>
        ))
      ) : (
        <div className="px-4 py-5 text-center text-xs text-neutral-400">{emptyLabel}</div>
      )}
    </div>
  );
}

function PickDropField({
  fieldRef, inputRef, Icon, title, value, placeholder,
  onChange, onFocus, onContainerClick, error,
  suggestionsOpen, filteredItems, onSelect, emptyLabel,
}) {
  const dropdownTitle = value?.trim() ? "SEARCH RESULTS" : "POPULAR CITIES";
  return (
    <div
      ref={fieldRef}
      className={`relative flex flex-1 flex-col justify-center px-4 py-3.5 ${suggestionsOpen ? "z-[100]" : "z-10"}`}
    >
      <div className="flex cursor-text items-start gap-2.5" onClick={onContainerClick} role="presentation">
        <Icon className={`${ICON_GREY} mt-0.5`} strokeWidth={2} aria-hidden />
        <div className="min-w-0 flex-1">
          <span className="block text-[12px] font-semibold text-neutral-500">{title}</span>
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={onChange}
            onFocus={onFocus}
            placeholder={placeholder}
            autoComplete="off"
            className="mt-0.5 w-full border-0 bg-transparent p-0 text-[15px] font-medium text-neutral-900 outline-none placeholder:font-normal placeholder:text-neutral-400"
          />
        </div>
      </div>
      {error && <p className="mt-1.5 pl-[1.625rem] text-xs font-medium text-destructive">{error}</p>}
      {suggestionsOpen && (
        <CityDropdown items={filteredItems} emptyLabel={emptyLabel} onSelect={onSelect} title={dropdownTitle} />
      )}
    </div>
  );
}

export default function HeroSearchPanel({
  source, destination, date,
  filteredSources, filteredDestinations,
  showSourceSuggestions, showDestSuggestions,
  sourceRef, destRef,
  originError, destinationError,
  onSourceChange, onDestinationChange,
  onSourceFocus, onDestinationFocus,
  onSelectSource, onSelectDestination,
  onDateChange, onSearch, onSwap,
}) {
  const dateInputRef = useRef(null);
  const pickupInputRef = useRef(null);
  const dropInputRef = useRef(null);
  const upcomingDates = useUpcomingDates();

  const openDatePicker = useCallback(() => {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try { el.showPicker(); return; } catch { /* fall through */ }
    }
    el.click();
  }, []);

  const cellDivider = "border-r border-neutral-100";

  return (
    <div className="relative z-30 w-full rounded-2xl bg-white shadow-[0_20px_60px_-8px_rgba(0,13,26,0.55)] ring-1 ring-black/5">

      {/* ══════════════════════════════════════════
          MOBILE LAYOUT  (hidden on lg+)
          ══════════════════════════════════════════ */}
      <div className="lg:hidden">

        {/* Pickup + Divider + Drop stacked with floating swap on right */}
        <div className="relative">

          {/* Pickup field */}
          <div
            ref={sourceRef}
            className={`relative px-5 pt-5 pb-4 ${showSourceSuggestions ? "z-[100]" : "z-10"}`}
          >
            <div
              className="flex cursor-text items-center gap-3"
              onClick={() => pickupInputRef.current?.focus()}
              role="presentation"
            >
              <Navigation2 className="h-[17px] w-[17px] shrink-0 text-neutral-400" strokeWidth={2} />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-400">
                  Leaving From
                </span>
                <input
                  ref={pickupInputRef}
                  type="text"
                  value={source}
                  onChange={onSourceChange}
                  onFocus={onSourceFocus}
                  placeholder="Search city"
                  autoComplete="off"
                  className="mt-1 w-full border-0 bg-transparent p-0 text-[16px] font-semibold text-neutral-900 outline-none placeholder:font-normal placeholder:text-neutral-300"
                />
              </div>
            </div>
            {originError && (
              <p className="mt-1 pl-7 text-xs font-medium text-destructive">{originError}</p>
            )}
            {showSourceSuggestions && (
              <CityDropdown
                items={filteredSources}
                emptyLabel="No pickup city found"
                onSelect={onSelectSource}
                title={source?.trim() ? "SEARCH RESULTS" : "POPULAR CITIES"}
              />
            )}
          </div>

          {/* Divider line — swap button floats on the right edge straddling it */}
          <div className="relative mx-5 border-t border-dashed border-neutral-200">
            <button
              type="button"
              onClick={onSwap}
              aria-label="Swap pickup and drop"
              className="absolute right-0 -top-[18px] z-20 flex h-9 w-9 items-center justify-center rounded-full border border-neutral-200 bg-white text-shuttle-dark shadow-md transition-all active:scale-95 hover:border-[#addff1] hover:bg-[#addff1]/15"
            >
              <ArrowUpDown className="h-[15px] w-[15px]" strokeWidth={2.5} />
            </button>
          </div>

          {/* Drop field */}
          <div
            ref={destRef}
            className={`relative px-5 pt-4 pb-5 ${showDestSuggestions ? "z-[100]" : "z-10"}`}
          >
            <div
              className="flex cursor-text items-center gap-3"
              onClick={() => dropInputRef.current?.focus()}
              role="presentation"
            >
              <MapPin className="h-[17px] w-[17px] shrink-0 text-neutral-400" strokeWidth={2} />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-400">
                  Going To
                </span>
                <input
                  ref={dropInputRef}
                  type="text"
                  value={destination}
                  onChange={onDestinationChange}
                  onFocus={onDestinationFocus}
                  placeholder="Search city"
                  autoComplete="off"
                  className="mt-1 w-full border-0 bg-transparent p-0 text-[16px] font-semibold text-neutral-900 outline-none placeholder:font-normal placeholder:text-neutral-300"
                />
              </div>
            </div>
            {destinationError && (
              <p className="mt-1 pl-7 text-xs font-medium text-destructive">{destinationError}</p>
            )}
            {showDestSuggestions && (
              <CityDropdown
                items={filteredDestinations}
                emptyLabel="No drop city found"
                onSelect={onSelectDestination}
                title={destination?.trim() ? "SEARCH RESULTS" : "POPULAR CITIES"}
              />
            )}
          </div>
        </div>

        {/* Date section */}
        <div className="border-t border-neutral-100 px-5 py-4">
          <div className="mb-3 flex items-center gap-2">
            <Calendar className="h-4 w-4 text-neutral-400" strokeWidth={2} />
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
              Journey Date
            </span>
          </div>
          <div
            className="flex gap-2.5 overflow-x-auto pb-1"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
          >
            {upcomingDates.map(({ iso, day, dayName, isToday }) => (
              <button
                key={iso}
                type="button"
                onClick={() => onDateChange(iso)}
                className={`flex min-w-[52px] shrink-0 flex-col items-center rounded-xl px-2.5 py-2.5 text-center transition-all active:scale-95 ${
                  date === iso
                    ? "bg-shuttle-dark text-white shadow-sm"
                    : "border border-neutral-100 bg-neutral-50 text-neutral-700 hover:border-neutral-200"
                }`}
              >
                <span className={`text-[9px] font-semibold uppercase leading-none ${date === iso ? "text-white/65" : "text-neutral-400"}`}>
                  {isToday ? "Today" : dayName}
                </span>
                <span className="mt-1 text-[18px] font-black leading-none">{day}</span>
              </button>
            ))}
          </div>
          <input
            ref={dateInputRef}
            type="date"
            value={date}
            min={todayISO()}
            onChange={(e) => onDateChange(e.target.value)}
            className="sr-only"
            tabIndex={-1}
          />
        </div>

        {/* Search button */}
        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={onSearch}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(135deg,#003152_0%,#0c5a77_55%,#2aa6cf_100%)] py-4 text-[15px] font-bold text-white transition-opacity hover:opacity-95 active:opacity-90"
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={2.5} />
            Search Buses
          </button>
        </div>

      </div>

      {/* ══════════════════════════════════════════
          DESKTOP LAYOUT  (hidden below lg)
          ══════════════════════════════════════════ */}
      <div className="hidden min-h-[5.25rem] items-stretch lg:flex">

        {/* Pickup */}
        <div className={`relative min-w-0 flex-1 ${cellDivider}`}>
          <PickDropField
            fieldRef={sourceRef}
            inputRef={pickupInputRef}
            Icon={Navigation2}
            title="Select Pickup"
            value={source}
            placeholder="Search city"
            onChange={onSourceChange}
            onFocus={onSourceFocus}
            onContainerClick={() => pickupInputRef.current?.focus()}
            error={originError}
            suggestionsOpen={showSourceSuggestions}
            filteredItems={filteredSources}
            onSelect={onSelectSource}
            emptyLabel="No pickup city found"
          />
        </div>

        {/* Swap */}
        <div className={`flex w-12 shrink-0 items-center justify-center ${cellDivider}`}>
          <button
            type="button"
            onClick={onSwap}
            aria-label="Swap pickup and drop"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-neutral-200 bg-neutral-50 text-shuttle-dark transition-all hover:scale-105 hover:border-[#addff1] hover:bg-[#addff1]/25"
          >
            <ArrowLeftRight className="h-[16px] w-[16px]" strokeWidth={2} />
          </button>
        </div>

        {/* Drop */}
        <div className={`relative min-w-0 flex-1 ${cellDivider}`}>
          <PickDropField
            fieldRef={destRef}
            inputRef={dropInputRef}
            Icon={MapPin}
            title="Select Drop Point"
            value={destination}
            placeholder="Search city"
            onChange={onDestinationChange}
            onFocus={onDestinationFocus}
            onContainerClick={() => dropInputRef.current?.focus()}
            error={destinationError}
            suggestionsOpen={showDestSuggestions}
            filteredItems={filteredDestinations}
            onSelect={onSelectDestination}
            emptyLabel="No drop city found"
          />
        </div>

        {/* Date + chips */}
        <div className={`flex flex-[1.15] items-center gap-4 px-4 py-3.5 ${cellDivider}`}>
          <button
            type="button"
            onClick={openDatePicker}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <Calendar className={ICON_GREY} strokeWidth={2} aria-hidden />
            <div className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-400">
                Departure
              </span>
              <span className="mt-1 block text-[15px] font-semibold tabular-nums text-neutral-900">
                {formatIsoDateToDmy(date) || "Select date"}
              </span>
            </div>
          </button>
          <input
            ref={dateInputRef}
            type="date"
            value={date}
            min={todayISO()}
            onChange={(e) => onDateChange(e.target.value)}
            className="sr-only"
            tabIndex={-1}
          />
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              onClick={() => onDateChange(todayISO())}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                date === todayISO()
                  ? "bg-shuttle-dark text-white shadow-sm"
                  : "border border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => onDateChange(tomorrowISO())}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                date === tomorrowISO()
                  ? "bg-shuttle-dark text-white shadow-sm"
                  : "border border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              Tomorrow
            </button>
          </div>
        </div>

        {/* Search button */}
        <div className="flex flex-[0_0_auto]">
          <Button
            type="button"
            onClick={onSearch}
            className="h-full min-w-[8.5rem] rounded-none rounded-r-2xl border-0 bg-[linear-gradient(135deg,#003152_0%,#0c5a77_55%,#2aa6cf_100%)] px-7 text-[15px] font-bold text-white transition-opacity hover:opacity-95"
          >
            Search
            <ChevronRight className="h-5 w-5" strokeWidth={2.5} aria-hidden />
          </Button>
        </div>

      </div>
    </div>
  );
}
