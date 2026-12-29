const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.argv[2] || "http://127.0.0.1:3336";
const fixture = process.argv[3] || "http://127.0.0.1:8035";
const invoice = "00000000-0000-4000-8000-000000000456";
const statusPath = "/api/core/terminal/status";
const salePath = "/api/core/terminal/invoices/" + invoice;

async function configure(options) {
  const response = await fetch(fixture + "/__fixture", { method: "POST", body: JSON.stringify(options) });
  assert.ok(response.ok);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 844 }, reducedMotion: "reduce" });
    const button = name => page.getByRole("button", { name, exact: true });
    const heading = name => page.getByRole("heading", { name, level: 1, exact: true });
    await configure({ terminalSaleStatus: "pending", terminalSaleExpiry: null, dashboardFailure: { path: statusPath, method: "GET", status: 503 } });
    await page.goto(base + "/terminal#k=fixture-key");
    await page.getByRole("alert").filter({ hasText: "Fixture rejected request" }).waitFor();
    assert.ok(await button("Charge").isDisabled());
    await configure({ dashboardFailure: null });
    await button("Retry").click();
    await heading("Fixture terminal").waitFor();
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the till fits at 320px with enlarged text");
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.keyboard.press("7");
    assert.match(await page.locator("output").innerText(), /^0/);
    const keypad = page.getByRole("group", { name: "Invoice amount", exact: true });
    await keypad.focus();
    await page.keyboard.press("5");
    assert.match(await page.locator("output").innerText(), /^5/);
    await button("Charge").click();
    await heading("Awaiting payment").waitFor();
    await page.waitForFunction(() => document.activeElement?.tagName === "H1");
    await button("Copy payment address").waitFor();

    await configure({ dashboardFailure: { path: salePath, method: "GET", status: 503 } });
    await heading("Status unavailable").waitFor();
    const lastCheck = await page.locator('time').getAttribute("datetime");
    assert.ok(lastCheck);
    assert.equal(await button("Copy payment address").count(), 0);
    assert.equal(await page.getByText("Watching for payment…", { exact: false }).count(), 0);
    assert.equal(await button("Cancel sale").count(), 0);
    assert.ok(await button("New sale").isVisible());

    await configure({ dashboardFailure: null, terminalSaleStatus: "payment_detected" });
    await button("Retry").click();
    await heading("Payment seen").waitFor();
    assert.ok(await page.locator("p:not(.sr-only)").filter({ hasText: /^Waiting for confirmations: 0 of 1$/ }).isVisible());
    assert.notEqual(await page.locator('time').getAttribute("datetime"), lastCheck);
    await button("New sale").click();
    const saved = page.getByRole("region", { name: "Saved sales" });
    const resume = saved.getByRole("button", { name: /Resume sale/ });
    await resume.waitFor();
    await saved.getByText('0.5 XMR (€100.00)', { exact: true }).waitFor();
    await saved.getByText('Fixture sale note', { exact: true }).waitFor();
    await saved.getByText('Payment detected', { exact: true }).waitFor();
    assert.equal(await saved.locator('time').count(), 2);
    await configure({ dashboardFailure: { path: salePath, method: 'GET', status: 503 } });
    await page.reload();
    await saved.getByText(/could not load this invoice status/).waitFor();
    await configure({ dashboardFailure: null });
    await saved.getByRole('button', { name: 'Retry', exact: true }).click();
    await saved.getByText('Fixture sale note', { exact: true }).waitFor();
    await resume.click();
    await heading("Payment seen").waitFor();
    await page.waitForFunction(() => document.activeElement?.tagName === "H1");
    await configure({ terminalSaleStatus: "confirmed" });
    await page.waitForFunction(() => !document.body.innerText.includes("Waiting for confirmations:"));
    await button("New sale").click();
    assert.equal(await saved.count(), 0, "a resolved payment leaves the recovery list");
    const expires = new Date(Date.now() + 4000).toISOString();
    await configure({ terminalSaleStatus: "pending", terminalSaleExpiry: expires });
    await button("5").click();
    await button("Charge").click();
    await button("Copy payment address").waitFor();
    await heading("Status unavailable").waitFor();
    await page.getByText('Do not send payment after the expiry time.', { exact: true }).waitFor();
    assert.equal(await button("Copy payment address").count(), 0, "an elapsed expiry pauses payment while the API still reports pending");
    await page.close();
    console.log("Terminal failure recovery, payment freshness, focus, reflow, and reopening passed.");
  } finally {
    await configure({ dashboardFailure: null, terminalSaleStatus: "pending", terminalSaleExpiry: null });
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
