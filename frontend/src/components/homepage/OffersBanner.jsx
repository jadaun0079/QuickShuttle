import React from "react"

export default function OffersBanner() {
  return (
    <section className="hidden w-full bg-background py-6 md:block md:py-10">
      <div className="container mx-auto px-5 md:px-6">
        <div className="relative overflow-hidden rounded-2xl md:rounded-3xl" style={{ aspectRatio: "3/1" }}>
          <img
            src="/banner.png"
            alt="QuickShuttle shuttle booking offers and deals"
            loading="lazy"
            className="h-auto w-full object-cover"
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
          {/* Gradient overlay for text readability */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/30 to-transparent" />
          {/* Text overlay */}
          <div className="absolute inset-0 flex items-center">
            <div className="w-full px-5 py-4 sm:w-3/5 sm:px-8 md:w-1/2 md:px-10 lg:px-14">
              <h2 className="text-lg font-black leading-snug text-white sm:text-xl md:text-2xl lg:text-3xl">
                Shuttle Booking Offers &amp; Deals
              </h2>
              <p className="mt-2 text-[11px] leading-relaxed text-white/85 sm:mt-3 sm:text-xs md:text-sm md:leading-relaxed">
                Active promo codes, eligible routes, minimum booking values, maximum discounts, and
                validity dates are shown from our live offer system. Review the applicable terms before
                applying a code at checkout.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
