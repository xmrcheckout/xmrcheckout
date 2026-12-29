"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import QRCode from "qrcode";
import { deleteTerminal, deleteTerminalTourAction, saveTerminal, saveTerminalTourAction, showTerminalLink, type DeleteTerminalState, type TerminalState } from "../app/(app)/dashboard/terminal-actions";
import ConfirmSubmitButton from "./confirm-submit-button";
import CopyCodeBlock from "./copy-code-block";
import { useI18n } from "./i18n-provider";

export type TerminalData = {
  id: string; name: string; default_currency: string; confirmation_target: number;
  large_sale_amount: string | null; large_sale_confirmation_target: number;
  expiry_minutes: number; enabled: boolean; created_at: string | null; last_used_at: string | null; link_available: boolean;
};
const inputClass = "mt-1 w-full rounded-xl border border-stroke bg-white px-4 py-3 text-ink";

function SaveButton({ existing }: { existing: boolean }) {
  const { t } = useI18n();
  const { pending } = useFormStatus();
  return <button disabled={pending} className="min-h-11 justify-self-start rounded-xl bg-ink px-5 py-2 text-cream disabled:opacity-60">{pending ? t("common.saving") : existing ? t("terminals.save") : t("terminals.create")}</button>;
}

function ShowLinkButton() {
  const { t } = useI18n();
  const { pending } = useFormStatus();
  return <button disabled={pending} className="inline-flex min-h-11 items-center justify-self-start rounded-xl border border-stroke px-4 py-2 text-sm font-semibold transition hover:border-ink/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/50 disabled:opacity-60">{pending ? t("terminals.showingLink") : t("terminals.showLink")}</button>;
}

function NewLink({ url }: { url: string }) {
  const { t } = useI18n();
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 360 }).then(setQr).catch(() => setQr(null)); }, [url]);
  return <div className="grid min-w-0 gap-3 rounded-xl border border-clay bg-white/70 p-4">
    <p className="font-semibold">{t("terminals.linkOnce")}</p>
    <p className="text-sm text-ink-soft">{t("terminals.linkWarning")}</p>
    {qr ? <Image src={qr} alt={t("terminals.linkQrAlt")} width={200} height={200} unoptimized className="rounded-lg bg-white" /> : null}
    <CopyCodeBlock label={t("terminals.linkLabel")} copyLabel={t("terminals.copyLink")} className="overflow-x-auto rounded-xl bg-ink p-5 pt-16 font-mono text-sm text-cream">{url}</CopyCodeBlock>
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-self-start rounded-xl border border-stroke px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">{t("terminals.openLink")}</a>
  </div>;
}

function DeleteSubmit() {
  const { t } = useI18n();
  const { pending } = useFormStatus();
  return <button disabled={pending} className="min-h-11 rounded-xl bg-red-700 px-5 py-2 font-semibold text-white disabled:opacity-60">{pending ? t("terminals.deleting") : t("terminals.deletePermanently")}</button>;
}

// Deletion cannot be undone, so it is offered only for disabled terminals and needs a second confirmation.
function DeleteTerminal({ id, mode }: { id: string; mode: "live" | "tour" }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [state, action] = useFormState<DeleteTerminalState, FormData>(mode === "tour" ? deleteTerminalTourAction : deleteTerminal, { error: "", success: "" });
  const warning = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (confirming) warning.current?.focus();
    else if (opened.current) opener.current?.focus();
    opened.current = confirming;
  }, [confirming]);
  return <div className="grid min-w-0 gap-3 border-t border-stroke pt-4">
    {confirming ? <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={id} />
      <p ref={warning} tabIndex={-1} className="border-l-2 border-red-700 px-4 py-3 text-sm focus:outline-none">{t("terminals.deleteWarning")}</p>
      <div className="flex flex-wrap gap-3"><DeleteSubmit /><button type="button" onClick={() => setConfirming(false)} className="min-h-11 rounded-xl border border-stroke px-5 py-2">{t("common.cancel")}</button></div>
    </form> : <p><button ref={opener} type="button" onClick={() => setConfirming(true)} className="min-h-11 rounded-xl border border-red-700 px-5 py-2 text-red-700">{t("terminals.delete")}</button></p>}
    <p role="status" className={state.error ? "text-red-700" : "text-ink"}>{state.error || state.success}</p>
  </div>;
}

