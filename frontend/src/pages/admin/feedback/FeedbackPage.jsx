import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Search, RefreshCw, ArrowUpRight, Inbox, Clock3, CheckCircle2, MessageCircleReply, CornerDownRight } from 'lucide-react';
import { Header } from '@/components/dashboard/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { feedbackApi } from '@/lib/api';
import socket from '@/lib/socket';
import FeedbackDetails from './FeedbackDetails';
import { CATEGORIES, STATUSES, STATUS_STYLE, dateLabel } from './feedbackUi';

export default function FeedbackPage() {
  const [data, setData] = useState({ items: [], counts: {}, pagination: {} });
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState(''), [category, setCategory] = useState('');
  const [page, setPage] = useState(1), [loading, setLoading] = useState(true), [error, setError] = useState(''), [selected, setSelected] = useState(null), [revision, setRevision] = useState(0);
  const sequence = useRef(0);
  useEffect(() => { const timer = setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [query]);
  useEffect(() => {
    let active = true; const request = ++sequence.current;
    setLoading(true); setError('');
    feedbackApi.list({ q: search, status, category, page, limit: 20 }).then((res) => { if (active && request === sequence.current && res?.data) setData(res.data); })
      .catch((cause) => { if (active) setError(cause.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, status, category, page, revision]);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    socket.on('feedback:updated', refresh); socket.on('connect', refresh); socket.connect();
    return () => { socket.off('feedback:updated', refresh); socket.off('connect', refresh); };
  }, [refresh]);
  const counts = data?.counts || {};
  const total = Object.values(counts).reduce((sum, count) => typeof count === 'number' ? sum + count : sum, 0) - (counts.PASSENGER_REPLIED || 0);
  const items = data?.items || [];
  const pagination = data?.pagination || {};
  const passengerReplies = counts.PASSENGER_REPLIED || 0;

  return <><Header title="Passenger feedback" /><main className="space-y-6 p-4 md:p-6">
    <section className="rounded-3xl border bg-gradient-to-br from-primary/10 via-background to-sky-50 p-5 md:p-7"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="mb-3 inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs font-semibold"><MessageSquare className="h-3.5 w-3.5" />Passenger voice</div><h1 className="text-2xl font-bold tracking-tight md:text-3xl">Listen. Reply. Make rides better.</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Feedback from your passengers, with verified account details and a conversation history. Replies arrive in their app notifications.</p></div><Button variant="outline" disabled={loading} onClick={refresh}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</Button></div></section>
    
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {[
        ["All feedback", total > 0 ? total : (counts.NEW || 0) + (counts.IN_PROGRESS || 0) + (counts.RESOLVED || 0), MessageSquare, "", ""],
        ["Passenger replied", passengerReplies, MessageCircleReply, "PASSENGER_REPLIED", "red"],
        ["New", counts.NEW || 0, Inbox, "NEW", "sky"],
        ["In progress", counts.IN_PROGRESS || 0, Clock3, "IN_PROGRESS", "amber"],
        ["Resolved", counts.RESOLVED || 0, CheckCircle2, "RESOLVED", "green"],
      ].map(([label, value, Icon, filterKey, tone]) => {
        const active = status === filterKey;
        const isRed = tone === "red" && value > 0;
        const isGreen = tone === "green" && value > 0;
        return (
          <button
            key={label}
            type="button"
            onClick={() => { setStatus(filterKey); setPage(1); }}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-all ${
              active
                ? "border-primary bg-primary/5 shadow-xs ring-2 ring-primary/20"
                : isRed
                  ? "border-red-300 bg-red-50/80 hover:bg-red-100/70 shadow-2xs"
                  : isGreen
                    ? "border-emerald-300 bg-emerald-50/80 hover:bg-emerald-100/70 shadow-2xs"
                    : "bg-card hover:border-primary/40"
            }`}
          >
            <div>
              <p className={`text-xs font-semibold ${isRed ? "text-red-800" : isGreen ? "text-emerald-800" : "text-muted-foreground"}`}>{label}</p>
              <p className={`mt-2 text-2xl font-bold ${isRed ? "text-red-700" : isGreen ? "text-emerald-700" : ""}`}>{value}</p>
            </div>
            <div className={`rounded-xl p-2.5 ${isRed ? "bg-red-100 text-red-700" : isGreen ? "bg-emerald-100 text-emerald-700" : "text-primary/65"}`}>
              <Icon className="h-5 w-5" />
            </div>
          </button>
        );
      })}
    </div>

    <section className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b p-4">
        <div className="relative min-w-48 flex-1">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input aria-label="Search feedback" placeholder="Search name, phone, email or feedback…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        <select
          aria-label="Filter feedback status"
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="min-h-10 rounded-xl border bg-background px-3 text-sm font-medium"
        >
          <option value="">All statuses</option>
          <option value="PASSENGER_REPLIED">💬 Passenger replied ({passengerReplies})</option>
          {Object.entries(STATUSES).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <select
          aria-label="Filter feedback category"
          value={category}
          onChange={(e) => { setCategory(e.target.value); setPage(1); }}
          className="min-h-10 rounded-xl border bg-background px-3 text-sm"
        >
          <option value="">All categories</option>
          {Object.entries(CATEGORIES).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>

      {error && <div role="alert" className="m-4 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">{error} <button className="ml-2 underline" onClick={refresh}>Retry</button></div>}
      
      {loading ? (
        <div aria-label="Loading feedback" className="space-y-3 p-4">{[0,1,2,3].map((n) => <div key={n} className="h-20 animate-pulse rounded-xl bg-muted" />)}</div>
      ) : !items.length ? (
        <div className="px-6 py-16 text-center">
          <Inbox className="mx-auto mb-4 h-10 w-10 text-primary/50" />
          <h2 className="text-lg font-bold">No feedback here yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">New passenger feedback will appear here. Try changing your filters.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                {['Passenger & contact', 'Feedback & conversation', 'Category / rating', 'Status', 'Received · IST', ''].map((label) => (
                  <th key={label} className="px-4 py-3 font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => {
                const isResolved = item.status === 'RESOLVED';
                const isPendingReply = !isResolved && Boolean(item.passengerReplied);
                return (
                  <tr
                    key={item._id}
                    className={`align-top transition-colors ${
                      isPendingReply
                        ? 'bg-red-50/35 hover:bg-red-50/55'
                        : isResolved
                          ? 'bg-emerald-50/20 hover:bg-emerald-50/35'
                          : 'hover:bg-muted/25'
                    }`}
                  >
                    <td className="px-4 py-4">
                      <p className="font-bold text-shuttle-dark">{item.passenger?.name || 'Passenger'}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{item.passenger?.phone || 'No phone'}</p>
                      <p className="mt-1 max-w-48 break-all text-xs text-muted-foreground">{item.passenger?.email || 'No email'}</p>
                      {item.allowContact && <span className="mt-2 inline-block text-[11px] text-emerald-700">Follow-up contact permitted</span>}
                    </td>
                    <td className="max-w-80 px-4 py-4">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-shuttle-dark">{item.subject}</p>
                        {item.messageCount > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            <MessageSquare className="h-3 w-3" />
                            {item.messageCount}
                          </span>
                        )}
                      </div>
                      {isPendingReply ? (
                        <div className="mt-2 rounded-xl border border-red-300 bg-red-50/95 p-2.5 shadow-2xs">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-red-800">
                            <span className="relative flex h-2 w-2">
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75"></span>
                              <span className="relative inline-flex h-2 w-2 rounded-full bg-red-600"></span>
                            </span>
                            <MessageCircleReply className="h-3.5 w-3.5 text-red-600" />
                            Passenger replied
                            <span className="text-[10px] font-normal text-red-700">· {dateLabel(item.lastMessage?.createdAt)}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs font-medium leading-5 text-red-950">
                            "{item.lastMessage?.body}"
                          </p>
                        </div>
                      ) : item.lastMessage?.sender === 'ADMIN' ? (
                        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                            <CornerDownRight className="h-3 w-3 text-slate-500" />
                            You replied
                            <span className="text-[10px] text-muted-foreground">· {dateLabel(item.lastMessage?.createdAt)}</span>
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-slate-700">
                            "{item.lastMessage?.body}"
                          </p>
                        </div>
                      ) : (
                        <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{item.message}</p>
                      )}
                      {item.hasAttachment && <p className="mt-1 text-xs font-medium text-primary">📷 Screenshot attached</p>}
                    </td>
                    <td className="px-4 py-4">
                      <p>{CATEGORIES[item.category]}</p>
                      <p className="mt-2 text-xs text-muted-foreground">{item.rating ? `★ ${item.rating} / 5` : 'Not rated'}</p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="space-y-1.5">
                        {isPendingReply ? (
                          <>
                            <div>
                              <span className="inline-flex whitespace-nowrap rounded-full border border-red-300 bg-red-100 px-2.5 py-1 text-xs font-bold text-red-800 shadow-2xs">
                                In progress
                              </span>
                            </div>
                            <div>
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-extrabold text-red-800">
                                <span className="h-1.5 w-1.5 rounded-full bg-red-600 animate-pulse"></span>
                                Needs reply
                              </span>
                            </div>
                          </>
                        ) : (
                          <div>
                            <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold ${STATUS_STYLE[item.status]}`}>
                              {STATUSES[item.status]}
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-muted-foreground">{dateLabel(item.createdAt)}</td>
                    <td className="px-4 py-4">
                      {isPendingReply ? (
                        <Button size="sm" className="bg-red-600 text-white hover:bg-red-700 shadow-sm font-bold" onClick={() => setSelected(item._id)}>
                          <MessageCircleReply className="mr-1.5 h-3.5 w-3.5" />Reply now
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setSelected(item._id)}>
                          View & reply<ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-xs text-muted-foreground">
        <span>{pagination.total || 0} results · Page {page}</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={loading || page === 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
          <Button variant="outline" size="sm" disabled={loading || !pagination.hasMore} onClick={() => setPage((value) => value + 1)}>Next</Button>
        </div>
      </div>
    </section>

    {selected && <FeedbackDetails key={selected} id={selected} onClose={() => setSelected(null)} onChanged={refresh} />}
  </main></>;
}
