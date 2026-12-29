"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import QRCode from "qrcode";
import { formatFiatAmount, formatXmrAmount } from "../lib/formatting";
import { useI18n } from "./i18n-provider";
import Link from "next/link";
import LanguageSwitcher from "./language-switcher";
import { demoRates } from "../lib/simulated-invoice";
import { isMainnetWalletRequired, newAccountLimitMessage } from "../lib/wallet-connection";
import CopyIconButton from "./copy-icon-button";
import Timestamp from "./timestamp";
import { invoiceStatusLabel, invoiceStatuses, type InvoiceStatus } from "../lib/invoice-status";

type TerminalStatus = {
  id?: string;
  name: string; default_currency: string; confirmation_target: number; expiry_minutes: number;
  currencies: string[]; available_addresses: number; low_addresses: boolean;
};
type Sale = {
  id: string; address: string; amount_xmr: string; amount_paid_xmr: string | null; amount_remaining_xmr: string | null;
  status: InvoiceStatus;
  confirmation_target: number; confirmations: number; expires_at: string | null; note: string | null; created_at?: string;
  quote?: { fiat_amount: string; fiat_currency: string } | null; invoice_url: string;
};

const STORAGE_KEY = "xmrcheckout_terminal_key";
const POLL_MS = 2000;
const REQUEST_TIMEOUT_MS = 10_000;
const openStatuses = ["pending", "partially_paid", "payment_detected"];
type SavedSale = { id: string; demoSale?: Sale };

function savedSaleStorageKey(terminalId: string) {
  return `xmrcheckout_terminal_sales:${terminalId}`;
}

function readSavedSales(terminalId: string): SavedSale[] {
  try {
    const ids: unknown = JSON.parse(window.sessionStorage.getItem(savedSaleStorageKey(terminalId)) ?? "[]");
    if (Array.isArray(ids)) return [...new Set(ids.filter(id => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))].map(id => ({ id }));
  } catch { /* The till still works when browser storage is unavailable. */ }
  return [];
}

function isSale(data: Partial<Sale> | null): data is Sale {
  return Boolean(data && typeof data.id === "string" && typeof data.address === "string"
    && typeof data.amount_xmr === "string" && data.status && invoiceStatuses.includes(data.status)
    && (data.expires_at === null || (typeof data.expires_at === "string" && Number.isFinite(Date.parse(data.expires_at))))
    && typeof data.confirmation_target === "number");
}
// The reconciler still records payments that arrive just after expiry; keep the till listening briefly.
const LATE_PAYMENT_WATCH_MS = 10 * 60 * 1000;
// Sample settings for the public demo till; nothing here reaches the API.
const DEMO_TERMINAL: TerminalStatus = {
  name: "", default_currency: "EUR", confirmation_target: 1, expiry_minutes: 15,
  currencies: ["XMR", ...Object.keys(demoRates)], available_addresses: 50, low_addresses: false,
};
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];
const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const button = `min-h-11 rounded-xl border border-stroke px-4 py-2 text-sm font-semibold disabled:opacity-60 ${focus}`;
const primary = "border-ink bg-ink text-cream hover:bg-ink-soft";

function DemoControls({ steps, label, onSelect }: {
  steps: [InvoiceStatus, string][];
  label: string;
  onSelect: (status: InvoiceStatus) => void;
}) {
  return (
    <div className="flex flex-wrap justify-center gap-2" role="group" aria-label={label}>
      {steps.map(([status, title]) => <button key={status} type="button" onClick={() => onSelect(status)} className={button}>{title}</button>)}
    </div>
  );
}

