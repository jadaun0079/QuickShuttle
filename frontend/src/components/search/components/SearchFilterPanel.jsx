import React, { useMemo, useState } from "react";
import { ArrowUpDown, BusFront, Calendar, ChevronDown, Loader2, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  filterCityOptionsByQuery,
  todayISO,
} from "@/utils/publicRouteData";

const MAX_SUGGESTIONS = 8;

const normalizeOptions = (options, cities) => {
  if (options?.length) return options;
  return cities.map((city) => ({ city, points: [], summary: "" }));
};

function CityInput({
  label,
  placeholder,
  value,
  options,
  cities,
  onChange,
  tone,
  surfaceClassName = "rounded-3xl shadow-sm",
}) {
  const [focused, setFocused] = useState(false);
  const searchOptions = useMemo(() => normalizeOptions(options, cities), [cities, options]);
  const filteredOptions = useMemo(() => {
    const filtered = filterCityOptionsByQuery(searchOptions, value);
    return filtered.slice(0, MAX_SUGGESTIONS);
  }, [searchOptions, value]);
  const dotClass = tone === "drop" ? "bg-shuttle-light ring-shuttle-light/25" : "bg-shuttle-dark ring-shuttle-dark/10";

  return (
    <div className={`relative ${focused ? "z-[80]" : "z-20"}`}>
      <label
        className={`flex min-h-16 items-center gap-3 border border-slate-100 bg-white px-4 py-3 transition focus-within:border-shuttle-dark/30 focus-within:ring-4 focus-within:ring-shuttle-light/25 ${surfaceClassName}`}
      >
        <span className={`h-3 w-3 shrink-0 rounded-full ring-8 ${dotClass}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">{label}</span>
          <input
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => window.setTimeout(() => setFocused(false), 160)}
            placeholder={placeholder}
            className="mt-0.5 w-full bg-transparent text-base font-black text-shuttle-dark outline-none placeholder:text-slate-300"
          />
        </span>
      </label>

      {focused && (
        <div className="absolute left-0 right-0 top-[calc(100%+0.65rem)] z-[90] max-h-72 overflow-y-auto rounded-3xl border border-slate-100 bg-white p-2 shadow-2xl shadow-shuttle-dark/10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {filteredOptions.length > 0 ? filteredOptions.map((item) => (
            <button
              key={`${item.city}-${item.summary}`}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(item.city);
                setFocused(false);
              }}
              className="flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left text-sm font-black text-shuttle-dark transition hover:bg-slate-50"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-slate-50 text-slate-400">
                <MapPin size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.city}</span>
                {(item.summary || (item.points && item.points.length > 0)) && (
                  <span className="mt-0.5 block text-xs font-semibold leading-snug text-slate-400">
                    {item.summary ||
                      item.points.slice(0, 3).join(", ") + (item.points.length > 3 ? ` +${item.points.length - 3}` : "")}
                  </span>
                )}
              </span>
            </button>
          )) : (
            <div className="px-4 py-8 text-center text-xs font-black uppercase tracking-wider text-slate-400">
              No matching city or stop — try Gurugram, Noida…
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const SORT_OPTIONS = [
  { key: "", label: "Earliest departure" },
  { key: "low_fare", label: "Low fare first" },
];

const tomorrowISO = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export default function SearchFilterPanel({
  cities,
  sourceOptions,
  destinationOptions,
  startCity,
  endCity,
  journeyDate,
  loading,
  cityLoading,
  onStartCityChange,
  onEndCityChange,
  onJourneyDateChange,
  onSwap,
  onSearch,
  busNumber = "",
  onBusNumberChange,
  apiSortBy = "",
  onApiSortByChange,
}) {
  const [showExtraFilters, setShowExtraFilters] = useState(false);
  const todayDate = todayISO();
  const tomorrowDate = useMemo(tomorrowISO, []);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSearch();
      }}
      className="overflow-visible rounded-[1.25rem] border border-white/80 bg-white shadow-xl shadow-shuttle-dark/10"
    >
   
      {/* ══════════════════════════════
          MOBILE LAYOUT  (hidden on lg+)
          ══════════════════════════════ */}
      <div className="lg:hidden">

        {/* Pickup + swap divider + Drop */}
        <div className="relative px-3 pb-2 pt-3">
          {/* From */}
          <div className="relative">
            <CityInput
              label="From"
              placeholder="Boarding point · city or stop"
              value={startCity}
              options={sourceOptions}
              cities={cities}
              onChange={onStartCityChange}
              tone="pickup"
              surfaceClassName="rounded-t-3xl rounded-b-none border-b-0 shadow-none"
            />
          </div>
          {/* Swap button overlaps the join between pickup and drop */}
          <div className="relative z-30 h-0">
            <button
              type="button"
              onClick={onSwap}
              aria-label="Swap cities"
              className="absolute right-3 top-0 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-200 bg-white text-shuttle-dark shadow-md transition-all active:scale-95 hover:border-[#addff1] hover:bg-[#addff1]/15"
            >
              <ArrowUpDown size={15} strokeWidth={2.5} />
            </button>
          </div>
          {/* To */}
          <div className="relative">
            <CityInput
              label="To"
              placeholder="Drop-off point · city or stop"
              value={endCity}
              options={destinationOptions}
              cities={cities}
              onChange={onEndCityChange}
              tone="drop"
              surfaceClassName="rounded-b-3xl rounded-t-none shadow-none"
            />
          </div>
        </div>

        {/* Date row */}
        <div className="flex items-center gap-3 border-t border-slate-100 px-5 py-4">
          <Calendar size={17} className="shrink-0 text-shuttle-dark" />
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Journey Date</span>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={journeyDate}
                min={todayDate}
                onChange={(event) => onJourneyDateChange(event.target.value)}
                className="bg-transparent text-sm font-black text-shuttle-dark outline-none"
              />
              <button
                type="button"
                onClick={() => onJourneyDateChange(todayDate)}
                className={`rounded-full px-3 py-1 text-xs font-black transition ${
                  journeyDate === todayDate
                    ? "bg-shuttle-dark text-white shadow-sm"
                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => onJourneyDateChange(tomorrowDate)}
                className={`rounded-full px-3 py-1 text-xs font-black transition ${
                  journeyDate === tomorrowDate
                    ? "bg-shuttle-dark text-white shadow-sm"
                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                }`}
              >
                Tomorrow
              </button>
            </div>
          </div>
        </div>

        {/* Search button */}
        <div className="px-3 pb-3">
          <Button
            type="submit"
            disabled={loading || cityLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(135deg,#003152_0%,#0c5a77_55%,#2aa6cf_100%)] py-3.5 text-[15px] font-black text-white shadow-md disabled:opacity-60"
          >
            {loading ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
            Search Buses
          </Button>
        </div>
      </div>

      {/* ══════════════════════════════
          DESKTOP LAYOUT  (hidden below lg)
          ══════════════════════════════ */}
      <div className="hidden lg:grid lg:items-stretch lg:grid-cols-[1fr_4rem_1fr_1.15fr_6.5rem]">
        <div className="border-r border-slate-100 p-3">
          <CityInput
            label="From"
            placeholder="Boarding point · city or stop"
            value={startCity}
            options={sourceOptions}
            cities={cities}
            onChange={onStartCityChange}
            tone="pickup"
          />
        </div>

        <button
          type="button"
          onClick={onSwap}
          className="mx-auto my-auto flex h-11 w-11 items-center justify-center rounded-full bg-shuttle-dark text-shuttle-light shadow-lg shadow-shuttle-dark/20 transition hover:bg-shuttle-dark/95"
          aria-label="Swap cities"
        >
          <ArrowUpDown size={17} />
        </button>

        <div className="border-x border-slate-100 p-3">
          <CityInput
            label="To"
            placeholder="Drop-off point · city or stop"
            value={endCity}
            options={destinationOptions}
            cities={cities}
            onChange={onEndCityChange}
            tone="drop"
          />
        </div>

        <label className="flex h-full min-h-20 items-center gap-3 border-r border-slate-100 px-5 py-3">
          <Calendar size={18} className="text-shuttle-dark" />
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Journey Date</span>
            <span className="mt-1 flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={journeyDate}
                min={todayDate}
                onChange={(event) => onJourneyDateChange(event.target.value)}
                className="bg-transparent text-base font-black text-shuttle-dark outline-none"
              />
              <button
                type="button"
                onClick={() => onJourneyDateChange(todayDate)}
                className={`rounded-full px-3 py-1 text-xs font-black transition ${
                  journeyDate === todayDate
                    ? "bg-shuttle-dark text-white shadow-sm shadow-shuttle-dark/20"
                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => onJourneyDateChange(tomorrowDate)}
                className={`rounded-full px-3 py-1 text-xs font-black transition ${
                  journeyDate === tomorrowDate
                    ? "bg-shuttle-dark text-white shadow-sm shadow-shuttle-dark/20"
                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                }`}
              >
                Tomorrow
              </button>
            </span>
          </span>
        </label>

        <Button
          type="submit"
          disabled={loading || cityLoading}
          className="m-3 h-auto rounded-full bg-shuttle-dark px-7 font-black text-shuttle-light shadow-lg shadow-shuttle-dark/20 hover:bg-shuttle-dark/95 disabled:opacity-60"
        >
          {loading ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
        </Button>
      </div>

      <button
        type="button"
        onClick={() => setShowExtraFilters((v) => !v)}
        className="flex w-full items-center justify-between border-t border-slate-100 px-4 py-2.5 text-left text-xs font-black uppercase tracking-[0.15em] text-slate-500 hover:bg-slate-50 md:px-5"
      >
        <span>{showExtraFilters ? "Hide filters" : "Filters"} · bus number & sort</span>
        <ChevronDown size={16} className={`shrink-0 transition-transform ${showExtraFilters ? "rotate-180" : ""}`} />
      </button>

      {showExtraFilters ? (
        <div className="border-t border-slate-100 px-4 pb-4 pt-2 md:px-5">
          <label className="block">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Bus number (optional)</span>
            <input
              type="text"
              value={busNumber}
              onChange={(e) => onBusNumberChange?.(e.target.value)}
              placeholder="DL01AB1234"
              className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-shuttle-dark outline-none focus:border-shuttle-dark/30"
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            {SORT_OPTIONS.map((option) => {
              const active = apiSortBy === option.key;
              return (
                <button
                  key={option.label}
                  type="button"
                  onClick={() => onApiSortByChange?.(option.key)}
                  className={`rounded-full px-4 py-2 text-xs font-black transition ${
                    active ? "bg-shuttle-dark text-white shadow-md" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-2 text-xs font-bold text-slate-500 lg:hidden">
        <BusFront size={14} />
        {cityLoading ? "Loading cities…" : `${cities.length} cities · pick boarding & drop`}
      </div>
    </form>
  );
}
