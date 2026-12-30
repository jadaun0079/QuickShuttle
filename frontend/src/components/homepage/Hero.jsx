import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import HeroSearchPanel from "@/components/homepage/HeroSearchPanel";
import { customerApi } from "@/lib/api";
import {
  buildCityOptionsFromRoutes,
  todayISO,
} from "@/utils/publicRouteData";

export default function Hero() {
  const navigate = useNavigate();
  const sourceRef = useRef(null);
  const destRef = useRef(null);

  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState(todayISO());
  const [availableSources, setAvailableSources] = useState([]);
  const [availableDestinations, setAvailableDestinations] = useState([]);
  const [filteredSources, setFilteredSources] = useState([]);
  const [filteredDestinations, setFilteredDestinations] = useState([]);
  const [showSourceSuggestions, setShowSourceSuggestions] = useState(false);
  const [showDestSuggestions, setShowDestSuggestions] = useState(false);
  const [originError, setOriginError] = useState("");
  const [destinationError, setDestinationError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const fetchRoutes = async () => {
      try {
        const response = await customerApi.getAvailableRoutes();
        if (!response?.success || cancelled) return;

        const routes = response?.data?.routes || [];
        const sourceOptions = buildCityOptionsFromRoutes(routes, "source");
        const destinationOptions = buildCityOptionsFromRoutes(routes, "destination");

        setAvailableSources(sourceOptions);
        setAvailableDestinations(destinationOptions);
        setFilteredSources(sourceOptions);
        setFilteredDestinations(destinationOptions);
      } catch (error) {
        if (!cancelled) {
          toast.error(error?.message || "Unable to load route suggestions.");
        }
      }
    };

    const handleClickOutside = (event) => {
      if (sourceRef.current && !sourceRef.current.contains(event.target)) {
        setShowSourceSuggestions(false);
      }
      if (destRef.current && !destRef.current.contains(event.target)) {
        setShowDestSuggestions(false);
      }
    };

    fetchRoutes();
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      cancelled = true;
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const filterCityOptions = (options, value) => {
    const query = value.trim().toLowerCase();
    if (!query) return options;
    return options.filter(
      (item) =>
        item.city.toLowerCase().includes(query) ||
        item.points.some((point) => point.toLowerCase().includes(query)),
    );
  };

  const handleSourceChange = (event) => {
    const value = event.target.value;
    setSource(value);
    setOriginError("");
    setFilteredSources(filterCityOptions(availableSources, value));
    setShowDestSuggestions(false);
    setShowSourceSuggestions(true);
  };

  const handleDestinationChange = (event) => {
    const value = event.target.value;
    setDestination(value);
    setDestinationError("");
    setFilteredDestinations(filterCityOptions(availableDestinations, value));
    setShowSourceSuggestions(false);
    setShowDestSuggestions(true);
  };

  const handleSwap = () => {
    const prevSource = source;
    setSource(destination);
    setDestination(prevSource);
    setOriginError("");
    setDestinationError("");
  };

  const handleSearch = () => {
    const startCity = source.trim();
    const endCity = destination.trim();
    setOriginError("");
    setDestinationError("");

    if (!startCity) {
      setOriginError("Please select a pickup city");
      return;
    }
    if (!endCity) {
      setDestinationError("Please select a drop city");
      return;
    }
    if (!date) {
      toast.error("Choose your journey date.");
      return;
    }
    if (startCity.toLowerCase() === endCity.toLowerCase()) {
      toast.error("Pickup and drop city should be different.");
      return;
    }

    navigate(
      `/search?startCity=${encodeURIComponent(startCity)}&endCity=${encodeURIComponent(endCity)}&journeyDate=${date}`,
    );
  };

  const selectSource = (item) => {
    setSource(item.city);
    setOriginError("");
    setShowSourceSuggestions(false);
  };

  const selectDestination = (item) => {
    setDestination(item.city);
    setDestinationError("");
    setShowDestSuggestions(false);
  };

  return (
    <section className="relative w-full">

      {/* ── Image block — hidden on mobile, visible lg+ ── */}
      <div className="hidden lg:relative lg:block lg:w-full lg:min-h-[260px] lg:overflow-hidden">
        <img
          src="/hero-bus.png"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-[center_38%]"
          decoding="async"
          loading="lazy"
          fetchPriority="low"
        />

        {/* Dark bottom-up gradient — brand deep blue, NOT white */}
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#000d1a]/92 via-[#001a2c]/50 via-[48%] to-transparent"
          aria-hidden
        />
        {/* Left soft vignette for text legibility */}
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#000d1a]/65 via-[#001a2c]/20 via-[38%] to-transparent"
          aria-hidden
        />

        {/* Text content — anchored to bottom, leaves room for straddled panel */}
        <div className="relative z-10 flex h-full min-h-[340px] flex-col justify-end px-4 pb-8 pt-12 sm:px-6 sm:pb-10 sm:pt-16 md:px-8 lg:pb-12">
          <div className="mx-auto w-full max-w-[min(100%,1100px)] xl:max-w-6xl">

            {/* Trust badge */}
            <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-white/90 backdrop-blur-sm sm:mb-5">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#addff1]" />
              Online Bus &amp; Shuttle Ticketing
            </span>

            {/* Headline */}
            <h1 className="mb-2 text-[2rem] font-black leading-[1.1] tracking-tight text-white sm:text-5xl lg:text-[3.1rem]">
              Travel Smarter,{" "}
              <span className="text-[#addff1]">Book Faster.</span>
            </h1>
            <p className="text-sm font-medium text-white/60 sm:text-[15px]">
              Live schedules &nbsp;&middot;&nbsp; Seat selection &nbsp;&middot;&nbsp; Secure PhonePe payment
            </p>

          </div>
        </div>
      </div>

      {/* ── Search panel ──
           Mobile : renders below navbar (pt-20 on section), no straddle
           lg+    : straddles hero/content boundary via -mt-[2.625rem]
      ── */}
      <div className="relative z-20 px-4 pt-[7.5rem] pb-3 lg:pt-0 lg:-mt-[2.625rem] lg:px-6 lg:pb-0 xl:px-8">
        <div className="mx-auto w-full max-w-[min(100%,1100px)] xl:max-w-6xl">
          <HeroSearchPanel
            source={source}
            destination={destination}
            date={date}
            filteredSources={filteredSources}
            filteredDestinations={filteredDestinations}
            showSourceSuggestions={showSourceSuggestions}
            showDestSuggestions={showDestSuggestions}
            sourceRef={sourceRef}
            destRef={destRef}
            originError={originError}
            destinationError={destinationError}
            onSourceChange={handleSourceChange}
            onDestinationChange={handleDestinationChange}
            onSourceFocus={() => {
              setFilteredSources(availableSources);
              setShowDestSuggestions(false);
              setShowSourceSuggestions(true);
            }}
            onDestinationFocus={() => {
              setFilteredDestinations(availableDestinations);
              setShowSourceSuggestions(false);
              setShowDestSuggestions(true);
            }}
            onSelectSource={selectSource}
            onSelectDestination={selectDestination}
            onDateChange={setDate}
            onSearch={handleSearch}
            onSwap={handleSwap}
          />
        </div>
      </div>

    </section>
  );
}
