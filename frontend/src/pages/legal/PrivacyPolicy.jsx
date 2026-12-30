import React from "react"
import { Link } from "react-router-dom"
import LegalLayout from "@/components/LegalLayout"
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext"
import { LEGAL_BUSINESS_DETAILS } from "@/constants/businessSettings"

const sectionTitle = { color: "#003152", fontSize: 32, fontWeight: 900, marginBottom: 18 }
const subTitle = { color: "#003152", fontSize: 22, fontWeight: 800, marginBottom: 14 }
const bodyText = { color: "#334155", fontSize: 16, lineHeight: 1.8, margin: 0 }
const bodyTextSpaced = { ...bodyText, marginBottom: 14 }
const listStyle = { color: "#334155", fontSize: 16, lineHeight: 1.8, margin: 0, paddingLeft: 26 }
const strongLabel = { color: "#003152" }

export default function PrivacyPolicy() {
  const business = useBusinessSettings()

  return (
    <LegalLayout title="Privacy Policy" subtitle="Last Updated: September 25, 2026">
      <section className="rounded-2xl border bg-white p-5"><Link className="font-semibold underline" to="/ride-plan-policies/privacy">Read the published privacy addendum for ride packs, dated reservations, payments and boarding verification</Link></section>
      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>1. Introduction</h2>
        <p style={bodyText}>
          QuickShuttle is a service owned and operated by {LEGAL_BUSINESS_DETAILS.registeredTradeName}, a proprietorship of {LEGAL_BUSINESS_DETAILS.proprietorName} (&quot;QuickShuttle,&quot; &quot;we,&quot; &quot;our,&quot; or &quot;us&quot;). This Privacy Policy explains how we collect, use, process, share, retain, and protect information when you use https://quickshuttle.in, the <strong style={strongLabel}>QuickShuttle Passenger</strong> mobile application, the <strong style={strongLabel}>QuickShuttle Driver (Partner)</strong> mobile application, and related services (collectively, the &quot;Platform&quot;).
        </p>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>2. Information We Collect</h2>
        <p style={bodyTextSpaced}>We collect various types of information to provide and improve our services:</p>
        <ul style={listStyle}>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>Personal Identification Information:</strong> Name, age, gender, date of birth, postal address, email address, phone number, profile photo, and government-issued identification numbers (only when mandated by specific bus operators for travel).
          </li>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>Booking and Transaction Data:</strong> Travel itineraries, source and destination details, boarding points, passenger details, and complete booking history.
          </li>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>Financial and payment information:</strong> Online transactions are processed through PhonePe Payment Gateway. QuickShuttle receives limited transaction information such as amount, payment status, payment method category, merchant transaction ID, refund status, and timestamps. We do not receive or store your UPI PIN, card CVV, or complete card number.
          </li>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>Location Data:</strong> With your permission, we collect device location to support trip discovery, live bus tracking, route maps, and operational features described in the Passenger and Driver app sections below.
          </li>
          <li>
            <strong style={strongLabel}>Automatically Collected Data:</strong> IP addresses, browser types, device IDs, operating systems, referring URLs, push notification tokens (FCM/APNs), and app usage data to optimize the Platform experience.
          </li>
        </ul>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>3. QuickShuttle Passenger App</h2>
        <p style={bodyTextSpaced}>
          The QuickShuttle Passenger mobile application is used by travellers to search routes, book seats, pay for tickets, view boarding passes, receive trip updates, and track assigned shuttle journeys.
        </p>
        <h3 style={subTitle}>Data we collect in the Passenger app</h3>
        <ul style={listStyle}>
          <li style={{ marginBottom: 12 }}>
            <strong style={strongLabel}>Account information:</strong> Name, phone number, email, profile details, and saved passenger information used during booking.
          </li>
          <li style={{ marginBottom: 12 }}>
            <strong style={strongLabel}>Booking and trip data:</strong> PNR, seat selections, boarding points, payment status, cancellation/refund records, and ticket history.
          </li>
          <li style={{ marginBottom: 12 }}>
            <strong style={strongLabel}>Location (when permitted):</strong> Foreground location may be used to improve search, show nearby services, or support features you choose to use. When you track an active booked trip, you may view the live location of the assigned vehicle shared by the driver app during that trip.
          </li>
          <li>
            <strong style={strongLabel}>Device and notifications:</strong> Push notification tokens to deliver booking confirmations, payment updates, trip alerts, and essential service messages. Promotional offers remain available in the in-app notification centre. We send promotional offer push notifications only after you explicitly enable Offer notifications in the app&apos;s Profile settings, where you can disable them at any time.
          </li>
        </ul>
        <p style={{ ...bodyText, marginTop: 16 }}>
          The Passenger app does not collect background location from passengers for continuous tracking outside features you actively use. Live vehicle location shown during a trip is sourced from the assigned driver&apos;s device while that trip is active.
        </p>
        <h3 style={{ ...subTitle, marginTop: 24 }}>Passenger cancellation, refund rules & wallet credits</h3>
        <p style={bodyText}>
          Passenger-initiated cancellation is allowed up to 30 minutes before the scheduled trip departure. For standard ticket cancellations, a flat ₹35 cancellation fee applies and the net remaining refund is credited instantly to the passenger&apos;s QuickShuttle Wallet. Trips reserved via Ride Plans (dated rides) can be cancelled for free (₹0 fee) up to 30 minutes before departure, restoring 1 ride credit to the pack. Ride packs can be cancelled for a ₹59 fee only if 0 rides have been utilized from the pack (once any ride is used, packs cannot be cancelled or refunded). Cancellations are strictly disabled within 30 minutes of departure and after trip departure. In the event a trip is cancelled by the operator or unassigned driver duty, tickets stay on hold under 24 hours in case the trip is restarted or rescheduled; if the trip is not restarted, a 100% full refund (₹0 fee, no deductions) is credited automatically within 24 hours directly into the passenger&apos;s QuickShuttle Wallet. All cancelled trip monetary refunds are processed directly into the passenger&apos;s QuickShuttle Wallet.
        </p>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>4. QuickShuttle Driver (Partner) App</h2>
        <p style={bodyTextSpaced}>
          The QuickShuttle Driver (Partner) mobile application is used by verified shuttle drivers to accept duties, operate assigned trips, scan passenger QR tickets, and share live trip progress with QuickShuttle dispatch and passengers.
        </p>

        <h3 style={subTitle}>Location data — foreground and background</h3>
        <p style={bodyTextSpaced}>When you use the Driver app, we collect your device location:</p>
        <ul style={listStyle}>
          <li style={{ marginBottom: 12 }}>
            <strong style={strongLabel}>While the app is open (foreground):</strong> to display your position on the route map, support navigation to stops, and update trip status.
          </li>
          <li>
            <strong style={strongLabel}>In the background — active trip only:</strong> when you have <strong style={strongLabel}>started an active assigned trip</strong>, the app continues to collect location data even if the app is minimized, closed, or not in use. This allows passengers and dispatch to see live bus location, automated stop arrivals, and route progression during that trip.
          </li>
        </ul>
        <p style={bodyTextSpaced}>
          <strong style={strongLabel}>Important:</strong> Background location collection <strong style={strongLabel}>only occurs during an active assigned trip</strong> that you have started. It does <strong style={strongLabel}>not</strong> run when you are logged out, viewing upcoming schedules without an active trip, or after a trip has ended.
        </p>
        <p style={bodyTextSpaced}>
          When you <strong style={strongLabel}>end the trip</strong>, background location tracking <strong style={strongLabel}>stops completely</strong>. We do not continue to track your location after the trip ends.
        </p>
        <p style={bodyTextSpaced}>
          QuickShuttle Partner shows a <strong style={strongLabel}>prominent in-app disclosure before requesting foreground or background location permission</strong>, explaining the location data accessed, its purpose, and sharing with booked passengers and dispatch during active trips. Choosing Not now or dismissing the disclosure does not grant consent or trigger the related permission request. You can change location access in your device settings. Background trip tracking stops when the trip ends or you log out.
        </p>

        <h3 style={subTitle}>Other Driver app data</h3>
        <ul style={listStyle}>
          <li style={{ marginBottom: 12 }}>
            <strong style={strongLabel}>Account and verification information:</strong> Name, phone number, email, postal address, date of birth, profile photo, driving-licence number and expiry, emergency-contact details, blood group, driving experience, assigned operator, and verification status.
          </li>
          <li style={{ marginBottom: 12 }}>
            <strong style={strongLabel}>Device identifiers:</strong> Push notification tokens (FCM/APNs) to deliver duty alerts and trip notifications.
          </li>
          <li>
            <strong style={strongLabel}>Trip, duty, and earnings data:</strong> Assigned routes, stop progress, boarding scans, duty acceptance status, trip history, earnings records, and operational records required to run the service.
          </li>
        </ul>

        <h3 style={subTitle}>How we use Driver location data</h3>
        <ul style={listStyle}>
          <li style={{ marginBottom: 12 }}>Share live trip progress with passengers who have booked on that trip.</li>
          <li style={{ marginBottom: 12 }}>Support dispatch and operations monitoring.</li>
          <li style={{ marginBottom: 12 }}>Record automated stop arrivals and route progression.</li>
          <li>Improve reliability and safety of shuttle operations.</li>
        </ul>
        <p style={{ ...bodyText, marginTop: 16 }}>
          We do not sell driver location data. Driver location is used only to operate the QuickShuttle driver and passenger services described in this policy. You can control location permissions in your device settings; denying access may prevent you from starting or completing active trips that require live tracking.
        </p>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>5. How We Use Your Information</h2>
        <p style={bodyTextSpaced}>QuickShuttle utilizes your data for the following purposes:</p>
        <ul style={listStyle}>
          <li style={{ marginBottom: 12 }}>To facilitate and confirm bus ticket bookings and generate PNRs for passengers.</li>
          <li style={{ marginBottom: 12 }}>To assign, operate, and monitor driver duties and live trips.</li>
          <li style={{ marginBottom: 12 }}>To communicate travel updates, duty alerts, delays, or cancellation notices via push notifications, SMS, WhatsApp, and email.</li>
          <li style={{ marginBottom: 12 }}>To resolve customer and driver support inquiries, grievances, and provide technical support.</li>
          <li style={{ marginBottom: 12 }}>To analyze usage patterns to improve our apps, routes, and operational reliability.</li>
          <li>To prevent fraudulent transactions, unauthorized access, and ensure overall platform security.</li>
        </ul>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>6. Sharing and Disclosure of Information</h2>
        <p style={bodyTextSpaced}>We deeply respect your privacy. We only share your data under the following circumstances:</p>
        <ul style={listStyle}>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>With Bus Operators:</strong> We share passenger names, ages, genders, and contact numbers with the respective bus service providers so they can verify tickets at boarding and contact passengers when needed.
          </li>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>Between Passengers and Drivers (during active trips):</strong> When a driver is on an active assigned trip, live vehicle location and trip progress may be shown to passengers who have booked on that trip and to authorized QuickShuttle operations staff.
          </li>
          <li style={{ marginBottom: 14 }}>
            <strong style={strongLabel}>With PhonePe and service providers:</strong> We share the minimum booking, amount, merchant transaction reference, user reference, and callback information required for PhonePe to process, verify, reconcile, or refund a transaction. We may also share necessary data with cloud hosting, mapping, analytics, SMS, WhatsApp, email, and push-notification providers that operate under contractual or legal confidentiality and security obligations.
          </li>
          <li>
            <strong style={strongLabel}>Legal Compliance:</strong> We may disclose your information if required by law, court order, or government regulation, or to protect the rights, property, and safety of QuickShuttle, our users, or the public.
          </li>
        </ul>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>7. Cookies and Tracking Technologies</h2>
        <p style={bodyText}>
          Our website uses &quot;cookies&quot; and similar tracking technologies to track user activity and store certain information. Cookies are files with a small amount of data which may include an anonymous unique identifier. You can instruct your browser to refuse all cookies, but this may limit your ability to use some portions of our Service. Mobile apps may use device identifiers and analytics SDKs for similar operational purposes.
        </p>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>8. Data Security and Retention</h2>
        <p style={bodyText}>
          We use SSL/TLS encryption in transit, access controls, authentication, logging, and reasonable technical and organizational safeguards. Payment credentials are entered on or securely transmitted to PhonePe-controlled payment services and are not stored by QuickShuttle. No internet system is completely risk-free. We retain account and support information while the account is active and as reasonably required thereafter. Booking, payment, invoice, refund, tax, fraud-prevention, and audit records may be retained for the period required under applicable Indian law, after which they are deleted, anonymized, or access-restricted.
        </p>
      </section>

      <section style={{ marginBottom: 40 }}>
        <h2 style={sectionTitle}>9. User Data Rights &amp; Account Deletion</h2>
        <p style={bodyTextSpaced}>
          You may access and correct profile information in the applicable app, withdraw optional location, photo, or notification permission through device settings, and contact our Grievance Officer to request access, correction, erasure, or resolution of a privacy concern. Withdrawing an optional permission does not affect processing that was lawful before withdrawal, but the related feature may stop working.
        </p>
        <p style={bodyTextSpaced}>
          <strong style={strongLabel}>Passenger app:</strong> Users may permanently delete their QuickShuttle account and associated personal data from the Profile or Settings section of the Passenger mobile application.
        </p>
        <p style={bodyTextSpaced}>
          <strong style={strongLabel}>Driver (Partner) app:</strong> Verified drivers may permanently delete their driver account from Profile Settings → Danger Zone in the Driver mobile application. Once confirmed, the deletion removes the active profile, authentication session data, saved personal details, and push notification tokens associated with that driver account.
        </p>
        <p style={bodyTextSpaced}>
          If you cannot access either app, follow the public instructions on our{" "}
          <Link to="/account-deletion" style={{ color: "#003152", fontWeight: 800, textDecoration: "underline" }}>
            Account Deletion page
          </Link>
          {" "}to submit a verified deletion request without signing in.
        </p>
        <p style={bodyText}>
          For legal, tax, audit, dispute-resolution, fraud-prevention, and financial compliance purposes, certain booking, payment, transaction, wallet, invoice, refund, trip, duty, and support records may be retained where required or permitted by law. Where practical, retained records are anonymized or severed from the active personal profile so they are no longer used to identify an active user account.
        </p>
      </section>

      <section style={{ backgroundColor: "#f8fafc", border: "1px solid #f1f5f9", borderRadius: 24, padding: 32 }}>
        <h2 style={{ color: "#003152", fontSize: 26, fontWeight: 900, marginBottom: 18 }}>10. Grievance Officer</h2>
        <p style={bodyTextSpaced}>
          In accordance with the Information Technology Act, 2000, and rules made there under, the name and contact details of the Grievance Officer are provided below:
        </p>
        <div style={{ marginTop: 18, fontSize: 14, fontWeight: 700 }}>
          <p style={{ alignItems: "center", display: "flex", gap: 16, marginBottom: 10 }}>
            <span style={{ color: "#94a3b8", fontSize: 10, letterSpacing: 2, textTransform: "uppercase", width: 96 }}>Name:</span>
            <span style={{ color: "#003152", textDecoration: "underline", textDecorationColor: "#addff1", textUnderlineOffset: 4 }}>{business.grievanceOfficerName}</span>
          </p>
          <p style={{ alignItems: "center", display: "flex", gap: 16, marginBottom: 10 }}>
            <span style={{ color: "#94a3b8", fontSize: 10, letterSpacing: 2, textTransform: "uppercase", width: 96 }}>Email:</span>
            <span style={{ color: "#003152" }}>{business.supportEmail}</span>
          </p>
          <p style={{ alignItems: "flex-start", display: "flex", gap: 16, margin: 0 }}>
            <span style={{ color: "#94a3b8", fontSize: 10, letterSpacing: 2, textTransform: "uppercase", width: 96 }}>Address:</span>
            <span style={{ color: "#003152" }}>{LEGAL_BUSINESS_DETAILS.registeredAddress}</span>
          </p>
        </div>
      </section>
    </LegalLayout>
  )
}
