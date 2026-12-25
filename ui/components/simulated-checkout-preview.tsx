"use client";

import { useId, useState } from "react";
import { invoiceStatusName } from "../lib/invoice-status";
import { SAMPLE_ADDRESS, simulatedInvoice, simulatedStatuses, type SampleTimes, type SimulatedEvent, type SimulatedStatus } from "../lib/simulated-invoice";
import type { MessageKey } from "../lib/i18n/types";
import { useI18n } from "./i18n-provider";
import InvoicePaymentDetails from "./invoice-payment-details";
import Timestamp from "./timestamp";

const eventLabels: Record<SimulatedEvent, MessageKey> = {
  created: "invoicePage.timelineCreated",
  detected: "invoicePage.timelineDetected",
  confirmed: "invoicePage.timelineConfirmed",
  expired: "invoicePage.timelineExpired",
};

// The customer's payment page with sample data. It shows the real payment panel, so it changes when that does.
// `now` is when the page was made: the sample's dates are kept consistent with it, never checked against anything.
export default function SimulatedCheckoutPreview({ id, title, address = SAMPLE_ADDRESS, amount, target, times, now, initialStatus = "pending" }: {
  id?: string; title?: string; address?: string; amount: string; target: number; times: SampleTimes; now: string; initialStatus?: SimulatedStatus;
}) {
  const { t } = useI18n();
  const noteId = useId();
  const [chosen, setChosen] = useState(initialStatus);
  const { status, confirmations, createdAt, expiresAt, timeline } = simulatedInvoice(chosen, target, times, now);

  return (
    <div className="simulated-checkout-preview grid min-w-0 gap-4">
      <div className="js-only flex flex-wrap gap-2" role="group" aria-label={t("demo.previewState")}>
        {simulatedStatuses.filter(value => target !== 0 || value !== "payment_detected").map(value => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            onClick={() => setChosen(value)}
            className={`min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold transition ${status === value ? "border-ink bg-ink text-cream" : "border-stroke bg-white text-ink hover:border-ink/40"}`}
          >
            {invoiceStatusName(value, t)}
          </button>
        ))}
      </div>
      <noscript><p className="text-sm text-ink-soft">{t("demo.statesNoscript")}</p></noscript>
      <p className="sr-only" role="status">{t("checkout.statusAnnouncement", { status: invoiceStatusName(status, t), confirmations, target })}</p>
      {target === 0 ? <p className="text-sm text-ink-soft">{t("demo.zeroTarget")}</p> : null}

      <section className="min-w-0 overflow-hidden rounded-surface border border-stroke bg-white" aria-label={t("demo.previewLabel")}>
        <p className="border-b border-stroke bg-sand px-4 py-3 text-sm sm:px-5" id={noteId}>
          <strong className="block font-semibold">{t("demo.simulatedNoPayment")}</strong>{" "}{t("demo.buttonsOff")}
        </p>
        <div className="grid min-w-0 gap-6 px-2 pb-2 pt-4 sm:p-5">
          <div className="min-w-0 px-2 sm:px-0">
            <p className="text-sm font-semibold text-ink-soft">{t("invoicePage.eyebrow")}</p>
            <h2 className="mt-1 break-words font-sans text-2xl font-semibold leading-tight sm:text-3xl">{title || t("checkout.paymentRequest")}</h2>
          </div>

          <InvoicePaymentDetails
            address={address}
            amount={amount}
            hasDetectedPayment={status === "payment_detected" || status === "confirmed"}
            expiresAt={expiresAt}
            status={status}
            confirmationTarget={target}
            confirmations={confirmations}
            sampleNoteId={noteId}
          />

          {id ? <>
            <section className="overflow-hidden rounded-surface border border-stroke bg-card">
              <div className="border-b border-stroke px-5 py-4">
                <p className="text-xs font-semibold text-ink-soft">{t("invoicePage.context")}</p>
                <h2 className="mt-1 font-sans text-lg font-semibold">{t("invoicePage.details")}</h2>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 px-5 py-2 text-sm">
                <div className="col-span-2 border-b border-stroke py-3">
                  <dt className="text-xs font-semibold text-ink-soft">{t("checkout.invoiceId")}</dt>
                  <dd className="mt-1 break-all font-mono text-xs text-ink">{id}</dd>
                </div>
                <div className="min-w-0 py-3">
                  <dt className="text-xs font-semibold text-ink-soft">{t("checkout.created")}</dt>
                  <dd className="mt-1 text-sm font-semibold"><Timestamp value={createdAt} /></dd>
                </div>
                <div className="min-w-0 py-3">
                  <dt className="text-xs font-semibold text-ink-soft">{t("checkout.expires")}</dt>
                  <dd className="mt-1 text-sm font-semibold"><Timestamp value={expiresAt} /></dd>
                </div>
                <div className="col-span-2 border-t border-stroke py-3">
                  <dt className="text-xs font-semibold text-ink-soft">{t("checkout.confirmations")}</dt>
                  <dd className="mt-1 text-sm font-semibold" data-testid="context-confirmations">{confirmations}/{target}</dd>
                </div>
              </dl>
              <p className="border-t border-stroke bg-sand/50 px-5 py-4 text-xs leading-relaxed text-ink-soft">{t("invoicePage.publicNotice")}</p>
            </section>

            <section className="border-t border-stroke px-2 pb-4 pt-6 sm:px-0 sm:pb-1" aria-labelledby="tour-invoice-timeline">
              <h2 className="font-sans text-xl font-semibold" id="tour-invoice-timeline">{t("invoicePage.timeline")}</h2>
              <ol className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {timeline.map(item => (
                  <li className="border-l-2 border-sage pl-4" key={item.event}>
                    <p className="text-xs font-semibold text-ink-soft">{t(eventLabels[item.event])}</p>
                    <p className="mt-1 text-sm font-semibold"><Timestamp value={item.value} /></p>
                  </li>
                ))}
              </ol>
              {status === "confirmed" ? (
                <button type="button" aria-disabled="true" aria-describedby={noteId} className="mt-6 inline-flex min-h-11 cursor-not-allowed items-center justify-center rounded-xl bg-ink/70 px-5 py-2.5 text-sm font-semibold text-cream">
                  {t("checkout.viewReceipt")}
                </button>
              ) : null}
            </section>
          </> : null}
        </div>
      </section>
    </div>
  );
}
