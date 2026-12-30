export function mergeRouteEligibility(routes, change) {
  if (!change.route) return routes;
  return routes.map((route) => String(route._id) === String(change.route._id) ? { ...route, ...change.route } : route);
}

export function mergeScheduleEligibility(schedules, change) {
  const patches = new Map((change.schedules || []).map((schedule) => [String(schedule._id), schedule]));
  const merge = (schedule) => {
    if (!schedule || typeof schedule !== "object") return schedule;
    const patch = patches.get(String(schedule._id));
    const routeChanged = change.route && String(schedule.routeId?._id || schedule.routeId) === String(change.route._id);
    const pairedScheduleId = merge(schedule.pairedScheduleId);
    if (!patch && !routeChanged && pairedScheduleId === schedule.pairedScheduleId) return schedule;
    return { ...schedule, ...patch,
      ...(routeChanged ? { routeId: { ...(typeof schedule.routeId === "object" ? schedule.routeId : {}), ...change.route } } : {}),
      ...(pairedScheduleId ? { pairedScheduleId } : {}),
    };
  };
  return schedules.map(merge);
}
