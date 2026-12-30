import test from "node:test"
import assert from "node:assert/strict"
import { addSavedRouteStops, fillRouteStopFromSaved, moveRouteStop, savedRouteStops } from "../src/pages/admin/routes/routeStopEditing.js"
import { buildCommuteFareRows } from "../src/pages/admin/routes/routeUtils.js"

const point = (number, extra = {}) => ({
  stopKey: `physical-${number}`, stopName: `Address ${number}`, displayStopName: `Place ${number}`,
  city: "Gurugram", lat: 28 + number / 1000, lng: 77 + number / 1000,
  distance_from_prev: number, time_from_prev_mins: number + 10,
  price_from_prev: number + 20, price_from_start: number * 30, ...extra,
})
const chain = (count = 20) => Array.from({ length: count }, (_, index) => point(index + 1))
const blank = (stopKey) => ({ stopKey, stopName: "", displayStopName: "", city: "", lat: "", lng: "",
  distance_from_prev: "", time_from_prev_mins: "", price_from_prev: "", price_from_start: "" })
const catalogue = () => savedRouteStops([{ routeName: "Saved route", source: point(101), destination: point(102) }])

test("4 to 19 moves the stop and shifts 5–19 up without swapping or changing identities", () => {
  const stops = chain(), original = structuredClone(stops)
  const result = moveRouteStop(stops, "4", "19")
  assert.equal(result[18].stopKey, "physical-4")
  assert.equal(result[3].stopKey, "physical-5")
  assert.equal(result[17].stopKey, "physical-19")
  assert.equal(result[19].stopKey, "physical-20")
  assert.deepEqual(result.map((stop) => stop.stopKey), [...stops.slice(0, 3), ...stops.slice(4, 19), stops[3], stops[19]].map((stop) => stop.stopKey))
  assert.equal(result[18].lat, stops[3].lat)
  assert.equal(result[18].time_from_prev_mins, stops[3].time_from_prev_mins)
  assert.equal(result[18].price_from_prev, stops[3].price_from_prev)
  assert.equal(result[18].price_from_start, stops[3].price_from_start)
  assert.ok(result.slice(1).every((stop) => stop.distance_from_prev === ""))
  assert.deepEqual(stops, original)
})

test("19 to 4 shifts the intervening stops down and supports moving Start or End", () => {
  const stops = chain()
  const moved = moveRouteStop(stops, 19, 4)
  assert.equal(moved[3].stopKey, "physical-19")
  assert.equal(moved[4].stopKey, "physical-4")
  assert.equal(moved[18].stopKey, "physical-18")
  for (const [from, to] of [[1, 20], [20, 1]]) {
    const result = moveRouteStop(stops, from, to)
    assert.equal(result[to - 1].stopKey, `physical-${from}`)
    assert.equal(new Set(result.map((stop) => stop.stopKey)).size, 20)
    for (const key of ["distance_from_prev", "time_from_prev_mins", "price_from_prev", "price_from_start"]) assert.equal(result[0][key], 0)
  }
})

test("invalid positions never alter the list; identical positions are a no-op", () => {
  const stops = chain(), before = structuredClone(stops)
  for (const value of ["", " ", 0, -1, 21, 1.5, "four", NaN, Infinity]) {
    assert.throws(() => moveRouteStop(stops, value, 2), /whole stop numbers/)
    assert.throws(() => moveRouteStop(stops, 2, value), /whole stop numbers/)
  }
  assert.equal(moveRouteStop(stops, "4", "4"), stops)
  assert.deepEqual(stops, before)
})

test("reordering preserves existing commute fares by physical stop keys without inventing reverse fares", () => {
  const stops = chain()
  const fares = buildCommuteFareRows(stops).map((row) => ({ ...row, oneWay: 120, monthly: 5000 }))
  const rows = buildCommuteFareRows(moveRouteStop(stops, 4, 19), fares)
  const pair = (from, to) => rows.find((row) => row.fromStopKey === `physical-${from}` && row.toStopKey === `physical-${to}`)
  assert.equal(rows.length, 190)
  assert.equal(pair(1, 2).oneWay, 120)
  assert.equal(pair(4, 20).monthly, 5000)
  assert.equal(pair(19, 4).oneWay, "")
})

