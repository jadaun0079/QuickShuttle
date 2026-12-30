export const PLAN_KIND = { PACK: 'FLEXIBLE_PACK', FLEXI: 'SCHEDULED_FLEXI' }
const EXPIRED = 'EXPIRED'
export const DEFAULT_FILTERS = Object.freeze({ search: '', status: 'all', city: 'all', bookings: 'all', wallet: 'all',
  plan: 'all', planName: 'all', payment: 'all', review: 'all', minBookings: '', minWallet: '', maxWallet: '', minPlan: '', maxPlan: '', sort: 'bookings_desc' })
export const SORT_OPTIONS = [
  ['bookings_desc', 'Most bookings'], ['bookings_asc', 'Fewest bookings'],
  ['wallet_desc', 'Highest wallet balance'], ['wallet_asc', 'Lowest wallet balance'],
  ['plan_value_desc', 'Highest unused plan value'], ['plan_price_desc', 'Highest purchased plan price'],
  ['purchase_desc', 'Latest plan purchase'], ['purchase_asc', 'Least recent plan purchase'],
  ['paid_desc', 'Most paid externally (all time)'], ['joined_desc', 'Newest users'], ['joined_asc', 'Oldest users'],
]
export const currentMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7)
export const walletPaise = user => user.walletBalance == null ? null : Math.round(Number(user.walletBalance) * 100)
export const currentPlans = user => (user.ridePlanSummary?.plans || []).filter(plan => plan.status !== EXPIRED)
export const externalPaise = user => (user.walletSettlementSummary?.amountPaise || 0) + (user.planSettlementSummary?.amountPaise || 0)
const dateValue = value => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null
const planValue = user => !user.ridePlanSummary || user.ridePlanSummary.reviewRequired ? null : user.ridePlanSummary.remainingValuePaise
const rangeMatches = (value, min, max, scale = 1) => (!min && !max) || (value != null && Number.isFinite(value)
  && (min === '' || value >= Number(min) * scale) && (max === '' || value <= Number(max) * scale))

export function filterUsers(users, filters) {
  const f = { ...DEFAULT_FILTERS, ...filters }, query = f.search.trim().toLowerCase()
  const rows = users.filter(user => {
    const plans = currentPlans(user), wallet = walletPaise(user), value = planValue(user)
    const walletPaid = user.periodSettlements?.wallet?.count || 0, planPaid = user.periodSettlements?.plan?.count || 0
    if (query && ![user.name, user.phone, user.email, user.city].some(part => String(part || '').toLowerCase().includes(query))) return false
    if (f.status !== 'all' && (f.status === 'active') !== (user.isActive !== false)) return false
    if (f.city !== 'all' && f.city !== `city:${String(user.city || '').trim().toLowerCase()}`) return false
    if (f.bookings !== 'all' && (f.bookings === 'with') !== (Number(user.bookingCount) > 0)) return false
    if (f.wallet !== 'all' && (wallet == null || !Number.isFinite(wallet) || (f.wallet === 'positive' ? wallet <= 0 : wallet !== 0))) return false
    if ((f.plan === 'current' && !plans.length) || (f.plan === 'none' && plans.length)) return false
    if (f.plan === 'pack' && !plans.some(plan => plan.kind === PLAN_KIND.PACK)) return false
    if (f.plan === 'flexi' && !plans.some(plan => plan.kind === PLAN_KIND.FLEXI)) return false
    if (f.plan === 'purchased' && !user.planPurchaseSummary?.count) return false
    if (f.planName !== 'all' && !plans.some(plan => `plan:${plan.name}` === f.planName)) return false
    if ((f.payment === 'any' && !walletPaid && !planPaid) || (f.payment === 'none' && (walletPaid || planPaid))) return false
    if ((f.payment === 'wallet' && !walletPaid) || (f.payment === 'plan' && !planPaid) || (f.payment === 'both' && (!walletPaid || !planPaid))) return false
    if (f.review !== 'all' && (f.review === 'required') !== Boolean(user.ridePlanSummary?.reviewRequired)) return false
    return rangeMatches(Number(user.bookingCount || 0), f.minBookings, '') && rangeMatches(wallet, f.minWallet, f.maxWallet, 100)
      && rangeMatches(value, f.minPlan, f.maxPlan, 100)
  })
  const sorts = {
    bookings: user => Number(user.bookingCount || 0), wallet: walletPaise, plan_value: planValue,
    plan_price: user => user.planPurchaseSummary?.count ? user.planPurchaseSummary.highestAmountPaise : null,
    purchase: user => dateValue(user.planPurchaseSummary?.latestPurchasedAt), paid: externalPaise, joined: user => dateValue(user.createdAt),
  }
  const key = f.sort.replace(/_(asc|desc)$/, ''), direction = f.sort.endsWith('_asc') ? 1 : -1
  const get = sorts[key] || sorts.bookings
  return rows.sort((a, b) => {
    const av = get(a), bv = get(b), missingA = av == null || !Number.isFinite(av), missingB = bv == null || !Number.isFinite(bv)
    if (missingA !== missingB) return missingA ? 1 : -1
    return (!missingA && direction * (av - bv)) || (dateValue(b.createdAt) || 0) - (dateValue(a.createdAt) || 0)
      || String(a._id).localeCompare(String(b._id))
  })
}

export function summarizeUsers(users) {
  const result = { total: users.length, active: 0, wallet: 0, planValue: 0, planHolders: 0, review: 0,
    walletPaid: 0, planPaid: 0, walletRecords: 0, planRecords: 0, paidUsers: 0 }
  for (const user of users) {
    if (user.isActive !== false) result.active++
    result.wallet += walletPaise(user) || 0
    result.planValue += planValue(user) || 0
    if (currentPlans(user).length) result.planHolders++
    if (user.ridePlanSummary?.reviewRequired) result.review++
    const wallet = user.periodSettlements?.wallet, plan = user.periodSettlements?.plan
    result.walletPaid += wallet?.amountPaise || 0; result.planPaid += plan?.amountPaise || 0
    result.walletRecords += wallet?.count || 0; result.planRecords += plan?.count || 0
    if ((wallet?.amountPaise || 0) + (plan?.amountPaise || 0) > 0) result.paidUsers++
  }
  return result
}
