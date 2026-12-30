import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "@/components/homepage/Navbar";
import Footer from "@/components/homepage/Footer";
import RouteSearchFilters from "@/components/homepage/RouteSearchFilters";
import RoutesHero from "@/components/marketing/routes/RoutesHero";
import RoutesResults from "@/components/marketing/routes/RoutesResults";
import { customerApi } from "@/lib/api";
import {
  formatDateLabel,
  normalizeScheduledTrip,
  todayISO,
} from "@/utils/publicRouteData";

const uniqueSorted = (items) =>
  [...new Set(items.filter(Boolean))].sort((a, b) => a.localeCompare(b));

const matchesAny = (trip, query, fields) => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return fields.some((field) => String(field || "").toLowerCase().includes(normalized));
};

export default function Routes() {
  const navigate = useNavigate();
  const [todayTrips, setTodayTrips] = useState([]);
  const [upcomingTrips, setUpcomingTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [fromQuery, setFromQuery] = useState("");
  const [toQuery, setToQuery] = useState("");
  const [activeCity, setActiveCity] = useState("All");
  const [sortBy, setSortBy] = useState("relevance");
  const [dateFilter, setDateFilter] = useState("");

  const fetchRoutes = useCallback(async (selectedDate = "") => {
    setLoading(true);
    setError("");

    try {
      const params = { limit: 200 };
      if (selectedDate) params.date = selectedDate;
      const response = await customerApi.getScheduledTrips(params);

      if (!response?.success) {
        setError(response?.message || "Unable to load scheduled trips right now.");
        setTodayTrips([]);
        setUpcomingTrips([]);
        return;
      }

      const rawToday = response?.data?.todayTrips || [];
      const rawUpcoming = response?.data?.upcomingTrips || [];
      const rawTrips = response?.data?.trips || [];

      if (rawToday.length || rawUpcoming.length) {
        setTodayTrips(rawToday.map(normalizeScheduledTrip));
        setUpcomingTrips(rawUpcoming.map(normalizeScheduledTrip));
        return;
      }

      const normalizedTrips = rawTrips.map(normalizeScheduledTrip);
      setTodayTrips(normalizedTrips.filter((trip) => trip.tripDateISO === todayISO()));
      setUpcomingTrips(normalizedTrips.filter((trip) => trip.tripDateISO !== todayISO()));
    } catch (err) {
      setError(err?.message || "Failed to fetch scheduled trips.");
      setTodayTrips([]);
      setUpcomingTrips([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRoutes(dateFilter);
  }, [fetchRoutes, dateFilter]);

  const allTrips = useMemo(() => [...todayTrips, ...upcomingTrips], [todayTrips, upcomingTrips]);

  const cityTabs = useMemo(() => {
    const cities = uniqueSorted(allTrips.map((trip) => trip.cityLabel));
    return ["All", ...cities];
  }, [allTrips]);

  useEffect(() => {
    if (!cityTabs.includes(activeCity)) setActiveCity("All");
  }, [activeCity, cityTabs]);

  const fromOptions = useMemo(
    () =>
      uniqueSorted(
        allTrips.flatMap((trip) => [trip.sourceCity, trip.sourceLabel, ...trip.stopLabels]),
      ),
    [allTrips],
  );

  const toOptions = useMemo(
    () =>
      uniqueSorted(
        allTrips.flatMap((trip) => [trip.destinationCity, trip.destinationLabel, ...trip.stopLabels]),
      ),
    [allTrips],
  );

  const applyFilters = useCallback(
    (list) => {
      const filtered = list
        .filter((trip) => activeCity === "All" || trip.cityLabel === activeCity)
        .filter((trip) => !searchQuery.trim() || trip.searchBlob.includes(searchQuery.trim().toLowerCase()))
        .filter((trip) =>
          matchesAny(trip, fromQuery, [trip.sourceCity, trip.sourceLabel, trip.sourceFull, ...trip.stopLabels]),
        )
        .filter((trip) =>
          matchesAny(trip, toQuery, [trip.destinationCity, trip.destinationLabel, trip.destinationFull, ...trip.stopLabels]),
        );

      if (sortBy === "fare_low") return [...filtered].sort((a, b) => a.fareValue - b.fareValue);
      if (sortBy === "fare_high") return [...filtered].sort((a, b) => b.fareValue - a.fareValue);
      if (sortBy === "shortest") return [...filtered].sort((a, b) => a.durationMins - b.durationMins);
      return filtered;
    },
    [activeCity, fromQuery, searchQuery, sortBy, toQuery],
  );

  const filteredToday = useMemo(() => applyFilters(todayTrips), [applyFilters, todayTrips]);
  const filteredUpcoming = useMemo(() => applyFilters(upcomingTrips), [applyFilters, upcomingTrips]);
  const filteredAll = useMemo(() => [...filteredToday, ...filteredUpcoming], [filteredToday, filteredUpcoming]);

  const activeFiltersCount = useMemo(() => {
    const textFilters = [searchQuery, fromQuery, toQuery].filter((value) => value.trim()).length;
    return textFilters + (activeCity !== "All" ? 1 : 0) + (sortBy !== "relevance" ? 1 : 0) + (dateFilter ? 1 : 0);
  }, [activeCity, dateFilter, fromQuery, searchQuery, sortBy, toQuery]);

  const summary = useMemo(() => {
    const fareTrips = filteredAll.filter((trip) => trip.fareValue > 0);
    const durationTrips = filteredAll.filter((trip) => trip.durationMins > 0);
    return {
      totalTrips: filteredAll.length,
      cityCount: Math.max(cityTabs.length - 1, 0),
      avgFare: fareTrips.length
        ? Math.round(fareTrips.reduce((sum, trip) => sum + trip.fareValue, 0) / fareTrips.length)
        : null,
      avgMins: durationTrips.length
        ? Math.round(durationTrips.reduce((sum, trip) => sum + trip.durationMins, 0) / durationTrips.length)
        : null,
    };
  }, [cityTabs.length, filteredAll]);

  const loadingLabel = useMemo(() => {
    if (loading) return "Loading scheduled trips...";
    if (dateFilter) {
      return `${filteredAll.length} trip${filteredAll.length === 1 ? "" : "s"} on ${formatDateLabel(`${dateFilter}T00:00:00`)}`;
    }
    return `${filteredAll.length} trip${filteredAll.length === 1 ? "" : "s"} visible - ${filteredToday.length} today - ${filteredUpcoming.length} upcoming`;
  }, [dateFilter, filteredAll.length, filteredToday.length, filteredUpcoming.length, loading]);

  const handleFindBuses = useCallback(
    (trip) => {
      const query = new URLSearchParams({
        startCity: trip.sourceCity || trip.sourceLabel,
        endCity: trip.destinationCity || trip.destinationLabel,
        journeyDate: trip.tripDateISO || todayISO(),
      }).toString();
      navigate(`/search?${query}`);
    },
    [navigate],
  );

  const handleSwap = useCallback(() => {
    setFromQuery(toQuery);
    setToQuery(fromQuery);
  }, [fromQuery, toQuery]);

  const clearFilters = useCallback(() => {
    setSearchQuery("");
    setFromQuery("");
    setToQuery("");
    setActiveCity("All");
    setSortBy("relevance");
    setDateFilter("");
  }, []);

  return (
    <div className="min-h-screen bg-background font-sans selection:bg-shuttle-light selection:text-shuttle-dark">
      <Navbar />

      <main className="pb-20 pt-36 sm:pt-40 md:pt-44">
        <section className="container mx-auto px-6">
          <RoutesHero
            summary={summary}
            dateFilter={dateFilter}
            setDateFilter={setDateFilter}
            loadingLabel={loadingLabel}
            onClear={clearFilters}
            clearDisabled={activeFiltersCount === 0}
          />

          <RouteSearchFilters
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            fromQuery={fromQuery}
            setFromQuery={setFromQuery}
            toQuery={toQuery}
            setToQuery={setToQuery}
            fromOptions={fromOptions}
            toOptions={toOptions}
            sortBy={sortBy}
            setSortBy={setSortBy}
            onSwap={handleSwap}
            cityTabs={cityTabs}
            activeCity={activeCity}
            setActiveCity={setActiveCity}
            activeFiltersCount={activeFiltersCount}
            showCityTabs
            showSort
            className="mb-8"
          />

          <RoutesResults
            loading={loading}
            error={error}
            dateFilter={dateFilter}
            fetchRoutes={fetchRoutes}
            filteredAll={filteredAll}
            filteredToday={filteredToday}
            filteredUpcoming={filteredUpcoming}
            onFindBuses={handleFindBuses}
          />
        </section>
      </main>

      <Footer />
    </div>
  );
}