test("saved-stop catalogue reads full-chain and legacy routes, deduplicates copies and retains physical variants", () => {
  const a = point(1, { price_from_prev: 0 }), b = point(2), c = point(3)
  const opposite = point(4, { displayStopName: a.displayStopName, stopGroupId: a.stopKey })
  const routes = [
    { routeName: "Outbound", source: a, destination: c, stops: [a, b, c] },
    { routeName: "Copy", source: a, destination: c, stops: [a, b, c] },
    { routeName: "Legacy", source: { ...a, name: "Legacy origin", stopName: undefined, stopKey: "legacy" }, stops: [opposite], destination: point(5) },
  ]
  const original = structuredClone(routes)
  const saved = savedRouteStops(routes)
  assert.equal(saved.length, 6)
  assert.ok(saved.some((stop) => stop.stopName === "Legacy origin"))
  assert.equal(saved.filter((stop) => stop.displayStopName === a.displayStopName).length, 3)
  assert.ok(saved.some((stop) => stop.lat === opposite.lat && stop.stopGroupId === a.stopKey))
  assert.deepEqual(routes, original)
})

test("saved stops accept zero coordinates, omit invalid pins and never copy route-specific metrics", () => {
  const saved = savedRouteStops([{ source: point(1, { lat: 0, lng: 0 }), stops: [point(2, { lat: "" }), point(3, { lng: 181 })], destination: point(4, { lat: NaN }) }])
  assert.equal(saved.length, 1)
  assert.equal(saved[0].lat, 0)
  assert.equal(saved[0].lng, 0)
  assert.equal(saved[0].price_from_prev, undefined)
  assert.equal(saved[0].time_from_prev_mins, undefined)
})

test("using a saved stop fills its location and search link while retaining current identity and manual fares", () => {
  const current = point(1), saved = catalogue()[0]
  const result = fillRouteStopFromSaved(current, saved)
  assert.equal(result.stopKey, current.stopKey)
  for (const key of ["stopName", "displayStopName", "city", "lat", "lng", "stopGroupId"]) assert.equal(result[key], saved[key])
  for (const key of ["time_from_prev_mins", "price_from_prev", "price_from_start"]) assert.equal(result[key], current[key])
  assert.equal(result.distance_from_prev, "")
  assert.equal(current.stopName, "Address 1")
})

test("multiple saved stops initialize an empty route in selection order with new unique keys", () => {
  const selected = catalogue().reverse(), initial = [blank("start"), blank("end")]
  const result = addSavedRouteStops(initial, selected)
  assert.equal(result.length, 2)
  assert.deepEqual(result.map((stop) => stop.stopName), selected.map((stop) => stop.stopName))
  assert.equal(new Set(result.map((stop) => stop.stopKey)).size, 2)
  assert.ok(result.every((stop) => !["start", "end", "physical-101", "physical-102"].includes(stop.stopKey)))
  assert.equal(result[0].price_from_prev, 0)
  assert.equal(result[1].price_from_prev, "")
  assert.equal(result[1].time_from_prev_mins, "")
  assert.equal(initial[0].stopName, "")
  const one = addSavedRouteStops(initial, selected.slice(0, 1))
  assert.equal(one.length, 2)
  assert.equal(one[1].stopKey, "end")
})

test("existing or partially edited routes keep their endpoints; repeated saved stops get separate keys", () => {
  const stops = chain(3), original = structuredClone(stops), saved = catalogue()[0]
  const result = addSavedRouteStops(stops, [saved, saved])
  assert.deepEqual(result.map((stop) => stop.stopName), ["Address 1", "Address 2", saved.stopName, saved.stopName, "Address 3"])
  assert.equal(new Set(result.map((stop) => stop.stopKey)).size, 5)
  assert.equal(result.at(-1).stopKey, "physical-3")
  assert.equal(result.at(-1).time_from_prev_mins, stops.at(-1).time_from_prev_mins)
  assert.equal(result.at(-1).distance_from_prev, "")
  assert.deepEqual(stops, original)
  const draft = [blank("start"), { ...blank("end"), price_from_prev: 50 }]
  assert.equal(addSavedRouteStops(draft, [saved]).length, 3)
  assert.equal(addSavedRouteStops(draft, []).length, 2)
})
