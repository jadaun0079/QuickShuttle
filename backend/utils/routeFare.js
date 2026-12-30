const toFare = (value) => Math.max(0, Number(value) || 0);

const withRouteCumulativeFares = (points = [], fareFromStart = false) => {
  let cumulativeFare = 0;
  return points.map((point, index) => {
    if (index === 0) {
      cumulativeFare = 0;
    } else if (fareFromStart) {
      cumulativeFare = toFare(point?.price_from_start);
    } else {
      cumulativeFare += toFare(point?.price_from_prev);
    }
    return {
      ...point,
      cumulative_price: cumulativeFare,
      __cumulativeFare: cumulativeFare,
    };
  });
};

const getFullRouteFare = (stops = [], fareFromStart = false) => {
  if (!Array.isArray(stops) || stops.length < 2) return 0;
  if (fareFromStart) return toFare(stops[stops.length - 1]?.price_from_start);
  return stops.reduce((total, stop, index) => (
    index === 0 ? total : total + toFare(stop?.price_from_prev)
  ), 0);
};

module.exports = {
  getFullRouteFare,
  withRouteCumulativeFares,
};
