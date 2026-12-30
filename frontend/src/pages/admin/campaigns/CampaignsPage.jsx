import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Mail, SlidersHorizontal, Settings } from 'lucide-react';
import { Header } from '@/components/dashboard/Header';
import CampaignList from './CampaignList';
import CampaignForm from './CampaignForm';
import CampaignDetails from './CampaignDetails';
import SenderSettings from './SenderSettings';
import SavedFilters from './SavedFilters';
export default function CampaignsPage() {
  const { pathname } = useLocation();
  const settingsSection = /\/(filters|settings)\/?$/.test(pathname);
  return <><Header title="Email campaigns" subtitle="Passenger updates, audiences and delivery reports" /><main className="min-w-0 space-y-5 p-4 pb-10 md:p-6">
    <nav aria-label="Campaign navigation" className="grid grid-cols-3 gap-1 rounded-2xl border bg-card p-1.5 shadow-sm sm:flex">
      {[[Mail, 'Campaigns', 'Campaigns', '/dashboard/campaigns'], [SlidersHorizontal, 'Saved filters', 'Filters', '/dashboard/campaigns/filters'], [Settings, 'Sender settings', 'Senders', '/dashboard/campaigns/settings']].map(([Icon, label, compact, to]) => <NavLink key={to} to={to} end={to === '/dashboard/campaigns' && settingsSection} className={({ isActive }) => `flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors sm:gap-2 sm:px-4 sm:text-sm ${isActive ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted'}`}><Icon className="hidden h-4 w-4 shrink-0 min-[380px]:block" /><span className="sm:hidden">{compact}</span><span className="hidden sm:inline">{label}</span></NavLink>)}
    </nav>
    <Routes><Route index element={<CampaignList />} /><Route path="new" element={<CampaignForm />} /><Route path="filters" element={<SavedFilters />} /><Route path="settings" element={<SenderSettings />} /><Route path=":id/edit" element={<CampaignForm />} /><Route path=":id" element={<CampaignDetails />} /></Routes>
  </main></>;
}
