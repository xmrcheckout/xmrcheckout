"use client";

import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  useTransition, type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { useI18n } from "./i18n-provider";
import Timestamp from "./timestamp";
import type { InvoiceStatus } from "../lib/invoice-status";

const RefreshContext = createContext<{
  refresh: () => void;
  pending: boolean;
  retrievedAt: string | null;
  error: boolean;
  intervalMs: number;
  statusMessage: string;
  status?: string;
} | null>(null);

export const useInvoiceRefresh = () => useContext(RefreshContext);

// Without JavaScript the page reloads itself this often while the status can still change.
export const NOSCRIPT_REFRESH_SECONDS = 30;

const checksStopped = (status?: string) => status === "confirmed" || status === "invalid";

type InvoiceStatusAutoRefreshProps = {
  children: ReactNode;
  intervalMs?: number;
  retrievedAt?: string;
  error?: boolean;
  statusMessage?: string;
  status?: InvoiceStatus;
};

export default function InvoiceStatusAutoRefresh({
  children,
  intervalMs = 10000,
  retrievedAt,
  error = false,
  statusMessage = "",
  status,
}: InvoiceStatusAutoRefreshProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const [lastRetrievedAt, setLastRetrievedAt] = useState(retrievedAt ?? null);
  if (retrievedAt && retrievedAt !== lastRetrievedAt) {
    setLastRetrievedAt(retrievedAt);
  }

  const refresh = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    startTransition(() => router.refresh());
  }, [router]);

  useEffect(() => {
    if (!pending) inFlight.current = false;
  }, [pending]);

  useEffect(() => {
    if (checksStopped(status)) return;
    const visibleRefresh = () => { if (document.visibilityState === "visible") refresh(); };
    const interval = setInterval(visibleRefresh, intervalMs);
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visibleRefresh);
    };
  }, [intervalMs, refresh, status]);

  return (
    <RefreshContext.Provider value={{ refresh, pending, retrievedAt: lastRetrievedAt, error, intervalMs, statusMessage, status }}>
      {/* Browsers ignore this when JavaScript runs, so only buyers without it get full reloads. */}
      {checksStopped(status) ? null : <noscript><meta httpEquiv="refresh" content={String(NOSCRIPT_REFRESH_SECONDS)} /></noscript>}
      {children}
    </RefreshContext.Provider>
  );
}

export function InvoiceRefreshFeedback({ className = "mx-auto mb-4 max-w-4xl text-sm text-ink-soft" }: { className?: string }) {
  const state = useInvoiceRefresh();
  const { t } = useI18n();
  const pathname = usePathname();
  if (!state) return null;
  const stopped = checksStopped(state.status);
  const retryClass = "mt-2 min-h-11 rounded-xl border border-stroke px-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink";
  return (
    <div className={className}>
      <p className={stopped ? undefined : "js-only"}>{stopped
        ? t("refresh.stopped")
        : state.status === "expired"
          ? t("refresh.expiredInterval", { seconds: state.intervalMs / 1000 })
          : t("refresh.interval", { seconds: state.intervalMs / 1000 })}</p>
      {stopped ? null : <noscript><p>{t("refresh.noscriptInterval", { seconds: NOSCRIPT_REFRESH_SECONDS })}</p></noscript>}
      <p title={t("refresh.retrievedHint")}>
        {state.retrievedAt ? <>{t("refresh.retrieved")} <Timestamp value={state.retrievedAt} />.</> : t("refresh.notRetrieved")}
      </p>
      <p role="status" aria-live="polite" aria-atomic="true" className={state.error ? "mt-2 text-red-700" : "sr-only"}>
        {state.error ? state.retrievedAt ? t("refresh.errorWithLast") : t("refresh.error") : state.statusMessage}
      </p>
      {state.error ? <>
        <button type="button" className={`js-only ${retryClass}`} onClick={state.refresh} disabled={state.pending} aria-busy={state.pending}>{state.pending ? t("refresh.refreshing") : t("refresh.retry")}</button>
        <noscript><a href={pathname} className={`inline-flex items-center ${retryClass}`}>{t("refresh.retry")}</a></noscript>
      </> : null}
    </div>
  );
}
