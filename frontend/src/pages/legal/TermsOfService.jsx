import React from "react";
import { Link } from "react-router-dom";
import LegalLayout from "@/components/LegalLayout";
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext";
import { LEGAL_BUSINESS_DETAILS } from "@/constants/businessSettings";

const Section = ({ title, children }) => (
  <section className="space-y-5">
    <h2 className="qs-h1">{title}</h2>
    {children}
  </section>
);

const List = ({ children }) => (
  <ul className="list-disc space-y-3 pl-6 text-slate-700">{children}</ul>
);

export default function TermsOfService() {
  const business = useBusinessSettings();

  return (
    <LegalLayout title="Terms & Conditions" subtitle="Last Updated: August 25, 2026">
      <Section title="1. Acceptance and Eligibility">
        <p>
          These Terms are between users and {LEGAL_BUSINESS_DETAILS.registeredTradeName}, a
          proprietorship of {LEGAL_BUSINESS_DETAILS.proprietorName}, which owns and operates
          QuickShuttle. They govern use of the QuickShuttle website, Passenger mobile application,
          and Driver Partner mobile application. By creating or using an account, searching a
          service, accepting a duty, operating a trip, or booking a ticket, you agree to these
          Terms, our Privacy Policy, Refund & Cancellation Policy, and Ticket Delivery Policy.
          Users must be at least 18 years old or use the Platform under the supervision of a
          parent or legal guardian.
        </p>
      </Section>

      <Section title="2. QuickShuttle’s Role">
        <p>
          QuickShuttle is a technology and ticketing platform that connects passengers with bus
          and shuttle operators. Unless a service listing expressly states otherwise, the operator
          owns or operates the vehicle and is responsible for vehicle permits, driver conduct,
          route operations, and transport service delivery.
        </p>
        <List>
          <li>QuickShuttle displays schedules, fares, seats, boarding points, and operator details.</li>
          <li>QuickShuttle processes bookings and payments and issues a confirmed digital ticket after successful payment verification.</li>
          <li>QuickShuttle provides booking, cancellation, refund, ticket, and trip-support tools.</li>
        </List>
      </Section>

      <Section title="3. Account, Booking, and Passenger Information">
        <List>
          <li>You must provide an accurate name, phone number, email address, passenger details, boarding point, and drop point.</li>
          <li>A booking is confirmed only when payment is verified and a PNR/e-ticket is issued. A debit alert or pending payment alone is not confirmation.</li>
          <li>Tickets are non-transferable unless the operator and QuickShuttle approve a passenger correction before departure.</li>
          <li>You must review the route, date, boarding point, drop point, seat, fare, and passenger details before paying.</li>
          <li>You are responsible for account activity and must keep credentials, OTPs, and payment information confidential.</li>
        </List>
      </Section>

      <Section title="4. Fares, PhonePe Payments, and Charges">
        <List>
          <li>The complete payable amount, taxes, discount, and any applicable service charge are shown before payment.</li>
          <li>Online payments are securely processed through PhonePe using UPI, card, net banking, or another method made available at checkout.</li>
          <li>QuickShuttle does not ask for or store your UPI PIN, card CVV, or complete card number.</li>
          <li>The server-calculated fare at checkout is final. If the fare changes before payment, you will be shown the revised payable amount before confirmation.</li>
          <li>A promotional discount has no cash value and cannot produce a refund greater than the amount actually paid.</li>
        </List>
      </Section>

      <Section title="5. Cancellation, Refunds, and No-Shows">
        <p>New ride-plan purchases and dated reservations use their accepted versioned terms. <Link className="font-semibold underline" to="/ride-plan-policies/general-terms">Ride Plan General Terms</Link> and <Link className="font-semibold underline" to="/ride-plan-policies/cancellation">Ride Plan Cancellation Policy</Link> apply as shown at checkout. The following 24-hour rule describes legacy bookings purchased under this policy.</p>
        <p>
          Passenger cancellation is allowed at least 24 hours before the scheduled trip start and
          receives 100% of the amount actually paid for eligible cancelled seats. Cancellation
          within 24 hours, after departure, or for a no-show is not eligible for a
          passenger-initiated refund. Operator-cancelled services receive a 100% refund of the
          amount paid. Complete rules are in the{" "}
          <Link className="font-bold text-[#003152] underline" to="/refund-cancellation-policy">
            Refund & Cancellation Policy
          </Link>.
        </p>
      </Section>

      <Section title="6. Boarding, ID Proof, and Passenger Conduct">
        <List>
          <li>Arrive at the stated boarding point at least 15 minutes before departure; the vehicle may not wait for late passengers.</li>
          <li>Carry the digital/printed ticket and a valid government-issued photo ID matching the passenger details.</li>
          <li>Follow reasonable safety instructions and do not threaten, harass, obstruct, smoke, consume illegal substances, or endanger passengers or staff.</li>
          <li>Boarding may be refused for invalid documents, unsafe conduct, intoxication, prohibited baggage, or attempted ticket misuse.</li>
        </List>
      </Section>

      <Section title="7. Baggage Allowance and Prohibited Items">
        <p>
          Unless the service listing states a different operator allowance, each ticket includes
          one small hand bag up to 7 kg and one checked bag up to 15 kg, subject to available space.
          Excess or oversized baggage may be refused or charged by the operator before boarding.
        </p>
        <p>
          Passengers must not carry explosives, firearms without lawful authorization, flammable
          materials, illegal drugs, corrosive substances, hazardous chemicals, live animals
          without prior operator approval, or items prohibited by law. Keep cash, jewellery,
          medicines, documents, and electronics in personal custody. Report lost baggage promptly;
          liability is subject to applicable law and proven operator responsibility.
        </p>
      </Section>

      <Section title="8. Delays, Route Changes, and Service Disruption">
        <List>
          <li>Departure and arrival times are scheduled estimates and may be affected by traffic, weather, road restrictions, breakdowns, or government directions.</li>
          <li>QuickShuttle will communicate material changes received from the operator through the app, SMS, WhatsApp, email, or phone where available.</li>
          <li>If the operator cancels the trip, the refund rule in Section 5 applies. A delay alone does not automatically create a refund unless the operator cancels, offers one, or applicable law requires it.</li>
          <li>If a boarding point changes materially, reasonable alternate instructions will be provided through the registered contact details.</li>
        </List>
      </Section>

      <Section title="9. Digital Ticket Delivery and Service Fulfilment">
        <p>
          Tickets are delivered digitally after successful payment and PNR generation; no physical
          parcel is shipped. Delivery channels and timelines are described in the{" "}
          <Link className="font-bold text-[#003152] underline" to="/service-fulfillment-ticket-delivery-policy">
            Service Fulfilment & Ticket Delivery Policy
          </Link>.
        </p>
      </Section>

      <Section title="10. Driver Partner Duties and Location">
        <List>
          <li>Driver Partner access is limited to drivers approved by QuickShuttle or an authorized operator. Drivers must keep licence, identity, contact, vehicle, and emergency information accurate and current.</li>
          <li>Drivers must operate only assigned trips, comply with transport and road-safety law, follow operator instructions, and use the app only when safe to do so.</li>
          <li>During an active assigned trip, the Driver Partner app shares precise foreground and background location with booked passengers and authorized dispatch staff for live tracking, stop arrivals, and route progress. Tracking stops when the trip ends.</li>
          <li>QR scanning may be used only to verify passengers boarding the assigned trip. Ticket or passenger information must not be copied, disclosed, or used for another purpose.</li>
          <li>A driver must promptly end the trip in the app when service is complete and must not attempt to disable, falsify, or manipulate required active-trip location or boarding records.</li>
        </List>
      </Section>

      <Section title="11. In-app Communications and Safety">
        <List>
          <li>Passenger-driver messaging is for genuine booking, boarding, and active-trip coordination.</li>
          <li>Spam, threats, harassment, discrimination, sexually explicit content, illegal content, impersonation, and sharing another person&apos;s sensitive information are prohibited.</li>
          <li>Users may report abusive messages and block further chat through the in-app safety controls or contact QuickShuttle support. QuickShuttle may review reports and restrict or suspend accounts that violate these Terms.</li>
        </List>
      </Section>

      <Section title="12. Limitation of Liability">
        <p>
          To the extent permitted by law, QuickShuttle is not liable for indirect or consequential
          loss caused by an operator, another passenger, traffic, weather, government action, or
          circumstances outside reasonable control. Nothing in these Terms excludes a statutory
          consumer right or liability that cannot lawfully be excluded.
        </p>
      </Section>

      <Section title="13. Suspension, Intellectual Property, and Changes">
        <p>
          Fraud, payment abuse, unlawful activity, platform interference, or repeated policy
          violations may result in booking refusal or account suspension. QuickShuttle software,
          branding, text, and design may not be copied or misused. Material policy changes will be
          published with an updated date and apply prospectively unless law requires otherwise.
        </p>
      </Section>

      <Section title="14. Governing Law, Grievance, and Contact">
        <p>
          These Terms are governed by Indian law, and disputes are subject to competent courts in
          Gautam Buddha Nagar, Uttar Pradesh, subject to applicable consumer jurisdiction. Contact
          Grievance Officer {business.grievanceOfficerName} at {business.supportEmail}, call{" "}
          {business.supportPhone}, or write to {LEGAL_BUSINESS_DETAILS.registeredTradeName},{" "}
          {LEGAL_BUSINESS_DETAILS.registeredAddress}.
        </p>
      </Section>
    </LegalLayout>
  );
}
