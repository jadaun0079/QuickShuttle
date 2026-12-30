import React from "react";
import LegalLayout from "@/components/LegalLayout";
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext";

const Section = ({ title, children }) => (
  <section className="space-y-5">
    <h2 className="qs-h1">{title}</h2>
    {children}
  </section>
);

const Steps = ({ children }) => (
  <ol className="list-decimal space-y-3 pl-6 text-slate-700">{children}</ol>
);

export default function AccountDeletion() {
  const business = useBusinessSettings();
  const deletionEmail = `mailto:${business.supportEmail}?subject=${encodeURIComponent(
    "QuickShuttle account deletion request",
  )}&body=${encodeURIComponent(
    "Please delete my QuickShuttle account.\n\nApp: Passenger / Driver Partner\nRegistered phone number or email:\nReason (optional):",
  )}`;

  return (
    <LegalLayout title="QuickShuttle Account Deletion" subtitle="Last Updated: August 25, 2026">
      <Section title="Delete your account in the app">
        <p>
          You can delete your account directly in either QuickShuttle app without contacting
          support.
        </p>
        <div className="grid gap-5 md:grid-cols-2">
          <article className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="mb-4 text-xl font-bold text-shuttle-dark">Passenger app</h3>
            <p className="mb-4 text-sm text-slate-500">Package: com.quickshuttle.passenger</p>
            <Steps>
              <li>Open Profile and select Edit Profile.</li>
              <li>Scroll to Delete Account.</li>
              <li>Review the warning, confirm deletion, and authenticate if requested.</li>
            </Steps>
          </article>
          <article className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="mb-4 text-xl font-bold text-shuttle-dark">Driver Partner app</h3>
            <p className="mb-4 text-sm text-slate-500">Package: com.quickshuttle.driver</p>
            <Steps>
              <li>Open Profile and select Profile Settings.</li>
              <li>Open Danger Zone and select Delete Account.</li>
              <li>Review the warning, confirm deletion, and authenticate if requested.</li>
            </Steps>
          </article>
        </div>
      </Section>

      <Section title="Request deletion on the web">
        <p>
          If you cannot access the app, send a deletion request from the email address linked to
          your account. Include whether the account belongs to the Passenger or Driver Partner app
          and the registered phone number. We may ask you to verify ownership before deletion.
        </p>
        <a
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-shuttle-dark px-6 py-3 font-bold text-white"
          href={deletionEmail}
        >
          Email an account deletion request
        </a>
        <p className="text-sm text-slate-600">
          Support: {business.supportEmail} · {business.supportPhone}
        </p>
      </Section>

      <Section title="What is deleted or retained">
        <p>
          Deletion removes the active account, profile details, authentication sessions, saved
          personal details, profile photo, and push-notification tokens. Passenger support and
          chat content linked directly to the deleted profile is deleted or anonymized where
          applicable.
        </p>
        <p>
          Booking, payment, invoice, refund, tax, fraud-prevention, audit, trip, duty, and dispute
          records may be retained only where required or permitted by law. Retained records are
          access-restricted and, where practical, anonymized or separated from the active profile.
        </p>
      </Section>
    </LegalLayout>
  );
}
