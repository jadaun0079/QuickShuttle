import React from "react";
import { BusFront, Clock3, MapPinned, ShieldCheck, Star } from "lucide-react";

const VISUAL_STATS = [
  { label: "On-time focus", value: "Smart ETA", icon: Clock3 },
  { label: "AC fleet", value: "Comfort seats", icon: BusFront },
  { label: "Safer rides", value: "Verified crew", icon: ShieldCheck },
];

export default function HeroVisualPanel({ routeCount = 0 }) {
  return (
    <div className="relative hidden lg:block">
      <div className="rounded-[3rem] border border-white/70 bg-white/70 p-5 shadow-2xl shadow-shuttle-dark/10 backdrop-blur-2xl">
        <div className="relative overflow-hidden rounded-[2.5rem] bg-shuttle-dark p-6 text-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-shuttle-light">QuickShuttle Live</p>
              <h3 className="mt-2 text-3xl font-black leading-none">City routes</h3>
            </div>
            <div className="rounded-2xl bg-white/10 px-4 py-3 text-right">
              <p className="text-[10px] font-black uppercase tracking-wider text-white/60">Available</p>
              <p className="text-2xl font-black text-shuttle-light">{routeCount || "Live"}</p>
            </div>
          </div>

          <div className="relative mt-6 rounded-[2rem] bg-white/10 p-4">
            <img
              src="/hero-bus.png"
              alt="QuickShuttle bus"
              width={560}
              height={320}
              decoding="async"
              loading="lazy"
              className="relative z-10 w-full object-contain drop-shadow-2xl"
            />
            <div className="absolute bottom-4 left-4 right-4 z-20 grid grid-cols-3 gap-2">
              {VISUAL_STATS.map(({ label, value, icon: Icon }) => (
                <div key={label} className="rounded-2xl border border-white/10 bg-white/90 p-3 text-shuttle-dark shadow-lg">
                  <Icon size={16} className="mb-2 text-shuttle-dark/70" />
                  <p className="text-[9px] font-black uppercase tracking-wider text-slate-400">{label}</p>
                  <p className="mt-1 text-xs font-black leading-tight">{value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[1fr_auto] gap-4">
          <div className="rounded-[2rem] border border-slate-100 bg-white p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-shuttle-light/40 text-shuttle-dark">
                <MapPinned size={20} />
              </span>
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Tracking</p>
                <p className="text-sm font-black text-shuttle-dark">Route-aware pickup and drop points</p>
              </div>
            </div>
          </div>

          <div className="rounded-[2rem] border border-slate-100 bg-white p-5 text-center">
            <Star size={18} className="mx-auto text-shuttle-dark" fill="currentColor" />
            <p className="mt-2 text-xl font-black text-shuttle-dark">4.8</p>
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Rated</p>
          </div>
        </div>
      </div>
    </div>
  );
}
