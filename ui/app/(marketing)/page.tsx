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
          <p className="home-kicker">{t("home.kicker")}</p>
          <h1 id="home-hero-title">{t("home.title")}</h1>
          <p className="home-lead">
            {t("home.lead")}
          </p>
          <div className="home-actions" role="group" aria-label={t("home.primaryActions")}>
            <Link className="home-button home-button-primary" href="/tour">
              {t("home.exploreDemo")}
            </Link>
            <LoginTrigger className="home-button home-button-secondary">
              {t("nav.connect")}
            </LoginTrigger>
          </div>
          <p className="home-entry-note">
            <strong>{t("home.demoQ")}</strong> {t("home.demoA")}
          </p>
          <p className="home-entry-note">
            <strong>{t("home.readyQ")}</strong> {t("home.readyA")}
          </p>
        </div>

        <InvoiceJourney t={t} />
      </section>

      <section className="home-process home-shots-section" aria-labelledby="home-process-title">
        <div className="home-wallet-copy">
          <p className="home-kicker">{t("home.processKicker")}</p>
          <h2 id="home-process-title">{t("home.processTitle")}</h2>
          <ol className="home-facts">
            <li><span>01</span><div><h3>{t("home.step1")}</h3><p>{t("home.step1Body")}</p></div></li>
            <li><span>02</span><div><h3>{t("home.step2")}</h3><p>{t("home.step2Body")}</p></div></li>
            <li><span>03</span><div><h3>{t("home.step3")}</h3><p>{t("home.step3Body")}</p></div></li>
          </ol>
        </div>
        {/* A sample invoice's buyer page (English only) with a fake address; retake with local/homepage_screenshots.cjs. */}
        <div className="home-shots">
          <Image
            src="/home/checkout-payment.png"
            alt={t("home.checkoutPaymentAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
          <Image
            src="/home/checkout-qr.png"
            alt={t("home.checkoutQrAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
        </div>
      </section>

      <section className="home-wallet home-shots-section" aria-labelledby="home-terminal-title">
        <div className="home-wallet-copy">
          <p className="home-kicker">{t("home.terminalKicker")}</p>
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
          <Image
            src="/home/terminal-till.png"
            alt={t("home.terminalTillAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
          <Image
            src="/home/terminal-payment.png"
            alt={t("home.terminalPaymentAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
        </div>
      </section>

      <section className="home-wallet home-shots-section" aria-labelledby="home-wallet-title">
        <div className="home-wallet-copy">
          <p className="home-kicker">{t("home.walletKicker")}</p>
          <h2 id="home-wallet-title">{t("home.walletTitle")}</h2>
          <p>{t("home.walletBody")}</p>
          <ul className="home-facts">
            <li><h3>{t("home.walletReceives")}</h3><p>{t("home.walletReceivesBody")}</p></li>
            <li><h3>{t("home.viewOnly")}</h3><p>{t("home.viewOnlyBody")}</p></li>
            <li><h3>{t("home.target")}</h3><p>{t("home.targetBody")}</p></li>
          </ul>
        </div>
        {/* The empty wallet connection form and the demo tour's invoice list (English only); retake with local/homepage_screenshots.cjs. */}
        <div className="home-shots">
          <Image
            src="/home/wallet-connect.png"
            alt={t("home.walletConnectAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
          <Image
            src="/home/wallet-invoices.png"
            alt={t("home.walletInvoicesAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
        </div>
      </section>

      <section className="home-wallet home-shots-section" aria-labelledby="home-links-title">
        <div className="home-wallet-copy">
          <p className="home-kicker">{t("home.linksKicker")}</p>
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
          <Image
            src="/home/links-button.png"
            alt={t("home.linksButtonAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
          <Image
            src="/home/links-page.png"
            alt={t("home.linksPageAlt")}
            width={780}
            height={1560}
            sizes="(max-width: 720px) 44vw, 270px"
          />
        </div>
      </section>

      <section className="home-integration" aria-labelledby="home-integration-title">
        <div>
          <p className="home-kicker">{t("home.startKicker")}</p>
          <h2 id="home-integration-title">{t("home.startTitle")}</h2>
          <p>{t("home.startBody")}</p>
          <div className="home-actions" role="group" aria-label={t("home.startLinks")}>
            <LoginTrigger className="home-button home-button-primary">{t("nav.connect")}</LoginTrigger>
            <Link className="home-doc-link" href="/guides/monero-payment-api-webhooks">{t("home.readApiGuide")}</Link>
          </div>
        </div>
        <div className="home-wallet-table">
          <div><h3>{t("home.selfHostTitle")}</h3><p>{t("home.selfHostBody")}</p><Link className="home-doc-link" href="/guides/self-hosted-monero-checkout">{t("home.selfHostCta")}</Link></div>
        </div>
      </section>
    </main>
  );
}
