"use client";

import { invoiceContext, invoiceSourceFilters, invoiceSourceLabel, matchesInvoiceSource, type InvoiceSourceFilter } from "../lib/invoice-display";

import SimulatedCheckoutPreview from "./simulated-checkout-preview";
import DiagnosticReference from "./diagnostic-reference";
import PendingSubmitButton from "./pending-submit-button";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useFormState } from "react-dom";
import { useRouter } from "next/navigation";
import { formatUsdAmount, formatXmrAmount } from "../lib/formatting";
import { timestampMs, utcTimestamp } from "../lib/timestamps";
import type { MessageKey, T } from "../lib/i18n/types";
import { useI18n } from "./i18n-provider";
import { rich } from "../lib/i18n/rich";
import {
  hasPartialAmount,
  invoiceStatusLabel,
  invoiceStatusName,
  invoiceStatusTones,
  type InvoiceStatus,
} from "../lib/invoice-status";
import { useXmrUsdRate } from "../lib/use-xmr-usd-rate";
import { useXmrFiatRate } from "../lib/use-xmr-fiat-rate";
import { useBrowserOrigin } from "../lib/use-browser-origin";
import {
  FIAT_CURRENCY_SUGGESTIONS,
  getCurrencyFlag,
} from "../lib/fiat-currencies";
import AccessibleDialog from "./accessible-dialog";
import InvoiceTransactionsDialog from "./invoice-transactions-dialog";
import StatusBadge, { type StatusTone } from "./status-badge";
import StatusRefreshButton from "./status-refresh-button";
import { InvoiceRefreshFeedback, useInvoiceRefresh } from "./invoice-status-auto-refresh";
import { demoInvoiceHref } from "../lib/demo-links";
import { demoRates } from "../lib/simulated-invoice";

import {
  createInvoiceAction,
  createInvoiceTourAction,
  archiveInvoiceAction,
  archiveInvoiceTourAction,
  type ArchiveInvoiceState,
  type InvoiceState,
} from "../app/(app)/dashboard/actions";

type InvoiceItem = {
  id: string;
  address: string;
  subaddress_index?: number | null;
  amount_xmr: string;
  amount_paid_xmr?: string | null;
  amount_remaining_xmr?: string | null;
  status: InvoiceStatus;
  confirmation_target: number;
  confirmations?: number | null;
  paid_after_expiry?: boolean;
  paid_after_expiry_at?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
  archived_at: string | null;
  detected_at: string | null;
  confirmed_at: string | null;
  expires_at: string | null;
};

type InvoicePanelProps = {
  mode?: "live" | "tour";
  basePath?: string;
  activeInvoices: InvoiceItem[];
  includeArchived: boolean;
  searchQuery: string;
  statusFilter: InvoiceItem["status"] | "active" | "all";
  sourceFilter?: InvoiceSourceFilter;
  sort: string;
  order: string;
  defaultConfirmationTarget: number;
  page?: number;
  pageSize?: number;
  total?: number;
  unavailable?: boolean;
  // True when the merchant has no invoices at all, not just none matching the filters.
  noInvoicesYet?: boolean;
};

const initialState: InvoiceState = {
  error: null,
  invoiceId: null,
  address: null,
  amount: null,
  recipientName: null,
  description: null,
  subaddressIndex: null,
  warnings: null,
};

const initialArchiveState: ArchiveInvoiceState = {
  error: null,
  success: null,
  archivedId: null,
};

const formatStatus = (invoice: InvoiceItem, t: T) =>
  invoiceStatusLabel(
    invoice.status,
    invoice.amount_paid_xmr,
    invoice.amount_remaining_xmr,
    t,
  );

const formatTimestampFor = (value: string | null, t: T) =>
  value ? utcTimestamp(value, t) : "-";

const invoiceSourceOptionLabels: Record<InvoiceSourceFilter, MessageKey> = {
  all: "dashboard.invoices.filterAll",
  direct: "dashboard.invoices.sourceDirect",
  payment_link: "dashboard.invoices.sourcePaymentLink",
  terminal: "dashboard.invoices.sourceTerminal",
};

const invoiceStatusOptions = (t: T): {
  value: InvoiceItem["status"] | "active" | "all";
  label: string;
}[] => [
  { value: "active", label: t("dashboard.invoices.filterActive") },
  { value: "all", label: t("dashboard.invoices.filterAll") },
  { value: "pending", label: invoiceStatusName("pending", t) },
  { value: "partially_paid", label: invoiceStatusName("partially_paid", t) },
  { value: "payment_detected", label: invoiceStatusName("payment_detected", t) },
  { value: "confirmed", label: invoiceStatusName("confirmed", t) },
  { value: "expired", label: invoiceStatusName("expired", t) },
  { value: "invalid", label: invoiceStatusName("invalid", t) },
];

type CreateInvoiceModalProps = {
  mode: "live" | "tour";
  defaultConfirmationTarget: number;
  onClose: () => void;
};

type CreateInvoiceAction = (
  prevState: InvoiceState,
  formData: FormData,
) => Promise<InvoiceState>;

