"use client";

import type { ReactNode } from "react";
import type { MouseEvent } from "react";
import { useRef, useState } from "react";
import { useI18n } from "./i18n-provider";

type MobileNavProps = {
  children: ReactNode;
};

export default function MobileNav({ children }: MobileNavProps) {
  const { t } = useI18n();
  const summaryRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);

  const handleSummaryClick = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    setOpen((current) => !current);
  };

  const handleNavigationClick = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element)) return;

    const item = event.target.closest("a[href], button");
    if (item && event.currentTarget.contains(item)) {
      // The dialog opens after navigation and restores the active element on close.
      // Its trigger will be hidden by then, so use the visible menu disclosure.
      if (item.getAttribute("aria-haspopup") === "dialog") {
        summaryRef.current?.focus();
      }
      setOpen(false);
    }
  };

  return (
    <details className="mobile-nav" open={open} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        event.preventDefault();
        setOpen(false);
        summaryRef.current?.focus();
      }
    }}>
      <summary
        ref={summaryRef}
        aria-controls="mobile-navigation"
        aria-expanded={open}
        aria-label={open ? t("nav.closeMenu") : t("nav.openMenu")}
        onClick={handleSummaryClick}
      >
        {t("nav.menu")}
      </summary>
      <nav
        id="mobile-navigation"
        className="mobile-nav-panel"
        aria-label={t("nav.mobile")}
        onClick={handleNavigationClick}
      >
        {children}
      </nav>
    </details>
  );
}
