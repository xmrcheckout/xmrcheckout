"use client";

import { useState } from "react";

import { useI18n } from "./i18n-provider";

type CopyIconButtonProps = {
  value: string;
  label: string;
  className?: string;
  // On sample pages: the button stays reachable but does nothing, and this element says why.
  disabledNoteId?: string;
};

export default function CopyIconButton({
  value,
  label,
  className,
  disabledNoteId,
}: CopyIconButtonProps) {
  const { t } = useI18n();
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <>
      {copyFailed ? <div className="min-w-0 text-sm text-red-700" role="alert">
        <p>{t("common.copyFailed")}</p>
        <code className="block break-all select-text">{value}</code>
      </div> : null}
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? t("common.copiedToClipboard", { label }) : ""}
      </span>
      <button
        type="button"
        aria-label={label}
        title={copied ? t("common.copied") : label}
        onClick={disabledNoteId ? undefined : handleCopy}
        aria-disabled={disabledNoteId ? true : undefined}
        aria-describedby={disabledNoteId}
        className={`js-only ${
          disabledNoteId ? "inline-flex h-11 w-11 shrink-0 cursor-not-allowed items-center justify-center rounded-xl border border-stroke bg-white/80 text-ink-soft opacity-70" :
          className ??
          "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-stroke bg-white/80 text-ink-soft transition hover:border-ink/30 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay focus-visible:ring-offset-2 print:hidden"
        }`}
      >
        {copied ? (
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              d="M20 6 9 17l-5-5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              d="M8 5h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M6 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </button>
    </>
  );
}
