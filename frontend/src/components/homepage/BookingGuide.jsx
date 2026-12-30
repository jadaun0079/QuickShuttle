import React from "react"
import {
  Search,
  CalendarDays,
  Bus,
  Armchair,
  CreditCard,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Smartphone,
  Ticket,
} from "lucide-react"

function SectionIllustration({ src, alt }) {
  return (
    <div className="relative mx-auto flex aspect-square w-full max-w-[400px] items-center justify-center overflow-hidden rounded-3xl">
      {/* Decorative blobs behind image */}
      <div className="absolute -left-8 -top-8 h-32 w-32 rounded-full bg-shuttle-light/20" />
      <div className="absolute -bottom-6 -right-6 h-28 w-28 rounded-full bg-shuttle-dark/5" />
      <div className="absolute right-10 top-8 h-16 w-16 rounded-full bg-shuttle-light/15" />
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="relative z-10 h-full w-full object-contain"
      />
    </div>
  )
}

/* ── Section data ──────────────────────────── */
const SECTIONS = [
  {
    id: "how-to-book",
    tag: "Simple & Secure",
    heading: "How to Book a Shuttle on QuickShuttle",
    body: "Passenger bookings are completed in the QuickShuttle Passenger App. Follow these steps to reserve your seat:",
    steps: [
      { icon: Search, text: "Open the Passenger App and enter your pickup city and drop-off destination." },
      { icon: CalendarDays, text: "Pick your travel date using the calendar selector and tap Search." },
      { icon: Bus, text: "Browse the list of available shuttles with fares, timings, and amenities." },
      { icon: Armchair, text: "Choose your preferred seat, then confirm boarding and dropping stops." },
      { icon: CreditCard, text: "Fill in passenger details and complete payment through PhonePe using an available UPI, card, or net-banking option." },
    ],
    afterText:
      "Once payment is confirmed, your M-ticket is available immediately in My Bookings. Confirmation is also sent to your registered contact details through the enabled SMS, WhatsApp, email, or push channels.",
    image: "/p1.png",
    imageAlt: "How to book a shuttle on QuickShuttle",
    reversed: false,
  },
  {
    id: "last-minute",
    tag: "Never Miss a Ride",
    heading: "Last-Minute Shuttle Booking",
    body: "Plans can change. QuickShuttle shows the scheduled trips and current seat inventory returned by the booking system, including services that remain available close to departure.",
    bullets: [
      { icon: Clock, text: "Booked and payment-locked seats are disabled before checkout." },
      { icon: Ticket, text: "Any active offer and its validity terms are shown from the live offer system." },
      { icon: ShieldCheck, text: "The server validates the seat again before accepting payment." },
    ],
    afterText:
      "Seat availability can change while another passenger completes payment. If a paid seat conflict occurs, the booking system starts the applicable original-source refund workflow.",
    image: "/p2.png",
    imageAlt: "Last-minute shuttle booking on QuickShuttle",
    reversed: true,
  },
  {
    id: "best-way",
    tag: "Travel Smarter",
    heading: "The Smartest Way to Book Your Shuttle Ticket",
    body: "Compare available shuttle fares, timings, boarding points, amenities, and seats in one booking flow. The amount payable is shown before PhonePe checkout begins.",
    bullets: [
      { icon: Smartphone, text: "Sign in and book securely from the QuickShuttle Passenger App." },
      { icon: Ticket, text: "View tickets and cancel eligible bookings from My Bookings." },
      { icon: CheckCircle2, text: "Review the trip, passenger, seat, and final payment details before paying." },
    ],
    afterText:
      "The policies published on this website apply to bookings completed through the QuickShuttle Passenger App.",
    image: "/p3.png",
    imageAlt: "Best way to book shuttle tickets on QuickShuttle",
    reversed: false,
  },
]

/* ── Component ─────────────────────────────── */
export default function BookingGuide() {
  return (
    <section className="qs-section bg-[#F8FAFC]">
      <div className="container mx-auto px-5 md:px-6 space-y-20 md:space-y-28">
        {SECTIONS.map((sec) => (
          <article
            key={sec.id}
            className={`flex flex-col items-center gap-10 md:gap-16 lg:gap-20 ${
              sec.reversed ? "md:flex-row-reverse" : "md:flex-row"
            }`}
          >
            {/* ── Text side ── */}
            <div className="w-full md:w-1/2">
              <span className="mb-3 inline-block text-[11px] font-black uppercase tracking-[0.22em] text-[var(--shuttle-accent-warm)]">
                {sec.tag}
              </span>
              <h2 className="text-2xl font-black leading-snug text-shuttle-dark md:text-3xl lg:text-4xl">
                {sec.heading}
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-500 md:text-base">
                {sec.body}
              </p>

              {/* Step list (section 1) */}
              {sec.steps && (
                <ul className="mt-6 space-y-4">
                  {sec.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-shuttle-dark/5 text-shuttle-dark">
                        <step.icon size={15} strokeWidth={2} />
                      </span>
                      <p className="text-sm leading-relaxed text-slate-600">{step.text}</p>
                    </li>
                  ))}
                </ul>
              )}

              {/* Bullet list (sections 2 & 3) */}
              {sec.bullets && (
                <ul className="mt-6 space-y-4">
                  {sec.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-shuttle-dark/5 text-shuttle-dark">
                        <b.icon size={15} strokeWidth={2} />
                      </span>
                      <p className="text-sm leading-relaxed text-slate-600">{b.text}</p>
                    </li>
                  ))}
                </ul>
              )}

              {sec.afterText && (
                <p className="mt-6 text-sm leading-relaxed text-slate-500 md:text-base">
                  {sec.afterText}
                </p>
              )}
            </div>

            {/* ── Illustration side ── */}
            <div className="w-full md:w-1/2">
              <SectionIllustration src={sec.image} alt={sec.imageAlt} />
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
