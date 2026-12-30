import React from "react"
import { useNavigate } from "react-router-dom"
import { MoveLeft, BusFront, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import Navbar from "@/components/homepage/Navbar"
import Footer from "@/components/homepage/Footer"

export default function NotFound() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-white font-sans flex flex-col">
      <Navbar />
      
      <main className="relative flex flex-grow items-center justify-center overflow-hidden px-6 pb-20 pt-36 text-center sm:pt-40 md:pt-44">
        {/* Decorative elements */}
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-[#addff1]/10 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-[#addff1]/10 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />
        
        <div className="relative z-10 max-w-2xl mx-auto flex flex-col items-center">
          <div className="mb-8 relative">
            <div className="absolute inset-0 bg-[#addff1] blur-2xl opacity-20 animate-pulse" />
            <div className="relative w-32 h-32 bg-slate-50 border border-slate-100 rounded-full flex items-center justify-center shadow-xl">
               <BusFront size={64} className="text-[#003152] -translate-x-1" />
               <AlertCircle size={28} className="absolute top-0 right-0 text-red-500 bg-white rounded-full translate-x-1 -translate-y-1" />
            </div>
          </div>
          
          <h1 className="text-8xl font-black text-[#003152] tracking-tighter mb-4 animate-in slide-in-from-bottom duration-500">
            4<span className="text-[#addff1]">0</span>4
          </h1>
          
          <h2 className="text-2xl font-black text-[#003152] mb-6 uppercase tracking-wider">
            Route Not Found
          </h2>
          
          <p className="text-slate-500 font-medium leading-relaxed mb-12 max-w-md mx-auto">
            The page you are looking for has been moved, deleted, or never existed in our schedule. Let's get you back on track!
          </p>
          
          <div className="flex gap-4">
            <Button
              onClick={() => navigate("/")}
              className="bg-[#003152] text-[#addff1] hover:bg-[#003152]/90 rounded-full px-10 py-7 text-sm font-bold shadow-2xl shadow-[#003152]/20 active:scale-95 transition-all flex items-center gap-3"
            >
              <MoveLeft size={18} />
              Return Home
            </Button>
          </div>

          <div className="mt-16 w-24 h-1 bg-[#addff1]/30 rounded-full" />
        </div>
      </main>

      <Footer />
    </div>
  )
}
