import Link from "next/link";

import { getI18n } from "../lib/i18n/server";

export type TourStep = "create" | "customer" | "confirm";

// A suggested route through the demo, shown on every view. Plain links, so it works without JavaScript.
export default async function TourSteps({ current }: { current: TourStep | null }) {
  const { t } = await getI18n();
  const steps = [
    { id: "create", href: "/demo?tab=invoices", label: t("tour.guide.stepCreate") },
    { id: "customer", href: "/demo?tab=invoice&id=demo_inv_pending", label: t("tour.guide.stepCustomer") },
    { id: "confirm", href: "/demo?tab=invoice&id=demo_inv_pending&state=payment_detected", label: t("tour.guide.stepConfirm") },
    { id: "terminal", href: "/terminal/demo", label: t("tour.guide.stepTerminal") },
  ];

  return (
    <nav
      className="grid gap-x-10 gap-y-1 border-b border-stroke py-3 xl:grid-cols-[250px_minmax(0,1fr)] xl:items-center"
      aria-labelledby="tour-steps-label"
    >
      <p className="text-sm text-ink-soft" id="tour-steps-label">
        {t("tour.guide.stepsLabel")}
      </p>
      {/* Two columns on phones and four from md, fewer when text is enlarged. */}
      <ol className="grid list-decimal grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,40%)),1fr))] items-baseline gap-x-2 text-sm marker:text-ink-soft md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] md:gap-x-4">
        {steps.map((step) => (
          <li className="ml-5 pl-1" key={step.id}>
            <Link
              className={`inline-flex min-h-11 items-center py-1 text-ink underline-offset-4 ${step.id === current ? "font-semibold" : "underline"}`}
              href={step.href}
              aria-current={step.id === current ? "step" : undefined}
            >
              {step.label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
