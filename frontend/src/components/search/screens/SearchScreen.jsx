import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import Navbar from "@/components/homepage/Navbar";
import Footer from "@/components/homepage/Footer";
import { DesktopFilters, MobileFilterSheet } from "@/components/search/components/SearchListingFilters";
import SearchFilterPanel from "@/components/search/components/SearchFilterPanel";
import SearchResults from "@/components/search/components/SearchResults";
import useSearchBusFilters from "@/components/search/hooks/useSearchBusFilters";
import { customerApi, encodeQueryString, sanitizeQueryParamValue } from "@/lib/api";
import {
  buildCityListFromRoutes,
  buildCityOptionsFromRoutes,
  findExactCityOption,
  formatDateLabel,
  MOBILE_APP_DOWNLOAD_URL,
  normalizeScheduledTripForSearch,
  todayISO,
} from "@/utils/publicRouteData";

const FALLBACK_CITIES = ["Delhi", "Gurugram", "Noida"];

export default function SearchScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [cities, setCities] = useState(FALLBACK_CITIES);
  const [sourceOptions, setSourceOptions] = useState([]);
  const [destinationOptions, setDestinationOptions] = useState([]);
  const [startCity, setStartCity] = useState(() =>
    sanitizeQueryParamValue(searchParams.get("startCity") || searchParams.get("source") || ""),
  );
  const [endCity, setEndCity] = useState(() =>
    sanitizeQueryParamValue(searchParams.get("endCity") || searchParams.get("dest") || ""),
  );
  const [journeyDate, setJourneyDate] = useState(searchParams.get("journeyDate") || searchParams.get("date") || todayISO());
  const [busNumber, setBusNumber] = useState(searchParams.get("busNumber") || "");
  const [apiSortBy, setApiSortBy] = useState(searchParams.get("sortBy") || "");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [cityLoading, setCityLoading] = useState(true);
  const [error, setError] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const didInitialSearch = useRef(false);
  const {
    filters,
    sortBy,
    setSortBy,
    toggleFilter,
    clearFilters,
    activeFilterCount,
    filterGroups,
    topFilters,
    filteredResults,
  } = useSearchBusFilters(results);

  useEffect(() => {
    let cancelled = false;

    const fetchCities = async () => {
      try {
        const response = await customerApi.getAvailableRoutes();
        if (cancelled) return;
        const routes = response?.data?.routes || [];
        const nextCities = buildCityListFromRoutes(routes);
        const nextSources = buildCityOptionsFromRoutes(routes, "source");
        const nextDestinations = buildCityOptionsFromRoutes(routes, "destination");
        setCities(nextCities.length ? nextCities : FALLBACK_CITIES);
        setSourceOptions(nextSources);
        setDestinationOptions(nextDestinations);
      } catch {
        if (!cancelled) setCities(FALLBACK_CITIES);
      } finally {
        if (!cancelled) setCityLoading(false);
      }
    };

    fetchCities();
    return () => {
      cancelled = true;
    };
  }, []);

  const canSearch = useMemo(
    () => Boolean(startCity && endCity && journeyDate && startCity.toLowerCase() !== endCity.toLowerCase()),
    [endCity, journeyDate, startCity],
  );

  // Core fetch — mirrors PassengerApp SearchResultsScreen.
  // ignoreDate=true used for automatic date-fallback retry (same as PassengerApp).
  const fetchTrips = useCallback(async ({ source, dest, date, busNum, sort }, ignoreDate = false) => {
    const query = { limit: 200 };
    if (source) query.source = source;
    if (dest)   query.dest   = dest;
    if (!ignoreDate && date) query.date = date;
    if (busNum) query.busNumber = busNum;
    if (sort)   query.sortBy   = sort;

    const response = await customerApi.getScheduledTrips(query);
    if (!response?.success) throw new Error(response?.message || "Could not search trips.");

    const todayT    = Array.isArray(response?.data?.todayTrips)    ? response.data.todayTrips    : [];
    const upcomingT = Array.isArray(response?.data?.upcomingTrips) ? response.data.upcomingTrips : [];
    const allTrips  = response?.data?.trips || [...todayT, ...upcomingT];

    // PassengerApp fallback: if date was applied but returned 0 results for a city
    // search, silently retry without date so all scheduled trips on that route appear.
    if (!ignoreDate && date && (source || dest) && todayT.length === 0 && upcomingT.length === 0) {
      return fetchTrips({ source, dest, date, busNum, sort }, true);
    }

    return { allTrips, todayT, upcomingT };
  }, []);

  const runSearch = useCallback(async () => {
    if (!canSearch) {
      const message = "Choose different start and end cities, then select a journey date.";
      setError(message);
      toast.error(message);
      return;
    }

    const srcIn = sanitizeQueryParamValue(startCity);
    const dstIn = sanitizeQueryParamValue(endCity);
    const normalizedSource =
      findExactCityOption(sourceOptions, srcIn)?.city?.trim() || srcIn.trim();
    const normalizedDest =
      findExactCityOption(destinationOptions, dstIn)?.city?.trim() || dstIn.trim();

    setStartCity(normalizedSource);
    setEndCity(normalizedDest);

    setLoading(true);
    setError("");
    const nextParams = {
      startCity: normalizedSource,
      endCity: normalizedDest,
      journeyDate,
    };
    if (busNumber.trim()) nextParams.busNumber = busNumber.trim();
    if (apiSortBy) nextParams.sortBy = apiSortBy;
    setSearchParams(encodeQueryString(nextParams));

    try {
      const { allTrips } = await fetchTrips({
        source:  normalizedSource,
        dest:    normalizedDest,
        date:    journeyDate,
        busNum:  busNumber.trim(),
        sort:    apiSortBy,
      });

      setResults(
        allTrips.map((trip, index) =>
          normalizeScheduledTripForSearch(trip, { startCity: normalizedSource, endCity: normalizedDest }, index),
        ),
      );
    } catch (err) {
      const message = err?.message || "Could not search trips.";
      setResults([]);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [
    apiSortBy,
    busNumber,
    canSearch,
    destinationOptions,
    endCity,
    fetchTrips,
    journeyDate,
    setSearchParams,
    sourceOptions,
    startCity,
  ]);

  useEffect(() => {
    if (didInitialSearch.current || !startCity || !endCity || !journeyDate) return;
    didInitialSearch.current = true;
    runSearch();
  }, [endCity, journeyDate, runSearch, startCity]);

  const handleSwap = useCallback(() => {
    setStartCity(endCity);
    setEndCity(startCity);
  }, [endCity, startCity]);

  const handleBookTicket = useCallback(() => {
    window.open(MOBILE_APP_DOWNLOAD_URL, "_blank", "noopener,noreferrer");
  }, []);

  const resultLabel = loading
    ? "Searching trips..."
    : `${filteredResults.length} bus${filteredResults.length === 1 ? "" : "es"} found`;

  return (
    <div className="min-h-screen bg-[#f0f4f8] font-sans text-shuttle-dark selection:bg-[#addff1] selection:text-shuttle-dark">
      <Navbar />

      <main>
        {/* ── Dark brand header band ── */}
        <div className="bg-gradient-to-br from-[#001e35] via-[#003152] to-[#0c5a77] px-4 pb-24 pt-36 sm:px-6 sm:pt-40 md:pt-44">
          <div className="mx-auto max-w-7xl">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#addff1]/60">
              Bus Search
            </p>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-black text-white sm:text-3xl md:text-4xl">
                  {startCity || "Pickup"}
                  <span className="mx-3 font-light text-[#addff1]">→</span>
                  {endCity || "Drop"}
                </h1>
                <p className="mt-1.5 text-sm font-medium text-white/55">{resultLabel}</p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-white backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-[#addff1]" />
                {formatDateLabel(`${journeyDate}T00:00:00`)}
              </span>
            </div>
          </div>
        </div>

        {/* ── Content — overlaps the dark band ── */}
        <div className="-mt-14 px-4 pb-16 sm:px-6">
          <section className="mx-auto max-w-7xl">
            <SearchFilterPanel
              cities={cities}
              sourceOptions={sourceOptions}
              destinationOptions={destinationOptions}
              startCity={startCity}
              endCity={endCity}
              journeyDate={journeyDate}
              loading={loading}
              cityLoading={cityLoading}
              onStartCityChange={setStartCity}
              onEndCityChange={setEndCity}
              onJourneyDateChange={setJourneyDate}
              onSwap={handleSwap}
              onSearch={runSearch}
              busNumber={busNumber}
              onBusNumberChange={setBusNumber}
              apiSortBy={apiSortBy}
              onApiSortByChange={setApiSortBy}
            />

            <div className="mt-5 grid gap-5 lg:grid-cols-[22rem_1fr]">
              <DesktopFilters
                filters={filters}
                groups={filterGroups}
                topFilters={topFilters}
                totalTrips={results.length}
                onToggle={toggleFilter}
                onClear={clearFilters}
              />

              <div className="min-w-0">
                {error && (
                  <div className="mb-5 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
                    {error}
                  </div>
                )}
                <SearchResults
                  loading={loading}
                  error={error}
                  results={filteredResults}
                  totalCount={results.length}
                  sortBy={sortBy}
                  onSortChange={setSortBy}
                  onBook={handleBookTicket}
                  onOpenFilters={() => setMobileFiltersOpen(true)}
                  activeFilterCount={activeFilterCount}
                  filters={filters}
                  topFilters={topFilters}
                  onQuickFilter={toggleFilter}
                />
              </div>
            </div>
          </section>
        </div>
      </main>

      <MobileFilterSheet
        open={mobileFiltersOpen}
        filters={filters}
        groups={filterGroups}
        topFilters={topFilters}
        totalTrips={results.length}
        onToggle={toggleFilter}
        onClear={clearFilters}
        onClose={() => setMobileFiltersOpen(false)}
        onApply={() => setMobileFiltersOpen(false)}
        sortBy={sortBy}
        onSortChange={setSortBy}
      />
      <Footer />
    </div>
  );
}
