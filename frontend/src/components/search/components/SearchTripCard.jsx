import React from "react";
import {
  ArrowRight,
  BusFront,
  ShieldCheck,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";

function RatingBadge({ value, count }) {
  if (!value) return null;
  return (
    <div className="flex flex-col items-center rounded-xl bg-emerald-50 px-3 py-2 text-center">
      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2 py-0.5 text-xs font-black text-white">
        <Star size={10} fill="currentColor" strokeWidth={0} /> {value}
      </span>
      {count && <span className="mt-1 text-[10px] font-bold text-emerald-700">{count}</span>}
    </div>
  );
}

export default function SearchTripCard({ trip, onBook }) {
  const seatLabel = trip.availableSeats == null ? "Seats" : `${trip.availableSeats} seats`;
  const hasRating = Number(trip.ratingValue) > 0;

  return (
    <article className="relative overflow-hidden rounded-2xl bg-white shadow-[0_2px_16px_rgba(0,49,82,0.07)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_32px_rgba(0,49,82,0.13)]">

      {/* Left brand accent bar */}
      <div className="absolute inset-y-0 left-0 w-[3px] rounded-l-2xl bg-gradient-to-b from-[#003152] via-[#0c5a77] to-[#2aa6cf]" />

      <div className="p-4 pl-5 md:p-5 md:pl-6">

        {/* ── Row 1: Bus info + rating/seats ── */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-[#003152]/8 px-2.5 py-0.5 text-[11px] font-bold text-[#003152]">
                {trip.statusLabel}
              </span>
              <BusFront size={14} className="text-neutral-300" />
              {trip.busNumber && (
                <span className="text-[11px] font-semibold text-neutral-400">{trip.busNumber}</span>
              )}
            </div>
            <h3 className="line-clamp-1 text-base font-black text-[#003152] md:text-lg">{trip.busName}</h3>
            <p className="mt-0.5 line-clamp-1 text-sm font-medium text-neutral-500">
              {trip.busType}{trip.amenities.length ? ` · ${trip.amenities.slice(0, 2).join(" · ")}` : ""}
            </p>
          </div>
          {hasRating ? (
            <RatingBadge value={trip.ratingValue} count={trip.ratingCount} />
          ) : (
            <div className="shrink-0 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Available</p>
              <p className="text-sm font-black text-[#003152]">{seatLabel}</p>
            </div>
          )}
        </div>

        {/* ── Row 2: Time block ── */}
        <div className="mt-4 flex items-center gap-3">
          <div className="shrink-0">
            <p className="text-2xl font-black tabular-nums text-[#003152]">{trip.tripTime}</p>
            <p className="mt-0.5 text-xs font-semibold text-neutral-400">{trip.sourceLabel}</p>
          </div>

          <div className="flex min-w-0 flex-1 flex-col items-center gap-1 px-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-neutral-400">{trip.durationLabel}</p>
            <div className="flex w-full items-center gap-1">
              <div className="h-px flex-1 bg-gradient-to-r from-[#003152]/25 via-[#addff1] to-[#2aa6cf]/35" />
              <ArrowRight size={13} className="shrink-0 text-[#2aa6cf]" strokeWidth={2.5} />
            </div>
            <p className="line-clamp-1 text-center text-[10px] font-medium text-neutral-400">{trip.routeName}</p>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-2xl font-black tabular-nums text-[#003152]">{trip.arrivalTime}</p>
            <p className="mt-0.5 text-xs font-semibold text-neutral-400">{trip.destinationLabel}</p>
          </div>
        </div>

        {/* ── Row 3: Tags + Fare + CTA ── */}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-neutral-100 pt-4">
          <div className="flex flex-wrap gap-1.5">
            {trip.amenities.slice(0, 3).map((amenity) => (
              <span key={amenity} className="rounded-lg bg-[#f0f4f8] px-2.5 py-1 text-xs font-semibold text-neutral-600">
                {amenity}
              </span>
            ))}
            {trip.driverName && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#f0f4f8] px-2.5 py-1 text-xs font-semibold text-neutral-500">
                <ShieldCheck size={11} strokeWidth={2} /> {trip.driverName}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="text-right">
              <p className="text-xl font-black text-[#003152]">{trip.fareLabel}</p>
              <p className="text-[10px] font-semibold text-neutral-400">onwards</p>
            </div>
            <Button
              type="button"
              onClick={() => onBook(trip)}
              className="h-11 rounded-xl bg-[linear-gradient(135deg,#003152_0%,#0c5a77_55%,#2aa6cf_100%)] px-5 text-sm font-black text-white shadow-md shadow-[#003152]/20 transition-opacity hover:opacity-95"
            >
              View Seats
              <ArrowRight size={14} strokeWidth={2.5} />
            </Button>
          </div>
        </div>

      </div>
    </article>
  );
}