export default function TerminalEditor({ terminal, currencies, mode = "live" }: { terminal?: TerminalData; currencies: string[]; mode?: "live" | "tour" }) {
  const save = mode === "tour" ? saveTerminalTourAction : saveTerminal;
  const { t } = useI18n();
  const empty = { name: "", default_currency: "XMR", confirmation_target: "0", large_sale_amount: "", large_sale_confirmation_target: "10", expiry_minutes: "15" };
  const [values, setValues] = useState(terminal ? {
    name: terminal.name, default_currency: terminal.default_currency, confirmation_target: String(terminal.confirmation_target),
    large_sale_amount: terminal.large_sale_amount ?? "", large_sale_confirmation_target: String(terminal.large_sale_confirmation_target),
    expiry_minutes: String(terminal.expiry_minutes),
  } : empty);
  const [enabled, setEnabled] = useState(terminal?.enabled ?? true);
  const field = (name: keyof typeof values) => ({ value: values[name], onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues(current => ({ ...current, [name]: event.target.value })) });
  const [state, action] = useFormState<TerminalState, FormData>(async (previous, data) => {
    const result = await save(previous, data);
    if (result.success && !terminal) { setValues(empty); setEnabled(true); }
    return result;
  }, { error: "", success: "", url: "" });
  const [rotated, rotate] = useFormState<TerminalState, FormData>(save, { error: "", success: "", url: "" });
  const [shown, show] = useFormState<TerminalState, FormData>(mode === "tour" ? saveTerminalTourAction : showTerminalLink, { error: "", success: "", url: "" });
  const prefix = useId();
  return <div className="grid min-w-0 gap-6"><form action={action} onReset={event => event.preventDefault()} className="grid min-w-0 gap-4">
    <input type="hidden" name="id" value={terminal?.id ?? ""} />
    <div><label htmlFor={`${prefix}-name`}>{t("terminals.name")}</label><input id={`${prefix}-name`} name="name" {...field("name")} required maxLength={100} placeholder={t("terminals.namePlaceholder")} className={inputClass} /></div>
    <div className="grid gap-4 sm:grid-cols-3">
      <div><label htmlFor={`${prefix}-currency`}>{t("terminals.defaultCurrency")}</label><select id={`${prefix}-currency`} name="default_currency" {...field("default_currency")} className={inputClass}>
        <option>XMR</option>{currencies.map(code => <option key={code}>{code}</option>)}</select></div>
      <div><label htmlFor={`${prefix}-target`}>{t("settings.requiredConfirmations")}</label><input id={`${prefix}-target`} name="confirmation_target" type="number" min={0} max={10} {...field("confirmation_target")} required className={inputClass} /></div>
      <div><label htmlFor={`${prefix}-expiry`}>{t("terminals.expiryMinutes")}</label><input id={`${prefix}-expiry`} name="expiry_minutes" type="number" min={2} max={60} {...field("expiry_minutes")} required className={inputClass} /></div>
    </div>
    <p className="text-sm text-ink-soft">{t("terminals.zeroConfNote")}</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><label htmlFor={`${prefix}-large-amount`}>{t("terminals.largeSaleAmount", { currency: values.default_currency })}</label><input id={`${prefix}-large-amount`} name="large_sale_amount" inputMode="decimal" autoComplete="off" maxLength={24} {...field("large_sale_amount")} aria-describedby={`${prefix}-large-note`} className={inputClass} /></div>
      <div><label htmlFor={`${prefix}-large-target`}>{t("terminals.largeSaleConfirmations")}</label><input id={`${prefix}-large-target`} name="large_sale_confirmation_target" type="number" min={0} max={10} {...field("large_sale_confirmation_target")} required aria-describedby={`${prefix}-large-note`} className={inputClass} /></div>
    </div>
    <p id={`${prefix}-large-note`} className="text-sm text-ink-soft">{t("terminals.largeSaleNote")}</p>
    <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="enabled" checked={enabled} onChange={event => setEnabled(event.target.checked)} />{t("terminals.enabled")}</label>
    <p role="status" className={state.error ? "text-red-700" : "text-ink"}>{state.error || state.success}</p>
    {state.url ? <NewLink url={state.url} /> : null}
    <SaveButton existing={!!terminal} />
  </form>
  {terminal ? <form action={show} className="grid min-w-0 gap-3 border-t border-stroke pt-4">
    <input type="hidden" name="id" value={terminal.id} />
    {terminal.link_available || mode === "tour" ? <ShowLinkButton /> : <p className="text-sm text-ink-soft">{t("terminals.linkNotStored")}</p>}
    <p role="status" className={shown.error ? "text-red-700" : "text-ink"}>{shown.error || shown.success}</p>
    {shown.url && !rotated.url ? <NewLink url={shown.url} /> : null}
  </form> : null}
  {terminal ? <form action={rotate} className="grid min-w-0 gap-3 border-t border-stroke pt-4">
    <input type="hidden" name="id" value={terminal.id} />
    <input type="hidden" name="mode" value="rotate" />
    <p className="text-sm text-ink-soft">{t("terminals.lostDevice")}</p>
    <ConfirmSubmitButton pendingLabel={t("terminals.replacing")} label={t("terminals.newLink")} confirmLabel={t("terminals.replaceLink")} description={t("terminals.replaceDescription")} />
    <p role="status" className={rotated.error ? "text-red-700" : "text-ink"}>{rotated.error || rotated.success}</p>
    {rotated.url ? <NewLink url={rotated.url} /> : null}
  </form> : null}
  {terminal && terminal.enabled ? <p className="border-t border-stroke pt-4 text-sm text-ink-soft">{t("terminals.deleteNote")}</p> : null}
  {terminal && !terminal.enabled ? <DeleteTerminal id={terminal.id} mode={mode} /> : null}</div>;
}
