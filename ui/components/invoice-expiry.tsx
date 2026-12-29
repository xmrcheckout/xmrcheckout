"use client";

import { useEffect, useRef, useState } from "react";

import { timestampMs, timeRemaining } from "../lib/timestamps";
import { useInvoiceRefresh } from "./invoice-status-auto-refresh";
import { useI18n } from "./i18n-provider";
import Timestamp from "./timestamp";

// Use elapsed browser time from the server's status timestamp rather than the
// device's wall clock. A server-rendered past deadline is already unavailable.
export function useExpiryDeadline(expiresAt?: string | null, retrievedAt?: string, sample = false) {
  const expires = timestampMs(expiresAt);
  const retrieved = timestampMs(retrievedAt);
  const [clock, setClock] = useState<{ retrieved: number | null; now: number } | null>(null);
  useEffect(() => {
    if (expires === null) return;
    const origin = performance.now();
    const start = retrieved ?? Date.now();
    const update = () => setClock({ retrieved, now: start + performance.now() - origin });
    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 250);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [expires, retrieved]);
  const now = clock?.retrieved === retrieved ? clock?.now ?? null : null;
  const past = !sample && expires !== null && (now ?? retrieved ?? 0) >= expires;
  return { now, expires, past };
}

export default function InvoiceExpiry({ expiresAt, retrievedAt, sample = false }: {
  expiresAt: string | null;
  retrievedAt?: string;
  // Sample pages check nothing, so their countdown stops at zero instead of saying the status is being checked.
  sample?: boolean;
}) {
  const { t } = useI18n();
  const { now, expires, past } = useExpiryDeadline(expiresAt, retrievedAt, sample);
  const checkedExpiry = useRef<string | null>(null);
  const refreshState = useInvoiceRefresh();
  const refresh = refreshState?.refresh;

  useEffect(() => {
    if (now === null || !past || !refresh || checkedExpiry.current === expiresAt) return;
    checkedExpiry.current = expiresAt;
    refresh();
  }, [expiresAt, now, past, refresh]);

  return (
    <div className="mt-3 break-words text-sm" data-invoice-expiry>
      <p>{expiresAt ? <>{t("expiry.expires")} <Timestamp value={expiresAt} /></> : t("expiry.none")}</p>
      {expiresAt && expires === null ? <p>{t("expiry.unavailable")}</p> : null}
      {/* A static deadline remains authoritative without JS. Ticks have no live
          region or animation, including with reduced motion enabled. */}
      <p aria-live="off">
        {past
          ? now === null
            ? t("expiry.passedRefresh")
            : refreshState?.error
              ? t("expiry.passedUnavailable")
              : t("expiry.passedChecking")
          : now !== null && expires !== null ? timeRemaining(expires, now, t) : null}
      </p>
      {past ? <p className="mt-1 font-semibold">{t("expiry.doNotSend")}</p> : null}
      {expires !== null ? <noscript>{t("expiry.noscript")}</noscript> : null}
    </div>
  );
}
