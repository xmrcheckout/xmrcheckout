const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const base = process.argv[2] || "http://127.0.0.1:3336";
const fixture = process.argv[3] || "http://127.0.0.1:8035";
const invoice = base + "/invoice/00000000-0000-4000-8000-000000000456";
const fiveMinutes = 300_000;

async function setQuote(invoiceQuote) {
  const response = await fetch(fixture + "/__fixture", {
    method: "POST",
    body: JSON.stringify({ invoiceStatus: "pending", invoiceQuote }),
  });
  assert.equal(response.status, 200);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(8000);
    await page.clock.install();
    let rate = 200;
    let requests = 0;
    await page.route("**/api/core/public/rates/*", async route => {
      requests++;
      const quoted_at = await page.evaluate(() => new Date().toISOString());
      await route.fulfill({ json: { rate, quoted_at } });
    });

    await page.goto(base + "/pay/customer-amount", { waitUntil: "networkidle" });
    await page.clock.fastForward(fiveMinutes);
    assert.equal(requests, 0, "an empty form does not poll");
    const amount = page.locator("#customer-amount");
    await page.locator("#customer-currency").selectOption("USD");
    await amount.fill("20");
    await page.getByText("About 0.1 XMR", { exact: true }).waitFor();
    rate = 250;
    await page.clock.fastForward(fiveMinutes);
    await page.getByText("About 0.08 XMR", { exact: true }).waitFor();
    assert.equal(await amount.inputValue(), "20");
    await page.locator("#customer-currency").selectOption("XMR");
    assert.equal(await amount.inputValue(), "", "switching currency clears the old amount");
    assert.equal(await page.locator("#customer-amount-estimate").textContent(), "");
    await amount.fill("0.1");
    await page.locator("#customer-currency").selectOption("EUR");
    assert.equal(await amount.inputValue(), "", "switching from XMR also clears the amount");

    await page.context().addCookies([{ name: "xmrcheckout_api_key", value: "fixture-only-api-key", url: base }]);
    await page.goto(base + "/dashboard?tab=invoices", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Create invoice", exact: true }).click();
    await page.locator("#wizard_amount_mode").selectOption("fiat");
    await page.locator("#wizard_amount_fiat").fill("20");
    await page.getByText(/Approx. XMR value: ~0\.08 XMR/).waitFor();
    await page.getByText(/Approx. XMR value: ~0\.08 XMR/).click();
    const source = page.getByText(/Reference only, uses CoinGecko spot rate from/);
    const originalTime = await source.textContent();
    const beforeRefresh = requests;
    rate = 400;
    await page.clock.fastForward(fiveMinutes);
    await page.getByText(/Approx. XMR value: ~0\.05 XMR/).waitFor();
    assert.equal(requests, beforeRefresh + 1);
    assert.notEqual(await source.textContent(), originalTime);

    await setQuote(null);
    await page.goto(invoice, { waitUntil: "networkidle" });
    const wallet = page.getByRole("link", { name: "Open wallet", exact: true });
    const uri = await wallet.getAttribute("href");
    assert.match(uri, /tx_amount=0\.1/);
    await page.getByText("Approx. USD reference: ~$40.00").waitFor();
    await page.getByText("About this estimate", { exact: true }).click();
    rate = 500;
    await page.clock.fastForward(fiveMinutes);
    await page.getByText("Approx. USD reference: ~$50.00").waitFor();
    assert.equal(await source.isVisible(), true, "refresh keeps estimate details open");
    assert.equal(await wallet.getAttribute("href"), uri);

    await setQuote("default");
    const beforeFixedQuote = requests;
    await page.goto(invoice, { waitUntil: "networkidle" });
    const quote = page.getByText(/Converted to XMR at/);
    const original = await quote.textContent();
    await page.clock.fastForward(fiveMinutes);
    assert.equal(await quote.textContent(), original);
    assert.equal(await wallet.getAttribute("href"), uri);
    assert.equal(requests, beforeFixedQuote, "issued quotes never consult live rates");
    console.log("Rate refresh checks passed");
  } finally {
    await browser.close();
    await setQuote("default");
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
