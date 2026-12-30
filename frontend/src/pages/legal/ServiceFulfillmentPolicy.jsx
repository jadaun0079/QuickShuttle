import React from "react";
import LegalLayout from "@/components/LegalLayout";
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext";

export default function ServiceFulfillmentPolicy() {
  const business = useBusinessSettings();

  return (
    <LegalLayout
      title="Service Fulfilment & Ticket Delivery Policy"
      subtitle="Last Updated: August 25, 2026"
    >
      <section className="space-y-6">
        <h2 className="qs-h1">1. Nature of Service</h2>
        <p>
          QuickShuttle sells digital bus and shuttle ticketing services. We do not ship a physical
          product or parcel. Service fulfilment begins when payment is successfully verified and a
          confirmed booking reference (PNR) and digital ticket are generated.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">2. Delivery Mode</h2>
        <p>
          The ticket is delivered as an e-ticket/M-ticket containing the PNR, passenger and seat
          details, route, boarding and drop points, fare, trip time, and boarding QR code where
          applicable. It is available in the QuickShuttle Passenger App under <strong>My Bookings</strong>.
          Booking confirmation is dispatched to
          the registered contact details through SMS, WhatsApp, email, and push notification
          channels enabled for the account.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">3. Delivery Timeline</h2>
        <p className="rounded-2xl border border-[#addff1]/40 bg-[#addff1]/10 p-5 font-bold text-[#003152]">
          The M-ticket is generated immediately after PhonePe confirms a successful payment and is
          normally visible in My Bookings within a few seconds.
        </p>
        <p>
          SMS, WhatsApp, email, and push delivery depend on the accuracy of the contact information,
          device connectivity, telecom/network availability, and third-party delivery providers.
          A delayed message does not invalidate a ticket that is already visible in My Bookings.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">4. Payment Debited but Ticket Not Issued</h2>
        <p>
          A bank debit, UPI debit, or PhonePe pending screen is not by itself a confirmed ticket.
          If no PNR appears, check My Bookings and Payment History before paying again. QuickShuttle
          reconciles the payment server-side. A successfully captured payment will either result in
          ticket issuance or an original-source reversal/refund under the Refund & Cancellation
          Policy.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">5. Transport Service Fulfilment</h2>
        <p>
          The transport service is fulfilled on the booked travel date when the passenger presents
          the valid ticket and required ID at the stated boarding point and the operator provides
          the scheduled journey. Passengers should arrive at least 15 minutes before departure.
          Operator cancellation, eligible passenger cancellation, refunds, delays, and baggage are
          governed by the Refund & Cancellation Policy and Terms & Conditions.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">6. Ticket Delivery Support</h2>
        <p>
          If payment is successful but the ticket is not visible within 15 minutes, contact{" "}
          <a className="font-bold text-[#003152] underline" href={`mailto:${business.supportEmail}`}>
            {business.supportEmail}
          </a>{" "}
          or call {business.supportPhone} during {business.supportHours.toLowerCase()}. Provide the
          payer mobile number, PhonePe transaction reference, travel date, and amount. Never share
          an OTP, UPI PIN, CVV, or complete card number.
        </p>
      </section>
    </LegalLayout>
  );
}
