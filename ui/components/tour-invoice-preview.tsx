import Link from "next/link";

import { getI18n } from "../lib/i18n/server";
import type { SampleTimes, SimulatedStatus } from "../lib/simulated-invoice";
import SimulatedCheckoutPreview from "./simulated-checkout-preview";

type TourInvoicePreviewProps = {
  invoice: {
    id: string;
    address: string;
    amount_xmr: string;
    status: SimulatedStatus;
    confirmation_target: number;
    created_at: string;
    detected_at: string | null;
    confirmed_at: string | null;
    expires_at: string;
    metadata?: Record<string, unknown> | null;
  };
  status: SimulatedStatus;
  now: string;
  fromPaymentLink: boolean;
};

export default async function TourInvoicePreview({ invoice, status, now, fromPaymentLink }: TourInvoicePreviewProps) {
  const { t } = await getI18n();
  const description = invoice.metadata?.description;
  const times: SampleTimes = {
    createdAt: invoice.created_at,
    expiresAt: invoice.expires_at,
    detectedAt: invoice.detected_at,
    confirmedAt: invoice.confirmed_at,
  };

  return (
    <article className="grid min-w-0 gap-5" aria-labelledby="tour-invoice-title">
      <header className="max-w-2xl">
        <p>
          <Link className="inline-flex min-h-11 items-center font-semibold underline decoration-clay underline-offset-4" href={fromPaymentLink ? "/demo?tab=payment-links" : "/demo?tab=invoices"}>
            <span aria-hidden="true">←&nbsp;</span>{fromPaymentLink ? t("paymentLinks.back") : t("demo.invoice.back")}
          </Link>
        </p>
        <h1 className="mt-2 font-sans text-2xl font-semibold leading-tight sm:text-3xl" id="tour-invoice-title">
          {t("demo.invoice.title")}
        </h1>
        <p className="mt-2 text-ink-soft">{t("demo.invoice.intro")}</p>
      </header>

      <SimulatedCheckoutPreview
        key={`${invoice.id} ${status}`}
        id={invoice.id}
        title={typeof description === "string" ? description : undefined}
        address={invoice.address}
        amount={invoice.amount_xmr}
        target={invoice.confirmation_target}
        times={times}
        now={now}
        initialStatus={status}
      />
    </article>
  );
}
