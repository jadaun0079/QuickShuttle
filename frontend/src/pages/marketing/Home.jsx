import React from "react"
import Navbar from "@/components/homepage/Navbar"
import Hero from "@/components/homepage/Hero"
import HomepageOffers from "@/components/homepage/HomepageOffers"
import PopularRoutes from "@/components/homepage/BookingGuide"
import OffersBanner from "@/components/homepage/OffersBanner"
import Features from "@/components/homepage/Features"
import Footer from "@/components/homepage/Footer"

export default function Home() {
  return (
    <div className="min-h-screen bg-background font-sans selection:bg-[#addff1] selection:text-[#003152]">
      <Navbar />
      <main>
        <Hero />
        <HomepageOffers />
        <PopularRoutes />
        <OffersBanner />
        <Features />
      </main>
      <Footer />
    </div>
  )
}
