/** Central aisle column index (0-based): [L0,L1 | aisle | R0,R1] */
export const AISLE_COL = 2
export const COLS_PER_ROW = 5

export const typeToPayload = {
  seater: { type: "Seater", priceMultiplier: 1 },
  sleeper: { type: "Sleeper", priceMultiplier: 1.5 },
  none: { type: "No-Seat", priceMultiplier: 0 },
}

export const typeToBuilder = {
  Seater: "seater",
  Sleeper: "sleeper",
  "No-Seat": "none",
}

export function isSeatColumnActive(colIndex, cfg) {
  if (colIndex === AISLE_COL) return false
  if (colIndex < AISLE_COL) return colIndex < cfg.left
  return colIndex - 3 < cfg.right
}

/**
 * Per-row left/right seat slots (1 = single column, 2 = double column beside aisle).
 */
export function normalizeRowPattern(rows, fallbackLen = 10) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return Array.from({ length: fallbackLen }, () => ({ left: 2, right: 2 }))
  }
  return rows.map((r) => ({
    left: r?.left === 1 ? 1 : 2,
    right: r?.right === 1 ? 1 : 2,
  }))
}

/**
 * Same bank (left pair or right pair): sleeper cannot sit next to seater — seaters become blocked.
 * Single-column side (left or right = 1) has no adjacent partner on that bank.
 */
export function enforceAdjacentBankRuleOnRow(row, cfg) {
  if (!Array.isArray(row) || row.length < COLS_PER_ROW || !cfg) {
    return { row, changed: false }
  }
  const newRow = row.map((s) => ({ ...s }))
  let changed = false

  const fixPair = (i, j) => {
    const a = newRow[i]
    const b = newRow[j]
    if (!a || !b) return
    const mix =
      (a.type === "sleeper" && b.type === "seater") || (a.type === "seater" && b.type === "sleeper")
    if (mix) {
      if (a.type === "seater") {
        newRow[i] = { ...a, type: "none" }
        changed = true
      }
      if (b.type === "seater") {
        newRow[j] = { ...b, type: "none" }
        changed = true
      }
    }
  }

  if (cfg.left === 2) fixPair(0, 1)
  if (cfg.right === 2) fixPair(3, 4)

  return { row: newRow, changed }
}

export function enforceAdjacentBankRuleOnDeck(deckRows, pattern) {
  const pat = normalizeRowPattern(pattern, deckRows.length)
  let anyChanged = false
  const deck = deckRows.map((row, i) => {
    const { row: next, changed } = enforceAdjacentBankRuleOnRow(row, pat[i] || { left: 2, right: 2 })
    if (changed) anyChanged = true
    return next
  })
  return { deck, changed: anyChanged }
}

export function createDeckFromPattern(deckPrefix, pattern, defaultSeatType = "seater") {
  const pat = normalizeRowPattern(pattern, pattern?.length || 10)
  return pat.map((cfg, row) => {
    const rowCells = []
    for (let c = 0; c < 2; c++) {
      const active = c < cfg.left
      rowCells.push({
        id: `${deckPrefix}-${row}-L${c}`,
        type: active ? defaultSeatType : "none",
        row,
        col: c,
      })
    }
    rowCells.push({
      id: `${deckPrefix}-${row}-aisle`,
      type: "aisle",
      row,
      col: AISLE_COL,
    })
    for (let c = 0; c < 2; c++) {
      const active = c < cfg.right
      rowCells.push({
        id: `${deckPrefix}-${row}-R${c}`,
        type: active ? defaultSeatType : "none",
        row,
        col: 3 + c,
      })
    }
    return rowCells
  })
}

export function inferPatternFromFlat(flatLayout, deckName) {
  const cells = Array.isArray(flatLayout)
    ? flatLayout.filter((x) => x?.deck === deckName)
    : []
  if (cells.length === 0) return null
  if (cells.length % COLS_PER_ROW !== 0) return null
  const rowCount = cells.length / COLS_PER_ROW
  const bookable = (t) => t && (t.type === "Seater" || t.type === "Sleeper")

  const pattern = []
  for (let r = 0; r < rowCount; r++) {
    const slice = cells.slice(r * COLS_PER_ROW, r * COLS_PER_ROW + COLS_PER_ROW)
    const lc = (bookable(slice[0]) ? 1 : 0) + (bookable(slice[1]) ? 1 : 0)
    const rc = (bookable(slice[3]) ? 1 : 0) + (bookable(slice[4]) ? 1 : 0)
    pattern.push({
      left: lc === 0 ? 1 : Math.min(2, lc),
      right: rc === 0 ? 1 : Math.min(2, rc),
    })
  }
  return pattern
}

/** Legacy 5-wide API shape (includes BLK placeholders). */
export function applyFlatTypesToDeckLegacy(deckRows, flatLayout, deckName) {
  const cells = Array.isArray(flatLayout)
    ? flatLayout.filter((x) => x?.deck === deckName)
    : []
  let idx = 0
  return deckRows.map((row) =>
    row.map((seat) => {
      const item = cells[idx++]
      if (seat.type === "aisle" || seat.col === AISLE_COL) return seat
      if (!item) return seat
      const b = typeToBuilder[item.type] || "none"
      return { ...seat, type: b }
    }),
  )
}

