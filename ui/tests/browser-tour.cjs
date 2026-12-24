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
    await page.goto(base + "/demo?tab=invoices" + query, { waitUntil: "load" });
    assert.deepEqual(await ids(), expected, "invoices shown for " + (query || "no filter"));
  }
  await page.goto(base + "/demo?tab=invoices&status=active", { waitUntil: "load" });
  const pill = page.getByRole("group", { name: "Invoice status filters" }).getByRole("link", { name: "Active", exact: true });
  if (await pill.isVisible()) assert.equal(await pill.evaluate(e => getComputedStyle(e).backgroundColor), ink, "Active is highlighted");

  // Every invoice opens its own page, from its ID, from Open and from the overview.
  for (const [id, title, heading] of [
    ["demo_inv_pending", "Order #1027", "Send the exact amount to this address"],
    ["demo_inv_detected", "Subscription renewal", "Payment detected. 1/2 confirmations"],
    ["demo_inv_confirmed", "Invoice #8841", "Payment confirmed on-chain at 1 confirmation"],
  ]) {
    for (const from of ["id", "open", "overview"]) {
      await page.goto(base + (from === "overview" ? "/demo" : "/demo?tab=invoices"), { waitUntil: "load" });
      const link = list.locator(`a[href="/demo?tab=invoice&id=${id}"]`).filter({ visible: true });
      await (from === "open" ? link.filter({ hasText: /^Open$/ }) : link.first()).click();
      await page.waitForURL(base + "/demo?tab=invoice&id=" + id);
      const preview = page.getByRole("region", { name: "Simulated checkout preview" });
      await preview.getByRole("heading", { name: title, exact: true }).waitFor();
      await preview.getByRole("heading", { name: heading, exact: true }).waitFor();
      await list.getByText(id, { exact: true }).waitFor();
    }
  }
}

async function checkPaymentLinks(page, request) {
  for (const [id, title, amount] of [["demo_link_ebook", "E-book: Monero for shops", "0.05 XMR"], ["demo_link_tip", "Tip jar", "0.01 XMR"]]) {
    const target = "/demo?tab=invoice&link=" + id;
    const redirect = await request.get(base + "/pay/" + id, { maxRedirects: 0 });
    assert.equal(redirect.status(), 307);
    assert.equal(redirect.headers().location, target, "a relative redirect works behind the proxy");
    await page.goto(base + "/pay/" + id, { waitUntil: "load" });
    assert.equal(page.url(), base + target);
    const preview = page.getByRole("region", { name: "Simulated checkout preview" });
    await preview.getByRole("heading", { name: title, exact: true }).waitFor();
    await preview.getByText(amount, { exact: true }).waitFor();
    await preview.getByRole("heading", { name: "Send the exact amount to this address", exact: true }).waitFor();

    await page.goto(base + "/demo?tab=payment-links", { waitUntil: "load" });
    assert.equal(await page.getByRole("link", { name: new RegExp("^Open .*" + title) }).getAttribute("href"), target);
    await page.goto(base + "/demo?tab=payment-links&link=" + id, { waitUntil: "load" });
    await page.getByRole("tab", { name: "Printed sign" }).click();
    const sign = page.getByRole("article", { name: "Sign preview" });
    await sign.getByText("Simulated—no payment requested", { exact: true }).waitFor();
    assert.ok((await sign.getByRole("img", { name: "QR code for this payment link" }).getAttribute("data-qr-url")).endsWith("/pay/" + id));
  }
}

