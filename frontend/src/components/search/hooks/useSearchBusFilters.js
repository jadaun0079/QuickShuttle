import { useCallback, useMemo, useState } from "react";

const TIME_RANGES = [
  { id: "morning", label: "06:00-12:00", sub: "Morning", start: 6, end: 12 },
  { id: "afternoon", label: "12:00-18:00", sub: "Afternoon", start: 12, end: 18 },
  { id: "evening", label: "18:00-24:00", sub: "Evening", start: 18, end: 24 },
  { id: "night", label: "00:00-06:00", sub: "Night", start: 0, end: 6 },
];

const hourFromTime = (value) => {
  const match = String(value || "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const period = match[3]?.toUpperCase();
  if (period === "PM" && hour < 12) hour += 12;
  if (period === "AM" && hour === 12) hour = 0;
  return hour;
};

const inRange = (hour, start, end) => hour != null && hour >= start && hour < end;

const countBy = (items, fn) => items.filter(fn).length;

const uniqueValues = (items, getter) =>
  [...new Set(items.map(getter).map((value) => String(value || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));

const optionMatches = (trip, option) => {
  if (option.kind === "departure") return inRange(hourFromTime(trip.tripTime), option.start, option.end);
  if (option.kind === "arrival") return inRange(hourFromTime(trip.arrivalTime), option.start, option.end);
  if (option.kind === "busType") return trip.busType === option.value;
  if (option.kind === "amenity") return trip.amenities.some((item) => item === option.value);
  if (option.kind === "seat") return trip.availableSeats == null || trip.availableSeats > 0;
  if (option.kind === "rating") return trip.ratingValue >= 4.5;
  return true;
};

export default function useSearchBusFilters(results) {
  const [filters, setFilters] = useState({});
  const [sortBy, setSortBy] = useState("departure");

  const filterGroups = useMemo(() => {
    const departure = TIME_RANGES.map((range) => ({
      ...range,
      id: `dep:${range.id}`,
      kind: "departure",
      count: countBy(results, (trip) => inRange(hourFromTime(trip.tripTime), range.start, range.end)),
    })).filter((option) => option.count > 0);

    const arrival = TIME_RANGES.map((range) => ({
      ...range,
      id: `arr:${range.id}`,
      kind: "arrival",
      count: countBy(results, (trip) => inRange(hourFromTime(trip.arrivalTime), range.start, range.end)),
    })).filter((option) => option.count > 0);

    const busTypes = uniqueValues(results, (trip) => trip.busType).map((busType) => ({
      id: `type:${busType}`,
      kind: "busType",
      label: busType,
      value: busType,
      count: countBy(results, (trip) => trip.busType === busType),
    }));

    const amenities = uniqueValues(results.flatMap((trip) => trip.amenities), (item) => item).map((amenity) => ({
      id: `amenity:${amenity}`,
      kind: "amenity",
      label: amenity,
      value: amenity,
      count: countBy(results, (trip) => trip.amenities.includes(amenity)),
    }));

    const seatOptions = [{
      id: "seat:available",
      kind: "seat",
      label: "Seats available",
      count: countBy(results, (trip) => trip.availableSeats == null || trip.availableSeats > 0),
    }].filter((option) => option.count > 0);

    const ratingOptions = [{
      id: "rating:high",
      kind: "rating",
      label: "Highly rated buses",
      count: countBy(results, (trip) => trip.ratingValue >= 4.5),
    }].filter((option) => option.count > 0);

    return [
      { id: "departure", title: "Departure time from source", options: departure },
      { id: "arrival", title: "Arrival time at destination", options: arrival },
      { id: "busTypes", title: "Bus type", options: busTypes },
      { id: "features", title: "Bus features", options: amenities },
      { id: "seats", title: "Seats", options: seatOptions },
      { id: "ratings", title: "Ratings", options: ratingOptions },
    ].filter((group) => group.options.length > 0);
  }, [results]);

  const topFilters = useMemo(
    () =>
      filterGroups
        .flatMap((group) => group.options)
        .filter((option) => !["departure", "arrival"].includes(option.kind))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
    [filterGroups],
  );

  const toggleFilter = useCallback((key) => {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const clearFilters = useCallback(() => {
    setFilters({});
    setSortBy("departure");
  }, []);

  const activeFilterCount = useMemo(
    () => Object.values(filters).filter(Boolean).length,
    [filters],
  );

  const filteredResults = useMemo(() => {
    const activeOptions = filterGroups.flatMap((group) => group.options).filter((option) => filters[option.id]);
    const filtered = activeOptions.length
      ? results.filter((trip) => activeOptions.every((option) => optionMatches(trip, option)))
      : results;

    return [...filtered].sort((a, b) => {
      if (sortBy === "price") return a.fareValue - b.fareValue;
      if (sortBy === "arrival") return (hourFromTime(a.arrivalTime) ?? 99) - (hourFromTime(b.arrivalTime) ?? 99);
      return (hourFromTime(a.tripTime) ?? 99) - (hourFromTime(b.tripTime) ?? 99);
    });
  }, [filterGroups, filters, results, sortBy]);

  return {
    filters,
    sortBy,
    setSortBy,
    toggleFilter,
    clearFilters,
    activeFilterCount,
    filterGroups,
    topFilters,
    filteredResults,
  };
}