function readStoredKey(): string | null {
  try { return window.localStorage.getItem(STORAGE_KEY); } catch { return null; }
}
function storeKey(value: string) {
  try { window.localStorage.setItem(STORAGE_KEY, value); } catch { /* storage unavailable */ }
}
function initialKey(): string | null {
  const match = window.location.hash.match(/k=([A-Za-z0-9_-]+)/);
  if (match) storeKey(match[1]);
  return match?.[1] ?? readStoredKey();
}
function moneroUri(address: string, amount: string) {
  return `monero:${address}?${new URLSearchParams({ tx_amount: formatXmrAmount(amount) }).toString()}`;
}
function newAttemptKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs a secure context; plain-HTTP self-hosted installs fall back to getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function decimalsFor(currency: string) {
  return currency === "XMR" ? 12 : currency === "JPY" || currency === "KRW" ? 0 : 2;
}

function demoSale(id: number, amount: string, currency: string, note: string): Sale {
  const rate = demoRates[currency];
  return {
    id: `demo-${id}`, address: "", amount_xmr: rate ? (Number(amount) / rate).toFixed(6) : amount,
    amount_paid_xmr: null, amount_remaining_xmr: null, status: "pending",
    confirmation_target: DEMO_TERMINAL.confirmation_target, confirmations: 0,
    created_at: new Date().toISOString(), expires_at: new Date(Date.now() + DEMO_TERMINAL.expiry_minutes * 60000).toISOString(),
    note: note || null, quote: rate ? { fiat_amount: amount, fiat_currency: currency } : null, invoice_url: "",
  };
}

function SavedSalesList({ items, loadSale, resume, disabled }: {
  items: SavedSale[];
  loadSale: (id: string) => Promise<Sale | null>;
  resume: (item: SavedSale) => void;
  disabled: boolean;
}) {
  const { locale, t } = useI18n();
  const [details, setDetails] = useState<Record<string, { sale: Sale; retrievedAt: string } | null>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      // Fetch sequentially so recovering a long list does not overwhelm the till connection.
      for (const item of items) {
        if (item.demoSale) continue;
        let current: Sale | null = null;
        try { current = await loadSale(item.id); } catch { /* The cashier can retry or resume the sale. */ }
        if (!active) return;
        const detail = current ? { sale: current, retrievedAt: new Date().toISOString() } : null;
        setDetails(previous => ({ ...previous, [item.id]: detail }));
      }
    }
    void load();
    return () => { active = false; };
  }, [items, loadSale, attempt]);

  return <section className="grid min-w-0 gap-2 border-t border-stroke pt-3" aria-labelledby="terminal-saved-sales">
    <h2 id="terminal-saved-sales" className="font-semibold">{t("terminal.savedSales")}</h2>
    <ul className="grid gap-2">
      {items.map(item => {
        const detail = details[item.id];
        const current = item.demoSale ?? detail?.sale;
        return <li key={item.id} className="grid min-w-0 gap-2 rounded-xl border border-stroke p-3">
          {current ? <div id={`saved-sale-${item.id}`} className="grid min-w-0 gap-1 text-sm">
            <p className="font-semibold break-words">{formatXmrAmount(current.amount_xmr)} XMR{current.quote ? ` (${formatFiatAmount(current.quote.fiat_amount, current.quote.fiat_currency, locale)})` : ""}</p>
            {current.note && <p className="[overflow-wrap:anywhere]">{current.note}</p>}
            <p>{invoiceStatusLabel(current.status, current.amount_paid_xmr, current.amount_remaining_xmr, t)}</p>
            {current.created_at && <p className="text-xs text-ink-soft">{t("checkout.created")} <Timestamp value={current.created_at} /></p>}
            {detail && <p className="text-xs text-ink-soft">{t("refresh.retrieved")} <Timestamp value={detail.retrievedAt} /></p>}
          </div> : <p className="text-sm text-ink-soft" role="status">{t(detail === null ? "checkout.loadFailed" : "refresh.refreshingStatus")}</p>}
          <p className="break-all font-mono text-xs text-ink-soft">{item.id}</p>
          <button type="button" disabled={disabled} onClick={() => resume(item)} className={`w-full ${button}`} aria-label={`${t("terminal.resumeSale")} ${item.id}`} aria-describedby={current ? `saved-sale-${item.id}` : undefined}>
            {t("terminal.resumeSale")}
          </button>
        </li>;
      })}
    </ul>
    {items.some(item => !item.demoSale && details[item.id] === null) && <button type="button" disabled={disabled} className={button} onClick={() => { setDetails({}); setAttempt(current => current + 1); }}>{t("refresh.retry")}</button>}
  </section>;
}

