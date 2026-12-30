import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Download, Smartphone } from "lucide-react";
import Navbar from "@/components/homepage/Navbar";
import Footer from "@/components/homepage/Footer";
import {
  detectMobilePlatform,
  getAndroidStoreUrl,
  getIosStoreUrl,
  getSmartDownloadPageUrl,
  getStoreUrlForPlatform,
} from "@/utils/appDownloadLinks";

function GooglePlayIcon({ className = "h-8 w-8" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#EA4335" d="M3.6 1.8c-.3.2-.5.6-.5 1v18.4c0 .4.2.8.5 1l10.2-10.2L3.6 1.8z" />
      <path fill="#FBBC04" d="M15.8 12 5.6 22.2c.3.2.7.2 1.1.1l11.4-6.6-2.3-3.5z" />
      <path fill="#34A853" d="M18.1 8.7 5.6 1.7c-.4-.1-.8 0-1.1.1L15.8 12l2.3-3.3z" />
      <path fill="#4285F4" d="M18.1 15.3 6.7 22.2c.4.1.8.1 1.1-.1L15.8 12l2.3 3.3z" />
    </svg>
  );
}

function AppleIcon({ className = "h-8 w-8" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.45 2.21-1.24 3.02-.84.86-2.04 1.41-3.22 1.33-.05-1.09.42-2.23 1.18-3.03.83-.87 2.16-1.46 3.28-1.32zM20.88 17.07c-.57 1.31-.85 1.9-1.58 3.06-1.02 1.58-2.46 3.55-4.24 3.57-1.59.02-2-.98-4.16-.98-2.16 0-2.62.96-4.2.99-1.78.03-3.14-1.75-4.16-3.32-2.86-4.38-3.17-9.51-1.4-12.23 1.25-1.97 3.23-3.12 5.4-3.15 1.68-.03 3.27 1.12 4.16 1.12.89 0 2.57-1.39 4.33-1.18.74.03 2.82.3 4.15 2.24-.11.07-2.48 1.45-2.45 4.32.03 3.43 3 4.58 3.05 4.6-.03.08-.48 1.64-1.48 3.26z" />
    </svg>
  );
}

const STORE_BUTTONS = [
  {
    id: "android",
    eyebrow: "GET IT ON",
    title: "Google Play",
    href: getAndroidStoreUrl,
    Icon: GooglePlayIcon,
    className:
      "border-[#003152]/15 bg-[#003152] text-white hover:bg-[#0c5a77] hover:shadow-lg hover:shadow-[#003152]/20",
    iconWrap: "bg-white/10",
  },
  {
    id: "ios",
    eyebrow: "Download on the",
    title: "App Store",
    href: getIosStoreUrl,
    Icon: AppleIcon,
    className:
      "border-black/10 bg-black text-white hover:bg-neutral-900 hover:shadow-lg hover:shadow-black/20",
    iconWrap: "bg-white/10",
  },
];

