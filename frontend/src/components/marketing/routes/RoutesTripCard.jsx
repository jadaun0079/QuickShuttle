import React from "react";
import { ArrowRight, BusFront, Calendar, Clock3, MapPin, Route, Users } from "lucide-react";
import { Button } from "@/components/ui/button";

function DetailPill({ children }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
      {children}
    </span>
  );
}

function StopRow({ label, city, tone }) {
  const dotClass = tone === "drop" ? "bg-rose-500 ring-rose-100" : "bg-emerald-500 ring-emerald-100";

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className={`h-3 w-3 shrink-0 rounded-full ring-8 ${dotClass}`} />
      <span className="min-w-0">
        <span className="block truncate text-base font-black text-shuttle-dark">{label}</span>
        {city && <span className="text-xs font-semibold text-slate-400">{city}</span>}
      </span>
    </div>
  );
}

export default function RoutesTripCard({ route, onView }) {
  const availabilityLabel =
    route.availableSeats == null
      ? "Seats in app"
      : `${route.availableSeats} of ${route.totalCapacity} seats`;

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[2rem] border border-white/70 bg-white shadow-lg shadow-shuttle-dark/5 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-shuttle-dark/10">
      <div className="border-b border-slate-100 bg-slate-50/70 p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="mb-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">{route.cityLabel}</p>
            <h3 className="line-clamp-2 text-xl font-black leading-tight text-shuttle-dark">{route.routeName}</h3>
          </div>
          <div className="shrink-0 rounded-2xl bg-shuttle-dark px-3 py-2 text-right text-shuttle-light">
            <p className="text-[9px] font-black uppercase tracking-wider text-white/60">Fare</p>
            <p className="text-base font-black">{route.fareLabel}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <DetailPill>
            <Calendar size={12} /> {route.tripDate}
          </DetailPill>
          <DetailPill>
            <Clock3 size={12} /> {route.tripTime}
          </DetailPill>
          <span className={`inline-flex items-center rounded-2xl border px-3 py-1.5 text-[10px] font-black uppercase tracking-wider ${route.statusClass}`}>
            {route.statusLabel}
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="relative mb-5 space-y-6">
          <div className="absolute left-1.5 top-3 bottom-3 border-l border-dashed border-slate-300" />
          <StopRow label={route.sourceLabel} city={route.sourceCity} tone="pickup" />
          <StopRow label={route.destinationLabel} city={route.destinationCity} tone="drop" />
        </div>

        <div className="mb-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-slate-100 bg-slate-50 px-3 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
              <Route size={12} /> Duration
            </p>
            <p className="mt-1 text-sm font-black text-shuttle-dark">{route.durationLabel}</p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50 px-3 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
              <Users size={12} /> Seats
            </p>
            <p className="mt-1 text-sm font-black text-shuttle-dark">{availabilityLabel}</p>
          </div>
        </div>

        <div className="mb-4 rounded-2xl border border-slate-100 bg-white px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-black text-shuttle-dark">
            <BusFront size={15} /> {route.busName}
          </p>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            {[route.busNumber, route.busType].filter(Boolean).join(" - ") || "Bus details in app"}
          </p>
        </div>

        {route.stopLabels.length > 0 && (
          <div className="mb-5">
            <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Key stops</p>
            <div className="flex flex-wrap gap-2">
              {route.stopLabels.slice(0, 4).map((stop) => (
                <span key={stop} className="rounded-2xl bg-shuttle-light/30 px-3 py-1.5 text-xs font-bold text-shuttle-dark">
                  <MapPin size={11} className="mr-1 inline" />
                  {stop}
                </span>
              ))}
            </div>
          </div>
        )}

        <Button
          type="button"
          onClick={() => onView(route)}
          className="mt-auto h-12 rounded-2xl bg-shuttle-dark font-black text-shuttle-light hover:bg-shuttle-dark/95"
        >
          Search this trip
          <ArrowRight size={16} />
        </Button>
      </div>
    </article>
  );
}

