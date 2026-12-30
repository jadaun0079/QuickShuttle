const {
  getCommuteFullRouteOneWayFare,
} = require('../constants/commutePlans');
const { getFullRouteFare } = require('./routeFare');

const toPlain = (value) => {
  if (!value) return value;
  if (typeof value.toObject === 'function') return value.toObject();
  if (typeof value.toJSON === 'function') return value.toJSON();
  return value;
};

/**
 * Canonical start→end fare shown in admin route list / passenger trip UI.
 * Commute routes: One Side for first→last stop. Otherwise full-chain leg total.
 */
const resolvePassengerDisplayBaseFare = (route = {}) => {
  const plain = toPlain(route) || {};
  if (plain.commutePlansEnabled === true) {
    const commuteFare = getCommuteFullRouteOneWayFare(plain);
    if (commuteFare != null && commuteFare > 0) return commuteFare;
  }
  const stops = Array.isArray(plain.stops) ? plain.stops : [];
  if (stops.length >= 2) {
    return getFullRouteFare(stops, plain.fareFromStart === true);
  }
  const stored = Number(plain.baseFare);
  return Number.isFinite(stored) && stored >= 0 ? stored : 0;
};

/**
 * Shape a route for passenger APIs so published apps show admin Total fare
 * via existing `route.baseFare` reads — no app release required.
 *
 * For commute routes, zero per-leg display fares so clients that sum
 * `price_from_prev` still fall through to `baseFare` (Start→End One Side).
 */
const presentPassengerRoute = (route) => {
  if (!route) return route;
  const plain = { ...(toPlain(route) || {}) };
  const displayBaseFare = resolvePassengerDisplayBaseFare(plain);
  plain.baseFare = displayBaseFare;

  if (plain.commutePlansEnabled === true && Array.isArray(plain.stops)) {
    plain.stops = plain.stops.map((stop, index) => {
      const row = { ...(toPlain(stop) || stop) };
      if (index === 0) {
        row.price_from_prev = 0;
        row.price_from_start = 0;
        return row;
      }
      // Keep booking OD matrix authoritative; hide legacy leg totals from UI sums.
      row.price_from_prev = 0;
      row.price_from_start = index === plain.stops.length - 1 ? displayBaseFare : 0;
      return row;
    });
    plain.fareFromStart = true;
  }

  return plain;
};

module.exports = {
  presentPassengerRoute,
  resolvePassengerDisplayBaseFare,
};
