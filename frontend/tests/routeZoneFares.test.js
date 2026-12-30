import test from "node:test"
import assert from "node:assert/strict"
import {
  applyTwoZoneCommuteFares,
  buildCommuteFareRows,
} from "../src/pages/admin/routes/routeUtils.js"

const makeStops = (count) => Array.from(
  { length: count },
  (_, index) => ({ stopKey: `stop-${index + 1}` })
)

const findPair = (rows, from, to) => rows.find(
  (row) => row.fromStopKey === `stop-${from}` && row.toStopKey === `stop-${to}`
)

test("two-zone commute auto-fill maps within-zone and cross-zone pairs", () => {
  const stops = makeStops(5)
  const originalRows = buildCommuteFareRows(stops)
  const rows = applyTwoZoneCommuteFares({
    rows: originalRows,
    stops,
    splitAfterStop: 3,
    zoneOneFares: { oneWay: "120", returnTrip: "220", monthly: "5000" },
    zoneTwoFares: { oneWay: "130", returnTrip: "230", monthly: "5100" },
    crossZoneFares: { oneWay: "190", returnTrip: "350", monthly: "7000" },
  })

  assert.deepEqual(
    { ...findPair(rows, 1, 3) },
    {
      fromStopKey: "stop-1",
      toStopKey: "stop-3",
      oneWay: "120",
      returnTrip: "220",
      monthly: "5000",
    }
  )
  assert.equal(findPair(rows, 4, 5).oneWay, "130")
  assert.equal(findPair(rows, 3, 4).oneWay, "190")
  assert.equal(findPair(rows, 1, 5).monthly, "7000")
  assert.equal(findPair(originalRows, 1, 3).oneWay, "")
})

test("38-stop split after Stop 20 fills every exact pair in the right zone", () => {
  const stops = makeStops(38)
  const rows = applyTwoZoneCommuteFares({
    rows: buildCommuteFareRows(stops),
    stops,
    splitAfterStop: 20,
    zoneOneFares: { oneWay: 120 },
    zoneTwoFares: { oneWay: 120 },
    crossZoneFares: { oneWay: 190 },
  })

  assert.equal(rows.length, 703)
  assert.equal(rows.filter((row) => row.oneWay === 120).length, 343)
  assert.equal(rows.filter((row) => row.oneWay === 190).length, 360)
  assert.equal(findPair(rows, 20, 21).oneWay, 190)
  assert.equal(findPair(rows, 21, 38).oneWay, 120)
})

test("two-zone commute auto-fill rejects an invalid split", () => {
  const stops = makeStops(4)
  assert.throws(
    () => applyTwoZoneCommuteFares({
      rows: buildCommuteFareRows(stops),
      stops,
      splitAfterStop: 4,
    }),
    /Zone split must be between stop 1 and stop 3/
  )
})
