import React from "react"
import {
  MapPin,
  Armchair,
  Wifi,
  Shield,
  Smartphone,
  Zap,
} from "lucide-react"

const FEATURES = [
  {
    icon: MapPin,
    title: "Live Shuttle Tracking",
    desc: "Follow location and stop progress for active trips when live tracking is available for the assigned vehicle.",
    accent: "bg-emerald-50 text-emerald-600",
  },
  {
    icon: Armchair,
    title: "Reserved Seat Booking",
    desc: "Choose an available seat and receive its confirmed assignment after successful payment verification.",
    accent: "bg-blue-50 text-blue-600",
  },
  {
    icon: Wifi,
    title: "Clear Amenity Details",
    desc: "Review the amenities listed for each bus, such as AC or Wi-Fi where the operator has made them available.",
    accent: "bg-violet-50 text-violet-600",
  },
  {
    icon: Shield,
    title: "Controlled Boarding",
    desc: "Trip assignments, digital tickets, and QR-based boarding controls support an organized passenger journey.",
    accent: "bg-amber-50 text-amber-600",
  },
  {
    icon: Smartphone,
    title: "Clear Booking Flow",
    desc: "Use the Passenger App to search, compare, select seats, review the fare, and complete PhonePe checkout.",
    accent: "bg-rose-50 text-rose-600",
  },
  {
    icon: Zap,
    title: "Instant Digital Tickets",
    desc: "Access the M-ticket immediately in My Bookings after payment confirmation, with contact-channel delivery enabled for your booking details.",
    accent: "bg-teal-50 text-teal-600",
  },
]

export default function Features() {
  return (
    <section className="bg-white py-16 md:py-24">
      <div className="container mx-auto px-5 md:px-6">
        {/* Header */}
        <div className="mx-auto mb-12 max-w-2xl text-center md:mb-16">
          <span className="mb-3 inline-block text-[11px] font-black uppercase tracking-[0.22em] text-[var(--shuttle-accent-warm)]">
            Why QuickShuttle
          </span>
          <h2 className="text-2xl font-black leading-snug text-shuttle-dark md:text-3xl lg:text-4xl">
            Everything You Need for a{" "}
            <span className="bg-gradient-to-r from-shuttle-dark to-shuttle-mid bg-clip-text text-transparent">
              Better Commute
            </span>
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-500 md:text-base">
            From booking to boarding — a seamless ride experience designed around you.
          </p>
        </div>

        {/* Feature grid */}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 md:gap-6">
          {FEATURES.map((f) => (
            <article
              key={f.title}
              className="group relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:shadow-shuttle-dark/5 md:p-8"
            >
              {/* Icon */}
              <div
                className={`mb-5 inline-flex h-11 w-11 items-center justify-center rounded-xl ${f.accent} transition-transform duration-300 group-hover:scale-110`}
              >
                <f.icon size={20} strokeWidth={1.8} />
              </div>

              {/* Text */}
              <h3 className="text-base font-black text-shuttle-dark md:text-lg">
                {f.title}
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
                {f.desc}
              </p>

              {/* Subtle corner decoration */}
              <div className="pointer-events-none absolute -bottom-6 -right-6 h-24 w-24 rounded-full bg-slate-50 transition-all duration-500 group-hover:scale-150" />
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
