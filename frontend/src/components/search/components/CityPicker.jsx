import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, MapPin, Search, X } from "lucide-react";

export default function CityPicker({ title, cities, value, open, onOpen, onClose, onSelect, disabled }) {
  const [query, setQuery] = useState("");

  const filteredCities = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return cities;
    return cities.filter((city) => city.toLowerCase().includes(normalized));
  }, [cities, query]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  return (
    <div className={`relative ${open ? "z-[120]" : "z-20"}`}>
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        className={`flex h-16 w-full items-center justify-between rounded-3xl border px-4 text-left shadow-sm backdrop-blur-xl transition disabled:cursor-not-allowed disabled:opacity-60 ${
          open
            ? "border-shuttle-dark/30 bg-white ring-4 ring-shuttle-light/30"
            : "border-white/70 bg-white/80 hover:bg-white"
        }`}
      >
        <span className="min-w-0">
          <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">{title}</span>
          <span className={`mt-1 block truncate text-base font-black ${value ? "text-shuttle-dark" : "text-slate-400"}`}>
            {value || "Choose city"}
          </span>
        </span>
        <ChevronDown size={18} className={`text-shuttle-dark transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+0.75rem)] z-[130] overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-2xl shadow-shuttle-dark/10">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Available cities</p>
              <h3 className="text-sm font-black text-shuttle-dark">{title}</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-shuttle-dark"
              aria-label="Close city picker"
            >
              <X size={15} />
            </button>
          </div>

          <div className="border-b border-slate-100 px-3 py-3">
            <label className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 focus-within:border-shuttle-dark/30 focus-within:ring-4 focus-within:ring-shuttle-light/20">
              <Search size={14} className="text-slate-400" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search city"
                className="w-full bg-transparent text-sm font-semibold text-shuttle-dark outline-none placeholder:text-slate-400"
              />
            </label>
          </div>

          <div className="max-h-64 overflow-y-auto p-2">
            {filteredCities.length > 0 ? (
              filteredCities.map((city) => (
                <button
                  type="button"
                  key={city}
                  onClick={() => onSelect(city)}
                  className={`mb-1 flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition ${
                    city === value
                      ? "bg-shuttle-dark text-shuttle-light"
                      : "bg-slate-50 text-shuttle-dark hover:bg-shuttle-light/25"
                  }`}
                >
                  <MapPin size={15} className={city === value ? "text-shuttle-light" : "text-slate-400"} />
                  <span className="text-sm font-black">{city}</span>
                </button>
              ))
            ) : (
              <div className="px-3 py-8 text-center text-xs font-black uppercase tracking-wider text-slate-400">
                No city found
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

