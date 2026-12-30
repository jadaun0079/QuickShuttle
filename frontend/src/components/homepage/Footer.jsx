import React from "react"
import { Link } from "react-router-dom"
import { Clock3, Phone, Mail, MapPin } from "lucide-react"
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext"
import { LEGAL_BUSINESS_DETAILS, phoneHref } from "@/constants/businessSettings"

export default function Footer() {
  const business = useBusinessSettings()

  return (
    <footer className="bg-white text-[#003152] border-t border-slate-100">
      {/* ── Main grid ── */}
      <div className="container mx-auto px-6 pt-14 pb-10 grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-10">
        {/* Brand column */}
        <div className="col-span-2 md:col-span-1 space-y-5">
          <Link to="/" className="inline-block">
            <img
              src="/logo.png"
              alt={`${business.appName} logo`}
              width={200}
              height={99}
              className="h-14 w-auto object-contain transition-transform hover:scale-105"
            />
          </Link>
          <p className="text-[13px] text-slate-500 leading-relaxed font-medium max-w-xs">
            Discover scheduled bus and shuttle services on the website. Passenger bookings,
            secure payments, and digital tickets are handled in the QuickShuttle Passenger App.
          </p>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            QuickShuttle is operated by {LEGAL_BUSINESS_DETAILS.registeredTradeName}
          </p>
        </div>

        {/* Quick Links */}
        <div>
          <h4 className="font-black mb-4 uppercase tracking-widest text-[10px] text-slate-400">
            Quick Links
          </h4>
          <ul className="space-y-2.5 font-semibold text-[13px]">
            <li><Link to="/ride-plans-help" className="text-slate-600 hover:text-shuttle-dark">How Ride Plans Work</Link></li>
            <li><Link to="/ride-packs" className="text-slate-600 hover:text-shuttle-dark">Ride Pack Terms</Link></li>
            <li><Link to="/flexi-pass-policy" className="text-slate-600 hover:text-shuttle-dark">Flexi Pass Terms</Link></li>
            <li>
              <Link to="/" className="text-slate-600 hover:text-shuttle-dark transition-colors">Home</Link>
            </li>
            <li>
              <Link to="/about" className="text-slate-600 hover:text-shuttle-dark transition-colors">About Us</Link>
            </li>
            <li>
              <Link to="/contact" className="text-slate-600 hover:text-shuttle-dark transition-colors">Contact Us</Link>
            </li>
          </ul>
        </div>

        {/* Legal */}
        <div>
          <h4 className="font-black mb-4 uppercase tracking-widest text-[10px] text-slate-400">Legal</h4>
          <ul className="space-y-2.5 font-semibold text-[13px]">
            <li>
              <Link to="/privacy-policy" className="text-slate-600 hover:text-shuttle-dark transition-colors">Privacy Policy</Link>
            </li>
            <li>
              <Link to="/terms" className="text-slate-600 hover:text-shuttle-dark transition-colors">Terms & Conditions</Link>
            </li>
            <li>
              <Link to="/refund-cancellation-policy" className="text-slate-600 hover:text-shuttle-dark transition-colors">Refund & Cancellation Policy</Link>
            </li>
            <li>
              <Link to="/service-fulfillment-ticket-delivery-policy" className="text-slate-600 hover:text-shuttle-dark transition-colors">Ticket Delivery Policy</Link>
            </li>
          </ul>
        </div>

        {/* Contact */}
        <div>
          <h4 className="font-black mb-4 uppercase tracking-widest text-[10px] text-slate-400">
            Contact Us
          </h4>
          <ul className="space-y-3 text-[13px]">
            <li className="flex items-center gap-3">
              <div className="w-8 h-8 bg-[#addff1]/20 rounded-lg flex items-center justify-center shrink-0">
                <Phone size={14} className="text-[#003152]" />
              </div>
              <a href={phoneHref(business.supportPhone)} className="font-semibold text-slate-600 hover:text-shuttle-dark">
                {business.supportPhone}
              </a>
            </li>
            <li className="flex items-center gap-3">
              <div className="w-8 h-8 bg-[#addff1]/20 rounded-lg flex items-center justify-center shrink-0">
                <Mail size={14} className="text-[#003152]" />
              </div>
              <a href={`mailto:${business.supportEmail}`} className="break-all font-semibold text-slate-600 hover:text-shuttle-dark">
                {business.supportEmail}
              </a>
            </li>
            <li className="flex items-start gap-3">
              <div className="w-8 h-8 bg-[#addff1]/20 rounded-lg flex items-center justify-center shrink-0">
                <MapPin size={14} className="text-[#003152]" />
              </div>
              <span className="font-semibold text-slate-600 leading-relaxed">{LEGAL_BUSINESS_DETAILS.registeredAddress}</span>
            </li>
            <li className="flex items-start gap-3">
              <div className="w-8 h-8 bg-[#addff1]/20 rounded-lg flex items-center justify-center shrink-0">
                <Clock3 size={14} className="text-[#003152]" />
              </div>
              <span className="font-semibold text-slate-600 leading-relaxed">{business.supportHours}</span>
            </li>
          </ul>
        </div>
      </div>

      {/* ── Bottom bar ── */}
      <div className="border-t border-slate-100">
        <div className="container mx-auto flex flex-col items-center justify-center gap-1 px-6 py-3 text-center">
          <p className="text-[11px] font-bold text-slate-400 tracking-wide">
            &copy; {new Date().getFullYear()} {LEGAL_BUSINESS_DETAILS.registeredTradeName}. All rights reserved.
          </p>
          <p className="text-[11px] font-semibold tracking-wide text-slate-400">
            Developed by{" "}
            <a
              href="https://narendarsingh.engineer/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-[#003152] transition-colors hover:text-shuttle-dark hover:underline"
            >
              Jatin Pratap Singh
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
