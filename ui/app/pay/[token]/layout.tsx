import type { Metadata } from "next";
import MarketingShell from "../../../components/marketing-shell";
import { isDonationToken } from "../../../lib/donations";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Merchants' links are for their customers: branded, without site navigation.
// The site's own donation link is opened from the site menu, so it keeps the navigation.
export default async function PaymentLinkLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <MarketingShell variant={isDonationToken(token) ? "site" : "checkout"}>{children}</MarketingShell>;
}
