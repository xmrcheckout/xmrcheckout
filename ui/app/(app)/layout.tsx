import type { Metadata } from "next";
import "../(marketing)/marketing.css";
import SiteHeader from "../../components/site-header";
import SiteFooter from "../../components/site-footer";
import { areDonationsEnabled } from "../../lib/donations";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const donationsEnabled = areDonationsEnabled();
  return (
    <div>
      <SiteHeader donationsEnabled={donationsEnabled} isAuthenticated />
      {children}
      <SiteFooter donationsEnabled={donationsEnabled} />
    </div>
  );
}