function CreateInvoiceModal({
  mode,
  defaultConfirmationTarget,
  onClose,
}: CreateInvoiceModalProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const action: CreateInvoiceAction =
    mode === "tour" ? createInvoiceTourAction : createInvoiceAction;
  const [state, formAction] = useFormState(action, initialState);
  const [amount, setAmount] = useState("");
  // When the demo form was submitted; the sample page starts from that moment.
  const [demoPreview, setDemoPreview] = useState<string | null>(null);
  useEffect(() => { if (demoPreview) document.getElementById("demo-ready")?.focus(); }, [demoPreview]);
  const [amountMode, setAmountMode] = useState<"xmr" | "fiat">("xmr");
  const [fiatCurrency, setFiatCurrency] = useState("USD");
  const [confirmationMode, setConfirmationMode] = useState<
    "account_default" | "custom"
  >("account_default");
  const [confirmationTarget, setConfirmationTarget] = useState(
    String(defaultConfirmationTarget ?? 10),
  );
  const [expiryMode, setExpiryMode] = useState<"default" | "custom">("default");
  const [expiresDate, setExpiresDate] = useState("");
  const [expiresTime, setExpiresTime] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [description, setDescription] = useState("");
  const [checkoutContinueUrl, setCheckoutContinueUrl] = useState("");
  const [qrLogoMode, setQrLogoMode] = useState<
    "account_default" | "monero" | "none" | "custom"
  >("account_default");
  const [qrLogoDataUrl, setQrLogoDataUrl] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [copiedPublicInvoiceUrl, setCopiedPublicInvoiceUrl] = useState(false);
  const browserOrigin = useBrowserOrigin();
  const createInvoiceOrigin =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ?? browserOrigin;
  const needsRate = mode !== "tour" && !state.invoiceId && Number(amount) > 0;
  const {
    rate: usdRate,
    updatedAt: usdRateUpdatedAt,
    source: usdRateSource,
  } = useXmrUsdRate(needsRate && amountMode === "xmr");
  const {
    rate: liveFiatRate,
    updatedAt: fiatRateUpdatedAt,
    status: liveFiatRateStatus,
    source: fiatRateSource,
  } = useXmrFiatRate(
    needsRate && amountMode === "fiat" && /^[A-Z]{3}$/.test(fiatCurrency.trim())
      ? fiatCurrency
      : null,
  );
  const fiatRate = mode === "tour" ? demoRates[fiatCurrency] ?? null : liveFiatRate;
  const fiatRateStatus = mode === "tour" ? (fiatRate ? "ready" : "error") : liveFiatRateStatus;

  useEffect(() => {
    if (mode === "tour" || (!state.invoiceId && !state.creationAttemptId)) {
      return;
    }
    router.refresh();
  }, [mode, router, state.invoiceId, state.creationAttemptId]);

  const [dismissedValidation, setDismissedValidation] = useState<InvoiceState | null>(null);
  const isValidationError = state.code === "unsupported_currency" ||
    state.error === t("dashboard.actions.expiryPast") ||
    state.error === t("dashboard.actions.expiryInvalid") ||
    state.error === t("dashboard.actions.expiryDate") ||
    state.error === t("dashboard.actions.invalidFiat") ||
    state.error === t("dashboard.actions.invalidXmr");
  const creationError = state.error && dismissedValidation !== state ? (
    <div role="alert" className="grid min-w-0 gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      <p className="font-semibold">{state.code === "pool_exhausted" ? t("dashboard.invoices.poolExhausted") : state.code === "allocation_contention" ? t("dashboard.invoices.contention") : state.code === "snapshot_failed" ? t("dashboard.invoices.snapshotFailed") : state.error}</p>
      {state.retryAfterSeconds ? <p>{t("dashboard.invoices.retryIn", { count: state.retryAfterSeconds })}</p> : null}
      {state.diagnosticId ? <DiagnosticReference value={state.diagnosticId} /> : null}
      {mode === "live" && !isValidationError ? <Link className="font-semibold underline underline-offset-4" href="/dashboard?tab=health">{t("dashboard.invoices.viewHealth")}</Link> : null}
    </div>
  ) : null;

  const publicInvoiceUrl = state.invoiceId
    ? createInvoiceOrigin
      ? new URL(`/invoice/${state.invoiceId}`, createInvoiceOrigin).toString()
      : `/invoice/${state.invoiceId}`
    : null;

  const formattedDraftAmount =
    amountMode === "xmr" && amount ? formatXmrAmount(amount) : amount;

  const draftAmountValue = useMemo(() => {
    if (amountMode !== "xmr") {
      return null;
    }
    const parsed = Number.parseFloat(amount);
    return Number.isFinite(parsed) ? parsed : null;
  }, [amount, amountMode]);

  const draftUsdEstimate = useMemo(() => {
    if (!usdRate || draftAmountValue === null || draftAmountValue <= 0) {
      return null;
    }
    return formatUsdAmount(usdRate * draftAmountValue, locale);
  }, [usdRate, draftAmountValue, locale]);

  const fiatAmountValue = useMemo(() => {
    if (amountMode !== "fiat") {
      return null;
    }
    const parsed = Number.parseFloat(amount);
    return Number.isFinite(parsed) ? parsed : null;
  }, [amount, amountMode]);

  const draftXmrEstimate = useMemo(() => {
    if (!fiatRate || fiatAmountValue === null || fiatAmountValue <= 0) {
      return null;
    }
    return fiatAmountValue / fiatRate;
  }, [fiatAmountValue, fiatRate]);

  const showFiatEstimate =
    amountMode === "fiat" && fiatAmountValue !== null && fiatAmountValue > 0;
  const draftXmrEstimateDisplay =
    draftXmrEstimate !== null
      ? formatXmrAmount(draftXmrEstimate.toFixed(draftXmrEstimate >= 1 ? 6 : 8))
      : null;
  const draftXmrEstimateLabel = draftXmrEstimate
    ? `~${draftXmrEstimateDisplay} XMR`
    : fiatRateStatus === "loading"
      ? t("dashboard.invoices.fetchingEstimate")
      : t("dashboard.invoices.estimateUnavailable");
  const usdEstimateMeta =
    usdRateSource === "coingecko"
      ? t("dashboard.invoices.coingeckoRate")
      : t("dashboard.invoices.externalRate");
  const usdEstimateTime = usdRateUpdatedAt
    ? utcTimestamp(new Date(usdRateUpdatedAt).toISOString(), t)
    : null;
  const fiatEstimateMeta = mode === "tour" ? t("dashboard.invoices.demoRate") :
    fiatRateSource === "coingecko"
      ? t("dashboard.invoices.coingeckoRate")
      : t("dashboard.invoices.externalRate");
  const fiatEstimateTime = fiatRateUpdatedAt
    ? utcTimestamp(new Date(fiatRateUpdatedAt).toISOString(), t)
    : null;
  const fiatCurrencyFlag = getCurrencyFlag(fiatCurrency);
  const fiatCurrencyLabel = fiatCurrencyFlag
    ? `${fiatCurrencyFlag} ${fiatCurrency}`
    : fiatCurrency;

  const expiryTimeValue = expiresTime || "00:00";
  const expiryValue = expiresDate ? `${expiresDate}T${expiryTimeValue}` : "";
  // The browser reads expiryValue as the merchant's local time; send an absolute instant.
  const expiryDateObject = expiryValue ? new Date(expiryValue) : null;
  const expiryIso =
    expiryDateObject && !Number.isNaN(expiryDateObject.getTime())
      ? expiryDateObject.toISOString()
      : "";
  const expiryIsValid =
    expiryMode !== "custom" || !!expiryIso;
  const isFiatCurrencyValid =
    amountMode !== "fiat" || Boolean(fiatCurrency.trim()) && (mode !== "tour" || Boolean(fiatRate));

  const handleQrLogoFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) {
      setQrLogoDataUrl(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string") {
        setQrLogoDataUrl(result);
      }
    };
    reader.readAsDataURL(file);
  };
  const handleCopyPublicInvoiceUrl = async () => {
    if (!publicInvoiceUrl) {
      return;
    }
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(publicInvoiceUrl);
      setCopiedPublicInvoiceUrl(true);
      window.setTimeout(() => setCopiedPublicInvoiceUrl(false), 2000);
    } catch {
      setCopiedPublicInvoiceUrl(false);
      setCopyFailed(true);
    }
  };

  const labelClass =
    "text-sm font-semibold text-ink-soft";
  const inputClass =
    "w-full min-w-0 rounded-xl border border-stroke bg-white/80 px-4 py-3 text-sm text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] outline-none transition focus:border-ink/40 focus:ring-2 focus:ring-ink/10";
  const primaryButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";
  const secondaryButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-stroke bg-white/60 px-5 py-2.5 text-sm font-semibold text-ink transition hover:border-ink/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";
  const smallSecondaryButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-stroke bg-white/60 px-4 py-2 text-sm font-semibold text-ink transition hover:border-ink/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";

  const createDisabled =
    !amount || Number(amount) <= 0 ||
    !isFiatCurrencyValid ||
    (confirmationMode === "custom" && !confirmationTarget) ||
    !expiryIsValid ||
    (qrLogoMode === "custom" && !qrLogoDataUrl);

  return (
    <AccessibleDialog
      ariaLabelledBy="create-invoice-title"
      initialFocusSelector="#wizard_amount_mode"
      onClose={onClose}
      panelClassName="max-h-[calc(100dvh-0.75rem)] max-w-3xl rounded-t-surface bg-cream sm:max-h-[85vh] sm:rounded-surface"
    >
        <span className="sr-only" role="status" aria-live="polite">
          {copiedPublicInvoiceUrl ? t("dashboard.invoices.linkCopied") : state.invoiceId ? t("dashboard.invoices.created") : ""}
        </span>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stroke px-5 py-5 sm:px-7 sm:py-6">
          <div>
            <p className="text-xs font-semibold text-ink-soft">
              {t("dashboard.invoices.createInvoice")}
            </p>
            <h2
              className="mt-1 font-sans text-xl font-semibold sm:text-2xl"
              id="create-invoice-title"
            >
              {t("dashboard.invoices.createTitle")}
            </h2>
            {mode === "tour" ? (
              <p className="mt-2 text-sm font-semibold text-ink-soft">
                {t("dashboard.invoices.demoNotice")}
              </p>
            ) : null}
          </div>
          <button className={secondaryButton} type="button" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>

        <form
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 px-5 pb-5 pt-5 sm:px-7 sm:pb-7 sm:pt-6"
          onChange={(event) => {
            if (!isValidationError) return;
            const field = (event.target as HTMLInputElement).name;
            const currencyError = state.code === "unsupported_currency";
            const expiryError = [t("dashboard.actions.expiryPast"), t("dashboard.actions.expiryInvalid"), t("dashboard.actions.expiryDate")].includes(state.error ?? "");
            if (currencyError ? ["currency", "amount_mode"].includes(field) :
              expiryError ? ["expires_date", "expires_time"].includes(field) || (event.target as HTMLElement).closest("#wizard_expiry_mode") :
              ["amount_mode", "amount_fiat", "amount_xmr"].includes(field)) setDismissedValidation(state);
          }}
          action={formAction}
          onSubmit={mode === "tour" ? event => { event.preventDefault(); if (!createDisabled && Number(amount) > 0) setDemoPreview(new Date().toISOString()); } : undefined}
        >
          {demoPreview ? (
            <div className="grid min-h-0 gap-4 overflow-y-auto">
              <p id="demo-ready" tabIndex={-1} role="status" className="font-semibold text-emerald-800">{t("dashboard.invoices.demoReady")}</p>
              <SimulatedCheckoutPreview
                title={description.trim()}
                amount={amountMode === "fiat" ? draftXmrEstimateDisplay ?? amount : amount}
                target={Number(confirmationMode === "custom" ? confirmationTarget : defaultConfirmationTarget)}
                times={{ createdAt: demoPreview, expiresAt: (expiryMode === "custom" && expiryIso) || new Date(Date.parse(demoPreview) + 60 * 60000).toISOString() }}
                now={demoPreview}
              />
              <button type="button" className={secondaryButton} onClick={onClose}>{t("dashboard.invoices.done")}</button>
            </div>
          ) : state.invoiceId ? (
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
              {publicInvoiceUrl ? (
                <div className="rounded-2xl border border-stroke bg-cream/70 p-5 shadow-soft">
                  <p className="text-xs font-semibold text-ink-soft">
                    {t("dashboard.invoices.created")}
                  </p>
                  <p className="mt-3 text-sm text-ink">
                    {t("dashboard.invoices.shareLink")}
                  </p>
                  {state.amount ? (
                    <div className="mt-4 rounded-xl border border-stroke bg-ink/5 px-4 py-3">
                      <p className={labelClass}>{t("dashboard.invoices.invoiceAmount")}</p>
                      <p className="mt-1 font-mono text-lg font-semibold text-ink">
                        {formatXmrAmount(state.amount)} XMR
                      </p>
                      <p className="mt-1 text-sm text-ink-soft">
                        {t("dashboard.invoices.definedInXmr")}
                      </p>
                    </div>
                  ) : null}
                  <p className="mt-2 text-sm font-semibold text-ink">
                    <Link
                      className="[overflow-wrap:anywhere] underline underline-offset-4"
                      href={publicInvoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {publicInvoiceUrl}
                    </Link>
                  </p>
                  {copyFailed ? <p role="alert" className="break-all text-sm text-red-700">{t("common.copyFailed")}</p> : null}
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      className={secondaryButton}
                      type="button"
                      onClick={handleCopyPublicInvoiceUrl}
                    >
                      {copiedPublicInvoiceUrl ? t("dashboard.invoices.copiedLink") : t("dashboard.invoices.copyLink")}
                    </button>
                    <Link
                      className={primaryButton}
                      href={publicInvoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("dashboard.invoices.openInvoice")}
                    </Link>
                  </div>
                  {state.warnings && state.warnings.length > 0 ? (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      {state.warnings.map((warning) => (
                        <p key={warning}>{warning}</p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {creationError}

              <div className="flex flex-wrap justify-end gap-3">
                <button
                  className={secondaryButton}
                  type="button"
                  onClick={onClose}
                >
                  {t("dashboard.invoices.done")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="pr-1">
                <div className="grid gap-6">
                  <div className="grid gap-4">
                    <div>
                      <p className={labelClass}>{t("dashboard.invoices.amount")}</p>
                      <p className="mt-1 text-sm text-ink-soft">
                        {t("dashboard.invoices.amountHelp")}
                      </p>
                    </div>
                    <div className="grid gap-2">
                      <label
                        className={labelClass}
                        htmlFor="wizard_amount_mode"
                      >
                        {t("dashboard.invoices.amountType")}
                      </label>
                      <select
                        className={inputClass}
                        id="wizard_amount_mode"
                        name="amount_mode"
                        value={amountMode}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value === "xmr" || value === "fiat") {
                            setAmountMode(value);
                            setAmount("");
                          }
                        }}
                      >
                        <option value="xmr">XMR</option>
                        <option value="fiat">{t("dashboard.invoices.fiatReference")}</option>
                      </select>
                    </div>

                    {amountMode === "xmr" ? (
                      <div className="grid gap-2">
                        <label
                          className={labelClass}
                          htmlFor="wizard_amount_xmr"
                        >
                          {t("dashboard.invoices.amountXmr")}
                        </label>
                        <input
                          className={inputClass}
                          id="wizard_amount_xmr"
                          name="amount_xmr"
                          type="number"
                          step="0.000000000001"
                          min="0.000000000001"
                          placeholder="0.10"
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                          required
                        />
                        {draftUsdEstimate ? (
                          <details className="w-fit text-xs text-ink-soft">
                            <summary className="cursor-pointer select-none underline underline-offset-4">
                              {t("dashboard.invoices.usdReference", { amount: draftUsdEstimate })}
                            </summary>
                            <p className="mt-2 max-w-[46ch] leading-relaxed">
                              {usdEstimateTime ? t("dashboard.invoices.referenceFrom", { source: usdEstimateMeta, time: usdEstimateTime }) : t("dashboard.invoices.reference", { source: usdEstimateMeta })}
                            </p>
                          </details>
                        ) : null}
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
                        <div className="grid gap-2">
                          <label
                            className={labelClass}
                            htmlFor="wizard_amount_fiat"
                          >
                            {t("dashboard.invoices.amountFiat")}
                          </label>
                          <input
                            className={inputClass}
                            id="wizard_amount_fiat"
                            name="amount_fiat"
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="100.00"
                            value={amount}
                            onChange={(event) => setAmount(event.target.value)}
                            required
                          />
                        </div>
                        <div className="grid gap-2">
                          <label
                            className={labelClass}
                            htmlFor="wizard_currency"
                          >
                            {t("dashboard.invoices.currency")}
                          </label>
                          <input
                            className={inputClass}
                            id="wizard_currency"
                            name="currency"
                            type="text"
                            placeholder="USD"
                            list="wizard-fiat-currency-options"
                            value={fiatCurrency}
                            onChange={(event) =>
                              setFiatCurrency(event.target.value.toUpperCase())
                            }
                            required
                          />
                        </div>
                        <datalist id="wizard-fiat-currency-options">
                          {(mode === "tour" ? ["USD", "EUR", "GBP"] : FIAT_CURRENCY_SUGGESTIONS).map((code) => (
                            <option
                              key={code}
                              value={code}
                              label={`${getCurrencyFlag(code) ?? ""} ${code}`.trim()}
                            />
                          ))}
                        </datalist>
                        <p className="text-sm text-ink-soft sm:col-span-2">
                          {mode === "tour" ? t("dashboard.invoices.demoRates") : t("dashboard.invoices.fiatHelp")}
                        </p>
                        {showFiatEstimate ? (
                          <details className="w-fit text-xs text-ink-soft sm:col-span-2">
                            <summary className="cursor-pointer select-none underline underline-offset-4">
                              {t("dashboard.invoices.xmrValue", { value: draftXmrEstimateLabel })}
                              {fiatCurrencyFlag ? ` (${fiatCurrencyLabel})` : ""}
                            </summary>
                            <p className="mt-2 max-w-[46ch] leading-relaxed">
                              {fiatEstimateTime ? t("dashboard.invoices.referenceFrom", { source: fiatEstimateMeta, time: fiatEstimateTime }) : t("dashboard.invoices.reference", { source: fiatEstimateMeta })}
                            </p>
                          </details>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <details className="rounded-2xl border border-stroke bg-white/70 p-5 shadow-soft">
                    <summary className="cursor-pointer select-none text-sm font-semibold text-ink">
                      {t("dashboard.invoices.confirmationAndExpiry")}
                    </summary>
                    <div className="mt-4 grid gap-5">
                      <div className="grid gap-3">
                        <p className={labelClass}>{t("dashboard.invoices.confirmations")}</p>
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
                          <div className="grid gap-2">
                            <label
                              className={labelClass}
                              htmlFor="wizard_confirmation_mode"
                            >
                              {t("dashboard.invoices.mode")}
                            </label>
                            <select
                              className={inputClass}
                              id="wizard_confirmation_mode"
                              value={confirmationMode}
                              onChange={(event) => {
                                const value = event.target.value;
                                if (
                                  value === "account_default" ||
                                  value === "custom"
                                ) {
                                  setConfirmationMode(value);
                                }
                              }}
                            >
                              <option value="account_default">
                                {t("dashboard.invoices.accountDefaultTarget", { target: defaultConfirmationTarget })}
                              </option>
                              <option value="custom">{t("dashboard.invoices.custom")}</option>
                            </select>
                          </div>
                          {confirmationMode === "custom" ? (
                            <div className="grid gap-2">
                              <label
                                className={labelClass}
                                htmlFor="wizard_confirmation_target"
                              >
                                {t("dashboard.invoices.target")}
                              </label>
                              <input
                                className={inputClass}
                                id="wizard_confirmation_target"
                                name="confirmation_target"
                                type="number"
                                min="0"
                                max="10"
                                step="1"
                                value={confirmationTarget}
                                onChange={(event) =>
                                  setConfirmationTarget(event.target.value)
                                }
                                required
                              />
                            </div>
                          ) : null}
                        </div>
                        {confirmationMode === "custom" ? (
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              className={smallSecondaryButton}
                              type="button"
                              onClick={() => setConfirmationTarget("0")}
                            >
                              {t("dashboard.invoices.zeroConfirmations")}
                            </button>
                            <p className="text-sm text-ink-soft">
                              {t("dashboard.invoices.customTargetHelp")}
                            </p>
                          </div>
                        ) : null}
                      </div>

                      <div className="grid gap-3">
                        <p className={labelClass}>{t("dashboard.invoices.expiry")}</p>
                        <div className="grid gap-2">
                          <label
                            className={labelClass}
                            htmlFor="wizard_expiry_mode"
                          >
                            {t("dashboard.invoices.mode")}
                          </label>
                          <select
                            className={inputClass}
                            id="wizard_expiry_mode"
                            value={expiryMode}
                            onChange={(event) => {
                              const value = event.target.value;
                              if (value === "default" || value === "custom") {
                                setExpiryMode(value);
                                if (value === "default") {
                                  setExpiresDate("");
                                  setExpiresTime("");
                                }
                              }
                            }}
                          >
                            <option value="default">
                              {t("dashboard.invoices.defaultExpiry")}
                            </option>
                            <option value="custom">{t("dashboard.invoices.custom")}</option>
                          </select>
                        </div>

                        {expiryMode === "custom" ? (
                          <div className="grid gap-2">
                            <label
                              className={labelClass}
                              htmlFor="wizard_expires_date"
                            >
                              {t("dashboard.invoices.expiryDate")}
                            </label>
                            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
                              <input
                                className={inputClass}
                                id="wizard_expires_date"
                                name="expires_date"
                                type="date"
                                value={expiresDate}
                                onChange={(event) =>
                                  setExpiresDate(event.target.value)
                                }
                              />
                              <input
                                className={inputClass}
                                id="wizard_expires_time"
                                name="expires_time"
                                type="time"
                                aria-label={t("dashboard.invoices.expiryTime")}
                                value={expiresTime}
                                onChange={(event) =>
                                  setExpiresTime(event.target.value)
                                }
                              />
                            </div>
                            <input
                              type="hidden"
                              name="expires_at"
                              value={expiryIso}
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </details>

                  <details className="rounded-2xl border border-stroke bg-white/70 p-5 shadow-soft">
                    <summary className="cursor-pointer select-none text-sm font-semibold text-ink">
                      {t("dashboard.invoices.customerDisplay")}
                    </summary>
                    <div className="mt-4 grid gap-5">
                      <div className="grid gap-2">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="grid gap-2">
                            <label
                              className={labelClass}
                              htmlFor="wizard_recipient"
                            >
                              {t("dashboard.invoices.recipientName")}
                            </label>
                            <input
                              className={inputClass}
                              id="wizard_recipient"
                              name="recipient_name"
                              type="text"
                              placeholder={t("dashboard.invoices.yourStore")}
                              value={recipientName}
                              onChange={(event) =>
                                setRecipientName(event.target.value)
                              }
                            />
                          </div>
                          <div className="grid gap-2">
                            <label
                              className={labelClass}
                              htmlFor="wizard_description"
                            >
                              {t("dashboard.invoices.description")}
                            </label>
                            <input
                              className={inputClass}
                              id="wizard_description"
                              name="description"
                              type="text"
                              placeholder={t("dashboard.invoices.orderExample")}
                              value={description}
                              onChange={(event) =>
                                setDescription(event.target.value)
                              }
                            />
                          </div>
                        </div>
                        <p className="text-sm text-ink-soft">
                          {t("dashboard.invoices.customerDisplayHelp")}
                        </p>
                      </div>

                      <div className="grid gap-2">
                        <label
                          className={labelClass}
                          htmlFor="wizard_checkout_continue_url"
                        >
                          {t("dashboard.invoices.continueUrl")}
                        </label>
                        <input
                          className={inputClass}
                          id="wizard_checkout_continue_url"
                          name="checkout_continue_url"
                          type="url"
                          placeholder="https://merchant.example/thanks"
                          value={checkoutContinueUrl}
                          onChange={(event) =>
                            setCheckoutContinueUrl(event.target.value)
                          }
                        />
                        <p className="text-sm text-ink-soft">
                          {t("dashboard.invoices.continueHelp")}
                        </p>
                      </div>

                      <div className="grid gap-2">
                        <label
                          className={labelClass}
                          htmlFor="wizard_qr_logo_mode"
                        >
                          {t("dashboard.invoices.qrLogo")}
                        </label>
                        <select
                          className={inputClass}
                          id="wizard_qr_logo_mode"
                          name="qr_logo_mode"
                          value={qrLogoMode}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (
                              value === "account_default" ||
                              value === "monero" ||
                              value === "none" ||
                              value === "custom"
                            ) {
                              setQrLogoMode(value);
                            }
                            if (value !== "custom") {
                              setQrLogoDataUrl(null);
                            }
                          }}
                        >
                          <option value="account_default">
                            {t("dashboard.invoices.accountDefault")}
                          </option>
                          <option value="monero">{t("settings.moneroLogo")}</option>
                          <option value="none">{t("dashboard.invoices.noLogo")}</option>
                          <option value="custom">{t("settings.customImage")}</option>
                        </select>
                        <input
                          type="hidden"
                          name="qr_logo_data_url"
                          value={
                            qrLogoMode === "custom" ? (qrLogoDataUrl ?? "") : ""
                          }
                        />
                        {qrLogoMode === "custom" ? (
                          <input
                            className="w-full min-w-0 rounded-xl border border-stroke bg-white/80 px-4 py-3 text-sm text-ink"
                            id="wizard_qr_logo_file"
                            type="file"
                            accept="image/*"
                            onChange={handleQrLogoFileChange}
                          />
                        ) : null}
                        {qrLogoMode === "custom" && qrLogoDataUrl ? (
                          <button
                            className={secondaryButton}
                            type="button"
                            onClick={() => setQrLogoDataUrl(null)}
                          >
                            {t("dashboard.invoices.removeCustomImage")}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </details>

                  <div className="rounded-2xl border border-stroke bg-white/70 p-5 text-sm text-ink shadow-soft">
                    <p className={labelClass}>{t("dashboard.invoices.summary")}</p>
                    <p className="mt-2">
                      {t("dashboard.invoices.summaryAmount")} <strong>{formattedDraftAmount || "-"}</strong>{" "}
                      {amountMode === "xmr" ? "XMR" : fiatCurrencyLabel}
                    </p>
                    <p className="mt-2">
                      {t("dashboard.invoices.summaryTarget")}{" "}
                      <strong>
                        {confirmationMode === "custom"
                          ? confirmationTarget || "-"
                          : defaultConfirmationTarget}
                      </strong>
                    </p>
                    <p className="mt-2">
                      {t("dashboard.invoices.summaryExpiry")}{" "}
                      <strong>
                        {expiryMode === "custom"
                          ? expiryIso ? utcTimestamp(expiryIso, t) : t("dashboard.invoices.customDateNotSet")
                          : t("dashboard.invoices.defaultExpiry")}
                      </strong>
                    </p>
                    {amountMode === "fiat" ? (
                      <p className="mt-2 text-sm text-ink-soft">
                        {t("dashboard.invoices.summaryEstimate")}{" "}
                        <strong>{draftXmrEstimateLabel}</strong>
                      </p>
                    ) : null}
                  </div>

                  {creationError}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-stroke pt-4">
                <button
                  className={`${secondaryButton} !bg-cream !text-ink`}
                  type="button"
                  onClick={onClose}
                >
                  {t("common.cancel")}
                </button>
                <PendingSubmitButton
                  className={primaryButton}
                  pendingLabel={t("dashboard.invoices.creating")}
                  disabled={createDisabled}
                >
                  {t("dashboard.invoices.createInvoice")}
                </PendingSubmitButton>
              </div>
            </>
          )}
        </form>
    </AccessibleDialog>
  );
}

export default function InvoicePanel({
  mode = "live",
  basePath = "/dashboard",
  activeInvoices: fetchedInvoices,
  includeArchived,
  searchQuery,
  statusFilter,
  sourceFilter = "all",
  sort,
  order,
  defaultConfirmationTarget,
  page = 1,
  pageSize = 25,
  total: fetchedTotal = fetchedInvoices.length,
  unavailable = false,
  noInvoicesYet = false,
}: InvoicePanelProps) {
  const { locale, t } = useI18n();
  const formatTimestamp = (value: string | null) => formatTimestampFor(value, t);
  const router = useRouter();
  const queryKey = JSON.stringify([includeArchived, searchQuery, statusFilter, sourceFilter, sort, order, page, pageSize]);
  const [lastInvoices, setLastInvoices] = useState({ queryKey, invoices: fetchedInvoices, total: fetchedTotal });
  if (!unavailable && (lastInvoices.queryKey !== queryKey || lastInvoices.invoices !== fetchedInvoices || lastInvoices.total !== fetchedTotal)) {
    setLastInvoices({ queryKey, invoices: fetchedInvoices, total: fetchedTotal });
  }
  const retained = unavailable && lastInvoices.queryKey === queryKey ? lastInvoices : null;
  const activeInvoices = retained?.invoices ?? fetchedInvoices;
  const total = retained?.total ?? fetchedTotal;
  const refreshState = useInvoiceRefresh();
  const refresh = refreshState?.refresh;
  useEffect(() => {
    if (mode !== "live" || !refresh) return;
    const now = Date.now();
    const nextExpiry = activeInvoices.reduce<number | null>((next, invoice) => {
      const expiry = timestampMs(invoice.expires_at);
      if (!["pending", "partially_paid"].includes(invoice.status) || expiry === null || expiry <= now) return next;
      return next === null || expiry < next ? expiry : next;
    }, null);
    if (nextExpiry === null) return;
    const timer = window.setTimeout(refresh, Math.min(nextExpiry - now, 2147483647));
    return () => window.clearTimeout(timer);
  }, [mode, activeInvoices, refresh]);
  const normalizedBasePath = basePath.replace(/\/+$/, "") || "/";
  const [archiveState, archiveAction] = useFormState(
    mode === "tour" ? archiveInvoiceTourAction : archiveInvoiceAction,
    initialArchiveState,
  );
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createModalKey, setCreateModalKey] = useState(0);
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(
    null,
  );
  const [archiveModalInvoiceId, setArchiveModalInvoiceId] = useState<
    string | null
  >(null);
  const normalizedSearchQuery = searchQuery ?? "";
  const [transactionsInvoiceId, setTransactionsInvoiceId] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState({
    source: normalizedSearchQuery,
    value: normalizedSearchQuery,
  });
  if (searchDraft.source !== normalizedSearchQuery) {
    setSearchDraft({
      source: normalizedSearchQuery,
      value: normalizedSearchQuery,
    });
  }
  const searchInput =
    searchDraft.source === normalizedSearchQuery
      ? searchDraft.value
      : normalizedSearchQuery;

  const activeList = useMemo(() => {
    if (mode !== "tour") {
      return activeInvoices;
    }
    const normalizedQuery = (searchQuery ?? "").trim().toLowerCase();
    let list = [...activeInvoices];
    if (normalizedQuery) {
      list = list.filter((invoice) => {
        const metadataValues = invoice.metadata
          ? Object.entries(invoice.metadata).flatMap(([key, value]) => [
              key,
              value,
              `${key}:${value}`,
            ])
          : [];
        const haystack = [
          invoice.id,
          invoice.address,
          invoice.amount_xmr,
          invoice.status,
          String(invoice.subaddress_index ?? ""),
          ...metadataValues,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      });
    }
    if (statusFilter !== "all" && statusFilter !== "active") {
      list = list.filter((invoice) => invoice.status === statusFilter);
    }
    if (sourceFilter !== "all") {
      list = list.filter((invoice) => matchesInvoiceSource(invoice.metadata, sourceFilter));
    }
    if (statusFilter === "active") {
      list = list.filter((invoice) =>
        ["pending", "partially_paid", "payment_detected", "confirmed"].includes(
          invoice.status,
        ),
      );
    }

    const statusRank: Record<InvoiceItem["status"], number> = {
      pending: 0,
      partially_paid: 1,
      payment_detected: 2,
      confirmed: 3,
      expired: 4,
      invalid: 5,
    };

    const compare = (a: InvoiceItem, b: InvoiceItem) => {
      if (sort === "amount_xmr") {
        const left = Number.parseFloat(a.amount_xmr);
        const right = Number.parseFloat(b.amount_xmr);
        const diff =
          (Number.isFinite(left) ? left : 0) -
          (Number.isFinite(right) ? right : 0);
        return diff || a.id.localeCompare(b.id);
      }
      if (sort === "status") {
        const diff = statusRank[a.status] - statusRank[b.status];
        return diff || a.id.localeCompare(b.id);
      }
      if (sort === "confirmations") {
        const diff = (a.confirmations ?? 0) - (b.confirmations ?? 0);
        return diff || a.id.localeCompare(b.id);
      }
      if (sort === "confirmation_target") {
        const diff = a.confirmation_target - b.confirmation_target;
        return diff || a.id.localeCompare(b.id);
      }
      if (sort === "expires_at") {
        const left = a.expires_at ? new Date(a.expires_at).getTime() : 0;
        const right = b.expires_at ? new Date(b.expires_at).getTime() : 0;
        const diff =
          (Number.isFinite(left) ? left : 0) -
          (Number.isFinite(right) ? right : 0);
        return diff || a.id.localeCompare(b.id);
      }
      const left = new Date(a.created_at).getTime();
      const right = new Date(b.created_at).getTime();
      const diff =
        (Number.isFinite(left) ? left : 0) -
        (Number.isFinite(right) ? right : 0);
      return diff || a.id.localeCompare(b.id);
    };

    list.sort(compare);
    if (order === "desc") {
      list.reverse();
    }
    return list;
  }, [activeInvoices, mode, order, searchQuery, sort, sourceFilter, statusFilter]);

  const buildInvoicesHref = (next: {
    q?: string;
    sort?: string;
    order?: string;
    includeArchived?: boolean;
    status?: InvoiceItem["status"] | "active" | "all";
    source?: InvoiceSourceFilter;
    page?: number;
  }) => {
    const params = new URLSearchParams();
    params.set("tab", "invoices");
    const nextArchived = next.includeArchived ?? includeArchived;
    if (nextArchived) {
      params.set("archived", "1");
    }
    const nextQuery = (next.q ?? searchQuery ?? "").trim();
    if (nextQuery) {
      params.set("q", nextQuery);
    }
    const nextStatus = next.status ?? statusFilter;
    if (nextStatus) {
      params.set("status", nextStatus);
    }
    const nextSource = next.source ?? sourceFilter;
    if (nextSource !== "all") {
      params.set("source", nextSource);
    }
    const nextSort = next.sort ?? sort;
    if (nextSort) {
      params.set("sort", nextSort);
    }
    const nextOrder = next.order ?? order;
    if (nextOrder) {
      params.set("order", nextOrder);
    }
    const nextPage = next.page ?? 1;
    if (nextPage > 1) {
      params.set("page", nextPage.toString());
    }
    return `${normalizedBasePath}?${params.toString()}`;
  };
  const archivedToggleHref = buildInvoicesHref({
    includeArchived: !includeArchived,
    status: statusFilter,
  });

  const csvExportHref = (() => {
    if (mode === "tour") {
      return null;
    }
    const params = new URLSearchParams();
    if (includeArchived) {
      params.set("include_archived", "true");
    }
    const trimmed = (searchQuery ?? "").trim();
    if (trimmed) {
      params.set("q", trimmed);
    }
    if (statusFilter === "active") {
      params.set("active_only", "true");
    } else if (statusFilter !== "all") {
      params.set("status", statusFilter);
    }
    if (sourceFilter !== "all") {
      params.set("source", sourceFilter);
    }
    if (sort) {
      params.set("sort", sort);
    }
    if (order) {
      params.set("order", order);
    }
    const suffix = params.toString();
    return suffix
      ? `${normalizedBasePath}/invoices.csv?${suffix}`
      : `${normalizedBasePath}/invoices.csv`;
  })();

  const openCreate = () => {
    setIsCreateOpen(true);
    setCreateModalKey((prev) => prev + 1);
  };

  const closeCreate = () => {
    setIsCreateOpen(false);
  };

  const toggleInvoice = (invoiceId: string) => {
    setExpandedInvoiceId((prev) => (prev === invoiceId ? null : invoiceId));
  };

  const openArchiveModal = (invoiceId: string) => {
    setArchiveModalInvoiceId(invoiceId);
  };

  const closeArchiveModal = () => {
    setArchiveModalInvoiceId(null);
  };

  useEffect(() => {
    if (archiveState.success) {
      const timeoutId = window.setTimeout(() => {
        setExpandedInvoiceId(current => current === archiveState.archivedId ? null : current);
        setArchiveModalInvoiceId(null);
        if (mode !== "tour") {
          router.refresh();
        }
      }, 0);
      return () => window.clearTimeout(timeoutId);
    }
    return undefined;
  }, [archiveState, mode, router]);

  const labelClass =
    "text-sm font-semibold text-ink-soft";
  const inputClass =
    "w-full min-w-0 rounded-xl border border-stroke bg-white/80 px-4 py-3 text-sm text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] outline-none transition focus:border-ink/40 focus:ring-2 focus:ring-ink/10";
  const primaryButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";
  const secondaryButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-stroke bg-white/60 px-5 py-2.5 text-sm font-semibold text-ink transition hover:border-ink/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";
  const smallSecondaryButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-stroke bg-white/60 px-4 py-2 text-sm font-semibold text-ink transition hover:border-ink/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";

  const sortHref = (key: string) => {
    const nextOrder = sort === key && order === "asc" ? "desc" : "asc";
    return buildInvoicesHref({ sort: key, order: nextOrder });
  };
  const sortIndicator = (key: string) => {
    if (sort !== key) {
      return "";
    }
    return order === "asc" ? ` (${t("dashboard.invoices.ascShort")})` : ` (${t("dashboard.invoices.descShort")})`;
  };
  const statusTone = (status: InvoiceItem["status"]): StatusTone =>
    invoiceStatusTones[status];

  // The tour opens its simulated customer page in place; the dashboard opens the public page in a new tab.
  const invoiceLink = (invoiceId: string) => mode === "tour"
    ? { href: demoInvoiceHref(invoiceId) }
    : { href: `/invoice/${invoiceId}`, target: "_blank", rel: "noreferrer" };

  const applySearch = () => {
    router.push(buildInvoicesHref({ q: searchInput }));
  };
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const resultStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const resultEnd = Math.min(page * pageSize, total);

  return (
    <section className="invoice-workspace grid min-w-0 grid-cols-1 gap-6" aria-labelledby="invoice-panel-title">
      <div role="status" aria-live="polite" aria-atomic="true" className={archiveState.error ? "text-sm text-red-700" : "text-sm text-ink"}>
        {archiveState.error || archiveState.success}
      </div>
      <header className="flex flex-wrap items-end justify-between gap-5 border-b border-stroke pb-6">
        <div className="min-w-0 max-w-2xl">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            {t("dashboard.invoices.invoices")}
          </p>
          <h1
            className="mt-1 font-sans text-3xl font-semibold leading-tight"
            id="invoice-panel-title"
          >
            {t("dashboard.invoices.activity")}
          </h1>
          <p className="mt-2 hidden text-ink-soft lg:block">
            {t("dashboard.invoices.intro")}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Link className={secondaryButton} href={archivedToggleHref}>
            {includeArchived ? t("dashboard.invoices.hideArchived") : t("dashboard.invoices.showArchived")}
          </Link>
          {csvExportHref ? (
            <a className={secondaryButton} href={csvExportHref}>
              {t("dashboard.invoices.exportCsv")}
            </a>
          ) : (
            <button
              className={secondaryButton}
              type="button"
              disabled
              title={t("dashboard.invoices.demoOnly")}
            >
              {t("dashboard.invoices.exportCsv")}
            </button>
          )}
          <button className={`${primaryButton} order-first lg:order-none`} type="button" onClick={openCreate}>
            {t("dashboard.invoices.createInvoice")}
          </button>
        </div>
      </header>
      {mode === "live" ? <div className="flex flex-wrap items-center justify-between gap-2">
        <InvoiceRefreshFeedback className="text-xs text-ink-soft" />
        <StatusRefreshButton />
      </div> : null}
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form
            className="flex w-full flex-1 flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              applySearch();
            }}
          >
            <div className="grid min-w-0 flex-1 gap-2 sm:max-w-lg">
              <label className={labelClass} htmlFor="invoice_search">
                {t("dashboard.invoices.search")}
              </label>
              <input
                className={inputClass}
                id="invoice_search"
                type="search"
                value={searchInput}
                  aria-describedby="invoice-search-help"
                onChange={(event) =>
                  setSearchDraft({
                    source: normalizedSearchQuery,
                    value: event.target.value,
                  })
                }
              />
                <p id="invoice-search-help" className="text-sm text-ink-soft">{t("dashboard.invoices.searchPlaceholder")}</p>
            </div>
            <div className="flex gap-2">
              <button className={smallSecondaryButton} type="submit">
                {t("dashboard.invoices.apply")}
              </button>
              {searchQuery ? (
                <Link
                  className={smallSecondaryButton}
                  href={buildInvoicesHref({ q: "" })}
                >
                  {t("dashboard.invoices.clear")}
                </Link>
              ) : null}
            </div>
          </form>
        </div>
        <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
          <label className="grid min-w-0 gap-2 break-words text-xs font-semibold invoice-status-select">{t("dashboard.invoices.status")}
            <select aria-label={t("dashboard.invoices.status")} className={inputClass} value={statusFilter} onChange={event => router.push(buildInvoicesHref({ status: event.target.value as InvoicePanelProps["statusFilter"] }))}>
              {invoiceStatusOptions(t).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-2 break-words text-xs font-semibold">{t("dashboard.invoices.source")}
            <select aria-label={t("dashboard.invoices.source")} className={inputClass} value={sourceFilter} onChange={event => router.push(buildInvoicesHref({ source: event.target.value as InvoiceSourceFilter }))}>
              {invoiceSourceFilters.map(value => <option key={value} value={value}>{t(invoiceSourceOptionLabels[value])}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-2 break-words text-xs font-semibold">{t("dashboard.invoices.sortBy")}
            <select aria-label={t("dashboard.invoices.sortBy")} className={inputClass} value={sort} onChange={event => router.push(buildInvoicesHref({ sort: event.target.value }))}>
              <option value="created_at">{t("dashboard.invoices.createdCol")}</option><option value="amount_xmr">{t("dashboard.invoices.amount")}</option><option value="status">{t("dashboard.invoices.status")}</option><option value="confirmations">{t("dashboard.invoices.confirmations")}</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-2 break-words text-xs font-semibold">{t("dashboard.invoices.direction")}
            <select aria-label={t("dashboard.invoices.direction")} className={inputClass} value={order} onChange={event => router.push(buildInvoicesHref({ order: event.target.value }))}>
              <option value="desc" aria-label={t("dashboard.invoices.descending")}>{t("dashboard.invoices.descAbbr")}</option><option value="asc" aria-label={t("dashboard.invoices.ascending")}>{t("dashboard.invoices.ascAbbr")}</option>
            </select>
          </label>
        </div>
        <div
          className="invoice-status-filters flex-wrap gap-2"
          role="group"
          aria-label={t("dashboard.invoices.statusFilters")}
        >
          {invoiceStatusOptions(t).map((option) => (
            <Link
              key={option.value}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 focus-visible:ring-offset-2 ${
                statusFilter === option.value
                  ? "border-ink bg-ink text-cream"
                  : "border-stroke bg-white/60 text-ink hover:border-ink/40 hover:bg-white"
              }`}
              href={buildInvoicesHref({ status: option.value })}
            >
              {option.label}
            </Link>
          ))}
        </div>

        {unavailable && activeList.length === 0 ? (
          <div className="grid justify-items-start gap-2 rounded-surface border border-stroke bg-white/70 p-5 text-sm text-ink-soft">
            <p role="status">{t("refresh.error")}</p>
            <StatusRefreshButton label={t("refresh.retry")} />
          </div>
        ) : activeList.length === 0 && noInvoicesYet ? (
          <div className="rounded-surface border border-stroke bg-white/70 p-5 text-sm text-ink-soft shadow-soft">
            <p className="font-semibold text-ink">
              {t("dashboard.page.noInvoices")}
            </p>
            <p className="mt-1">
              {rich(t("dashboard.invoices.firstRunHelp"), {
                links: (text) => <Link className="font-semibold text-ink underline underline-offset-4" href="/dashboard?tab=payment-links">{text}</Link>,
                terminals: (text) => <Link className="font-semibold text-ink underline underline-offset-4" href="/dashboard?tab=terminals">{text}</Link>,
              })}
            </p>
          </div>
        ) : activeList.length === 0 ? (
          <div className="rounded-surface border border-stroke bg-white/70 p-5 text-sm text-ink-soft shadow-soft">
            <p className="font-semibold text-ink">
              {t("dashboard.invoices.noMatch")}
            </p>
            <p className="mt-1">
              {t("dashboard.invoices.noMatchHelp")}
            </p>
          </div>
        ) : (
          <>
            <div className="invoice-cards grid min-w-0 grid-cols-1 gap-4">
              {activeList.map((invoice) => {
                const isExpanded = expandedInvoiceId === invoice.id;
                const context = invoiceContext(invoice.metadata, (order) => t("dashboard.invoices.orderLabel", { order }));
                const showPaidAfterExpiry = Boolean(invoice.paid_after_expiry);
                const isArchivable =
                  !invoice.archived_at &&
                  (invoice.status === "pending" ||
                    invoice.status === "expired" ||
                    invoice.status === "invalid");
                return (
                  <div
                    key={invoice.id}
                    className={`min-w-0 rounded-xl border border-stroke bg-card p-4 shadow-soft transition-colors hover:border-ink/30 sm:p-5 ${
                      invoice.archived_at ? "bg-ink/5" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 grid gap-1 text-left">
                        {context.title ? <p className="break-words text-sm font-semibold">{context.title}</p> : null}
                        <Link
                          className="w-fit break-all font-mono text-xs font-semibold text-ink underline underline-offset-4"
                          prefetch={false}
                          {...invoiceLink(invoice.id)}
                        >
                          {invoice.id}
                        </Link>
                        <span className="truncate text-xs text-ink-soft">
                          {invoice.address.slice(0, 18)}…
                          {invoice.address.slice(-10)}
                        </span>
                      </div>
                      <div className="min-w-0 max-w-full text-right">
                        <p className={labelClass}>{t("dashboard.invoices.amount")}</p>
                        <p className="mt-1 break-all font-mono text-lg font-semibold text-ink">
                          {formatXmrAmount(invoice.amount_xmr)} XMR
                        </p>
                        {hasPartialAmount(
                          invoice.amount_paid_xmr,
                          invoice.amount_remaining_xmr,
                        ) ? (
                          <p className="mt-1 text-xs font-semibold text-amber-900">
                            {t("dashboard.invoices.received", { amount: formatXmrAmount(invoice.amount_paid_xmr ?? "0") })}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {context.source ? <StatusBadge label={invoiceSourceLabel(context.source, t) ?? ""} /> : null}
                      {invoice.archived_at ? (
                        <StatusBadge label={t("dashboard.invoices.archived")} />
                      ) : null}
                      {showPaidAfterExpiry ? (
                        <StatusBadge
                          label={t("dashboard.invoices.paidAfterExpiry")}
                          tone="detected"
                        />
                      ) : null}
                      <StatusBadge
                        label={formatStatus(invoice, t)}
                        tone={statusTone(invoice.status)}
                      />
                      <span className="ml-auto text-xs font-semibold text-ink-soft">
                        {t("dashboard.invoices.confirmationsOf", { done: invoice.confirmations ?? 0, target: invoice.confirmation_target })}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-stroke pt-3 text-xs font-semibold text-ink-soft">
                      <p
                        suppressHydrationWarning
                        title={formatTimestamp(invoice.created_at)}
                      >
                        {t("dashboard.page.createdAt", { date: formatTimestamp(invoice.created_at) })}
                      </p>
                      <p
                        suppressHydrationWarning
                        title={formatTimestamp(invoice.expires_at)}
                      >
                        {t("dashboard.invoices.expiresOn", { date: formatTimestamp(invoice.expires_at) })}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link
                        className={smallSecondaryButton}
                        prefetch={false}
                        {...invoiceLink(invoice.id)}
                      >
                        {t("dashboard.invoices.open")}
                      </Link>
                      <button
                        className={smallSecondaryButton}
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleInvoice(invoice.id)}
                      >
                        {isExpanded ? t("dashboard.invoices.hide") : t("dashboard.invoices.details")}
                      </button>
                      {isArchivable ? (
                        <button
                          className={smallSecondaryButton}
                          type="button"
                          onClick={() => openArchiveModal(invoice.id)}
                        >
                          {t("dashboard.invoices.archive")}
                        </button>
                      ) : null}
                    </div>
                    {isExpanded ? (
                      <div className="mt-4 grid gap-4 rounded-xl border border-stroke bg-white/80 p-4 shadow-soft">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="grid gap-2">
                            <p className={labelClass}>{t("dashboard.invoices.context")}</p>
                            <p className="break-all text-sm">{invoice.id}</p>
                            {context.details.map(detail => <p className="break-words text-sm" key={detail}>{detail}</p>)}
                            <p className={labelClass}>{t("dashboard.invoices.createdAt")}</p>
                            <p
                              className="text-sm font-semibold text-ink"
                              title={
                                formatTimestamp(invoice.created_at)
                              }
                            >
                              {formatTimestamp(invoice.created_at)}
                            </p>
                          </div>
                          <div className="grid gap-2">
                            <p className={labelClass}>{t("dashboard.invoices.detectedAt")}</p>
                            <p
                              className="text-sm font-semibold text-ink"
                              title={
                                formatTimestamp(invoice.detected_at)
                              }
                            >
                              {formatTimestamp(invoice.detected_at)}
                            </p>
                          </div>
                          <div className="grid gap-2">
                            <p className={labelClass}>{t("dashboard.invoices.confirmedAt")}</p>
                            <p
                              className="text-sm font-semibold text-ink"
                              title={
                                formatTimestamp(invoice.confirmed_at)
                              }
                            >
                              {formatTimestamp(invoice.confirmed_at)}
                            </p>
                          </div>
                          <div className="grid gap-2">
                            <p className={labelClass}>{t("dashboard.invoices.expiresAt")}</p>
                            <p
                              className="text-sm font-semibold text-ink"
                              title={
                                formatTimestamp(invoice.expires_at)
                              }
                            >
                              {formatTimestamp(invoice.expires_at)}
                            </p>
                          </div>
                          <div className="grid gap-2">
                            <p className={labelClass}>{t("settings.confirmationTarget")}</p>
                            <p className="text-sm font-semibold text-ink">
                              {invoice.confirmation_target}
                            </p>
                          </div>
                          <div className="grid gap-2">
                            <p className={labelClass}>{t("dashboard.invoices.subaddressIndex")}</p>
                            <p className="text-sm font-semibold text-ink">
                              {invoice.subaddress_index ?? "-"}
                            </p>
                          </div>
                          {invoice.archived_at ? (
                            <div className="grid gap-2">
                              <p className={labelClass}>{t("dashboard.invoices.archivedAt")}</p>
                              <p
                                className="text-sm font-semibold text-ink"
                                title={
                                  formatTimestamp(invoice.archived_at)
                                }
                              >
                                {formatTimestamp(invoice.archived_at)}
                              </p>
                            </div>
                          ) : null}
                          {invoice.paid_after_expiry_at ? (
                            <div className="grid gap-2">
                              <p className={labelClass}>{t("dashboard.invoices.paidAfterExpiryAt")}</p>
                              <p
                                className="text-sm font-semibold text-ink"
                                title={
                                  formatTimestamp(invoice.paid_after_expiry_at)
                                }
                              >
                                {formatTimestamp(invoice.paid_after_expiry_at)}
                              </p>
                            </div>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {mode !== "tour" ? (
                            <button
                              className={smallSecondaryButton}
                              type="button"
                              onClick={() => setTransactionsInvoiceId(invoice.id)}
                            >
                              {t("dashboard.invoices.viewTransactions")}
                            </button>
                          ) : null}
                          {isArchivable ? (
                            <button
                              className={smallSecondaryButton}
                              type="button"
                              onClick={() => openArchiveModal(invoice.id)}
                            >
                              {t("dashboard.invoices.archiveInvoice")}
                            </button>
                          ) : !invoice.archived_at ? (
                            <p className="text-xs font-semibold text-ink-soft">
                              {t("dashboard.invoices.cannotArchive", { status: invoiceStatusName(invoice.status, t) })}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div className="invoice-table overflow-hidden rounded-surface border border-stroke bg-card shadow-soft">
              <table className="w-full table-fixed border-collapse text-left text-sm">
                <colgroup>
                  <col />
                  <col className="w-[12.5rem]" />
                  <col className="w-[10rem]" />
                  <col className="w-[9.5rem]" />
                  <col className="w-[16.5rem]" />
                </colgroup>
                <thead className="bg-sand/40">
                  <tr className="border-b border-stroke">
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">
                      {t("dashboard.invoices.invoice")}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">
                      <Link
                        className="underline underline-offset-4"
                        href={sortHref("amount_xmr")}
                      >
                        {t("dashboard.invoices.amount")}{sortIndicator("amount_xmr")}
                      </Link>
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">
                      <Link
                        className="underline underline-offset-4"
                        href={sortHref("status")}
                      >
                        {t("dashboard.invoices.status")}{sortIndicator("status")}
                      </Link>
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">
                      <Link
                        className="block underline underline-offset-4"
                        href={sortHref("confirmations")}
                      >
                        <span className="whitespace-nowrap">{t("dashboard.invoices.confirmations")}</span>{" "}
                        <span className="inline-block">{sortIndicator("confirmations")}</span>
                      </Link>
                    </th>
                    <th className="border-l border-stroke px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">
                      {t("dashboard.invoices.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeList.map((invoice) => {
                    const isExpanded = expandedInvoiceId === invoice.id;
                const context = invoiceContext(invoice.metadata, (order) => t("dashboard.invoices.orderLabel", { order }));
                    const showPaidAfterExpiry = Boolean(
                      invoice.paid_after_expiry,
                    );
                    const isArchivable =
                      !invoice.archived_at &&
                      (invoice.status === "pending" ||
                        invoice.status === "expired" ||
                        invoice.status === "invalid");
                    return (
                      <Fragment key={invoice.id}>
                        <tr
                          className={`border-b border-stroke transition-colors hover:bg-white/70 ${invoice.archived_at ? "bg-ink/5" : ""}`}
                        >
                          <td className="min-w-0 px-4 py-3 align-top">
                            <div className="grid min-w-0 gap-1 text-left">
                              {context.title ? <p className="break-words text-sm font-semibold">{context.title}</p> : null}
                              <Link
                                className="block truncate font-mono text-xs text-ink underline underline-offset-4"
                                prefetch={false}
                                {...invoiceLink(invoice.id)}
                                title={invoice.id}
                              >
                                {invoice.id}
                              </Link>
                              <span className="truncate text-xs text-ink-soft/80">
                                {invoice.address.slice(0, 18)}…
                                {invoice.address.slice(-10)}
                              </span>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {context.source ? <StatusBadge label={invoiceSourceLabel(context.source, t) ?? ""} /> : null}
                              {invoice.archived_at ? (
                                <StatusBadge label={t("dashboard.invoices.archived")} />
                              ) : null}
                              {showPaidAfterExpiry ? (
                                <StatusBadge
                                  label={t("dashboard.invoices.paidAfterExpiry")}
                                  tone="detected"
                                />
                              ) : null}
                            </div>
                          </td>
                          <td className="break-all px-4 py-3 align-top font-mono text-sm font-semibold text-ink">
                            <span>{formatXmrAmount(invoice.amount_xmr)}</span>{" "}<span className="inline-block">XMR</span>
                            {hasPartialAmount(
                              invoice.amount_paid_xmr,
                              invoice.amount_remaining_xmr,
                            ) ? (
                              <span className="mt-1 block font-sans text-xs text-amber-900">
                                {t("dashboard.invoices.received", { amount: formatXmrAmount(invoice.amount_paid_xmr ?? "0") })}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <StatusBadge
                              className="px-2 py-1 leading-tight"
                              label={formatStatus(invoice, t)}
                              tone={statusTone(invoice.status)}
                            />
                          </td>
                          <td className="px-4 py-3 align-top font-semibold text-ink whitespace-nowrap">
                            {invoice.confirmations ?? 0}/
                            {invoice.confirmation_target}
                          </td>
                          <td className="border-l border-stroke px-4 py-3 align-top">
                            <div className="flex min-w-0 flex-wrap gap-2">
                              <Link
                                className={smallSecondaryButton}
                                prefetch={false}
                                {...invoiceLink(invoice.id)}
                              >
                                {t("dashboard.invoices.open")}
                              </Link>
                              <button
                                className={smallSecondaryButton}
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleInvoice(invoice.id)}
                              >
                                {isExpanded ? t("dashboard.invoices.hide") : t("dashboard.invoices.details")}
                              </button>
                              {isArchivable ? (
                                <button
                                  className={smallSecondaryButton}
                                  type="button"
                                  onClick={() => openArchiveModal(invoice.id)}
                                >
                                  {t("dashboard.invoices.archive")}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                        {isExpanded ? (
                          <tr className="border-b border-stroke">
                            <td className="px-4 py-4" colSpan={5}>
                              <div className="grid gap-4 rounded-xl border border-stroke bg-white/80 p-4 shadow-soft">
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div className="grid gap-2">
                                    <p className={labelClass}>{t("dashboard.invoices.context")}</p>
                            <p className="break-all text-sm">{invoice.id}</p>
                            {context.details.map(detail => <p className="break-words text-sm" key={detail}>{detail}</p>)}
                            <p className={labelClass}>{t("dashboard.invoices.createdAt")}</p>
                                    <p
                                      className="text-sm font-semibold text-ink"
                                      title={
                                        formatTimestamp(invoice.created_at)
                                      }
                                    >
                                      {formatTimestamp(invoice.created_at)}
                                    </p>
                                  </div>
                                  <div className="grid gap-2">
                                    <p className={labelClass}>{t("dashboard.invoices.detectedAt")}</p>
                                    <p
                                      className="text-sm font-semibold text-ink"
                                      title={
                                        formatTimestamp(invoice.detected_at)
                                      }
                                    >
                                      {formatTimestamp(invoice.detected_at)}
                                    </p>
                                  </div>
                                  <div className="grid gap-2">
                                    <p className={labelClass}>{t("dashboard.invoices.confirmedAt")}</p>
                                    <p
                                      className="text-sm font-semibold text-ink"
                                      title={
                                        formatTimestamp(invoice.confirmed_at)
                                      }
                                    >
                                      {formatTimestamp(invoice.confirmed_at)}
                                    </p>
                                  </div>
                                  <div className="grid gap-2">
                                    <p className={labelClass}>{t("dashboard.invoices.expiresAt")}</p>
                                    <p
                                      className="text-sm font-semibold text-ink"
                                      title={
                                        formatTimestamp(invoice.expires_at)
                                      }
                                    >
                                      {formatTimestamp(invoice.expires_at)}
                                    </p>
                                  </div>
                                </div>
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div className="grid gap-2">
                                    <p className={labelClass}>
                                      {t("settings.confirmationTarget")}
                                    </p>
                                    <p className="text-sm font-semibold text-ink">
                                      {invoice.confirmation_target}
                                    </p>
                                  </div>
                                  <div className="grid gap-2">
                                    <p className={labelClass}>
                                      {t("dashboard.invoices.subaddressIndex")}
                                    </p>
                                    <p className="text-sm font-semibold text-ink">
                                      {invoice.subaddress_index ?? "-"}
                                    </p>
                                  </div>
                                  {invoice.archived_at ? (
                                    <div className="grid gap-2">
                                      <p className={labelClass}>{t("dashboard.invoices.archivedAt")}</p>
                                      <p
                                        className="text-sm font-semibold text-ink"
                                        title={
                                          formatTimestamp(invoice.archived_at)
                                        }
                                      >
                                        {formatTimestamp(invoice.archived_at)}
                                      </p>
                                    </div>
                                  ) : null}
                                  {invoice.paid_after_expiry_at ? (
                                    <div className="grid gap-2">
                                      <p className={labelClass}>
                                        {t("dashboard.invoices.paidAfterExpiryAt")}
                                      </p>
                                      <p
                                        className="text-sm font-semibold text-ink"
                                        title={
                                          formatTimestamp(
                                            invoice.paid_after_expiry_at,
                                          )
                                        }
                                      >
                                        {formatTimestamp(
                                          invoice.paid_after_expiry_at,
                                        )}
                                      </p>
                                    </div>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-3">
                                  {mode !== "tour" ? (
                                    <button
                                      className={secondaryButton}
                                      type="button"
                                      onClick={() =>
                                        setTransactionsInvoiceId(invoice.id)
                                      }
                                    >
                                      {t("dashboard.invoices.viewTransactions")}
                                    </button>
                                  ) : null}
                                  {isArchivable ? (
                                    <button
                                      className={secondaryButton}
                                      type="button"
                                      onClick={() =>
                                        openArchiveModal(invoice.id)
                                      }
                                    >
                                      {t("dashboard.invoices.archiveInvoice")}
                                    </button>
                                  ) : !invoice.archived_at ? (
                                    <p className="text-sm text-ink-soft">
                                      {t("dashboard.invoices.cannotArchive", { status: invoiceStatusName(invoice.status, t) })}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {mode !== "tour" ? (
              <nav
                className="flex flex-wrap items-center justify-between gap-3 border-t border-stroke pt-4"
                aria-label={t("dashboard.invoices.pages")}
              >
                <p className="text-sm text-ink-soft">
                  {t("dashboard.invoices.showing", { start: resultStart, end: resultEnd, count: total })}
                </p>
                {totalPages > 1 ? (
                  <div className="flex items-center gap-2">
                    {page > 1 ? (
                      <Link
                        className={smallSecondaryButton}
                        href={buildInvoicesHref({ page: page - 1 })}
                      >
                        {t("dashboard.invoices.previous")}
                      </Link>
                    ) : null}
                    <span className="px-2 text-xs font-semibold text-ink-soft">
                      {t("dashboard.invoices.pageOf", { page, total: totalPages })}
                    </span>
                    {page < totalPages ? (
                      <Link
                        className={smallSecondaryButton}
                        href={buildInvoicesHref({ page: page + 1 })}
                      >
                        {t("dashboard.invoices.next")}
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </nav>
            ) : null}
          </>
        )}
      </div>
      {isCreateOpen ? (
        <>
          <CreateInvoiceModal
            key={createModalKey}
            mode={mode}
            defaultConfirmationTarget={defaultConfirmationTarget}
            onClose={closeCreate}
          />
        </>
      ) : null}

      {archiveModalInvoiceId ? (
        <AccessibleDialog
          ariaLabelledBy="archive-invoice-title"
          onClose={closeArchiveModal}
          panelClassName="max-h-[calc(100dvh-1.5rem)] max-w-lg p-5 sm:rounded-surface sm:p-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-ink-soft">
                {t("dashboard.invoices.archiveInvoice")}
              </p>
              <h2
                className="mt-1 font-sans text-xl font-semibold sm:text-2xl"
                id="archive-invoice-title"
              >
                {t("dashboard.invoices.archiveTitle")}
              </h2>
              <p className="mt-2 text-sm text-ink-soft">
                {t("dashboard.invoices.archiveHelp")}
              </p>
              {mode === "tour" ? (
                <p className="mt-2 text-sm font-semibold text-ink-soft">
                  {t("dashboard.invoices.demoNoChanges")}
                </p>
              ) : null}
            </div>
            <button
              className={secondaryButton}
              type="button"
              onClick={closeArchiveModal}
            >
              {t("common.close")}
            </button>
          </div>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              className={secondaryButton}
              type="button"
              onClick={closeArchiveModal}
            >
              {t("common.cancel")}
            </button>
            <form action={archiveAction}>
              <input
                type="hidden"
                name="invoice_id"
                value={archiveModalInvoiceId}
              />
              {archiveState.error ? <p role="alert" className="mb-3 text-sm text-red-700">{archiveState.error}</p> : null}
              <PendingSubmitButton className={primaryButton} pendingLabel={t("dashboard.invoices.archiving")}>
                {t("dashboard.invoices.archiveInvoice")}
              </PendingSubmitButton>
            </form>
          </div>
        </AccessibleDialog>
      ) : null}
      {transactionsInvoiceId ? (
        <InvoiceTransactionsDialog
          invoiceId={transactionsInvoiceId}
          key={transactionsInvoiceId}
          onClose={() => setTransactionsInvoiceId(null)}
        />
      ) : null}
    </section>
  );
}
