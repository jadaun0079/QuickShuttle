import React from "react";
import { Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import RoutesTripCard from "@/components/marketing/routes/RoutesTripCard";

function LoadingGrid() {
  return (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {[1, 2, 3, 4, 5, 6].map((item) => (
        <div key={item} className="h-96 animate-pulse rounded-[2rem] border border-white/70 bg-white shadow-lg shadow-shuttle-dark/5">
          <div className="h-28 rounded-t-[2rem] bg-slate-100" />
          <div className="space-y-4 p-5">
            <div className="h-4 rounded bg-slate-100" />
            <div className="h-4 w-2/3 rounded bg-slate-100" />
            <div className="h-24 rounded-3xl bg-slate-50" />
            <div className="h-12 rounded-2xl bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TripSection({ title, subtitle, children }) {
  return (
    <div>
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-black text-shuttle-dark">{title}</h2>
          <p className="text-sm font-semibold text-slate-500">{subtitle}</p>
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </div>
  );
}

export default function RoutesResults({
  loading,
  error,
  dateFilter,
  fetchRoutes,
  filteredAll,
  filteredToday,
  filteredUpcoming,
  onFindBuses,
}) {
  if (loading) return <LoadingGrid />;

  if (error) {
    return (
      <div className="rounded-[2rem] border border-rose-100 bg-white p-10 text-center shadow-sm">
        <p className="text-sm font-bold text-rose-600">{error}</p>
        <Button onClick={() => fetchRoutes(dateFilter)} className="mt-5 rounded-2xl bg-shuttle-dark text-shuttle-light">
          Try Again
        </Button>
      </div>
    );
  }

  if (filteredAll.length === 0) {
    return (
      <div className="rounded-[2rem] border border-white/70 bg-white p-10 text-center shadow-sm">
        <Calendar size={30} className="mx-auto text-slate-300" />
        <p className="mt-4 text-lg font-black text-shuttle-dark">No matching trips found</p>
        <p className="mt-2 text-sm font-semibold text-slate-500">Try another date, city, or stop filter.</p>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {filteredToday.length > 0 && (
        <TripSection title="Running Today" subtitle={`${filteredToday.length} trip${filteredToday.length === 1 ? "" : "s"} available today`}>
          {filteredToday.map((trip) => (
            <RoutesTripCard key={trip.id} route={trip} onView={onFindBuses} />
          ))}
        </TripSection>
      )}

      {filteredUpcoming.length > 0 && (
        <TripSection title="Upcoming Trips" subtitle={`${filteredUpcoming.length} upcoming trip${filteredUpcoming.length === 1 ? "" : "s"}`}>
          {filteredUpcoming.map((trip) => (
            <RoutesTripCard key={trip.id} route={trip} onView={onFindBuses} />
          ))}
        </TripSection>
      )}
    </div>
  );
}

