import { Suspense } from "react";
import { cookies } from "next/headers";

import "../app/(marketing)/marketing.css";
import LoginModal from "./login-modal";
import SiteHeader from "./site-header";
import SiteFooter from "./site-footer";
import { areDonationsEnabled } from "../lib/donations";

export default async function MarketingShell({
  children,
  variant = "site",
}: {
  children: React.ReactNode;
  // "checkout" pages are for the merchant's customers: keep the branding,
  // but no site navigation, wallet connection or donation prompts.
  variant?: "site" | "checkout" | "compact";
}) {
  const cookieStore = await cookies();
  const apiKey = cookieStore.get("xmrcheckout_api_key")?.value;
  const isAuthenticated = Boolean(apiKey);
  const isCheckout = variant !== "site";
  const donationsEnabled = !isCheckout && areDonationsEnabled();
  return (
    <div className={`marketing-shell${variant === "compact" ? " checkout-compact" : ""}`}>
      <SiteHeader
        donationsEnabled={donationsEnabled}
        isAuthenticated={isAuthenticated}
        includeTour
        minimal={isCheckout}
      />

      {children}

      {isCheckout ? null : (
        <Suspense fallback={null}>
          <LoginModal />
        </Suspense>
      )}

      <SiteFooter dark donationsEnabled={donationsEnabled} />
    </div>
  );
}
