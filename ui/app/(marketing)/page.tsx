import { publicPageMetadata } from "../../lib/site-metadata";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { InvoiceJourney } from "../../components/invoice-journey";

import { LoginTrigger } from "../../components/login-modal";
import { areDonationsEnabled } from "../../lib/donations";
import { getI18n } from "../../lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getI18n();
  return publicPageMetadata({ title: t("home.metaTitle"), description: t("home.metaDescription"), path: "/", locale });
}

function HomeScreenshot({ src, alt }: { src: string; alt: string }) {
  return (
    <a className="home-shot" href={src}>
      <Image src={src} alt={alt} width={780} height={1560} sizes="(max-width: 720px) 76vw, 270px" />
    </a>
  );
}

export default async function MarketingHomePage({
  searchParams,
}: {
  searchParams: Promise<{ donate?: string | string[] }>;
}) {
  const query = await searchParams;
  const { t } = await getI18n();
  if (query.donate === "1" && areDonationsEnabled()) {
    redirect("/donate");
  }

  return (
    <main id="main-content" tabIndex={-1} className="home-page text-ink">
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div className="home-hero-copy">
          <h1 id="home-hero-title">{t("home.title")}</h1>
          <p className="home-lead">
            {t("home.lead")}
          </p>
          <div className="home-actions" role="group" aria-label={t("home.primaryActions")}>
            <Link className="home-button home-button-primary" href="/demo">
              {t("home.exploreDemo")}
            </Link>
            <LoginTrigger className="home-button home-button-secondary">
              {t("nav.connect")}
            </LoginTrigger>
          </div>
          <p className="home-entry-note">{t("home.demoA")}</p>
        </div>

        <InvoiceJourney t={t} />
      </section>

      <section className="home-process home-shots-section" aria-labelledby="home-process-title">
        <div className="home-wallet-copy">
          <h2 id="home-process-title">{t("home.processTitle")}</h2>
          <ol className="home-facts home-steps">
            <li><h3>{t("home.step1")}</h3><p>{t("home.step1Body")}</p></li>
            <li><h3>{t("home.step2")}</h3><p>{t("home.step2Body")}</p></li>
            <li><h3>{t("home.step3")}</h3><p>{t("home.step3Body")}</p></li>
          </ol>
        </div>
        {/* A sample invoice's buyer page (English only) with a fake address; retake with local/homepage_screenshots.cjs. */}
        <div className="home-shots">
          <HomeScreenshot src="/home/checkout-payment.png" alt={t("home.checkoutPaymentAlt")} />
          <HomeScreenshot src="/home/checkout-qr.png" alt={t("home.checkoutQrAlt")} />
        </div>
      </section>

      <section className="home-wallet home-shots-section home-shots-leading" aria-labelledby="home-terminal-title">
        <div className="home-wallet-copy">
          <h2 id="home-terminal-title">{t("home.terminalTitle")}</h2>
          <p>{t("home.terminalBody")}</p>
          <ul className="home-facts">
            <li><h3>{t("home.terminalDevice")}</h3><p>{t("home.terminalDeviceBody")}</p></li>
            <li><h3>{t("home.terminalSpeed")}</h3><p>{t("home.terminalSpeedBody")}</p></li>
            <li><h3>{t("home.terminalScope")}</h3><p>{t("home.terminalScopeBody")}</p></li>
          </ul>
          <div className="home-actions">
            <Link className="home-doc-link" href="/terminal/demo">
              {t("terminals.demoTill")}
            </Link>
            <Link className="home-doc-link" href="/guides/in-person-monero-checkout">
              {t("home.terminalCta")}
            </Link>
          </div>
        </div>
        {/* Screenshots of the demo till (English only); retake them with local/homepage_screenshots.cjs. */}
        <div className="home-shots">
          <HomeScreenshot src="/home/terminal-till.png" alt={t("home.terminalTillAlt")} />
          <HomeScreenshot src="/home/terminal-payment.png" alt={t("home.terminalPaymentAlt")} />
        </div>
      </section>

      <section className="home-wallet home-shots-section" aria-labelledby="home-wallet-title">
        <div className="home-wallet-copy">
          <h2 id="home-wallet-title">{t("home.walletTitle")}</h2>
          <p>{t("home.walletBody")}</p>
          <ul className="home-facts">
            <li><h3>{t("home.walletReceives")}</h3><p>{t("home.walletReceivesBody")}</p></li>
            <li><h3>{t("home.viewOnly")}</h3><p>{t("home.viewOnlyBody")}</p></li>
            <li><h3>{t("home.target")}</h3><p>{t("home.targetBody")}</p></li>
          </ul>
          <p className="home-entry-note">{t("home.readyA")}</p>
        </div>
        {/* The empty wallet connection form and the demo tour's invoice list (English only); retake with local/homepage_screenshots.cjs. */}
        <div className="home-shots">
          <HomeScreenshot src="/home/wallet-connect.png" alt={t("home.walletConnectAlt")} />
          <HomeScreenshot src="/home/wallet-invoices.png" alt={t("home.walletInvoicesAlt")} />
        </div>
      </section>

      <section className="home-wallet home-shots-section home-shots-leading" aria-labelledby="home-links-title">
        <div className="home-wallet-copy">
          <h2 id="home-links-title">{t("home.linksTitle")}</h2>
          <p>{t("home.linksBody")}</p>
          <div className="home-actions">
            <Link className="home-doc-link" href="/guides/monero-payment-buttons">
              {t("home.linksCta")}
            </Link>
          </div>
        </div>
        {/* The demo tour's tip-jar button and a sample link's buyer page (English only); retake with local/homepage_screenshots.cjs. */}
        <div className="home-shots">
          <HomeScreenshot src="/home/links-button.png" alt={t("home.linksButtonAlt")} />
          <HomeScreenshot src="/home/links-page.png" alt={t("home.linksPageAlt")} />
        </div>
      </section>

      <section className="home-integration" aria-labelledby="home-integration-title">
        <div>
          <h2 id="home-integration-title">{t("home.startTitle")}</h2>
          <p>{t("home.startBody")}</p>
          <div className="home-actions" role="group" aria-label={t("home.startLinks")}>
            <LoginTrigger className="home-button home-button-primary">{t("nav.connect")}</LoginTrigger>
            <Link className="home-doc-link" href="/guides/monero-payment-api-webhooks">{t("home.readApiGuide")}</Link>
          </div>
        </div>
        <div className="home-deploy">
          <h3>{t("home.selfHostTitle")}</h3>
          <p>{t("home.selfHostBody")}</p>
          <Link className="home-doc-link" href="/guides/self-hosted-monero-checkout">{t("home.selfHostCta")}</Link>
        </div>
      </section>
    </main>
  );
}
