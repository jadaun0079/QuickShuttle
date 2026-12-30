import React, { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { ChevronRight, Menu, X } from "lucide-react"
import { Button } from "@/components/ui/button"

const NAV_LINKS = [
  { to: "/", label: "Home" },
  { to: "/about", label: "About Us" },
  { to: "/search", label: "Routes" },
  { to: "/contact", label: "Contact Us" },
  { to: "/download", label: "Download App", highlight: true },
]

export default function Navbar() {
  const navigate = useNavigate()
  const location = useLocation()
  const navRef = useRef(null)
  const [isScrolled, setIsScrolled] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const isHomePage = location.pathname === "/"
  const useSolidNav = !isHomePage || isScrolled

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 50)
    }
    window.addEventListener("scroll", handleScroll)
    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  useEffect(() => {
    setIsMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!isMenuOpen) return

    const handleClickOutside = (event) => {
      if (navRef.current && !navRef.current.contains(event.target)) {
        setIsMenuOpen(false)
      }
    }

    const handleEscape = (event) => {
      if (event.key === "Escape") setIsMenuOpen(false)
    }

    document.addEventListener("mousedown", handleClickOutside)
    document.addEventListener("keydown", handleEscape)

    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("keydown", handleEscape)
    }
  }, [isMenuOpen])

  // Prevent background scroll while mobile menu is open
  useEffect(() => {
    if (isMenuOpen) {
      document.body.style.overflow = "hidden"
    } else {
      document.body.style.overflow = ""
    }
    return () => {
      document.body.style.overflow = ""
    }
  }, [isMenuOpen])

  return (
    <nav
      ref={navRef}
      className={`fixed top-4 md:top-6 left-1/2 -translate-x-1/2 w-[92%] md:w-[95%] max-w-7xl z-50 transition-all duration-500 rounded-full ${
        useSolidNav
          ? "bg-white/95 backdrop-blur-xl shadow-2xl shadow-shuttle-dark/10 py-3 border border-slate-200/80"
          : "bg-white/10 backdrop-blur-md py-4 border border-white/5"
      }`}
    >
      <div className="container mx-auto px-4 md:px-8 flex justify-between items-center">
        <Link to="/" className="flex items-center gap-3 group">
          <img
            src={useSolidNav ? "/logo.png" : "/logonav.png"}
            alt="QuickShuttle Logo"
            width={200}
            height={99}
            className="h-10 w-auto object-contain transition-transform group-hover:scale-105 md:h-16"
          />
           </Link>


        {/* Desktop Nav */}
        <div className="hidden md:flex items-center gap-2">
          {NAV_LINKS.map(({ to, label, highlight }) => {
            const isActive = location.pathname === to
            if (highlight) {
              return (
                <Link
                  key={to}
                  to={to}
                  className={`inline-flex h-10 items-center rounded-xl px-4 text-sm font-bold transition ${
                    isActive
                      ? "bg-[#003152] text-white shadow-md"
                      : "bg-[#003152]/10 text-[#003152] hover:bg-[#003152] hover:text-white"
                  }`}
                >
                  {label}
                </Link>
              )
            }
            return (
              <Link
                key={to}
                to={to}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                  isActive
                    ? useSolidNav ? "bg-slate-100 text-shuttle-dark" : "bg-white/20 text-white"
                    : useSolidNav ? "text-slate-700 hover:bg-slate-50 hover:text-shuttle-dark" : "text-white/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                {label}
              </Link>
            )
          })}
          <Button
            onClick={() => navigate("/login")}
            className="qs-btn-nav !h-10 !rounded-xl !px-5"
          >
            Admin Login
          </Button>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          className={`md:hidden flex h-10 w-10 items-center justify-center rounded-full border transition ${
            useSolidNav
              ? "border-slate-200 bg-white text-shuttle-dark shadow-sm hover:bg-slate-50"
              : "border-white/40 bg-white text-shuttle-dark shadow-md hover:bg-slate-50"
          }`}
          onClick={() => setIsMenuOpen((prev) => !prev)}
          aria-label={isMenuOpen ? "Close navigation menu" : "Open navigation menu"}
        >
          {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile Nav Menu */}
      {isMenuOpen && (
        <>
          {/* Backdrop portal — rendered directly in document.body at z=49, between
              all page content (HeroSearchPanel z=30, offer cards, etc.) and the
              nav (z=50). Fully covers the hero search panel without bleeding. */}
          {createPortal(
            <div
              className="fixed inset-0 md:hidden"
              style={{ zIndex: 49, backgroundColor: "rgba(0,0,0,0.65)" }}
              onClick={() => setIsMenuOpen(false)}
              aria-hidden="true"
            />,
            document.body
          )}
        <div className="md:hidden absolute left-0 right-0 top-[calc(100%+0.65rem)] px-1">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">Navigation</p>
            </div>

            <div className="space-y-1.5 p-2">
              {NAV_LINKS.map(({ to, label, highlight }) => {
                const isActive = location.pathname === to
                return (
                  <Link
                    key={to}
                    to={to}
                    onClick={() => setIsMenuOpen(false)}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
                      highlight
                        ? isActive
                          ? "border-[#003152] bg-[#003152] text-white"
                          : "border-[#003152]/25 bg-[#003152]/10 text-[#003152] hover:bg-[#003152] hover:text-white"
                        : isActive
                          ? "border-shuttle-dark/20 bg-shuttle-dark/5 text-shuttle-dark"
                          : "border-slate-200 bg-white text-shuttle-dark/70 hover:bg-shuttle-dark/5 hover:text-shuttle-dark"
                    }`}
                  >
                    <span>{label}</span>
                    <ChevronRight size={16} className={isActive || highlight ? "text-current" : "text-slate-400"} />
                  </Link>
                )
              })}
            </div>

            <div className="border-t border-slate-100 p-3">
              <Button
                onClick={() => {
                  navigate("/login")
                  setIsMenuOpen(false)
                }}
                className="h-10 w-full rounded-xl bg-[#003152] text-sm font-bold text-white hover:bg-[#003152]/90"
              >
                Admin Login
              </Button>
            </div>
          </div>
        </div>
        </>
      )}
    </nav>
  )
}