/** Compact API: per row = left×cfg.left + aisle + right×cfg.right (no phantom BLK cells). */
export function applyFlatTypesToDeckWithPattern(deckRows, flatLayout, deckName, pattern) {
  const pat = normalizeRowPattern(pattern, deckRows.length)
  const cells = Array.isArray(flatLayout)
    ? flatLayout.filter((x) => x?.deck === deckName)
    : []

  let idx = 0
  return deckRows.map((row, rIdx) => {
    const cfg = pat[rIdx] || { left: 2, right: 2 }
    const next = row.map((s) => ({ ...s }))

    for (let c = 0; c < cfg.left; c++) {
      const item = cells[idx++]
      if (item && next[c]) {
        next[c] = { ...next[c], type: typeToBuilder[item.type] || "none" }
      }
    }
    idx++ /* aisle token */
    for (let c = 0; c < cfg.right; c++) {
      const colIdx = 3 + c
      const item = cells[idx++]
      if (item && next[colIdx]) {
        next[colIdx] = { ...next[colIdx], type: typeToBuilder[item.type] || "none" }
      }
    }
    return next
  })
}

export function expectedCompactCellCountForDeck(pattern, rowCount) {
  const len = rowCount ?? pattern?.length ?? 0
  const pat = normalizeRowPattern(pattern, len)
  return pat.reduce((sum, cfg) => sum + cfg.left + 1 + cfg.right, 0)
}

/**
 * Legacy API: 5 cells per row (incl. BLK for unused grid slots). Compact: no phantom BLK cells.
 */
export function shouldUseLegacyFlatMapping(deckRows, flatLayout, deckName, pattern) {
  const cells = Array.isArray(flatLayout)
    ? flatLayout.filter((x) => x?.deck === deckName)
    : []
  if (deckRows.length === 0 || cells.length === 0) return false
  /** Exact legacy shape: 5 cells per row incl. BLK placeholders */
  if (cells.length === deckRows.length * COLS_PER_ROW) return true
  /** Saved compact template / bus layout */
  if (Array.isArray(pattern) && pattern.length > 0) {
    if (expectedCompactCellCountForDeck(pattern, deckRows.length) === cells.length) return false
  }
  return false
}

export function countBookableOnBanks(deckRows, pattern) {
  const pat = normalizeRowPattern(pattern, deckRows.length)
  let left = 0
  let right = 0
  let total = 0
  deckRows.forEach((row, ri) => {
    const cfg = pat[ri] || { left: 2, right: 2 }
    row.forEach((seat, colIndex) => {
      if (colIndex === AISLE_COL || seat.type === "aisle") return
      if (!isSeatColumnActive(colIndex, cfg)) return
      if (seat.type !== "seater" && seat.type !== "sleeper") return
      total += 1
      if (colIndex < AISLE_COL) left += 1
      else right += 1
    })
  })
  return { left, right, total }
}

/** Compact serialization — omits inactive grid slots (no phantom fourth column). */
export function serializeDeckWithPattern(deckRows, deckName, pattern) {
  const pat = normalizeRowPattern(pattern, deckRows.length)
  const deckPrefix = deckName === "Lower" ? "L" : "U"
  let n = 0
  const out = []

  deckRows.forEach((row, rowIndex) => {
    const cfg = pat[rowIndex] || { left: 2, right: 2 }

    for (let c = 0; c < cfg.left; c++) {
      const seat = row[c]
      if (seat.type === "none") {
        out.push({
          seatNumber: `BLK-${deckPrefix}-${rowIndex}-L${c}`,
          type: "No-Seat",
          deck: deckName,
          priceMultiplier: 0,
        })
      } else {
        n += 1
        const payloadType = typeToPayload[seat.type] || typeToPayload.none
        out.push({
          seatNumber: `${deckPrefix}${n}`,
          type: payloadType.type,
          deck: deckName,
          priceMultiplier: payloadType.priceMultiplier,
        })
      }
    }

    out.push({
      seatNumber: `AIS-${deckPrefix}-${rowIndex}`,
      type: "No-Seat",
      deck: deckName,
      priceMultiplier: 0,
    })

    for (let c = 0; c < cfg.right; c++) {
      const colIdx = 3 + c
      const seat = row[colIdx]
      if (seat.type === "none") {
        out.push({
          seatNumber: `BLK-${deckPrefix}-${rowIndex}-R${c}`,
          type: "No-Seat",
          deck: deckName,
          priceMultiplier: 0,
        })
      } else {
        n += 1
        const payloadType = typeToPayload[seat.type] || typeToPayload.none
        out.push({
          seatNumber: `${deckPrefix}${n}`,
          type: payloadType.type,
          deck: deckName,
          priceMultiplier: payloadType.priceMultiplier,
        })
      }
    }
  })

  return out
}

export function serializeFullLayout(lowerDeck, upperDeck, includeUpper, lowerPattern, upperPattern) {
  const lower = serializeDeckWithPattern(lowerDeck, "Lower", lowerPattern)
  const upper = includeUpper ? serializeDeckWithPattern(upperDeck, "Upper", upperPattern) : []
  const seatLayout = [...lower, ...upper]

  const countBookable = seatLayout.filter(
    (s) => s.type === "Seater" || s.type === "Sleeper",
  ).length

  return { seatLayout, totalCapacity: countBookable }
}
