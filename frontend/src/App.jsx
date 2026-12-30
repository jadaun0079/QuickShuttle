import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import ScrollToTop from './components/ScrollToTop.jsx'
import { BusinessSettingsProvider } from './contexts/BusinessSettingsContext.jsx'

// Eagerly loaded — this is the Lighthouse-tested landing page
import Home from './pages/marketing/Home.jsx'

// Lazy loaded — split from initial bundle to shrink homepage JS by ~350 KiB
const DashboardLayout    = lazy(() => import('./layouts/DashboardLayout.jsx'))
const Dashboard          = lazy(() => import('./pages/admin/Dashboard.jsx'))
const Buses              = lazy(() => import('./pages/admin/Buses.jsx'))
const SeatLayoutTemplates = lazy(() => import('./pages/admin/SeatLayoutTemplates.jsx'))
const Schedules          = lazy(() => import('./pages/admin/Schedules.jsx'))
const Bookings           = lazy(() => import('./pages/admin/Bookings.jsx'))
const ContactInquiries   = lazy(() => import('./pages/admin/ContactInquiries.jsx'))
const SupportRequests    = lazy(() => import('./pages/admin/SupportRequests.jsx'))
const FeedbackPage       = lazy(() => import('./pages/admin/feedback/FeedbackPage.jsx'))
const CampaignsPage      = lazy(() => import('./pages/admin/campaigns/CampaignsPage.jsx'))
const Drivers            = lazy(() => import('./pages/admin/Drivers.jsx'))
const Users              = lazy(() => import('./pages/admin/Users.jsx'))
const OfferManagement    = lazy(() => import('./pages/admin/OfferManagement.jsx'))
const PaymentManagement  = lazy(() => import('./pages/admin/PaymentManagement.jsx'))
const RideProducts       = lazy(() => import('./pages/admin/ridePlans/RideProducts.jsx'))
const RideOperations     = lazy(() => import('./pages/admin/ridePlans/RideOperations.jsx'))
const RidePolicies       = lazy(() => import('./pages/admin/ridePlans/RidePolicies.jsx'))
const RideReports        = lazy(() => import('./pages/admin/ridePlans/RideReports.jsx'))
const RidePlanPolicy     = lazy(() => import('./pages/legal/RidePlanPolicy.jsx'))
const ScheduleLiveRadar  = lazy(() => import('./pages/admin/ScheduleLiveRadar.jsx'))
const RouteList          = lazy(() => import('./pages/admin/routes/RouteList.jsx'))
const RouteForm          = lazy(() => import('./pages/admin/routes/RouteForm.jsx'))
const SettingsLayout     = lazy(() => import('./pages/settings/SettingsLayout.jsx'))
const ProfileSettings    = lazy(() => import('./pages/settings/ProfileSettings.jsx'))
const SystemSettings     = lazy(() => import('./pages/settings/SystemSettings.jsx'))
const StaffManagement    = lazy(() => import('./pages/settings/StaffManagement.jsx'))
const Login              = lazy(() => import('./pages/auth/Login.jsx'))
const About              = lazy(() => import('./pages/marketing/About.jsx'))
const RoutesExplorer     = lazy(() => import('./pages/marketing/Routes.jsx'))
const Search             = lazy(() => import('./pages/marketing/Search.jsx'))
const Contact            = lazy(() => import('./pages/marketing/Contact.jsx'))
const AppDownload        = lazy(() => import('./pages/marketing/AppDownload.jsx'))
const BookingConfirmation = lazy(() => import('./pages/booking/BookingConfirmation.jsx'))
const TicketView         = lazy(() => import('./pages/booking/TicketView.jsx'))
const LiveTracking       = lazy(() => import('./pages/tracking/LiveTracking.jsx'))
const DriverDashboard    = lazy(() => import('./pages/driver/DriverDashboard.jsx'))
const PrivacyPolicy      = lazy(() => import('./pages/legal/PrivacyPolicy.jsx'))
const AccountDeletion    = lazy(() => import('./pages/legal/AccountDeletion.jsx'))
const TermsOfService     = lazy(() => import('./pages/legal/TermsOfService.jsx'))
const RefundPolicy       = lazy(() => import('./pages/legal/RefundPolicy.jsx'))
const ServiceFulfillmentPolicy = lazy(() => import('./pages/legal/ServiceFulfillmentPolicy.jsx'))
const NotFound           = lazy(() => import('./pages/common/NotFound.jsx'))

