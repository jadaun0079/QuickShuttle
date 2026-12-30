import React from "react";
import LegalLayout from "@/components/LegalLayout";
import { Link } from "react-router-dom";
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext";

const policyRows = [
  {
    category: "Standard Booking (Non-Ride Plan)",
    window: "Up to 30 minutes before trip departure",
    cancellation: "Allowed",
    refund: "Fare minus ₹35 cancellation fee credited instantly to QuickShuttle Wallet",
  },
  {
    category: "Ride Plan Dated Trip (Reserved from Pack)",
    window: "Up to 30 minutes before trip departure",
    cancellation: "Allowed (Free)",
    refund: "₹0 cancellation fee. 1 ride credit restored immediately to your ride pack",
  },
  {
    category: "Ride Plan / Pack Cancellation (Full Pack)",
    window: "Anytime before pack expiry (0 rides used)",
    cancellation: "Allowed if 0 rides used",
    refund: "₹59 cancellation fee applies. Net amount credited to QuickShuttle Wallet (0 rides used only; once 1+ rides are used, pack cannot be cancelled or refunded)",
  },
  {
    category: "Cancellation by Operator / QuickShuttle",
    window: "Under 24 hours schedule hold",
    cancellation: "Automatic",
    refund: "100% full refund (₹0 fee) credited automatically within 24 hours to QuickShuttle Wallet if trip is not restarted",
  },
  {
    category: "All Bookings & Trips",
    window: "Less than 30 minutes before departure or after departure",
    cancellation: "Not allowed",
    refund: "No cancellation or refund available within 30 minutes of departure",
  },
];

export default function RefundPolicy() {
  const business = useBusinessSettings();

  return (
    <LegalLayout title="Cancellation & Refund Policy" subtitle="QuickShuttle Passenger Terms · Updated November 2026">
      <section className="rounded-2xl border bg-white p-5">
        <p className="text-slate-700">
          This policy applies to all passenger bookings and commute passes on QuickShuttle. All eligible cash refunds from cancelled bookings or plans are credited directly & instantly to your <strong>QuickShuttle Wallet</strong>.
        </p>
        <Link className="mt-2 inline-block font-semibold text-primary underline" to="/ride-plan-policies/cancellation">
          Read the published ride-plan cancellation & refund notice
        </Link>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">1. How to Cancel a Booking</h2>
        <p>
          Sign in to the QuickShuttle Passenger App, open <strong>My Bookings</strong>, select your confirmed trip or ticket,
          and choose <strong>Cancel Trip</strong>. You may cancel all seats or selected seats in a multi-passenger booking.
          Cancellations must be confirmed at least 30 minutes prior to scheduled departure.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">2. Passenger Cancellation and Refund Table</h2>
        <div className="overflow-x-auto rounded-3xl border border-slate-200">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-[#003152] text-white">
              <tr>
                <th className="p-4">Booking Category</th>
                <th className="p-4">Cancellation Window</th>
                <th className="p-4">Status</th>
                <th className="p-4">Refund / Credit Rule</th>
              </tr>
            </thead>
            <tbody>
              {policyRows.map((row) => (
                <tr key={row.category + row.window} className="border-t border-slate-200 bg-white align-top">
                  <td className="p-4 font-bold text-[#003152]">{row.category}</td>
                  <td className="p-4 text-slate-700 font-medium">{row.window}</td>
                  <td className="p-4 text-slate-600">{row.cancellation}</td>
                  <td className="p-4 text-slate-600">{row.refund}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="rounded-2xl border border-[#addff1]/40 bg-[#addff1]/10 p-5 text-sm font-semibold text-slate-800">
          The 30-minute cutoff is strictly calculated from the scheduled trip departure time. Once departure is 30 minutes away, trip cancellation is disabled and non-refundable. All eligible monetary refunds are credited instantly to your QuickShuttle Wallet.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">3. Normal Ticket vs. Ride Plan Trips</h2>
        <p>
          <strong>Standard Single / Return Bookings:</strong> When cancelling more than 30 minutes before departure, a flat <strong>₹35 cancellation fee</strong> is deducted per ticket. The net balance is credited instantly to your QuickShuttle Wallet.
        </p>
        <p>
          <strong>Ride Plan Trips (Dated Rides):</strong> If you reserved your ride using a Ride Pack, cancelling at least 30 minutes before departure is completely <strong>FREE (₹0 fee)</strong>, and exactly 1 ride credit is immediately restored back to your Ride Pack.
        </p>
        <p>
          <strong>Ride Pack Cancellation:</strong> A purchased Ride Pack can be cancelled only if <strong>0 rides have been used</strong>. A plan cancellation fee of <strong>₹59</strong> is deducted, and the net amount is credited to your QuickShuttle Wallet. Once 1 or more rides have been used, the Ride Pack is non-cancellable and non-refundable.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">4. Cancellation by QuickShuttle or Bus Operator</h2>
        <p>
          If QuickShuttle or the Bus Operator cancels a service for operational reasons or a driver duty is unassigned, your ticket stays on hold under 24 hours in case the trip is restarted or rescheduled. If the trip is not restarted, passengers receive a
          <strong> 100% full refund (₹0 fee, no deductions)</strong> credited automatically within 24 hours directly to their QuickShuttle Wallet. For Ride Pack users, the redeemed credit is automatically restored to their pack.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">5. Refund Destination — QuickShuttle Wallet</h2>
        <p>
          All refunds from passenger ticket cancellations are credited directly to your <strong>QuickShuttle Wallet</strong> instantly upon cancellation. Wallet credits can be used immediately for booking any future ride or purchasing commute passes with 1-Tap checkout.
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="qs-h1">6. Support</h2>
        <p>
          For assistance with cancellations or wallet balances, please contact QuickShuttle Support through the Passenger App Help section or email us at support@quickshuttle.in.
        </p>
      </section>
    </LegalLayout>
  );
}
