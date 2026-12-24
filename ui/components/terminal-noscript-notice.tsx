import { getI18n } from "../lib/i18n/server";

// The terminal renders only in the browser, so without JavaScript its page is blank.
export default async function TerminalNoScriptNotice() {
  const { t } = await getI18n();
  return (
    <noscript>
      <main id="main-content" tabIndex={-1} className="bg-cream px-4 py-6 text-center text-ink">
        <p className="mx-auto max-w-md font-semibold">{t("terminal.noscript")}</p>
      </main>
    </noscript>
  );
}
