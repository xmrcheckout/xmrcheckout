import Link from "next/link";

import { getI18n } from "../lib/i18n/server";
import LanguageSwitcher from "./language-switcher";
import SourceLinks from "./source-links";

export default async function SiteFooter({
  dark = false,
  donationsEnabled = false,
}: {
  dark?: boolean;
  donationsEnabled?: boolean;
}) {
  const { t } = await getI18n();

  return (
    <footer className={`site-footer${dark ? " site-footer-dark" : ""}`}>
      <div className="site-footer-copy">
        <p>{t("footer.tagline")}</p>
        <SourceLinks />
      </div>
      <div className="site-footer-actions">
        <LanguageSwitcher />
        {donationsEnabled ? (
          <Link className="donate-link" href="/donate">{t("footer.donate")}</Link>
        ) : null}
      </div>
    </footer>
  );
}