// The sample page looks like the real one but can never start a payment, and says why its buttons do nothing.
async function checkSamplePage(page) {
  const rates = [];
  page.on("request", request => { if (/rate/i.test(new URL(request.url()).pathname)) rates.push(request.url()); });
  await page.goto(base + "/demo?tab=invoice", { waitUntil: "load" });
  const preview = page.getByRole("region", { name: "Simulated checkout preview" });
  await preview.getByRole("heading", { name: "Send the exact amount to this address" }).waitFor();
  for (const name of ["Copy exact amount", "Copy payment address", "Open wallet"]) {
    const button = preview.getByRole("button", { name, exact: true });
    assert.equal(await button.getAttribute("aria-disabled"), "true", name);
    const note = await button.evaluate(e => document.getElementById(e.getAttribute("aria-describedby"))?.innerText);
    assert.match(note ?? "", /buttons on this sample page are switched off/, name + " says why it does nothing");
    await button.focus();
    assert.ok(await button.evaluate(e => e === document.activeElement), name + " can be reached by keyboard");
    const before = await preview.innerHTML();
    await page.keyboard.press("Enter");
    assert.equal((await preview.innerHTML()).replace(/\d+h \d+m \d+s/, ""), before.replace(/\d+h \d+m \d+s/, ""), name + " does nothing");
  }
  assert.equal(await preview.locator("a, details").count(), 0);
  assert.ok(!(await page.content()).includes("monero:"), "no payment URI anywhere in the page");
  const states = page.getByRole("group", { name: "Preview payment state" });
  await states.getByRole("button", { name: "Expired", exact: true }).click();
  await preview.getByRole("heading", { name: "Invoice expired. Do not send payment" }).waitFor();
  const expired = await preview.locator("ol li").last().locator("time").getAttribute("datetime");
  assert.ok(Date.parse(expired) < Date.now(), "an expired sample expired in the past");
  await page.goto(base + "/demo?tab=invoice&id=demo_inv_terminal", { waitUntil: "load" });
  await preview.getByRole("heading", { name: "Payment seen on the network. It is not yet in a block" }).waitFor();
  assert.equal(await states.getByRole("button", { name: "Payment detected", exact: true }).count(), 0);
  assert.deepEqual(rates, [], "the sample page asks for no exchange rate");
}

// The steps follow one sale and stay on every view, and every view ends with a way to start for real.
async function checkGuide(page) {
  const steps = page.getByRole("navigation", { name: "Follow a sale step by step, or explore freely." });
  const step = name => steps.getByRole("link", { name, exact: true });
  const current = () => steps.locator("[aria-current=step]").allTextContents();
  const preview = page.getByRole("region", { name: "Simulated checkout preview" });
  await page.goto(base + "/demo", { waitUntil: "load" });
  assert.equal(await step("Create an invoice").getAttribute("href"), "/demo?tab=invoices");
  assert.equal(await step("Try the demo till").getAttribute("href"), "/terminal/demo");
  assert.deepEqual(await current(), []);
  await step("Create an invoice").click();
  await steps.locator("[aria-current=step]", { hasText: "Create an invoice" }).waitFor();
  for (const [name, heading] of [["View as customer", "Send the exact amount to this address"], ["Watch it confirm", "Payment detected. 1/2 confirmations"]]) {
    await step(name).click();
    await steps.locator("[aria-current=step]", { hasText: name }).waitFor();
    assert.deepEqual(await current(), [name]);
    await preview.getByRole("heading", { name: "Order #1027", exact: true }).waitFor();
    await preview.getByRole("heading", { name: heading, exact: true }).waitFor();
  }
  for (const tab of ["overview", "invoices", "invoice", "payment-links", "terminals", "webhooks"]) {
    await page.goto(base + "/demo?tab=" + tab, { waitUntil: "load" });
    assert.equal(await steps.getByRole("link").filter({ visible: true }).count(), 4, tab + " keeps the steps");
    const next = page.getByRole("region", { name: "Use XMR Checkout with your own wallet" });
    await next.getByText("It cannot spend funds.", { exact: false }).waitFor();
    await next.getByRole("button", { name: "Connect view-only wallet", exact: true }).waitFor();
    assert.equal(await next.getByRole("link", { name: "Choose a setup guide", exact: true }).getAttribute("href"), "/guides");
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
      await checkSamplePage(page);
      await checkGuide(page);
      await checkWebhookTabs(page, "/demo");
      for (const path of ["/demo", "/demo?tab=invoices", "/demo?tab=invoice&id=demo_inv_expired", "/demo?tab=webhooks"]) {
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
    await checkGuide(page);
    await page.goto(base + "/demo?tab=invoice", { waitUntil: "load" });
    // Playwright's text locators skip <noscript>, so find the line by element.
    const hint = page.locator(".simulated-checkout-preview noscript p");
    assert.match(await hint.innerText(), /^Switching states needs JavaScript\./);
    assert.ok(await hint.isVisible());
    assert.equal(await page.getByRole("group", { name: "Preview payment state" }).isVisible(), false);
    await page.getByRole("img", { name: "QR preview placeholder — not scannable" }).waitFor();
    await context.close();
    console.log("Tour controls passed without JavaScript.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
