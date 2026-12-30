import React from "react";
import { Activity, Calendar, IndianRupee, LayoutGrid } from "lucide-react";
import { todayISO } from "@/utils/publicRouteData";

const tomorrowISO = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
};

function StatCard({ label, value, detail, icon: Icon }) {
  return (
    <div className="rounded-[2rem] border border-white/70 bg-white/85 p-5 shadow-sm shadow-shuttle-dark/5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">{label}</p>
        <Icon size={17} className="text-shuttle-dark/60" />
      </div>
      <p className="text-3xl font-black text-shuttle-dark">{value}</p>
      <p className="mt-1 text-xs font-semibold text-slate-500">{detail}</p>
    </div>
  );
}

export default function RoutesHero({
  summary,
  dateFilter,
  setDateFilter,
  loadingLabel,
  onClear,
  clearDisabled,
}) {
  const dateChips = [
    { label: "All Dates", value: "" },
    { label: "Today", value: todayISO() },
    { label: "Tomorrow", value: tomorrowISO() },
  ];

  return (
    <div className="relative">
      <div className="mx-auto mb-10 max-w-5xl text-center">
        <p className="mb-4 text-[11px] font-black uppercase tracking-[0.24em] text-shuttle-dark/60">
          Routes Explorer
        </p>
        <h1 className="text-4xl font-black leading-tight text-shuttle-dark md:text-6xl">
          Route discovery built around real scheduled buses.
        </h1>
        <p className="mx-auto mt-5 max-w-3xl text-base font-semibold leading-relaxed text-slate-600 md:text-lg">
          Browse active trips from the backend schedule, filter by city or stop, and inspect fares, duration, bus details, and route coverage before searching.
        </p>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Visible routes"
          value={summary.totalTrips}
          detail={`${summary.cityCount} city group${summary.cityCount === 1 ? "" : "s"} in filters`}
          icon={LayoutGrid}
        />
        <StatCard
          label="Average fare"
          value={summary.avgFare ? `Rs. ${summary.avgFare}` : "In App"}
          detail="Calculated from currently visible trips"
          icon={IndianRupee}
        />
        <StatCard
          label="Average duration"
          value={summary.avgMins ? `${summary.avgMins} mins` : "ETA in app"}
          detail="Based on route total time and trip window"
          icon={Activity}
        />
      </div>

      <div className="mb-5 rounded-[2rem] border border-white/70 bg-white/85 px-4 py-4 shadow-sm shadow-shuttle-dark/5 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Travel date</span>
            {dateChips.map(({ label, value }) => (
              <button
                key={label}
                type="button"
                onClick={() => setDateFilter(value)}
                className={`rounded-2xl border px-3 py-2 text-[10px] font-black uppercase tracking-wider transition ${
                  dateFilter === value
                    ? "border-shuttle-dark bg-shuttle-dark text-shuttle-light"
                    : "border-slate-200 bg-white text-slate-500 hover:border-shuttle-dark/30"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
            <label className="flex h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3">
              <Calendar size={14} className="text-slate-400" />
              <input
                type="date"
                value={dateFilter}
                min={todayISO()}
                onChange={(event) => setDateFilter(event.target.value)}
                className="bg-transparent text-xs font-black text-shuttle-dark outline-none"
              />
            </label>
            <button
              type="button"
              onClick={onClear}
              disabled={clearDisabled}
              className="h-11 rounded-2xl px-4 text-xs font-black uppercase tracking-wider text-shuttle-dark transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear all
            </button>
          </div>
        </div>

        <p className="mt-3 text-sm font-bold text-slate-500">{loadingLabel}</p>
      </div>
    </div>
  );
}

