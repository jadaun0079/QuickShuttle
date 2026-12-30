import React from "react"
import { Link } from "react-router-dom"
import {
  Search,
  Ticket,
  MapPinned,
  QrCode,
  BellRing,
  ShieldCheck,
  Clock3,
  Users,
  HeartHandshake,
  ArrowRight,
} from "lucide-react"
import Navbar from "@/components/homepage/Navbar"
import Footer from "@/components/homepage/Footer"
import { Button } from "@/components/ui/button"
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext"

const passengerFlow = [
  {
    icon: Search,
    title: "Search Smartly",
    description:
      "Find the best buses by source, destination, and date with a route discovery experience designed to be fast and simple.",
  },
  {
    icon: Ticket,
    title: "Book with Confidence",
    description:
      "Clear fares, route details, and a smooth booking handoff help you confirm your trip without confusion.",
  },
  {
    icon: MapPinned,
    title: "Track in Real Time",
    description:
      "Live movement and stop progress visibility during the trip reduce waiting stress and travel uncertainty.",
  },
  {
    icon: QrCode,
    title: "Board Safer",
    description:
      "QR-based validation and stop-level boarding controls create a safer and more organized pickup experience.",
  },
]

const driverAppImpact = [
  "Duty reminders in the driver app improve trip start discipline.",
  "Journey start and end controls keep route operations structured.",
  "Regular location updates make passenger tracking more reliable.",
  "Stop details and boarding flow improve pickup and drop execution.",
  "QR scanning reduces unauthorized boarding and strengthens safety.",
  "If duty is missed, escalation alerts activate the operations team quickly.",
]

const valueProps = [
  {
    icon: Clock3,
    title: "Daily Commute Reliability",
    detail:
      "You get predictable timing, better planning, and fewer surprises every day.",
  },
  {
    icon: ShieldCheck,
    title: "Safety and Trust",
    detail:
      "Verified boarding, controlled trip states, and transparent updates build confidence.",
  },
  {
    icon: HeartHandshake,
    title: "Support You Can Reach",
    detail:
      "Along with passenger comfort, we focus equally on operational accountability and dependable support.",
  },
]

export default function About() {
  const business = useBusinessSettings()

  return (
    <div className="min-h-screen bg-background font-sans selection:bg-[#addff1] selection:text-[#003152]">
      <Navbar />

      {/* Dark brand header */}
      <header className="bg-gradient-to-br from-[#001e35] via-[#003152] to-[#0c5a77] px-6 pb-11 pt-36 text-center sm:pb-12 sm:pt-40 md:pt-44">
        <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/80 backdrop-blur-sm">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-shuttle-light" />
          About {business.appName}
        </span>
        <h1 className="mx-auto mt-2 max-w-4xl text-3xl font-extrabold leading-tight text-white sm:text-4xl">
          We Make Your <span className="text-shuttle-light">Daily Commute</span> Better and Safer
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-sm text-white/60 sm:text-base">
          {business.appName} provides city and intercity bus and shuttle ticketing and transit
          support services. The website provides service information and route discovery; passengers
          choose seats, pay through PhonePe, receive digital tickets, and access trip support in the
          QuickShuttle Passenger App.
        </p>
      </header>

      <main className="pb-20">

        <section className="container mx-auto px-6 mt-16">
          <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-6">
            {passengerFlow.map((step) => {
              const Icon = step.icon

              return (
                <div
                  key={step.title}
                  className="bg-white border border-slate-100 rounded-3xl p-7 shadow-lg shadow-shuttle-dark/5"
                >
                  <div className="w-12 h-12 rounded-2xl bg-shuttle-light/20 flex items-center justify-center mb-5">
                    <Icon size={22} className="text-shuttle-dark" />
                  </div>
                  <h2 className="text-lg font-black text-shuttle-dark mb-3">{step.title}</h2>
                  <p className="text-sm text-slate-500 leading-relaxed">{step.description}</p>
                </div>
              )
            })}
          </div>
        </section>

        <section className="container mx-auto px-6 mt-20">
          <div className="grid lg:grid-cols-2 gap-10 items-stretch">
            <div className="bg-[#003152] text-white rounded-3xl p-8 md:p-10 relative overflow-hidden">
              <div className="absolute -top-10 -right-10 h-40 w-40 rounded-full bg-white/5 blur-2xl" />
              <div className="relative z-10">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
                    <BellRing size={22} />
                  </div>
                  <h3 className="text-2xl font-black">Why the Driver App Matters for Passengers</h3>
                </div>
                <ul className="space-y-4">
                  {driverAppImpact.map((item) => (
                    <li key={item} className="flex items-start gap-3 text-sm text-slate-200">
                      <ArrowRight size={15} className="text-[#addff1] mt-0.5 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="bg-white border border-slate-100 rounded-3xl p-8 md:p-10 shadow-xl shadow-shuttle-dark/5">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-11 h-11 rounded-2xl bg-shuttle-dark text-white flex items-center justify-center">
                  <Users size={22} />
                </div>
                <h3 className="text-2xl font-black text-shuttle-dark">Who We Are and What We Do</h3>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed mb-7">
                We are a team focused on both passenger experience and ground operations. Our goal is to turn daily city travel from stressful to dependable.
              </p>

              <div className="space-y-5 mb-8">
                {valueProps.map((item) => {
                  const Icon = item.icon

                  return (
                    <div key={item.title} className="bg-slate-50 border border-slate-100 rounded-2xl p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <Icon size={16} className="text-shuttle-dark" />
                        <p className="text-sm font-black text-shuttle-dark uppercase tracking-wide">{item.title}</p>
                      </div>
                      <p className="text-sm text-slate-500 leading-relaxed">{item.detail}</p>
                    </div>
                  )
                })}
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <Button asChild className="qs-btn-primary rounded-2xl! px-8!">
                  <Link to="/search">Explore Routes</Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  className="rounded-2xl! border-shuttle-dark text-shuttle-dark hover:bg-shuttle-dark hover:text-white"
                >
                  <Link to="/contact">Talk to Us</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>

        <section className="container mx-auto px-6 mt-16">
          <div className="bg-white border border-slate-100 rounded-3xl p-8 md:p-10 text-center shadow-lg shadow-shuttle-dark/5">
            <h3 className="text-2xl md:text-3xl font-black text-shuttle-dark mb-4">
              {business.appName} Passenger Promise
            </h3>
            <p className="text-slate-600 max-w-3xl mx-auto leading-relaxed">
              Better planning, safer boarding, transparent journey updates, and dependable support. These are not just features, they are our daily promise to every passenger.
            </p>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  )
}
