"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "./i18n-provider";
import { useInvoiceRefresh } from "./invoice-status-auto-refresh";

type StatusRefreshButtonProps = {
  label?: string;
  className?: string;
};

export default function StatusRefreshButton({
  label,
  className = "",
}: StatusRefreshButtonProps) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const shared = useInvoiceRefresh();
  const [localPending, startTransition] = useTransition();
  const [requested, setRequested] = useState(false);
  const isRefreshing = shared?.pending ?? localPending;

  const handleRefresh = () => {
    setRequested(true);
    if (shared) shared.refresh();
    else startTransition(() => router.refresh());
  };

  const buttonClass = `inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-stroke bg-white/80 px-3 py-1 text-xs font-semibold text-ink transition hover:border-ink/30 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${className}`;
  return (
    <>
    <button
      className={`js-only ${buttonClass}`}
      type="button"
      onClick={handleRefresh}
      disabled={isRefreshing}
      aria-busy={isRefreshing}
    >
      <svg
        aria-hidden="true"
        className={`h-3.5 w-3.5 ${isRefreshing ? "motion-safe:animate-spin" : ""}`}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5" />
        <path d="M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5" />
      </svg>
      {isRefreshing ? t("refresh.refreshing") : label ?? t("refresh.refresh")}
    </button>
    {/* Without JavaScript, reloading the page is the refresh. No icon: Tor
        Browser's "Safest" level blocks SVG, and its empty space would push
        the label off centre. */}
    <noscript>
      <a className={buttonClass} href={pathname}>
        {label ?? t("refresh.refresh")}
      </a>
    </noscript>
    <span className="sr-only" role="status">
      {isRefreshing ? t("refresh.refreshingStatus") : requested ? t("refresh.finished") : ""}
    </span>
    </>
  );
}