const resolveQrTargetUrl = () => {
  const configured = getSmartDownloadPageUrl();
  if (/^https?:\/\//i.test(configured)) return configured;
  if (typeof window !== "undefined") {
    const path = configured.startsWith("/") ? configured : `/${configured}`;
    return `${window.location.origin}${path}`;
  }
  return "https://quickshuttle.in/download";
};

export default function AppDownload() {
  const qrCanvasRef = useRef(null);
  const [redirecting, setRedirecting] = useState(true);

  const platform = useMemo(
    () => (typeof navigator !== "undefined" ? detectMobilePlatform(navigator.userAgent) : "other"),
    [],
  );

  const targetUrl = useMemo(() => getStoreUrlForPlatform(platform), [platform]);
  const qrTargetUrl = useMemo(() => resolveQrTargetUrl(), []);

  useEffect(() => {
    if (!targetUrl) {
      setRedirecting(false);
      return;
    }

    window.location.replace(targetUrl);
    const timer = window.setTimeout(() => setRedirecting(false), 2500);
    return () => window.clearTimeout(timer);
  }, [targetUrl]);

  const handleDownloadQr = useCallback(() => {
    const canvas = qrCanvasRef.current?.querySelector("canvas");
    if (!canvas) return;
    const png = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.download = "quickshuttle-bus-qr.png";
    link.href = png;
    link.click();
  }, []);

  const iosReady = Boolean(getIosStoreUrl());
  const androidReady = Boolean(getAndroidStoreUrl());
  const showStickerSection = !redirecting || !targetUrl;

  return (
    <div className="min-h-screen bg-[#f4f8fb] font-sans">
      <Navbar />

      <section className="bg-gradient-to-br from-[#001e35] via-[#003152] to-[#0c5a77] px-4 pb-16 pt-28 sm:px-6 sm:pt-32 md:pt-36">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-white">
            <Smartphone className="h-7 w-7" aria-hidden />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#addff1]/80">
            Passenger App
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
            Download QuickShuttle
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-white/75 sm:text-base">
            {redirecting && targetUrl
              ? "Opening the right app store for your phone..."
              : "One QR for every bus — Android opens Play Store, iPhone opens App Store."}
          </p>
        </div>
      </section>

      <main className="mx-auto -mt-10 max-w-3xl px-4 pb-16 sm:px-6">
        {showStickerSection ? (
          <section className="rounded-3xl border border-[#addff1]/40 bg-white p-6 shadow-xl shadow-[#003152]/10 sm:p-8">
            <div className="mx-auto flex w-full max-w-md flex-col items-center text-center">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#0c5a77]">
                Bus sticker QR
              </p>
              <h2 className="mt-2 text-xl font-black text-[#003152]">Scan &amp; Download App</h2>
              <p className="mt-1 text-sm text-slate-500">
                Print this code and paste it inside your bus
              </p>

              <div className="mt-8 flex w-full flex-col items-center">
                <div
                  ref={qrCanvasRef}
                  className="flex h-[17.5rem] w-[17.5rem] items-center justify-center rounded-2xl border-2 border-[#addff1]/60 bg-white p-4 shadow-[inset_0_2px_12px_rgba(0,49,82,0.06)] sm:h-[18.75rem] sm:w-[18.75rem]"
                >
                  <QRCodeCanvas
                    value={qrTargetUrl}
                    size={256}
                    level="H"
                    includeMargin={false}
                    bgColor="#ffffff"
                    fgColor="#003152"
                    className="block h-auto w-auto max-h-full max-w-full"
                  />
                </div>

                <p className="mt-5 max-w-full truncate rounded-full bg-slate-100 px-4 py-2 text-center text-[11px] font-medium text-slate-600">
                  {qrTargetUrl}
                </p>

                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className="mt-6 inline-flex h-12 w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-[#003152] text-sm font-bold text-white transition hover:bg-[#0c5a77]"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden />
                  Download QR for bus sticker
                </button>

                <p className="mt-4 max-w-sm text-xs leading-relaxed text-slate-500">
                  Passengers scan with their phone camera → app store opens automatically.
                </p>
              </div>
            </div>
          </section>
        ) : null}

        <section className="mx-auto mt-8 max-w-lg rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
          <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-slate-400">
            Or download directly
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {STORE_BUTTONS.map((store) => {
              const href = store.href();
              const disabled = !href;
              const { Icon } = store;

              return (
                <a
                  key={store.id}
                  href={disabled ? undefined : href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={disabled}
                  className={`group flex min-h-[4.5rem] items-center gap-3 rounded-2xl border px-4 py-3 transition ${
                    disabled
                      ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                      : store.className
                  }`}
                >
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                      disabled ? "bg-slate-200" : store.iconWrap
                    }`}
                  >
                    <Icon className={disabled ? "h-7 w-7 opacity-50" : "h-8 w-8"} />
                  </span>
                  <span className="min-w-0 text-left">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide opacity-80">
                      {store.eyebrow}
                      {disabled ? " (pending)" : ""}
                    </span>
                    <span className="block truncate text-base font-black leading-tight">
                      {store.title}
                    </span>
                  </span>
                </a>
              );
            })}
          </div>
        </section>

        {!iosReady ? (
          <p className="mt-6 text-center text-xs text-amber-700">
            iOS App Store link is not configured yet. Add{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5">VITE_PASSENGER_APP_IOS_URL</code>.
          </p>
        ) : null}

        {!androidReady ? (
          <p className="mt-2 text-center text-xs text-amber-700">
            Android Play Store link is missing. Set{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5">VITE_PASSENGER_APP_ANDROID_URL</code>.
          </p>
        ) : null}
      </main>

      <Footer />
    </div>
  );
}
