// Checks that the public tour's controls lead where they say. Needs tests/fixture-server.cjs for the dashboard part.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const base = process.argv[2] || "http://127.0.0.1:3336";
const widths = (process.env.TOUR_WIDTHS || "320,390,768,1440").split(",").map(Number);
const ink = "rgb(16, 18, 23)";

async function checkInvoices(page) {
  const list = page.getByRole("main");
  const ids = async () => (await list.getByRole("link", { name: /^demo_inv_/ }).filter({ visible: true }).allTextContents()).map(id => id.trim());
  for (const [query, expected] of [
    ["", ["demo_inv_pending", "demo_inv_terminal", "demo_inv_detected", "demo_inv_confirmed"]],
    ["&status=active&archived=1", ["demo_inv_pending", "demo_inv_terminal", "demo_inv_detected", "demo_inv_confirmed"]],
    ["&status=partially_paid", []],
    ["&status=expired&archived=1", ["demo_inv_expired"]],
    ["&status=nonsense", ["demo_inv_pending", "demo_inv_terminal", "demo_inv_detected", "demo_inv_confirmed"]],
  ]) {
    await page.goto(base + "/tour?tab=invoices" + query, { waitUntil: "load" });
    assert.deepEqual(await ids(), expected, "invoices shown for " + (query || "no filter"));
  }
  await page.goto(base + "/tour?tab=invoices&status=active", { waitUntil: "load" });
  const pill = page.getByRole("group", { name: "Invoice status filters" }).getByRole("link", { name: "Active", exact: true });
  if (await pill.isVisible()) assert.equal(await pill.evaluate(e => getComputedStyle(e).backgroundColor), ink, "Active is highlighted");

  // Every invoice opens its own page, from its ID, from Open and from the overview.
  for (const [id, title, state] of [
    ["demo_inv_pending", "Order #1027", "pending"],
    ["demo_inv_detected", "Subscription renewal", "payment_detected"],
    ["demo_inv_confirmed", "Invoice #8841", "confirmed"],
  ]) {
    for (const from of ["id", "open", "overview"]) {
      await page.goto(base + (from === "overview" ? "/tour" : "/tour?tab=invoices"), { waitUntil: "load" });
      const link = list.locator(`a[href="/tour?tab=invoice&id=${id}"]`).filter({ visible: true });
      await (from === "open" ? link.filter({ hasText: /^Open$/ }) : link.first()).click();
      await page.waitForURL(base + "/tour?tab=invoice&id=" + id);
      const preview = page.getByRole("region", { name: "Simulated checkout preview" });
      await preview.getByText(title, { exact: true }).waitFor();
      assert.equal(await preview.locator("select").inputValue(), state, id + " opens in its own state");
      await list.getByText(id, { exact: true }).waitFor();
    }
  }
}

async function checkPaymentLinks(page, request) {
  for (const [id, title, amount] of [["demo_link_ebook", "E-book: Monero for shops", "0.05 XMR"], ["demo_link_tip", "Tip jar", "0.01 XMR"]]) {
    const target = "/tour?tab=invoice&link=" + id;
    const redirect = await request.get(base + "/pay/" + id, { maxRedirects: 0 });
    assert.equal(redirect.status(), 307);
    assert.equal(redirect.headers().location, target, "a relative redirect works behind the proxy");
    await page.goto(base + "/pay/" + id, { waitUntil: "load" });
    assert.equal(page.url(), base + target);
    const preview = page.getByRole("region", { name: "Simulated checkout preview" });
    await preview.getByText(title, { exact: true }).waitFor();
    await preview.getByText(amount, { exact: true }).waitFor();
    assert.equal(await preview.locator("select").inputValue(), "pending");

    await page.goto(base + "/tour?tab=payment-links", { waitUntil: "load" });
    assert.equal(await page.getByRole("link", { name: new RegExp("^Open .*" + title) }).getAttribute("href"), target);
    await page.goto(base + "/tour?tab=payment-links&link=" + id, { waitUntil: "load" });
    await page.getByRole("tab", { name: "Printed sign" }).click();
    const sign = page.getByRole("article", { name: "Sign preview" });
    await sign.getByText("Simulated—no payment requested", { exact: true }).waitFor();
    assert.ok((await sign.getByRole("img", { name: "QR code for this payment link" }).getAttribute("data-qr-url")).endsWith("/pay/" + id));
  }
}

async function checkWebhookTabs(page, path) {
  for (const active of ["settings", "history"]) {
    await page.goto(base + path + "?tab=webhooks&webhook_tab=" + active, { waitUntil: "load" });
    const tabs = await page.locator('nav a[href*="webhook_tab="]').evaluateAll(links => links.map(link => ({
      tab: new URL(link.href).searchParams.get("webhook_tab"), current: link.getAttribute("aria-current"),
      background: getComputedStyle(link).backgroundColor, color: getComputedStyle(link).color,
    })));
    assert.equal(tabs.length, 2, path);
    for (const tab of tabs) {
      assert.equal(tab.current, tab.tab === active ? "page" : null);
      assert.equal(tab.background === ink, tab.tab === active, path + " shows which webhook view is open: " + JSON.stringify(tab));
    }
    const open = tabs.find(tab => tab.tab === active);
    assert.equal(open.color, "rgb(255, 255, 255)", "readable label on the open tab");
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
  try {
    await Promise.all(widths.map(async width => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
      const page = await context.newPage();
      const posts = [];
      page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
      await checkInvoices(page);
      await checkPaymentLinks(page, context.request);
      await checkWebhookTabs(page, "/tour");
      for (const path of ["/tour", "/tour?tab=invoices", "/tour?tab=invoice&id=demo_inv_expired", "/tour?tab=webhooks"]) {
        await page.goto(base + path, { waitUntil: "load" });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + " overflows at " + width);
      }
      assert.deepEqual(posts, [], "the tour's links never submit anything");
      await context.addCookies([{ name: "xmrcheckout_api_key", value: "fixture-only-api-key", url: base }]);
      await checkWebhookTabs(page, "/dashboard");
      await context.close();
      console.log("Tour controls passed:", width);
    }));
    // The same links and filters work without JavaScript.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", javaScriptEnabled: false });
    const page = await context.newPage();
    await checkInvoices(page);
    await context.close();
    console.log("Tour controls passed without JavaScript.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
