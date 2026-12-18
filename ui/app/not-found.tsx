import type { Metadata } from "next";
import Link from "next/link";

import I18nProvider from "../components/i18n-provider";
import MarketingShell from "../components/marketing-shell";
import PageIntroBand from "../components/page-intro-band";
import { getCatalog } from "../lib/i18n/catalogs";
import { getI18n } from "../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("error.notFoundTitle"), robots: { index: false, follow: false } };
}

// Next.js renders this page without the root layout when it rejects a
// form-encoded Server Action POST, so it brings its own translation provider.
export default async function NotFound() {
  const { locale, t } = await getI18n();
  return (
    <I18nProvider locale={locale} messages={getCatalog(locale)}>
      <MarketingShell>
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-[6vw] pb-20 pt-10 text-ink">
          <PageIntroBand
            eyebrow={t("error.notFoundEyebrow")}
            id="page-not-found"
            title={t("error.notFoundTitle")}
            description={t("error.notFoundDescription")}
          />
          <Link className="mt-6 inline-flex min-h-11 items-center rounded-full bg-ink px-5 py-2.5 text-cream" href="/">
            {t("common.returnHome")}
          </Link>
        </main>
      </MarketingShell>
    </I18nProvider>
  );
}
