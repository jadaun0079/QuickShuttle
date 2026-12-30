import React, { useState } from "react"
import { Search, ArrowUpDown, SlidersHorizontal, MapPin } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function RouteSearchFilters({
  searchQuery,
  setSearchQuery,
  fromQuery,
  setFromQuery,
  toQuery,
  setToQuery,
  fromOptions = [],
  toOptions = [],
  sortBy = "relevance",
  setSortBy,
  onSwap,
  cityTabs = [],
  activeCity = "All",
  setActiveCity,
  activeFiltersCount = 0,
  showCityTabs = true,
  showSort = true,
  className = "",
}) {
  const [fromFocused, setFromFocused] = useState(false);
  const [toFocused, setToFocused] = useState(false);

  // Use a slight delay on blur so we can click options
  const handleBlur = (setter) => {
    setTimeout(() => setter(false), 200);
  };

  const filteredFrom = fromQuery 
    ? fromOptions.filter(o => o.toLowerCase().includes(fromQuery.toLowerCase()) && o.toLowerCase() !== fromQuery.toLowerCase()) 
    : fromOptions;
  
  const filteredTo = toQuery 
    ? toOptions.filter(o => o.toLowerCase().includes(toQuery.toLowerCase()) && o.toLowerCase() !== toQuery.toLowerCase()) 
    : toOptions;

  return (
    <div className={`relative z-[100] bg-white border border-slate-100 rounded-3xl p-5 md:p-6 shadow-lg shadow-shuttle-dark/5 ${className}`}>
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3 md:gap-4">
        {/* Search Input */}
        <div className="flex-[1.2] flex items-center gap-3 rounded-2xl border border-slate-200 px-4 h-12 bg-white transition-all focus-within:border-shuttle-dark/40 focus-within:ring-2 focus-within:ring-shuttle-light/30">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by route name or stop"
            className="w-full bg-transparent outline-none text-sm font-semibold text-shuttle-dark placeholder:text-slate-400"
          />
        </div>

        {/* From & To Row (Mobile Side-by-Side) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 lg:flex-[2]">
          
          <div className={`relative flex-1 ${fromFocused ? 'z-50' : 'z-10'}`}>
            <input
              type="text"
              value={fromQuery}
              onChange={(e) => setFromQuery(e.target.value)}
              onFocus={() => setFromFocused(true)}
              onBlur={() => handleBlur(setFromFocused)}
              placeholder="From City/Stop"
              className="w-full h-12 rounded-2xl border border-slate-200 px-4 text-sm font-semibold text-shuttle-dark outline-none transition-all focus:border-shuttle-dark/40 focus:ring-2 focus:ring-shuttle-light/30 placeholder:text-slate-400"
            />
            {fromFocused && filteredFrom.length > 0 && (
              <div className="absolute top-[calc(100%+8px)] left-0 z-50 w-full max-h-[250px] overflow-y-auto rounded-2xl bg-white border border-slate-100 shadow-xl shadow-shuttle-dark/10 p-1.5 animate-in fade-in slide-in-from-top-2">
                {filteredFrom.map(opt => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setFromQuery(opt);
                      setFromFocused(false);
                    }}
                    className="flex items-center w-full gap-3 px-3 py-2.5 rounded-xl text-left transition-colors hover:bg-slate-50 focus:bg-slate-50"
                  >
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-50 text-emerald-500">
                      <MapPin size={12} />
                    </div>
                    <span className="text-[13px] font-bold text-shuttle-dark">{opt}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <Button
            onClick={onSwap}
            variant="outline"
            className="h-10 w-10 sm:h-12 sm:w-12 shrink-0 rounded-full sm:rounded-2xl border-slate-200 text-shuttle-dark hover:bg-slate-100 mx-auto"
          >
            <ArrowUpDown size={16} className="rotate-90 sm:rotate-0" />
          </Button>

          <div className={`relative flex-1 ${toFocused ? 'z-50' : 'z-10'}`}>
            <input
              type="text"
              value={toQuery}
              onChange={(e) => setToQuery(e.target.value)}
              onFocus={() => setToFocused(true)}
              onBlur={() => handleBlur(setToFocused)}
              placeholder="To City/Stop"
              className="w-full h-12 rounded-2xl border border-slate-200 px-4 text-sm font-semibold text-shuttle-dark outline-none transition-all focus:border-shuttle-dark/40 focus:ring-2 focus:ring-shuttle-light/30 placeholder:text-slate-400"
            />
            {toFocused && filteredTo.length > 0 && (
              <div className="absolute top-[calc(100%+8px)] left-0 z-50 w-full max-h-[250px] overflow-y-auto rounded-2xl bg-white border border-slate-100 shadow-xl shadow-shuttle-dark/10 p-1.5 animate-in fade-in slide-in-from-top-2">
                {filteredTo.map(opt => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setToQuery(opt);
                      setToFocused(false);
                    }}
                    className="flex items-center w-full gap-3 px-3 py-2.5 rounded-xl text-left transition-colors hover:bg-slate-50 focus:bg-slate-50"
                  >
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-50 text-rose-500">
                      <MapPin size={12} />
                    </div>
                    <span className="text-[13px] font-bold text-shuttle-dark">{opt}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sort */}
        {showSort && (
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 px-3 h-12 bg-white shrink-0 transition-all focus-within:border-shuttle-dark/40 focus-within:ring-2 focus-within:ring-shuttle-light/30">
            <SlidersHorizontal size={14} className="text-slate-400 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy?.(e.target.value)}
              className="bg-transparent text-sm font-bold text-shuttle-dark outline-none flex-1 pr-2 w-full lg:w-auto"
            >
              <option value="relevance">Relevance</option>
              <option value="fare_low">Fare: Low to High</option>
              <option value="fare_high">Fare: High to Low</option>
              <option value="shortest">Fastest First</option>
            </select>
          </div>
        )}
      </div>

      {showCityTabs && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-5 border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            {cityTabs.map((city) => (
              <button
                key={city}
                type="button"
                onClick={() => setActiveCity?.(city)}
                className={`px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-wider border transition-all ${
                  activeCity === city
                    ? "bg-shuttle-dark text-shuttle-light border-shuttle-dark shadow-md shadow-shuttle-dark/20"
                    : "bg-slate-50 text-slate-500 border-slate-100 hover:border-slate-300 hover:bg-white"
                }`}
              >
                {city}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs font-bold text-slate-500 self-start sm:self-auto">
            <span className="rounded-full bg-slate-100 px-3 py-1.5 border border-slate-200">
              {activeFiltersCount} active filter{activeFiltersCount === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