// Check if user is authenticated
const isAuthenticated = () => !!localStorage.getItem('token')

// Component for protected routes
const ProtectedRoute = ({ children }) => {
  return isAuthenticated() ? children : <Navigate to="/login" replace />
}

// Component for public routes (redirects to dashboard if already logged in)
const PublicRoute = ({ children }) => {
  return !isAuthenticated() ? children : <Navigate to="/dashboard" replace />
}

function App() {
  return (
    <BusinessSettingsProvider>
      <ScrollToTop />
      <Toaster position="top-right" reverseOrder={false} />
      <Suspense fallback={<div style={{ minHeight: "100vh" }} />}>
      <Routes>
        {/* Public Pages */}
        <Route
          path="/login"
          element={
            <PublicRoute>
              <Login />
            </PublicRoute>
          }
        />
        <Route path="/contact" element={<Contact />} />
        <Route path="/about" element={<About />} />
        <Route path="/routes" element={<RoutesExplorer />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
        <Route path="/account-deletion" element={<AccountDeletion />} />
        <Route path="/terms" element={<TermsOfService />} />
        <Route path="/ride-plan-policies/:type" element={<RidePlanPolicy />} />
        <Route path="/ride-packs" element={<RidePlanPolicy policyType="ride-pack" />} />
        <Route path="/flexi-pass-policy" element={<RidePlanPolicy policyType="flexi" />} />
        <Route path="/ride-plans-help" element={<RidePlanPolicy policyType="faq" />} />
        <Route path="/refund-cancellation-policy" element={<RefundPolicy />} />
        <Route path="/service-fulfillment-ticket-delivery-policy" element={<ServiceFulfillmentPolicy />} />
        <Route path="/cancellation-policy" element={<Navigate to="/refund-cancellation-policy" replace />} />
        <Route path="/refund-policy" element={<Navigate to="/refund-cancellation-policy" replace />} />
        <Route path="/search" element={<Search />} />
        <Route path="/download" element={<AppDownload />} />
        <Route path="/app" element={<Navigate to="/download" replace />} />
        <Route path="/ticket/:pnr" element={<TicketView />} />
        <Route path="/track/:journeyId" element={<LiveTracking />} />
        <Route
          path="/driver/dashboard/:scheduleId"
          element={
            <ProtectedRoute>
              <DriverDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/booking"
          element={
            <ProtectedRoute>
              <BookingConfirmation />
            </ProtectedRoute>
          }
        />
        <Route path="/" element={<Home />} />

        {/* Protected Dashboard Routes */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="buses" element={<Buses />} />
          <Route path="seat-layouts" element={<SeatLayoutTemplates />} />
          <Route path="routes/new" element={<RouteForm />} />
          <Route path="routes/:id/edit" element={<RouteForm />} />
          <Route path="routes" element={<RouteList />} />
          <Route path="schedules" element={<Schedules />} />
          <Route path="live-radar" element={<ScheduleLiveRadar />} />
          <Route path="bookings" element={<Bookings />} />
          <Route path="contact-queries" element={<ContactInquiries />} />
          <Route path="support-requests" element={<SupportRequests />} />
          <Route path="feedback" element={<FeedbackPage />} />
          <Route path="campaigns/*" element={<CampaignsPage />} />
          <Route path="offers" element={<OfferManagement />} />
          <Route path="drivers" element={<Drivers />} />
          <Route path="users" element={<Users />} />
          <Route path="payments" element={<PaymentManagement />} />
          <Route path="ride-plans" element={<Navigate to="products" replace />} />
          <Route path="ride-plans/products" element={<RideProducts />} />
          <Route path="ride-plans/operations" element={<RideOperations />} />
          <Route path="ride-plans/policies" element={<RidePolicies />} />
          <Route path="ride-plans/reports" element={<RideReports />} />
          <Route path="settings" element={<SettingsLayout />}>
            <Route index element={<Navigate to="profile" replace />} />
            <Route path="profile" element={<ProfileSettings />} />
            <Route path="system" element={<SystemSettings />} />
            <Route path="staff" element={<StaffManagement />} />
          </Route>
        </Route>

        {/* Fallback */}
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
    </BusinessSettingsProvider>
  )
}

export default App
