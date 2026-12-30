import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Check, ChevronLeft, ChevronRight, Clock, Copy, MapPin, Tag } from "lucide-react"
import { customerApi } from "@/lib/api"

// Colors sourced from globals.css offer card tokens — edit there to change everywhere
const CARD_STYLES = [
  "bg-[var(--offer-card-coral)]",
  "bg-[var(--offer-card-green)]",
  "bg-[var(--offer-card-violet)]",
  "bg-[var(--offer-card-amber)]",
  "bg-[var(--offer-card-rose)]",
]

const CARDS_PER_PAGE = 3

function formatDate(iso) {
  if (!iso) return ""
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function OfferCard({ offer, colorIdx }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(offer.promoCode).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }, [offer.promoCode])

  const discountLabel =
    offer.discountType === "PERCENTAGE"
      ? `${offer.discountValue}% OFF`
      : `₹${offer.discountValue} OFF`

  const cardBg = CARD_STYLES[colorIdx % CARD_STYLES.length]

  return (
    <article className={`relative overflow-hidden rounded-2xl p-6 text-white shadow-xl ${cardBg}`}>
      {/* Decorative blobs */}
      <div
        className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/10"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-2 bottom-6 h-20 w-20 rounded-full bg-white/[0.06]"
        aria-hidden
      />

      {/* Discount badge */}
      <span className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-black uppercase tracking-widest backdrop-blur-sm">
        <Tag size={10} strokeWidth={2.5} />
        {discountLabel}
      </span>

      {/* Offer name */}
      <h3 className="text-xl font-black leading-snug tracking-tight">{offer.offerName}</h3>

      {/* Promo code — copyable */}
      <div className="mt-4 flex items-center gap-3 rounded-xl border border-white/25 bg-white/15 px-4 py-3 backdrop-blur-sm">
        <span className="flex-1 font-mono text-base font-black tracking-[0.22em]">
          {offer.promoCode}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied!" : "Copy promo code"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/20 transition-all hover:bg-white/35 active:scale-90"
        >
          {copied ? (
            <Check size={14} strokeWidth={2.5} />
          ) : (
            <Copy size={14} strokeWidth={2} />
          )}
        </button>
      </div>

      {/* Meta details */}
      <div className="mt-4 space-y-1.5">
        {offer.minJourneyValue > 0 && (
          <p className="text-xs font-medium text-white/70">
            Min booking: ₹{offer.minJourneyValue}
          </p>
        )}
        {offer.maxDiscountAmount && offer.discountType === "PERCENTAGE" && (
          <p className="text-xs font-medium text-white/70">
            Max savings: ₹{offer.maxDiscountAmount}
          </p>
        )}
        {Array.isArray(offer.validRoutes) && offer.validRoutes.length > 0 && (
          <div className="flex items-start gap-1.5 text-xs font-medium text-white/70">
            <MapPin size={11} strokeWidth={2} className="mt-0.5 shrink-0" />
            <span>
              {offer.validRoutes.map((r) =>
                r?.routeName || `${r?.source?.name || ""} → ${r?.destination?.name || ""}`
              ).join(", ")}
            </span>
          </div>
        )}
        <div className="flex items-center gap-1.5 text-xs font-medium text-white/70">
          <Clock size={11} strokeWidth={2} />
          <span>Valid till {formatDate(offer.validTo)}</span>
        </div>
      </div>
    </article>
  )
}

export default function HomepageOffers() {
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState("")
  const [page, setPage] = useState(0)

  useEffect(() => {
    let cancelled = false

    const fetchOffers = async () => {
      setFetchError("")
      try {
        const res = await customerApi.getPublicOffers()
        if (cancelled) return
        const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []
        const now = new Date()
        const valid = rows
          .filter((o) => o.isActive !== false && new Date(o.validTo) >= now)
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        if (!cancelled) setOffers(valid)
      } catch (err) {
        if (!cancelled) setFetchError(err?.message || "Failed to load offers")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchOffers()
    return () => {
      cancelled = true
    }
  }, [])

  const totalPages = Math.ceil(offers.length / CARDS_PER_PAGE)

  const visibleOffers = useMemo(
    () => offers.slice(page * CARDS_PER_PAGE, (page + 1) * CARDS_PER_PAGE),
    [offers, page],
  )

  if (loading) {
    return (
      <section
        aria-hidden="true"
        style={{ width: "100%", paddingTop: "2.5rem", paddingBottom: "3.5rem", minHeight: "320px" }}
      />
    )
  }
  if (fetchError || offers.length === 0) return null

  return (
    <section className="w-full overflow-hidden bg-background pt-10 pb-14 md:pt-12 md:pb-20 flex flex-col items-center">
      <div className="container mx-auto">

        {/* Section heading + desktop nav controls */}
        <div className="mb-10 flex items-end justify-between gap-4">
          <div>
            <span className="mb-2 block text-[11px] font-black uppercase tracking-[0.22em] text-[var(--shuttle-accent-warm)]">
              Limited Time
            </span>
            <h2 className="text-3xl font-black text-shuttle-dark md:text-4xl">
              Exclusive Offers
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Tap the code to copy — valid till dates shown on each card
            </p>
          </div>

          {totalPages > 1 && (
            <div className="hidden items-center gap-2 md:flex">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                aria-label="Previous offers"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-shuttle-dark shadow-sm transition hover:border-shuttle-dark/40 disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={page === totalPages - 1}
                aria-label="Next offers"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-shuttle-dark shadow-sm transition hover:border-shuttle-dark/40 disabled:opacity-40"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>

        {/* Desktop: 3-col paginated grid */}
        <div className="hidden md:grid md:grid-cols-3 md:gap-6">
          {visibleOffers.map((offer, idx) => (
            <OfferCard
              key={offer._id}
              offer={offer}
              colorIdx={page * CARDS_PER_PAGE + idx}
            />
          ))}
        </div>

        {/* Mobile: horizontal snap-scroll */}
        <div
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:hidden"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        >
          {offers.map((offer, idx) => (
            <div key={offer._id} className="min-w-[82vw] shrink-0 snap-start">
              <OfferCard offer={offer} colorIdx={idx} />
            </div>
          ))}
        </div>

        {/* Dot indicators — desktop only, when >1 page */}
        {totalPages > 1 && (
          <div className="mt-8 hidden justify-center gap-2 md:flex">
            {Array.from({ length: totalPages }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPage(i)}
                aria-label={`Go to page ${i + 1}`}
                className={`h-2 rounded-full transition-all ${
                  i === page
                    ? "w-6 bg-[var(--shuttle-accent-warm)]"
                    : "w-2 bg-slate-200 hover:bg-slate-300"
                }`}
              />
            ))}
          </div>
        )}

      </div>
    </section>
  )
}
