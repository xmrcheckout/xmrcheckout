import Link from "next/link";

import { getI18n } from "../lib/i18n/server";
import { LoginTrigger } from "./login-modal";

// Closes every demo view: how to move from sample data to the merchant's own wallet.
export default async function TourNextStep() {
  const { t } = await getI18n();

  return (
    <section
      className="mt-10 flex flex-wrap items-center gap-x-10 gap-y-5 rounded-surface bg-sand p-5 sm:p-6"
      aria-labelledby="tour-next-step-title"
    >
      {/* The actions move below the text when a language needs the width. */}
      <div className="flex-[1_1_min(100%,26rem)]">
        <h2 className="font-sans text-xl font-semibold" id="tour-next-step-title">
          {t("tour.guide.nextTitle")}
        </h2>
        <p className="max-w-[65ch] text-ink-soft">{t("tour.guide.nextBoundary")}</p>
      </div>
      <div className="flex w-full flex-col gap-x-5 gap-y-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
        <LoginTrigger className="inline-flex min-h-11 items-center justify-center rounded-xl border border-ink bg-ink px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-ink-soft">
          {t("nav.connect")}
        </LoginTrigger>
        <Link
          className="inline-flex min-h-11 items-center justify-center text-sm font-semibold text-ink underline underline-offset-4"
          href="/guides"
        >
          {t("tour.guide.nextGuide")}
        </Link>
      </div>
    </section>
  );
}
