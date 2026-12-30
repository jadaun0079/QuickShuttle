import React, { useEffect } from "react"
import Navbar from "./homepage/Navbar"
import Footer from "./homepage/Footer"
import { LEGAL_BUSINESS_DETAILS } from "@/constants/businessSettings"

export default function LegalLayout({ title, subtitle, children }) {
  // Scroll to top on mount
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#addff1] selection:text-[#003152]">
      <Navbar />
      
      {/* Dark brand header — matches search/routes page */}
      <header className="bg-gradient-to-br from-[#001e35] via-[#003152] to-[#0c5a77] px-6 pb-11 pt-36 text-center sm:pb-12 sm:pt-40 md:pt-44">
        {subtitle && (
          <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/80 backdrop-blur-sm">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-shuttle-light" />
            {subtitle}
          </span>
        )}
        <h1 className="mx-auto mt-2 max-w-5xl text-3xl font-extrabold leading-tight text-white sm:text-4xl">
          {title}
        </h1>
      </header>

      <main className="bg-slate-50/80 px-3 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="legal-content mx-auto max-w-5xl space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Legal Operator
            </p>
            <p className="text-sm leading-7 text-slate-700 sm:text-base">
              QuickShuttle is owned and operated by{" "}
              <strong>{LEGAL_BUSINESS_DETAILS.registeredTradeName}</strong>, a proprietorship of{" "}
              <strong>{LEGAL_BUSINESS_DETAILS.proprietorName}</strong>.
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Registered business address: {LEGAL_BUSINESS_DETAILS.registeredAddress}
            </p>
          </section>
          {children}
        </div>
      </main>

      <Footer />
    </div>
  )
}