function errorDetail(data: unknown, fallback: string) {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string") return detail[0].msg.replace(/^Value error, /, "");
  return fallback;
}

export default function TerminalScreen({ demo = false }: { demo?: boolean }) {
  const { locale, t } = useI18n();
  const [key] = useState(() => demo ? null : initialKey());
  const [terminal, setTerminal] = useState<TerminalStatus | null>(() => demo ? { ...DEMO_TERMINAL, name: t("terminal.demoName") } : null);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const [settingsError, setSettingsError] = useState("");
  const [fatal, setFatal] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(demo ? DEMO_TERMINAL.default_currency : "XMR");
  const [note, setNote] = useState("");
  const [sale, setSale] = useState<Sale | null>(null);
  const [savedSales, setSavedSales] = useState<SavedSale[]>([]);
  const [qrImage, setQrImage] = useState<{ uri: string; url: string | null } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  const [retrievedAt, setRetrievedAt] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const attempt = useRef<string | null>(null);
  const mutation = useRef(false);
  const saleRequest = useRef<AbortController | null>(null);
  const storageTerminal = useRef<string | null>(null);
  const saved = useRef<SavedSale[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const demoSequence = useRef(0);

  const updateSaved = useCallback((next: SavedSale[]) => {
    saved.current = next;
    setSavedSales(next);
    if (!storageTerminal.current) return;
    try {
      window.sessionStorage.setItem(savedSaleStorageKey(storageTerminal.current), JSON.stringify(next.map(item => item.id)));
    } catch { /* Keep recovery available in this mounted screen. */ }
  }, []);

  const forgetSale = useCallback((id: string) => {
    if (saved.current.some(item => item.id === id)) updateSaved(saved.current.filter(item => item.id !== id));
  }, [updateSaved]);

  const call = useCallback(async (path: string, init: RequestInit = {}) => {
    const controller = init.signal ? null : new AbortController();
    const timeout = controller ? window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : undefined;
    const signal = init.signal ?? controller?.signal;
    try {
      const response = await fetch(`/api/core/terminal${path}`, {
        ...init, cache: "no-store", signal,
        headers: { Authorization: `Terminal ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      });
      const data = await response.json().catch(() => null);
      if ((response.status === 401 || response.status === 403) && !signal?.aborted) {
        setFatal(errorDetail(data, t("terminal.linkInvalid")));
        throw new Error("unauthorized");
      }
      return { response, data };
    } finally {
      window.clearTimeout(timeout);
    }
  }, [key, t]);

  const loadSavedSale = useCallback(async (id: string) => {
    const { response, data } = await call(`/invoices/${encodeURIComponent(id)}`);
    return response.ok && isSale(data) && data.id === id ? data : null;
  }, [call]);

  // The key stays out of the address bar after opening the terminal link.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort("timeout"), REQUEST_TIMEOUT_MS);
    let active = true;
    async function loadSettings() {
      try {
        const { response, data } = await call("/status", { signal: controller.signal });
        if (!active) return;
        if (!response.ok || !Array.isArray(data?.currencies) || typeof data.default_currency !== "string") {
          setSettingsError(errorDetail(data, t("terminal.settingsUnavailable")));
          return;
        }
        setTerminal(data);
        setSettingsError("");
        if (storageTerminal.current !== data.id) {
          storageTerminal.current = typeof data.id === "string" ? data.id : null;
          if (storageTerminal.current) {
            saved.current = readSavedSales(storageTerminal.current);
            setSavedSales(saved.current);
          }
          setCurrency(data.default_currency);
        } else {
          setCurrency(current => data.currencies.includes(current) ? current : data.default_currency);
        }
      } catch (exc) {
        if (active && (exc as Error).message !== "unauthorized") setSettingsError(t("terminal.unreachable"));
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void loadSettings();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [call, key, settingsAttempt, t]);

  const applySale = useCallback((current: Sale) => {
    const time = Date.now();
    setSale(current);
    setNow(time);
    setStatusUnavailable(false);
    setRetrievedAt(demo ? null : new Date(time).toISOString());
    if (current.status === "confirmed" || current.status === "invalid") forgetSale(current.id);
  }, [demo, forgetSale]);

  const stopSaleCheck = useCallback(() => {
    const current = saleRequest.current;
    if (current) {
      saleRequest.current = null;
      current.abort();
      setChecking(false);
    }
  }, []);

  const checkSale = useCallback(async (id: string, restore = false) => {
    if (saleRequest.current || mutation.current) return;
    const controller = new AbortController();
    saleRequest.current = controller;
    setChecking(true);
    if (restore) setError("");
    const timeout = window.setTimeout(() => controller.abort("timeout"), REQUEST_TIMEOUT_MS);
    try {
      const { response, data } = await call(`/invoices/${encodeURIComponent(id)}`, { signal: controller.signal });
      if (saleRequest.current !== controller) return;
      if (response.ok && isSale(data) && data.id === id) {
        if (restore) focusHeading.current = true;
        applySale(data);
      } else if (restore) {
        if (response.status === 404) forgetSale(id);
        setError(t("checkout.loadFailed"));
      } else {
        setStatusUnavailable(true);
      }
    } catch (exc) {
      if (saleRequest.current !== controller || (exc as Error).message === "unauthorized") return;
      if (restore) setError(t("checkout.loadFailed"));
      else setStatusUnavailable(true);
    } finally {
      window.clearTimeout(timeout);
      if (saleRequest.current === controller) {
        saleRequest.current = null;
        setChecking(false);
      }
    }
  }, [applySale, call, forgetSale, t]);

  const expiryTime = sale?.expires_at ? Date.parse(sale.expires_at) : null;
  const watchingLate = Boolean(sale && !demo && sale.status === "expired" && expiryTime !== null && now < expiryTime + LATE_PAYMENT_WATCH_MS);
  const open = Boolean(sale && (openStatuses.includes(sale.status) || watchingLate));
  const watchedId = open ? sale?.id : undefined;
  useEffect(() => {
    if (!watchedId) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (!demo) void checkSale(watchedId);
    }, POLL_MS);
    return () => { window.clearInterval(timer); stopSaleCheck(); };
  }, [checkSale, demo, stopSaleCheck, watchedId]);
  useEffect(() => stopSaleCheck, [stopSaleCheck]);

  const deadlinePassed = Boolean(sale && ["pending", "partially_paid"].includes(sale.status) && expiryTime !== null && now >= expiryTime);
  const paymentPaused = !demo && (statusUnavailable || deadlinePassed);
  const due = sale?.status === "partially_paid" ? sale.amount_remaining_xmr || sale.amount_xmr : sale?.amount_xmr;
  const payable = Boolean(sale && ["pending", "partially_paid"].includes(sale.status) && !paymentPaused);
  const dueUri = sale && due && payable && !demo ? moneroUri(sale.address, due) : null;
  useEffect(() => {
    if (!dueUri) return;
    let active = true;
    QRCode.toDataURL(dueUri, { margin: 1, width: 640, errorCorrectionLevel: "M" })
      .then(url => { if (active) setQrImage({ uri: dueUri, url }); })
      .catch(() => { if (active) setQrImage({ uri: dueUri, url: null }); });
    return () => { active = false; };
  }, [dueUri]);
  const currentQr = qrImage?.uri === dueUri ? qrImage : null;

  useEffect(() => {
    if (!focusHeading.current || !heading.current) return;
    focusHeading.current = false;
    heading.current.focus();
  });

  function press(value: string) {
    if (busy || checking || mutation.current) return;
    setError("");
    attempt.current = null;
    if (value === "⌫") {
      setAmount(current => current.slice(0, -1));
      return;
    }
    setAmount(current => {
      const next = value === "." ? (current.includes(".") ? current : (current || "0") + ".") : current === "0" ? value : current + value;
      const [whole, fraction = ""] = next.split(".");
      if (whole.length > 7 || fraction.length > decimalsFor(currency) || (value === "." && decimalsFor(currency) === 0)) return current;
      return next;
    });
  }

  async function charge() {
    if (!terminal || mutation.current || saleRequest.current) return;
    if (!amount || Number(amount) <= 0) return setError(t("terminal.enterAmount"));
    const value = amount.replace(/\.$/, "");
    if (demo) {
      focusHeading.current = true;
      applySale(demoSale(++demoSequence.current, value, currency, note));
      return;
    }
    mutation.current = true;
    setBusy(true);
    setError("");
    attempt.current ??= newAttemptKey();
    try {
      const { response, data } = await call("/invoices", {
        method: "POST", headers: { "Idempotency-Key": attempt.current },
        body: JSON.stringify({ amount: value, currency, note }),
      });
      if (response.ok) {
        if (!isSale(data)) throw new Error("invalid sale response");
        attempt.current = null;
        updateSaved([{ id: data.id }, ...saved.current.filter(item => item.id !== data.id)]);
        focusHeading.current = true;
        applySale(data);
      } else {
        // A server error can arrive after creation. Retain the retry key in that case.
        if (response.status < 500) attempt.current = null;
        if (isMainnetWalletRequired(response)) setError(t("common.mainnetWalletRequired"));
        else setError(newAccountLimitMessage(response, t) ?? errorDetail(data, t("terminal.createFailed")));
      }
    } catch (exc) {
      if ((exc as Error).message !== "unauthorized") setError(t("terminal.connectionLostCharge"));
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  function handleKeypad(event: KeyboardEvent<HTMLDivElement>) {
    if (!terminal || busy || checking || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    const value = /^[0-9]$/.test(event.key) ? event.key
      : [".", ",", "Decimal"].includes(event.key) ? "."
      : event.key === "Backspace" ? "⌫" : null;
    if (value) {
      event.preventDefault();
      press(value);
    } else if (event.key === "Enter" && event.target === event.currentTarget) {
      event.preventDefault();
      void charge();
    }
  }

  function retrySettings() {
    setSettingsError("");
    setSettingsAttempt(current => current + 1);
  }

  function resetSale() {
    stopSaleCheck();
    setChecking(false);
    focusHeading.current = true;
    setSale(null);
    setAmount("");
    setNote("");
    setError("");
    attempt.current = null;
  }

  function newSale() {
    if (sale && demo && open) updateSaved([{ id: sale.id, demoSale: sale }, ...saved.current.filter(item => item.id !== sale.id)]);
    if (sale && !open) forgetSale(sale.id);
    resetSale();
    if (!demo) retrySettings();
  }

  async function cancel() {
    if (!sale || mutation.current || paymentPaused) return;
    if (demo) {
      forgetSale(sale.id);
      resetSale();
      return;
    }
    stopSaleCheck();
    setChecking(false);
    mutation.current = true;
    setBusy(true);
    let refresh = false;
    try {
      const { response, data } = await call(`/invoices/${encodeURIComponent(sale.id)}/cancel`, { method: "POST" });
      if (response.ok) {
        forgetSale(sale.id);
        newSale();
      } else {
        setError(errorDetail(data, t("terminal.cancelFailed")));
        refresh = true;
      }
    } catch (exc) {
      if ((exc as Error).message !== "unauthorized") {
        setError(t("terminal.connectionLost"));
        refresh = true;
      }
    } finally {
      mutation.current = false;
      setBusy(false);
      if (refresh) void checkSale(sale.id);
    }
  }

  function resume(item: SavedSale) {
    if (item.demoSale) {
      focusHeading.current = true;
      setError("");
      applySale(item.demoSale);
    } else {
      void checkSale(item.id, true);
    }
  }

  function simulate(status: Sale["status"]) {
    if (sale) {
      focusHeading.current = true;
      applySale({ ...sale, status, confirmations: status === "confirmed" ? sale.confirmation_target : 0 });
    }
  }

  const retryStatus = sale && <button type="button" className={`${button} ${primary}`} disabled={checking || busy} onClick={() => void checkSale(sale.id)}>{checking ? t("refresh.refreshing") : t("refresh.retry")}</button>;
  const statusNotice = (statusUnavailable || deadlinePassed) && !demo ? (
    <div className="grid justify-items-center gap-2 text-sm">
      <p role="status">{t(statusUnavailable ? (retrievedAt ? "refresh.errorWithLast" : "refresh.error") : checking ? "expiry.passedChecking" : "expiry.passedRefresh")}</p>
      <p>{t(deadlinePassed ? "expiry.doNotSend" : "terminal.waitForStatus")}</p>
      {retryStatus}
    </div>
  ) : null;
  const lastCheck = retrievedAt && <p className="text-sm text-ink-soft">{t("refresh.retrieved")} <Timestamp value={retrievedAt} /></p>;
  const waiting = sale?.status === "payment_detected";
  const confirmed = sale?.status === "confirmed";
  const expired = sale?.status === "expired";
  const invalid = sale?.status === "invalid";
  const fiat = sale?.quote ? formatFiatAmount(sale.quote.fiat_amount, sale.quote.fiat_currency, locale) : null;
  const seconds = expiryTime !== null ? Math.max(0, Math.floor((expiryTime - now) / 1000)) : null;
  const remaining = sale?.status === "partially_paid";
  const unavailable = !demo && (!key || fatal);
  const stateHeading = unavailable ? t("terminal.unavailable") : !sale ? terminal?.name ?? t("terminal.title")
    : paymentPaused ? t("checkout.statusUnavailable")
    : waiting || (confirmed && sale.confirmation_target === 0) ? t("terminal.seen")
    : confirmed ? t("invoicePage.timelineConfirmed") : invalid ? t("terminal.invalid")
    : expired ? t("terminal.expired") : t("invoiceStatus.pending");
  const announcement = waiting && sale && !paymentPaused
    ? t("terminal.waiting", { confirmations: sale.confirmations, target: sale.confirmation_target })
    : sale && !paymentPaused ? stateHeading : "";

  return (
    <main id="main-content" tabIndex={-1} className={`flex min-h-dvh min-w-0 flex-col items-center justify-center px-4 py-6 text-ink ${confirmed ? "bg-emerald-50" : "bg-cream"}`}>
      {demo && <div className="mb-6 grid w-full min-w-0 max-w-md justify-items-center gap-2 rounded-xl border border-stroke bg-sand px-4 py-3 text-center text-sm text-ink-soft">
        <p className="font-semibold text-ink">{t("demo.simulatedNoPayment")}</p>
        <Link className="min-h-11 py-2 font-semibold underline underline-offset-4" href="/demo?tab=terminals">{t("terminal.demoBack")}</Link>
      </div>}
      <p role="status" className="sr-only">{announcement}</p>
      {unavailable ? (
        <div className="w-full max-w-md text-center">
          <h1 ref={heading} tabIndex={-1} className="font-sans text-3xl font-semibold">{stateHeading}</h1>
          <p className="mt-4" role="alert">{fatal || t("terminal.openFromDashboard")}</p>
        </div>
      ) : sale ? (
        <div className="grid w-full min-w-0 max-w-md justify-items-center gap-4 break-words text-center [grid-template-columns:minmax(0,1fr)]">
          {(waiting || confirmed) && <p className={`grid size-28 max-w-full place-items-center rounded-full text-6xl ${waiting ? "bg-amber-100 text-amber-800" : "bg-emerald-600 text-white"}`} aria-hidden="true">{waiting ? "…" : "✓"}</p>}
          <h1 ref={heading} tabIndex={-1} className={`font-sans font-semibold ${payable ? "text-lg" : "text-3xl"}`}>{stateHeading}</h1>
          {payable && <p className="text-sm text-ink-soft">{terminal?.name} | {t("pay.scan")}</p>}
          {!expired && !invalid && <p className={`font-mono font-semibold ${waiting || confirmed ? "text-xl" : "text-[clamp(0.875rem,5vw,2.25rem)]"}`}>
            <span className="whitespace-nowrap">{formatXmrAmount(due ?? sale.amount_xmr)}</span> XMR{(waiting || confirmed) && fiat ? ` (${fiat})` : ""}
          </p>}
          {statusNotice}
          {lastCheck}
          {waiting && !statusUnavailable && <p>{t("terminal.waiting", { confirmations: sale.confirmations, target: sale.confirmation_target })}</p>}
          {confirmed && sale.confirmation_target === 0 && <p className="text-sm text-ink-soft">
            {sale.confirmations > 0 ? t("pay.targetReached") : t("terminal.notInBlock")}
          </p>}
          {(expired || invalid) && !statusUnavailable && <p>{sale.amount_paid_xmr && Number(sale.amount_paid_xmr) > 0
            ? t("terminal.receivedCheck", { amount: formatXmrAmount(sale.amount_paid_xmr) }) : t("terminal.noPayment")}</p>}
          {watchingLate && !statusUnavailable && <p className="text-sm text-ink-soft">{t("terminal.stillWatching")}</p>}
          {payable && <>
            {remaining ? <p className="font-semibold text-amber-800">{t("terminal.partial")}</p> : fiat ? <p className="text-lg text-ink-soft">{t("pay.merchantPrice", { price: fiat })}</p> : null}
            {demo ? <div className="grid aspect-square w-full max-w-[360px] place-items-center rounded-2xl border-2 border-dashed border-stroke bg-white p-6 text-sm">{t("demo.qrPlaceholder")}</div>
              : currentQr?.url ? <Image src={currentQr.url} alt={t("terminal.qrAlt", { amount: formatXmrAmount(due ?? sale.amount_xmr) })} width={320} height={320} unoptimized className="w-full max-w-[min(80vw,360px)] rounded-2xl bg-white p-3" />
              : currentQr ? <p role="status" className="text-sm text-ink-soft">{t("pay.qrFailed")}</p>
              : <div aria-hidden="true" className="aspect-square w-full max-w-[360px] rounded-2xl bg-sand motion-safe:animate-pulse" />}
            {!demo && <div className="flex w-full min-w-0 items-center gap-2">
              <p className="min-w-0 flex-1 select-all break-all rounded-xl bg-white px-3 py-2 text-left font-mono text-xs">{sale.address}</p>
              <CopyIconButton value={sale.address} label={t("pay.copyAddress")} />
            </div>}
            <p className="text-sm text-ink-soft">{seconds !== null && Number.isFinite(seconds) ? t("terminal.expiresIn", { time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` }) : null}{!demo ? <>{seconds !== null && Number.isFinite(seconds) ? " | " : ""}{t("terminal.watching")}</> : null}</p>
            {demo && <DemoControls label={t("demo.previewState")} onSelect={simulate} steps={[["payment_detected", t("terminal.demoSimulateSeen")], ["confirmed", t("terminal.demoSimulateConfirmed")], ["expired", t("terminal.demoSimulateExpired")]]} />}
          </>}
          {waiting && demo && <DemoControls label={t("demo.previewState")} onSelect={simulate} steps={[["confirmed", t("terminal.demoSimulateConfirmed")]]} />}
          {sale.note && <p className="text-ink-soft [overflow-wrap:anywhere]">{sale.note}</p>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
          {waiting || confirmed || expired || invalid || paymentPaused
            ? <button type="button" onClick={newSale} className={paymentPaused ? button : `min-h-14 w-full rounded-xl border px-4 py-2 text-lg font-semibold ${primary} ${focus}`}>{t("terminal.newSale")}</button>
            : <button type="button" onClick={cancel} disabled={busy || remaining} aria-describedby={remaining ? "terminal-cancel-partial" : undefined} className={`w-full ${button}`}>{t("terminal.cancel")}</button>}
          {remaining && !paymentPaused && <p id="terminal-cancel-partial" className="text-sm text-ink-soft">{t("terminal.cancelPartial")}</p>}
        </div>
      ) : (
        <div className="grid w-full min-w-0 max-w-sm gap-4 [grid-template-columns:minmax(0,1fr)]">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <h1 ref={heading} tabIndex={-1} className="min-w-0 font-sans text-lg font-semibold [overflow-wrap:anywhere]">{stateHeading}</h1>
            {terminal && <select aria-label={t("paymentLink.currency")} value={currency} disabled={busy || checking} onChange={event => { setCurrency(event.target.value); setAmount(""); attempt.current = null; }} className="min-h-11 max-w-full rounded-xl border border-stroke bg-white px-3 disabled:opacity-60">
              {terminal.currencies.map(code => <option key={code}>{code}</option>)}
            </select>}
          </div>
          {settingsError ? <div className="grid justify-items-start gap-2 text-sm">
            <p role="alert">{settingsError}</p><button type="button" className={`${button} ${primary}`} onClick={retrySettings}>{t("refresh.retry")}</button>
          </div> : !terminal ? <p role="status">{t("refresh.refreshingStatus")}</p> : null}
          {terminal?.low_addresses && <p role="status" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">{t("terminal.lowAddresses", { count: terminal.available_addresses })}</p>}
          <div className={`grid min-w-0 gap-3 rounded-xl ${focus}`} role="group" tabIndex={0} aria-label={t("pay.invoiceAmount")} onKeyDown={handleKeypad}>
            <output className="block rounded-2xl bg-white p-4 text-right font-mono text-[clamp(0.875rem,5vw,3rem)] font-semibold"><span className="whitespace-nowrap">{amount || "0"}</span><span className="ml-2 text-xl text-ink-soft">{currency}</span></output>
            <div className="grid grid-cols-3 gap-3">
              {KEYS.map(value => <button key={value} type="button" disabled={busy || checking} onClick={() => press(value)} aria-label={value === "⌫" ? t("terminal.delete") : value} className="min-h-16 rounded-2xl border border-stroke bg-white text-2xl font-semibold active:bg-stroke disabled:opacity-60">{value}</button>)}
            </div>
          </div>
          <label className="grid min-w-0 gap-1 text-sm">{t("terminal.note")}<input value={note} maxLength={200} disabled={busy || checking} onChange={event => { setNote(event.target.value); attempt.current = null; }} className="min-h-11 min-w-0 w-full rounded-xl border border-stroke bg-white px-3 text-base placeholder:text-ink-soft disabled:opacity-60" placeholder={t("terminal.notePlaceholder")} /></label>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button type="button" onClick={charge} disabled={busy || checking || !terminal} aria-busy={busy} className="min-h-16 rounded-xl bg-ink text-xl font-semibold text-cream disabled:opacity-60">{busy ? t("terminal.creating") : t("terminal.charge")}</button>
          {currency !== "XMR" && <p className="text-center text-xs text-ink-soft">{t("terminal.conversionNote", { currency })}</p>}
          {savedSales.length > 0 && <SavedSalesList items={savedSales} loadSale={loadSavedSale} resume={resume} disabled={busy || checking} />}
          <LanguageSwitcher className="mx-auto min-w-0 text-ink-soft" />
        </div>
      )}
    </main>
  );
}
