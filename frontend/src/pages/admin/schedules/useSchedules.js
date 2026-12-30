import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { adminApi, ridePlansApi } from "@/lib/api";
import { toast } from "react-hot-toast";
import socket from "@/lib/socket";
import { mergeRouteEligibility, mergeScheduleEligibility } from "../ridePlans/eligibilityState";

import { fillArrivalFromRoute, findScheduleRoute, updateScheduleTiming } from "./scheduleTiming";
import { findScheduleLeg, getScheduleLegs, pairedInstanceDateKey, selectDatedInstance } from "./scheduleLegs";
import { weekDays, weekDayByIndex, loadSelectedInstanceMap, saveSelectedInstanceMap, dedupeInstancesByDate, statusStyles, statusLabels, normalizeDutyStatus, getServiceDateKeyClient, getWeekdayShortInServiceZone, getMsUntilNextServiceMidnight, toLocalDateInputValue, getNowDateInput, getNowTimeInput, getOneHourLaterTimeInput, getOneHourLaterDateInput, getDefaultReturnScheduleForm, sortSchedulesForDisplay } from "./schedulePresentation";

export function useSchedules() {
  const [ridePlanCanEdit, setRidePlanCanEdit] = useState(false);
  useEffect(() => {
    let active = true;
    ridePlansApi.capabilities().then((response) => { if (active) setRidePlanCanEdit(response.data?.permissions?.includes("ride_catalogue_edit") === true); })
      .catch(() => { if (active) setRidePlanCanEdit(false); });
    return () => { active = false; };
  }, []);
  const [instanceImpact, setInstanceImpact] = useState(null);
  const [impactBusy, setImpactBusy] = useState(false);
  const previewInstanceChange = async (scheduleId, instanceId, payload, apply) => {
    setImpactBusy(true);
    try {
      const response = await adminApi.previewScheduleInstance(scheduleId, instanceId, payload);
      setInstanceImpact({ ...response.data, apply });
    } catch (error) { toast.error(error.message || "Unable to preview affected rides."); }
    finally { setImpactBusy(false); }
  };
  const confirmInstanceImpact = async () => {
    if (!instanceImpact?.safeToApply || impactBusy) return;
    setImpactBusy(true);
    try { await instanceImpact.apply(instanceImpact); setInstanceImpact(null); }
    finally { setImpactBusy(false); }
  };
  const [visibilityUpdating, setVisibilityUpdating] = useState({});
  const visibilityRequests = useRef(new Set());
  const handleVisibilityChange = useCallback(async (scheduleId, isEnabled) => {
    if (visibilityRequests.current.has(scheduleId)) return;
    visibilityRequests.current.add(scheduleId);
    setVisibilityUpdating((prev) => ({ ...prev, [scheduleId]: true }));
    try {
      const response = await adminApi.updateScheduleVisibility(scheduleId, isEnabled);
      if (!response.success) throw new Error(response.message || "Unable to update trip visibility.");
      const ids = new Set(response.data.affectedScheduleIds.map(String));
      setSchedules((prev) => prev.map((schedule) => ids.has(String(schedule._id))
        ? { ...schedule, isEnabled: response.data.isEnabled } : schedule));
      toast.success(response.message);
    } catch (error) {
      toast.error(error.message || "Unable to update trip visibility. Please try again.");
    } finally {
      visibilityRequests.current.delete(scheduleId);
      setVisibilityUpdating((prev) => ({ ...prev, [scheduleId]: false }));
    }
  }, []);
  const [schedules, setSchedules] = useState([]);
  const [routes, setRoutes] = useState([]);
  const applyRideEligibility = useCallback((change) => {
    setSchedules((rows) => mergeScheduleEligibility(rows, change));
    setRoutes((rows) => mergeRouteEligibility(rows, change));
  }, []);
  const [buses, setBuses] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState(null);
  const [isRecurring, setIsRecurring] = useState(false);
  const [selectedDays, setSelectedDays] = useState([]);
  const [instancesBySchedule, setInstancesBySchedule] = useState({});
  const [instancesLoadingBySchedule, setInstancesLoadingBySchedule] = useState(
    {},
  );
  const [instanceStatusUpdating, setInstanceStatusUpdating] = useState({});
  const [selectedRecurringDayBySchedule, setSelectedRecurringDayBySchedule] =
    useState({});
  const [instanceEditDraftBySchedule, setInstanceEditDraftBySchedule] =
    useState({});
  const [instanceEditSavingBySchedule, setInstanceEditSavingBySchedule] =
    useState({});
  const [selectedInstanceIdBySchedule, setSelectedInstanceIdBySchedule] =
    useState(loadSelectedInstanceMap);
  const [isDailyStatusModalOpen, setIsDailyStatusModalOpen] = useState(false);
  const [dailyStatusScheduleId, setDailyStatusScheduleId] = useState(null);
  const [isCancellationAllowed, setIsCancellationAllowed] = useState(true);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [returnTripEnabled, setReturnTripEnabled] = useState(false);
  const [todayServiceDateKey, setTodayServiceDateKey] = useState(() =>
    getServiceDateKeyClient(new Date()),
  );
  const [returnScheduleForm, setReturnScheduleForm] = useState(
    getDefaultReturnScheduleForm,
  );
  const [scheduleForm, setScheduleForm] = useState({
    routeId: "",
    busId: "",
    driverId: "",
    departureDate: getNowDateInput(),
    departureTime: getNowTimeInput(),
    arrivalDate: getOneHourLaterDateInput(),
    arrivalTime: getOneHourLaterTimeInput(),
    fare: "",
    status: "SCHEDULED",
  });

  const buildTripStatusDisplay = (key) => ({
    key,
    label: statusLabels[key] || key,
    className: statusStyles[key] || "bg-muted text-foreground border-border",
  });

  const getInstancePoolForTripStatus = (schedule) => {
    const id = String(schedule?._id || "");
    const cached = dedupeInstancesByDate(instancesBySchedule[id]);
    if (cached.length > 0) return cached;
    return dedupeInstancesByDate(schedule?.upcomingTrips);
  };

  const getInstanceServiceDateKey = useCallback((instance) => {
    const explicit = String(instance?.serviceDateKey || "").trim();
    if (explicit) return explicit;
    return getServiceDateKeyClient(
      instance?.plannedDepartureTime || instance?.date,
    );
  }, []);

  const isRecurringDayForToday = useCallback(
    (schedule, todayKey = todayServiceDateKey) => {
      const days = Array.isArray(schedule?.recurringDays)
        ? schedule.recurringDays
        : [];
      if (days.includes("All Days")) return true;
      const weekday = getWeekdayShortInServiceZone(
        `${todayKey}T12:00:00+05:30`,
      );
      return days.includes(weekday);
    },
    [todayServiceDateKey],
  );

  const getTodayInstanceForSchedule = useCallback(
    (schedule, todayKey = todayServiceDateKey) => {
      if (!schedule) return null;
      if (
        schedule.currentDayInstance &&
        getInstanceServiceDateKey(schedule.currentDayInstance) === todayKey
      ) {
        return schedule.currentDayInstance;
      }
      const pool = getInstancePoolForTripStatus(schedule);
      return (
        pool.find(
          (instance) => getInstanceServiceDateKey(instance) === todayKey,
        ) || null
      );
    },
    [getInstanceServiceDateKey, todayServiceDateKey, instancesBySchedule],
  );

  const mapInstanceStatusToDisplay = useCallback(
    (rawStatus) => {
      const status = String(rawStatus || "SCHEDULED").toUpperCase();
      if (status === "ONGOING") return buildTripStatusDisplay("IN_TRANSIT");
      if (statusStyles[status]) return buildTripStatusDisplay(status);
      return buildTripStatusDisplay("SCHEDULED");
    },
    [],
  );

  /** Table + filter: show today's journey status for recurring trips. */
  const getDisplayStatus = useCallback(
    (schedule) => {
      const master = String(schedule?.status || "ACTIVE").toUpperCase();
      if (master === "INACTIVE") return buildTripStatusDisplay("CANCELLED");

      if (schedule?.isRecurring) {
        const todayInstance = getTodayInstanceForSchedule(schedule);
        if (todayInstance) {
          return mapInstanceStatusToDisplay(todayInstance.status);
        }
        if (!isRecurringDayForToday(schedule)) {
          return buildTripStatusDisplay("NO_TRIP_TODAY");
        }
        return buildTripStatusDisplay("SCHEDULED");
      }

      const todayInstance = getTodayInstanceForSchedule(schedule);
      if (todayInstance) {
        return mapInstanceStatusToDisplay(todayInstance.status);
      }
      const oneOffPool = getInstancePoolForTripStatus(schedule);
      if (oneOffPool.length === 1) {
        return mapInstanceStatusToDisplay(oneOffPool[0]?.status);
      }
      return buildTripStatusDisplay("SCHEDULED");
    },
    [
      getTodayInstanceForSchedule,
      isRecurringDayForToday,
      mapInstanceStatusToDisplay,
      instancesBySchedule,
    ],
  );

  const getScheduleSeatSummary = (schedule) => {
    const scheduleId = String(schedule?._id || "");
    const selectedInstanceId = selectedInstanceIdBySchedule[scheduleId];
    const selectedInstance = selectedInstanceId
      ? getInstancePoolForTripStatus(schedule).find(
          (instance) => String(instance?._id) === String(selectedInstanceId),
        )
      : null;
    const summary =
      selectedInstance?.bookingSummary || schedule?.bookingSummary || {};
    const bookedSeats = Array.isArray(summary.bookedSeats)
      ? summary.bookedSeats
      : [];
    const bookedSeatCount = Number.isFinite(Number(summary.bookedSeatCount))
      ? Number(summary.bookedSeatCount)
      : bookedSeats.length || (schedule.bookedSeats?.length || 0);
    const totalSeats = Number(schedule.busId?.totalCapacity) || 0;
    const seatsAvailable = Math.max(0, totalSeats - bookedSeatCount);
    const passengerTitle = bookedSeats.length
      ? bookedSeats
          .map((seat) =>
            `${seat.seatNumber || "-"} - ${seat.passengerName || seat.customerName || "Passenger"} (${seat.pnr || "PNR NA"})`,
          )
          .join("\n")
      : "No booked seats";

    return {
      bookedSeatCount,
      seatsAvailable,
      totalSeats,
      passengerTitle,
    };
  };

  const updateSelectedInstanceId = (scheduleId, instanceId) => {
    const key = String(scheduleId || "");
    if (!key) return;
    setSelectedInstanceIdBySchedule((prev) => {
      const next = { ...prev, [key]: instanceId };
      saveSelectedInstanceMap(next);
      return next;
    });
  };

  useEffect(() => {
    fetchAllData();
  }, []);

  useEffect(() => {
    const patchInstanceInSchedule = (schedule, instanceId, patch) => {
      if (!instanceId || !patch) return schedule;
      const id = String(instanceId);
      let touched = false;
      const mapRow = (row) => {
        if (String(row?._id) !== id) return row;
        touched = true;
        return { ...row, ...patch };
      };
      const upcomingTrips = Array.isArray(schedule.upcomingTrips)
        ? schedule.upcomingTrips.map(mapRow)
        : schedule.upcomingTrips;
      if (!touched) return schedule;
      return { ...schedule, upcomingTrips };
    };

    const applyDutyStatusUpdate = (payload) => {
      const masterId = String(payload?.scheduleId || "");
      if (!masterId) return;

      const instanceId = payload?.journeyInstanceId
        ? String(payload.journeyInstanceId)
        : "";
      const nextDuty =
        payload?.dutyStatus != null
          ? normalizeDutyStatus(payload.dutyStatus)
          : null;
      const nextAttemptCount = Number(payload?.attemptCount);
      const nextJourneyStatus =
        payload?.journeyStatus != null
          ? String(payload.journeyStatus).trim().toUpperCase()
          : null;

      const instancePatch = {
        ...(nextDuty ? { dutyStatus: nextDuty } : {}),
        ...(Number.isFinite(nextAttemptCount)
          ? { attemptCount: nextAttemptCount }
          : {}),
        ...(payload?.lastAlertSentAt !== undefined
          ? { lastAlertSentAt: payload.lastAlertSentAt }
          : {}),
        ...(nextJourneyStatus ? { status: nextJourneyStatus } : {}),
      };

      setSchedules((prev) =>
        prev.map((schedule) => {
          if (String(schedule._id) !== masterId) return schedule;

          let next = { ...schedule };

          if (instanceId && Object.keys(instancePatch).length) {
            next = patchInstanceInSchedule(next, instanceId, instancePatch);
            if (
              next.currentDayInstance &&
              String(next.currentDayInstance._id) === instanceId
            ) {
              next = {
                ...next,
                currentDayInstance: {
                  ...next.currentDayInstance,
                  ...instancePatch,
                },
              };
            }
          }

          if (!instanceId && nextDuty) {
            next = {
              ...next,
              dutyStatus: nextDuty,
              attemptCount: Number.isFinite(nextAttemptCount)
                ? nextAttemptCount
                : Number(schedule?.attemptCount) || 0,
              lastAlertSentAt:
                payload?.lastAlertSentAt ?? schedule?.lastAlertSentAt ?? null,
            };
          } else if (instanceId && nextDuty && !schedule.isRecurring) {
            next = {
              ...next,
              dutyStatus: nextDuty,
              attemptCount: Number.isFinite(nextAttemptCount)
                ? nextAttemptCount
                : Number(next.attemptCount) || 0,
              lastAlertSentAt:
                payload?.lastAlertSentAt ?? next.lastAlertSentAt ?? null,
            };
          }

          return next;
        }),
      );

      if (instanceId && Object.keys(instancePatch).length) {
        setInstancesBySchedule((prev) => {
          const bucket = prev[masterId];
          if (!Array.isArray(bucket)) return prev;
          return {
            ...prev,
            [masterId]: bucket.map((row) =>
              String(row?._id) === instanceId
                ? { ...row, ...instancePatch }
                : row,
            ),
          };
        });
      }
    };

    const onJourneyAutoCancelled = (payload) => {
      const masterId = String(
        payload?.masterScheduleId || payload?.scheduleId || "",
      );
      const instanceId = String(payload?.journeyInstanceId || "");
      if (!masterId || !instanceId) return;
      applyDutyStatusUpdate({
        scheduleId: masterId,
        journeyInstanceId: instanceId,
        journeyStatus: payload?.journeyStatus || "CANCELLED",
        dutyStatus: normalizeDutyStatus(
          payload?.dutyStatus || "CANCELLED_BY_SYSTEM",
        ),
        attemptCount: Number(payload?.attemptCount),
        lastAlertSentAt: payload?.lastAlertSentAt ?? null,
        source: payload?.reason || "journey:auto_cancelled",
      });
    };

    const onDriverAccepted = (payload) => {
      applyDutyStatusUpdate({
        scheduleId: payload?.scheduleId,
        ...(payload?.journeyInstanceId
          ? { journeyInstanceId: payload.journeyInstanceId }
          : {}),
        dutyStatus: "ACCEPTED",
        source: "socket/duty:driver_accepted",
      });
    };

    const onSocketConnect = () => {
      socket.emit("admin:join");
    };

    const onScheduleDataUpdated = (payload) => {
      const sid = String(payload?.scheduleId || "");
      if (sid) {
        adminApi
          .getScheduleInstances(sid)
          .then((response) => {
            if (!response.success) return;
            setInstancesBySchedule((prev) => ({
              ...prev,
              [sid]: dedupeInstancesByDate(response.data || []),
            }));
          })
          .catch(() => {
            // The explicit save request still keeps its local instance result.
          });
      }
      fetchAllData({ silent: true });
    };

    const onDriverStatusUpdated = (payload) => {
      const driverId = String(payload?.driverId || "");
      if (!driverId) return;
      setSchedules((prev) =>
        prev.map((schedule) =>
          String(schedule?.driverId?._id || "") === driverId
            ? {
                ...schedule,
                driverId: {
                  ...schedule.driverId,
                  isOnline: payload?.isOnline === true,
                },
              }
            : schedule,
        ),
      );
    };

    socket.on("connect", onSocketConnect);
    socket.on("schedule:duty_status_updated", applyDutyStatusUpdate);
    socket.on("schedule:data_updated", onScheduleDataUpdated);
    socket.on("journey:auto_cancelled", onJourneyAutoCancelled);
    socket.on("duty:driver_accepted", onDriverAccepted);
    socket.on("driver:status_updated", onDriverStatusUpdated);

    if (!socket.connected) {
      socket.connect();
    } else {
      socket.emit("admin:join");
    }

    return () => {
      socket.off("connect", onSocketConnect);
      socket.off("schedule:duty_status_updated", applyDutyStatusUpdate);
      socket.off("schedule:data_updated", onScheduleDataUpdated);
      socket.off("journey:auto_cancelled", onJourneyAutoCancelled);
      socket.off("duty:driver_accepted", onDriverAccepted);
      socket.off("driver:status_updated", onDriverStatusUpdated);
    };
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, pageSize]);

  useEffect(() => {
    let timeoutId = null;
    let cancelled = false;

    const syncTodayKey = ({ refresh = false } = {}) => {
      const nextKey = getServiceDateKeyClient(new Date());
      setTodayServiceDateKey(nextKey);
      if (refresh) fetchAllData({ silent: true });
    };

    const scheduleNextMidnight = () => {
      if (cancelled) return;
      timeoutId = window.setTimeout(() => {
        syncTodayKey({ refresh: true });
        scheduleNextMidnight();
      }, getMsUntilNextServiceMidnight());
    };

    syncTodayKey({ refresh: false });
    scheduleNextMidnight();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncTodayKey({ refresh: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);

    return () => {
      cancelled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, []);

  const fetchAllData = async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      const [schedulesRes, routesRes, busesRes, driversRes] = await Promise.all(
        [
          adminApi.getAllSchedules(),
          adminApi.getAllRoutes(),
          adminApi.getAllBuses(),
          adminApi.getAllDrivers(),
        ],
      );

      if (schedulesRes.success) setSchedules(schedulesRes.data);
      if (routesRes.success) setRoutes(routesRes.data);
      if (busesRes.success) setBuses(busesRes.data);
      if (driversRes.success) setDrivers(driversRes.data);
    } catch (err) {
      console.error("Error fetching schedule data:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleReturnTripEnabledChange = (enabled) => {
    setReturnTripEnabled(enabled);
    if (!enabled) return;
    setReturnScheduleForm((current) => fillArrivalFromRoute({
      ...current,
      busId: current.busId || scheduleForm.busId,
      driverId: current.driverId || scheduleForm.driverId,
      departureDate: current.departureTime
        ? current.departureDate
        : scheduleForm.departureDate,
      arrivalDate: current.arrivalTime
        ? current.arrivalDate
        : scheduleForm.arrivalDate,
    }, selectedOutboundRoute));
  };

  const buildReturnSchedulePayload = (outboundArrival) => {
    if (!returnTripEnabled) return null;
    const required = [
      returnScheduleForm.driverId,
      returnScheduleForm.departureDate,
      returnScheduleForm.departureTime,
      returnScheduleForm.arrivalDate,
      returnScheduleForm.arrivalTime,
    ];
    if (required.some((value) => !value)) {
      return { error: "Fill all return journey details." };
    }
    const departureDate = new Date(
      `${returnScheduleForm.departureDate}T${returnScheduleForm.departureTime}`,
    );
    const arrivalDate = new Date(
      `${returnScheduleForm.arrivalDate}T${returnScheduleForm.arrivalTime}`,
    );
    if (departureDate <= outboundArrival) {
      return { error: "Return departure must be after outbound arrival." };
    }
    if (arrivalDate <= departureDate) {
      return { error: "Return arrival must be after return departure." };
    }
    return {
      data: {
        busId: returnScheduleForm.busId || scheduleForm.busId,
        driverId: returnScheduleForm.driverId,
        ...(ridePlanCanEdit ? { ridePlanService: returnScheduleForm.ridePlanService || { enabled: false } } : {}),
        departureDate: departureDate.toISOString(),
        arrivalDate: arrivalDate.toISOString(),
      },
    };
  };

  const selectedBus = buses.find(
    (bus) => String(bus._id) === String(scheduleForm.busId),
  );
  const selectedBusLabel = selectedBus
    ? `${selectedBus.busName} (${selectedBus.busNumber})`
    : "";
  const selectedOutboundRoute = routes.find(
    (route) => String(route._id) === String(scheduleForm.routeId),
  );

  const handleScheduleTimingChange = (field, value) => {
    const route = findScheduleRoute(
      routes,
      field === "routeId" ? value : scheduleForm.routeId,
    );
    setScheduleForm((current) => updateScheduleTiming(current, field, value, route));
    if (field === "routeId" && returnTripEnabled) {
      setReturnScheduleForm((current) => fillArrivalFromRoute(current, route));
    }
  };

  const handleEditClick = (schedule) => {
    const recurringDays = Array.isArray(schedule.recurringDays)
      ? schedule.recurringDays.filter((day) => weekDays.includes(day))
      : [];
    const recurringEnabled =
      Boolean(schedule.isRecurring) || recurringDays.length > 0;

    // Load actual values from the schedule so admin sees current settings
    const actualDepDate = schedule.departureDate
      ? toLocalDateInputValue(schedule.departureDate)
      : getNowDateInput();
    const actualDepTime = schedule.departureDate
      ? formatTimeInput(schedule.departureDate)
      : getNowTimeInput();
    const actualArrTime = schedule.arrivalDate
      ? formatTimeInput(schedule.arrivalDate)
      : getOneHourLaterTimeInput();
    const actualArrDate = schedule.arrivalDate
      ? toLocalDateInputValue(schedule.arrivalDate)
      : getOneHourLaterDateInput();
    const pairedSchedule = schedule.pairedScheduleId || schedule.returnSchedule;

    setEditingScheduleId(schedule._id);
    setIsRecurring(recurringEnabled);
    setSelectedDays(recurringDays);
    setIsCancellationAllowed(schedule.isCancellationAllowed !== false);
    setReturnTripEnabled(
      schedule.tripType === "ROUND_TRIP" && Boolean(pairedSchedule),
    );
    setReturnScheduleForm(
      pairedSchedule
        ? {
            busId: pairedSchedule.busId?._id || pairedSchedule.busId || schedule.busId?._id || "",
            driverId: pairedSchedule.driverId?._id || pairedSchedule.driverId || "",
            ridePlanService: pairedSchedule.ridePlanService || { enabled: false },
            departureDate: toLocalDateInputValue(pairedSchedule.departureDate),
            departureTime: formatTimeInput(pairedSchedule.departureDate),
            arrivalDate: toLocalDateInputValue(pairedSchedule.arrivalDate),
            arrivalTime: formatTimeInput(pairedSchedule.arrivalDate),
          }
        : getDefaultReturnScheduleForm(),
    );
    setScheduleForm({
      routeId: schedule.routeId?._id || "",
      busId: schedule.busId?._id || "",
      driverId: schedule.driverId?._id || "",
      ridePlanService: schedule.ridePlanService || { enabled: false },
      departureDate: actualDepDate,
      departureTime: actualDepTime,
      arrivalDate: actualArrDate,
      arrivalTime: actualArrTime,
      status: getDisplayStatus(schedule).key === "NO_TRIP_TODAY" ? "SCHEDULED" : getDisplayStatus(schedule).key,
    });
    setIsEditDialogOpen(true);
  };

  const handleScheduleTrip = async () => {
    try {
      if (isRecurring && selectedDays.length === 0) {
        toast.error("Select at least one day for recurring trip");
        return;
      }
      setScheduleSaving(true);

      const depDate = new Date(
        `${scheduleForm.departureDate}T${scheduleForm.departureTime}`,
      );
      const arrDate = new Date(
        `${scheduleForm.arrivalDate}T${scheduleForm.arrivalTime}`,
      );

      if (Number.isNaN(depDate.getTime()) || Number.isNaN(arrDate.getTime())) {
        toast.error("Please enter valid departure and arrival dates and times.");
        return;
      }
      if (arrDate <= depDate) {
        toast.error("Arrival date and time must be after departure.");
        return;
      }

      const returnPayload = buildReturnSchedulePayload(arrDate);
      if (returnPayload?.error) {
        toast.error(returnPayload.error);
        return;
      }

      const data = {
        routeId: scheduleForm.routeId,
        busId: scheduleForm.busId,
        driverId: scheduleForm.driverId,
        ...(ridePlanCanEdit ? { ridePlanService: scheduleForm.ridePlanService || { enabled: false } } : {}),
        departureDate: depDate.toISOString(),
        arrivalDate: arrDate.toISOString(),
        isRecurring,
        recurringDays: isRecurring ? selectedDays : [],
        isCancellationAllowed,
        returnTripEnabled,
        ...(returnPayload?.data ? { returnSchedule: returnPayload.data } : {}),
      };

      const response = await adminApi.createSchedule(data);
      if (response.success) {
        setIsAddDialogOpen(false);
        resetForm();
        toast.success("Trip scheduled successfully");
        fetchAllData();
      }
    } catch (err) {
      console.error("Error scheduling trip:", err);
      toast.error(err.message || "Failed to schedule trip");
    } finally {
      setScheduleSaving(false);
    }
  };

  const handleUpdateTrip = async () => {
    try {
      if (isRecurring && selectedDays.length === 0) {
        toast.error("Select at least one day for recurring trip");
        return;
      }
      setScheduleSaving(true);

      const depDate = new Date(
        `${scheduleForm.departureDate}T${scheduleForm.departureTime}`,
      );
      const arrDate = new Date(
        `${scheduleForm.arrivalDate}T${scheduleForm.arrivalTime}`,
      );

      if (Number.isNaN(depDate.getTime()) || Number.isNaN(arrDate.getTime())) {
        toast.error("Please enter valid departure and arrival dates and times.");
        return;
      }
      if (arrDate <= depDate) {
        toast.error("Arrival date and time must be after departure.");
        return;
      }

      const returnPayload = buildReturnSchedulePayload(arrDate);
      if (returnPayload?.error) {
        toast.error(returnPayload.error);
        return;
      }

      const data = {
        routeId: scheduleForm.routeId,
        busId: scheduleForm.busId,
        driverId: scheduleForm.driverId,
        departureDate: depDate.toISOString(),
        arrivalDate: arrDate.toISOString(),
        status: scheduleForm.status,
        ...(ridePlanCanEdit ? { ridePlanService: scheduleForm.ridePlanService || { enabled: false } } : {}),
        isRecurring,
        recurringDays: isRecurring ? selectedDays : [],
        isCancellationAllowed,
        returnTripEnabled,
        ...(returnPayload?.data ? { returnSchedule: returnPayload.data } : {}),
      };

      const response = await adminApi.updateSchedule(editingScheduleId, data);
      if (response.success) {
        // Clear cached instances for this schedule so fresh data loads on next expand
        setInstancesBySchedule((prev) => {
          const next = { ...prev };
          delete next[editingScheduleId];
          return next;
        });
        setIsEditDialogOpen(false);
        resetForm();
        toast.success(response.meta?.timingUpdate
          ? `Timings updated for ${response.meta.timingUpdate.updatedJourneys} future trips. Passengers will be notified.`
          : "Trip updated successfully");
        fetchAllData();
      }
    } catch (err) {
      console.error("Error updating trip:", err);
      toast.error(err.message || "Failed to update trip");
    } finally {
      setScheduleSaving(false);
    }
  };

  const handleDeleteTrip = async (id) => {
    if (!window.confirm("Are you sure you want to delete this scheduled trip?"))
      return;

    try {
      const response = await adminApi.deleteSchedule(id);
      if (response.success) {
        toast.success("Trip deleted successfully");
        fetchAllData();
      }
    } catch (err) {
      console.error("Error deleting trip:", err);
      toast.error(err.message || "Failed to delete trip");
    }
  };

  const getRecurringLabel = (schedule) => {
    if (
      Array.isArray(schedule?.recurringDays) &&
      schedule.recurringDays.includes("All Days")
    ) {
      return "All Days";
    }
    const normalizedDays = Array.isArray(schedule?.recurringDays)
      ? schedule.recurringDays.filter((day) => weekDays.includes(day))
      : [];
    return normalizedDays.length > 0 ? normalizedDays.join(", ") : "Recurring";
  };

  const fetchScheduleInstances = async (scheduleId, force = false) => {
    if (!scheduleId) return;
    if (!force && instancesBySchedule[scheduleId]) {
      return instancesBySchedule[scheduleId];
    }
    try {
      setInstancesLoadingBySchedule((prev) => ({
        ...prev,
        [scheduleId]: true,
      }));
      const response = await adminApi.getScheduleInstances(scheduleId);
      if (response.success) {
        const nextInstances = dedupeInstancesByDate(response.data || []);
        setInstancesBySchedule((prev) => ({
          ...prev,
          [scheduleId]: nextInstances,
        }));
        return nextInstances;
      }
    } catch (err) {
      console.error("Error fetching schedule instances:", err);
      toast.error(err.message || "Failed to fetch daily status");
    } finally {
      setInstancesLoadingBySchedule((prev) => ({
        ...prev,
        [scheduleId]: false,
      }));
    }
  };

  const getScheduleTripOptions = (schedule) => {
    const pool = getInstancePoolForTripStatus(schedule);
    return pool
      .map((instance) => {
        const dateObj = new Date(
          instance.plannedDepartureTime || instance.date,
        );
        const label = Number.isNaN(dateObj.getTime())
          ? "Unknown day"
          : `${dateObj.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric" })} - ${String(instance.status || "SCHEDULED").toUpperCase()}`;
        return {
          value: String(instance._id),
          label,
          instance,
        };
      })
      .sort((a, b) => new Date(a.instance.date) - new Date(b.instance.date));
  };

  const handleOpenDailyStatusModal = async (schedule) => {
    const scheduleId = String(schedule?._id || "");
    if (!scheduleId) return;
    setDailyStatusScheduleId(scheduleId);
    setIsDailyStatusModalOpen(true);
    const instances = await fetchScheduleInstances(scheduleId, true);
    const selected = selectDatedInstance(instances || [], selectedInstanceIdBySchedule[scheduleId]);
    if (selected) {
      setSelectedRecurringDayBySchedule((prev) => ({ ...prev, [scheduleId]: String(selected._id) }));
      setInstanceEditDraftBySchedule((prev) => ({ ...prev, [scheduleId]: buildInstanceEditDraft(selected, false) }));
    }
  };

  const handleDailyDirectionChange = async (scheduleId) => {
    const from = findScheduleLeg(schedules, dailyStatusScheduleId).schedule;
    const to = findScheduleLeg(schedules, scheduleId).schedule;
    if (!to) return;
    const current = instanceEditDraftBySchedule[dailyStatusScheduleId];
    const instance = getInstancePoolForTripStatus(from).find((item) => String(item._id) === current?.instanceId);
    const preferredDate = pairedInstanceDateKey(from, to, instance);
    setDailyStatusScheduleId(scheduleId);
    const instances = await fetchScheduleInstances(scheduleId, true);
    const selected = selectDatedInstance(instances || [], preferredDate ? "" : selectedRecurringDayBySchedule[scheduleId], preferredDate);
    setSelectedRecurringDayBySchedule((prev) => ({ ...prev, [scheduleId]: String(selected?._id || "") }));
    setInstanceEditDraftBySchedule((prev) => ({ ...prev, [scheduleId]: selected ? buildInstanceEditDraft(selected, false) : null }));
  };

  const handleOpenEditSelectedDay = async (schedule) => {
    const scheduleId = String(schedule?._id || "");
    if (!scheduleId) return;

    await fetchScheduleInstances(scheduleId);
    const selectedInstanceId = selectedInstanceIdBySchedule[scheduleId];
    if (!selectedInstanceId) {
      toast.error("Select a day trip first.");
      return;
    }

    const options = getScheduleTripOptions(schedule);
    const selectedOption = options.find(
      (opt) => String(opt.value) === String(selectedInstanceId),
    );
    const selectedInstance = selectedOption?.instance;

    if (!selectedInstance) {
      toast.error("Selected day trip not found.");
      return;
    }

    setSelectedRecurringDayBySchedule((prev) => ({
      ...prev,
      [scheduleId]: String(selectedInstance._id),
    }));

    setInstanceEditDraftBySchedule((prev) => ({
      ...prev,
      [scheduleId]: buildInstanceEditDraft(selectedInstance, false),
    }));

    setDailyStatusScheduleId(scheduleId);
    setIsDailyStatusModalOpen(true);
  };

  const getRecurringDayOptions = (schedule) => {
    if (
      Array.isArray(schedule?.recurringDays) &&
      schedule.recurringDays.includes("All Days")
    ) {
      return weekDays;
    }
    const filtered = Array.isArray(schedule?.recurringDays)
      ? schedule.recurringDays.filter((day) => weekDays.includes(day))
      : [];
    const uniqueDaySet = new Set(filtered);
    const uniqueDays = weekDays.filter((day) => uniqueDaySet.has(day));
    return uniqueDays.length > 0 ? uniqueDays : weekDays;
  };

  const getEffectiveDutyInfoForSchedule = useCallback(
    (schedule) => {
      const todayInstance = getTodayInstanceForSchedule(schedule);
      if (todayInstance) {
        return {
          dutyStatus: normalizeDutyStatus(todayInstance.dutyStatus),
          attemptCount: Number(todayInstance.attemptCount) || 0,
          instanceId: String(todayInstance._id || ""),
          isToday: true,
        };
      }

      if (schedule?.isRecurring && !isRecurringDayForToday(schedule)) {
        return {
          dutyStatus: "NO_TRIP_TODAY",
          attemptCount: 0,
          instanceId: null,
          isToday: false,
        };
      }

      if (!schedule?.isRecurring) {
        const pool = getInstancePoolForTripStatus(schedule);
        if (pool[0]?.dutyStatus) {
          return {
            dutyStatus: normalizeDutyStatus(pool[0].dutyStatus),
            attemptCount: Number(pool[0].attemptCount) || 0,
            instanceId: String(pool[0]._id || ""),
            isToday: true,
          };
        }
      }

      return {
        dutyStatus: normalizeDutyStatus(schedule?.dutyStatus),
        attemptCount: Number(schedule?.attemptCount) || 0,
        instanceId: null,
        isToday: Boolean(schedule && !schedule.isRecurring),
      };
    },
    [getTodayInstanceForSchedule, isRecurringDayForToday, instancesBySchedule],
  );

  const formatDateInput = (value) => {
    if (!value) return "";
    return toLocalDateInputValue(value);
  };

  const formatTimeInput = (value) => {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  const buildInstanceEditDraft = (instance, autoFillArrival = true) => {
    const draft = {
      instanceId: instance._id,
      routeId: instance.routeId?._id || instance.routeId || "",
      busId: instance.busId?._id || instance.busId || "",
      driverId: instance.driverId?._id || instance.driverId || "",
      date: formatDateInput(instance.date),
      originalDate: formatDateInput(instance.date),
      departureTime: formatTimeInput(instance.plannedDepartureTime),
      arrivalDate: formatDateInput(instance.plannedArrivalTime),
      arrivalTime: formatTimeInput(instance.plannedArrivalTime),
      status: String(instance.status || "SCHEDULED").toUpperCase(),
    };
    return autoFillArrival
      ? fillArrivalFromRoute(draft, findScheduleRoute(routes, instance.routeId), "date")
      : draft;
  };

  const handleRecurringDayChange = (schedule, instanceId) => {
    const scheduleId = String(schedule._id);
    setSelectedRecurringDayBySchedule((prev) => ({
      ...prev,
      [scheduleId]: instanceId,
    }));

    const instances = getInstancePoolForTripStatus(schedule);
    const matched = instances.find((instance) => String(instance._id) === instanceId);
    if (!matched) {
      setInstanceEditDraftBySchedule((prev) => ({
        ...prev,
        [scheduleId]: null,
      }));
      toast.error("Selected dated trip is no longer available. Refresh and try again.");
      return;
    }

    setInstanceEditDraftBySchedule((prev) => ({
      ...prev,
      [scheduleId]: buildInstanceEditDraft(matched, false),
    }));
  };

  const handleInstanceDraftFieldChange = (scheduleId, key, value) => {
    setInstanceEditDraftBySchedule((prev) => ({
      ...prev,
      [scheduleId]: updateScheduleTiming(
        prev[scheduleId] || {},
        key,
        value,
        findScheduleRoute(routes, key === "routeId" ? value : prev[scheduleId]?.routeId),
        "date",
      ),
    }));
  };

  const handleSaveInstanceEdit = async (scheduleId, approval = null) => {
    const draft = instanceEditDraftBySchedule[scheduleId];
    if (!draft?.instanceId) {
      toast.error("Select a recurring day first.");
      return;
    }
    if (
      !draft.routeId ||
      !draft.busId ||
      !draft.driverId ||
      !draft.date ||
      !draft.departureTime ||
      !draft.arrivalDate ||
      !draft.arrivalTime
    ) {
      toast.error("Please fill all fields before saving.");
      return;
    }
    const depIso = new Date(`${draft.date}T${draft.departureTime}`);
    const arrIso = new Date(`${draft.arrivalDate}T${draft.arrivalTime}`);
    if (
      Number.isNaN(depIso.getTime()) ||
      Number.isNaN(arrIso.getTime()) ||
      arrIso <= depIso
    ) {
      toast.error("Arrival time must be after departure time.");
      return;
    }

    const payload = {
      routeId: draft.routeId, busId: draft.busId, driverId: draft.driverId,
      plannedDepartureTime: depIso.toISOString(), plannedArrivalTime: arrIso.toISOString(), status: draft.status,
      ...(draft.date !== draft.originalDate ? { date: draft.date } : {}),
    };
    if (!approval) {
      await previewInstanceChange(scheduleId, draft.instanceId, payload,
        (impact) => handleSaveInstanceEdit(scheduleId, impact));
      return;
    }
    try {
      setInstanceEditSavingBySchedule((prev) => ({
        ...prev,
        [scheduleId]: true,
      }));
      const response = await adminApi.updateScheduleInstance(
        scheduleId,
        draft.instanceId,
        { ...payload, assignmentVersion: approval.assignmentVersion },
      );
      if (response.success) {
        const updated = response.data;
        setInstancesBySchedule((prev) => ({
          ...prev,
          [scheduleId]: (prev[scheduleId] || []).map((instance) =>
            String(instance._id) === String(updated._id) ? updated : instance,
          ),
        }));
        setInstanceEditDraftBySchedule((prev) => ({
          ...prev,
          [scheduleId]: buildInstanceEditDraft(updated, false),
        }));
        await fetchScheduleInstances(scheduleId, true);
        toast.success("Selected day trip updated successfully.");
      }
    } catch (err) {
      console.error("Error updating selected day trip:", err);
      toast.error(err.message || "Failed to update selected day trip");
    } finally {
      setInstanceEditSavingBySchedule((prev) => ({
        ...prev,
        [scheduleId]: false,
      }));
    }
  };

  const handleInstanceStatusChange = async (
    scheduleId,
    instanceId,
    newStatus,
    approval = null,
  ) => {
    if (!approval) {
      await previewInstanceChange(scheduleId, instanceId, { status: newStatus },
        (impact) => handleInstanceStatusChange(scheduleId, instanceId, newStatus, impact));
      return;
    }
    const updateKey = `${scheduleId}:${instanceId}`;
    try {
      setInstanceStatusUpdating((prev) => ({ ...prev, [updateKey]: true }));
      const response = await adminApi.updateScheduleInstanceStatus(
        scheduleId,
        instanceId,
        newStatus,
        approval.assignmentVersion,
      );
      if (response.success) {
        setInstancesBySchedule((prev) => ({
          ...prev,
          [scheduleId]: (prev[scheduleId] || []).map((instance) =>
            String(instance._id) === String(instanceId)
              ? { ...instance, status: newStatus }
              : instance,
          ),
        }));
        toast.success(`Trip status updated to ${newStatus}`);
      }
    } catch (err) {
      console.error("Error updating instance status:", err);
      toast.error(err.message || "Failed to update trip status");
    } finally {
      setInstanceStatusUpdating((prev) => ({ ...prev, [updateKey]: false }));
    }
  };

  const handleInstanceDutyStatusChange = async (
    scheduleId,
    instanceId,
    newDutyStatus,
  ) => {
    const updateKey = `${scheduleId}:${instanceId}:duty`;
    try {
      setInstanceStatusUpdating((prev) => ({ ...prev, [updateKey]: true }));
      const response = await adminApi.updateScheduleInstance(scheduleId, instanceId, {
        dutyStatus: newDutyStatus,
      });
      if (!response.success) throw new Error(response.message || "Failed to update duty status");

      if (response.success) {
        const updated = response.data || {};
        const resolvedDuty = normalizeDutyStatus(
          updated.dutyStatus || newDutyStatus,
        );
        const resolvedAttempt = Number.isFinite(Number(updated.attemptCount))
          ? Number(updated.attemptCount)
          : resolvedDuty === "PENDING"
            ? 0
            : undefined;
        const instancePatch = {
          dutyStatus: resolvedDuty,
          ...(updated.status ? { status: updated.status } : {}),
          ...(updated.updatedAt ? { updatedAt: updated.updatedAt } : {}),
          ...(resolvedAttempt !== undefined
            ? { attemptCount: resolvedAttempt }
            : {}),
          ...(updated.lastAlertSentAt !== undefined
            ? { lastAlertSentAt: updated.lastAlertSentAt }
            : {}),
        };

        setInstancesBySchedule((prev) => ({
          ...prev,
          [scheduleId]: (prev[scheduleId] || []).map((instance) =>
            String(instance._id) === String(instanceId)
              ? { ...instance, ...instancePatch }
              : instance,
          ),
        }));

        setSchedules((prev) =>
          prev.map((schedule) => {
            if (String(schedule._id) !== String(scheduleId)) return schedule;

            const nextUpcomingTrips = Array.isArray(schedule.upcomingTrips)
              ? schedule.upcomingTrips.map((instance) =>
                  String(instance?._id) === String(instanceId)
                    ? { ...instance, ...instancePatch }
                    : instance,
                )
              : schedule.upcomingTrips;
            const currentDayInstance = String(schedule.currentDayInstance?._id) === String(instanceId)
              ? { ...schedule.currentDayInstance, ...instancePatch }
              : schedule.currentDayInstance;

            if (schedule.isRecurring) {
              return { ...schedule, currentDayInstance, upcomingTrips: nextUpcomingTrips };
            }

            return {
              ...schedule,
              currentDayInstance,
              dutyStatus: resolvedDuty,
              ...(resolvedAttempt !== undefined
                ? { attemptCount: resolvedAttempt }
                : {}),
              ...(updated.lastAlertSentAt !== undefined
                ? { lastAlertSentAt: updated.lastAlertSentAt }
                : {}),
              upcomingTrips: nextUpcomingTrips,
            };
          }),
        );

        toast.success(`Duty status updated to ${resolvedDuty}`);
      }
    } catch (err) {
      console.error("Error updating instance duty status:", err);
      toast.error(err.message || "Failed to update duty status");
    } finally {
      setInstanceStatusUpdating((prev) => ({ ...prev, [updateKey]: false }));
    }
  };

  const handleDutyStatusChange = async (
    scheduleId,
    newStatus,
    selectedInstanceId = null,
    isRecurring = false,
  ) => {
    if (selectedInstanceId) {
      const schedule = schedules.find((item) => String(item._id) === String(scheduleId));
      const instance = (String(schedule?.currentDayInstance?._id) === String(selectedInstanceId)
        ? schedule.currentDayInstance : null) || getInstancePoolForTripStatus(schedule).find(
        (item) => String(item._id) === String(selectedInstanceId),
      );
      if (newStatus === "ACCEPTED" && instance?.status === "CANCELLED" &&
        !window.confirm("Accept duty and reopen this dated trip for the driver? Already refunded or cancelled tickets will not be restored.")) return;
      await handleInstanceDutyStatusChange(
        scheduleId,
        selectedInstanceId,
        newStatus,
      );
      return;
    }
    if (isRecurring) {
      toast.error("Today's journey is not available. Refresh the schedule and try again.");
      return;
    }

    try {
      const response = await adminApi.updateDutyStatus(scheduleId, newStatus);
      if (response.success) {
        const patchDutyOnInstances = (instances = []) =>
          Array.isArray(instances)
            ? instances.map((instance) => {
                const status = String(instance?.status || "").toUpperCase();
                const shouldPatch =
                  selectedInstanceId
                    ? String(instance?._id) === String(selectedInstanceId)
                    : status === "SCHEDULED" || status === "ONGOING";
                return shouldPatch
                  ? {
                      ...instance,
                      dutyStatus: newStatus,
                      attemptCount:
                        newStatus === "PENDING"
                          ? 0
                          : Number(instance?.attemptCount) || 0,
                      lastAlertSentAt:
                        newStatus === "PENDING"
                          ? null
                          : instance?.lastAlertSentAt ?? null,
                    }
                  : instance;
              })
            : instances;

        setSchedules((prev) =>
          prev.map((s) =>
            String(s._id) === String(scheduleId)
              ? {
                  ...s,
                  dutyStatus: newStatus,
                  attemptCount: newStatus === "PENDING" ? 0 : s.attemptCount,
                  lastAlertSentAt:
                    newStatus === "PENDING" ? null : s.lastAlertSentAt,
                  upcomingTrips: patchDutyOnInstances(s.upcomingTrips),
                }
              : s,
          ),
        );
        setInstancesBySchedule((prev) => {
          if (!prev[scheduleId]) return prev;
          return {
            ...prev,
            [scheduleId]: patchDutyOnInstances(prev[scheduleId]),
          };
        });
        toast.success(`Duty status updated to ${newStatus}`);
      }
    } catch (err) {
      console.error("Error updating duty status:", err);
      toast.error(err.message || "Failed to update duty status");
    }
  };

  const resetForm = () => {
    setEditingScheduleId(null);
    setScheduleForm({
      routeId: "",
      busId: "",
      driverId: "",
      departureDate: getNowDateInput(),
      departureTime: getNowTimeInput(),
      arrivalDate: getOneHourLaterDateInput(),
      arrivalTime: getOneHourLaterTimeInput(),
      fare: "",
      status: "SCHEDULED",
    });
    setSelectedDays([]);
    setIsRecurring(false);
    setIsCancellationAllowed(true);
    setReturnTripEnabled(false);
    setReturnScheduleForm(getDefaultReturnScheduleForm());
  };

  const toggleDay = (day) => {
    if (selectedDays.includes(day)) {
      setSelectedDays(selectedDays.filter((d) => d !== day));
    } else {
      setSelectedDays([...selectedDays, day]);
    }
  };

  const getRoutePointName = (point) => {
    if (!point) return "";
    if (typeof point === "string") return point;
    return point.name || "";
  };

  const getScheduleRouteName = (schedule) => {
    const route = schedule?.routeId || {};
    const routeName = String(route.routeName || "").trim();
    if (routeName) return routeName;

    const source = getRoutePointName(route.source);
    const destination = getRoutePointName(route.destination);
    return [source, destination].filter(Boolean).join(" -> ") || "NA";
  };

  const orderedSchedules = useMemo(() => sortSchedulesForDisplay(schedules), [schedules]);
  const filteredSchedules = orderedSchedules.filter((schedule) => {
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch =
      query.length === 0 ||
      getScheduleRouteName(schedule).toLowerCase().includes(query) ||
      getRoutePointName(schedule.routeId?.source)
        ?.toLowerCase()
        .includes(query) ||
      getRoutePointName(schedule.routeId?.destination)
        ?.toLowerCase()
        .includes(query) ||
      schedule.busId?.busName?.toLowerCase().includes(query) ||
      schedule.busId?.busNumber?.toLowerCase().includes(query) ||
      schedule.driverId?.name?.toLowerCase().includes(query);

    const matchesStatus =
      statusFilter === "all" || getDisplayStatus(schedule).key === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.max(
    1,
    Math.ceil(filteredSchedules.length / pageSize),
  );
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedSchedules = filteredSchedules.slice(
    (safeCurrentPage - 1) * pageSize,
    safeCurrentPage * pageSize,
  );
  const dailySelection = findScheduleLeg(schedules, dailyStatusScheduleId);
  const dailyStatusSchedule = dailySelection.schedule;
  const dailyStatusLegs = getScheduleLegs(dailySelection.parent);

    return {
    ridePlanCanEdit, applyRideEligibility,
    instanceImpact, impactBusy, setInstanceImpact, confirmInstanceImpact,
    buses,
    dailyStatusSchedule,
    dailyStatusLegs,
    handleDailyDirectionChange,
    dailyStatusScheduleId,
    drivers,
    fetchAllData,
    fetchScheduleInstances,
    filteredSchedules,
    getDisplayStatus,
    getEffectiveDutyInfoForSchedule,
    getInstancePoolForTripStatus,
    getRecurringDayOptions,
    getScheduleRouteName,
    getScheduleSeatSummary,
    getScheduleTripOptions,
    handleDeleteTrip,
    handleDutyStatusChange,
    handleEditClick,
    handleInstanceDraftFieldChange,
    handleInstanceStatusChange,
    handleOpenDailyStatusModal,
    handleOpenEditSelectedDay,
    handleRecurringDayChange,
    handleReturnTripEnabledChange,
    handleSaveInstanceEdit,
    handleScheduleTimingChange,
    handleScheduleTrip,
    handleUpdateTrip,
    handleVisibilityChange,
    instanceEditDraftBySchedule,
    instanceEditSavingBySchedule,
    instanceStatusUpdating,
    instancesBySchedule,
    instancesLoadingBySchedule,
    isAddDialogOpen,
    isCancellationAllowed,
    isDailyStatusModalOpen,
    isEditDialogOpen,
    isRecurring,
    loading,
    pageSize,
    paginatedSchedules,
    resetForm,
    returnScheduleForm,
    returnTripEnabled,
    routes,
    safeCurrentPage,
    scheduleForm,
    scheduleSaving,
    schedules,
    searchTerm,
    selectedBusLabel,
    selectedDays,
    selectedInstanceIdBySchedule,
    selectedOutboundRoute,
    selectedRecurringDayBySchedule,
    setCurrentPage,
    setDailyStatusScheduleId,
    setIsAddDialogOpen,
    setIsCancellationAllowed,
    setIsDailyStatusModalOpen,
    setIsEditDialogOpen,
    setIsRecurring,
    setPageSize,
    setReturnScheduleForm,
    setScheduleForm,
    setSearchTerm,
    setSelectedDays,
    setStatusFilter,
    statusFilter,
    todayServiceDateKey,
    toggleDay,
    updateSelectedInstanceId,
    visibilityUpdating
  };
}
