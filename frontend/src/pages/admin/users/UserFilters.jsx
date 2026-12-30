import { RefreshCw, RotateCcw, Search, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DEFAULT_FILTERS, SORT_OPTIONS } from './userFilterUtils'

function FilterSelect({ label, value, options, onChange, disabled }) {
  return <div className="min-w-0 space-y-1.5">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}</SelectContent>
    </Select>
  </div>
}

export function UserFilters({ filters, onChange, cities, planNames, loading, onRefresh, reportReady }) {
  const set = key => value => onChange(previous => ({ ...previous, [key]: value }))
  const active = Object.keys(DEFAULT_FILTERS).filter(key => !['search', 'sort'].includes(key) && filters[key] !== DEFAULT_FILTERS[key]).length
  const fields = [
    ['status', 'Account status', [['all', 'All users'], ['active', 'Active'], ['inactive', 'Inactive']]],
    ['city', 'City', [['all', 'All cities'], ...cities]],
    ['bookings', 'Booking activity', [['all', 'All booking counts'], ['with', 'Has bookings'], ['none', 'Never booked']]],
    ['wallet', 'Wallet balance', [['all', 'All balances'], ['positive', 'Has wallet balance'], ['zero', 'Zero wallet balance']]],
    ['plan', 'Plan ownership', [['all', 'All users'], ['current', 'Has current plans'], ['none', 'No current plans'], ['pack', 'Has Ride Pack'], ['flexi', 'Has Flexi Pass'], ['purchased', 'Ever purchased a plan']]],
    ['planName', 'Current plan name', [['all', 'All current plans'], ...planNames]],
    ['payment', 'Manual payments · selected period', [['all', 'All payment records'], ['any', 'Any payment / closure'], ['wallet', 'Wallet payment recorded'], ['plan', 'Plan payment / closure recorded'], ['both', 'Wallet and plan records'], ['none', 'No manual payment / closure']]],
    ['review', 'Plan value review', [['all', 'All review states'], ['required', 'Needs review'], ['verified', 'No review flagged']]],
  ]
  return <Card className="gap-0 rounded-2xl bg-card py-0">
    <CardContent className="space-y-3 p-3 sm:p-4">
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(220px,0.65fr)_auto]">
        <label className="block space-y-1.5"><span className="text-xs font-medium text-muted-foreground">Search users</span><span className="relative block"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search users" placeholder="Name, phone, email or city" value={filters.search} onChange={event => set('search')(event.target.value)} className="pl-9" /></span></label>
        <FilterSelect label="Sort users" value={filters.sort} options={SORT_OPTIONS} onChange={set('sort')} />
        <Button variant="outline" disabled={loading} onClick={onRefresh} className="sm:col-span-2 lg:col-span-1"><RefreshCw className="mr-2 h-4 w-4" />Refresh balances</Button>
      </div>
      <details className="group border-t border-border pt-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-primary"><SlidersHorizontal className="h-4 w-4" />Filters{active > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs">{active}</span>}<span className="ml-auto text-xs font-normal text-muted-foreground group-open:hidden">Show options</span></summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {fields.map(([key, label, options]) => <FilterSelect key={key} label={label} value={filters[key]} options={options} onChange={set(key)} disabled={key === 'payment' && !reportReady} />)}
          {[
            ['minBookings', 'Minimum bookings'], ['minWallet', 'Min wallet (₹)'], ['maxWallet', 'Max wallet (₹)'],
            ['minPlan', 'Min unused plan value (₹)'], ['maxPlan', 'Max unused plan value (₹)'],
          ].map(([key, label]) => <label key={key} className="block space-y-1.5 text-xs font-medium text-muted-foreground">{label}<Input aria-label={label} type="number" min="0" step={key === 'minBookings' ? '1' : '0.01'} placeholder="Any" value={filters[key]} onChange={event => set(key)(event.target.value)} /></label>)}
        </div>
      </details>
      {(active > 0 || filters.search || filters.sort !== DEFAULT_FILTERS.sort) && <Button variant="ghost" size="sm" onClick={() => onChange({ ...DEFAULT_FILTERS })}><RotateCcw className="mr-2 h-3.5 w-3.5" />Reset filters & sort</Button>}
    </CardContent>
  </Card>
}
