// Buyers with JavaScript off (Tor Browser "Safest", NoScript) can pay and follow status.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.argv[2] || 'http://127.0.0.1:3347';
const api = process.argv[3] || 'http://127.0.0.1:8047';
const id = '00000000-0000-4000-8000-000000000456';
const deadline = '2099-10-31T16:25:26Z';
const checkouts = [[`/invoice/${id}`, 'standard'], [`/i/${id}`, 'standard'], [`/i/${id}`, 'btcpay_classic']];
async function fixture(options) {
  const response = await fetch(api + '/__fixture', { method: 'POST', body: JSON.stringify(options) });
  assert.ok(response.ok);
}
const reloadTags = (html) => html.match(/<meta[^>]*http-equiv="refresh"[^>]*>/gi) ?? [];
const visible = (locator) => locator.filter({ visible: true });
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  try {
    const off = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const page = await off.newPage();
    page.setDefaultTimeout(10000);
    for (const [path, checkoutStyle] of checkouts) {
      const label = `${path} ${checkoutStyle}`;
      await fixture({ invoiceStatus: 'pending', invoiceExpiry: deadline, checkoutStyle, invoiceTransportFailure: false });
      const html = await (await fetch(base + path)).text();
      // The reload sits only inside <noscript>, so browsers running JavaScript ignore it.
      assert.equal(reloadTags(html).length, 1, `${label} one reload tag`);
      assert.match(html, /<noscript><meta http-equiv="refresh" content="30"\/?><\/noscript>/, `${label} reload tag inside noscript`);
      assert.doesNotMatch(html.split('<body')[0], /http-equiv="refresh"/, `${label} reload tag not in head`);

      await page.goto(base + path);
      const qr = page.getByAltText('Payment request QR', { exact: true });
      // PNG, not SVG: Tor Browser's "Safest" level blocks SVG images.
      assert.match(await qr.getAttribute('src'), /^data:image\/png;base64,/, `${label} QR in server HTML`);
      assert.ok(await qr.evaluate((img) => img.complete && img.naturalWidth > 0), `${label} QR image loads`);
      const logo = page.getByAltText('QR logo', { exact: true });
      assert.ok(await logo.evaluate((img) => img.complete && img.naturalWidth > 0), `${label} QR logo loads`);
      const svgImages = await page.locator('img').evaluateAll((images) => images
        .map((img) => decodeURIComponent(img.currentSrc || img.src))
        .filter((src) => /^data:image\/svg|\.svg(?:[?&#]|$)/i.test(src)));
      assert.deepEqual(svgImages, [], `${label} no SVG images`);
      assert.equal(await page.getByText(/QR code is loading/).count(), 0);
      assert.equal(await page.locator('a[href^="monero:"]').count(), 1, `${label} wallet link`);
      // No visible control that needs JavaScript.
      assert.equal(await visible(page.locator('body button:not([type=submit])')).count(), 0, `${label} dead buttons`);
      assert.equal(await visible(page.getByText(/Checks every/)).count(), 0, `${label} JavaScript interval hidden`);
      assert.equal(await visible(page.getByText(/reloads every 30 seconds/)).count(), 1, `${label} reload notice`);
      assert.equal(await visible(page.getByText(/reload|refresh the page/i)).count(), 1, `${label} only one reload notice`);
      const refresh = visible(page.getByRole('link', { name: 'Refresh', exact: true }));
      assert.equal(await refresh.count(), 1, `${label} refresh link`);
      assert.equal(await refresh.getAttribute('href'), path);
      await refresh.click();
      await page.waitForURL(base + path);

      await fixture({ invoiceStatus: 'confirmed' });
      const confirmed = await (await fetch(base + path)).text();
      assert.equal(reloadTags(confirmed).length, 0, `${label} no reload once confirmed`);
      await page.goto(base + path);
      await page.getByText('Automatic checks stopped.', { exact: true }).waitFor();
      assert.equal(await visible(page.getByText(/reloads every/)).count(), 0);
    }

    // When the status cannot be loaded, Retry is a link that reloads the page.
    await fixture({ invoiceStatus: 'pending', checkoutStyle: 'standard', invoiceTransportFailure: true });
    for (const path of [`/invoice/${id}`, `/i/${id}`]) {
      await page.goto(base + path);
      const retry = visible(page.getByRole('link', { name: 'Retry', exact: true }));
      assert.equal(await retry.count(), 1, `${path} retry link`);
      assert.equal(await retry.getAttribute('href'), path);
      assert.equal(await visible(page.locator('body button:not([type=submit])')).count(), 0, `${path} dead buttons`);
    }
    // The receipt hides Print and Copy, and its Retry is a link too.
    const receipt = `/i/${id}/receipt`;
    await page.goto(base + receipt);
    const retry = visible(page.getByRole('link', { name: 'Retry', exact: true }));
    assert.equal(await retry.getAttribute('href'), receipt, 'receipt retry link');
    assert.equal(await visible(page.locator('body button:not([type=submit])')).count(), 0, 'receipt error dead buttons');
    await fixture({ invoiceTransportFailure: false, invoiceStatus: 'confirmed' });
    await page.goto(base + receipt);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    assert.equal(await visible(page.locator('body button:not([type=submit])')).count(), 0, 'receipt dead buttons');
    await fixture({ invoiceStatus: 'pending' });

    // Invoice lookup works as a plain form.
    await page.goto(`${base}/invoice?invoice_id=${id}`);
    assert.equal(new URL(page.url()).pathname, `/invoice/${id}`, 'lookup redirects');
    await page.goto(`${base}/invoice?invoice_id=bad&invoice_id=${id}`);
    await page.getByRole('alert').filter({ hasText: 'Enter a complete invoice ID' }).waitFor();
    assert.equal(await page.getByRole('textbox').inputValue(), 'bad', 'first value is kept');
    await page.getByRole('textbox').fill(` ${id} `);
    await page.getByRole('button', { name: 'Check status' }).click();
    await page.waitForURL(`${base}/invoice/${id}`);

    for (const path of ['/terminal', '/terminal/demo']) {
      await page.goto(base + path);
      await page.getByText('The terminal needs JavaScript. Turn it on for this page to take payments.', { exact: true }).waitFor();
    }
    await off.close();
    console.log('PASS without JavaScript');

    const on = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const live = await on.newPage();
    live.setDefaultTimeout(10000);
    const errors = [];
    live.on('pageerror', (error) => errors.push(error.message));
    live.on('console', (message) => { if (/hydration|didn't match|did not match/i.test(message.text())) errors.push(message.text()); });
    for (const [path, checkoutStyle] of checkouts) {
      const label = `${path} ${checkoutStyle}`;
      await fixture({ invoiceStatus: 'pending', invoiceExpiry: deadline, checkoutStyle });
      await live.goto(base + path);
      const qr = live.getByAltText('Payment request QR', { exact: true });
      await qr.waitFor();
      assert.match(await qr.getAttribute('src'), /^data:image\/png;base64,/);
      await visible(live.getByRole('button', { name: 'Copy payment address', exact: true })).waitFor();
      await visible(live.getByRole('button', { name: 'Refresh', exact: true })).waitFor();
      await visible(live.getByText(/Checks every 10s/)).waitFor();
      assert.equal(await visible(live.getByText(/reloads every/)).count(), 0, `${label} no reload notice`);
      assert.equal(await visible(live.getByRole('link', { name: 'Refresh', exact: true })).count(), 0, `${label} no refresh link`);
      // The in-place refresh keeps the page; a full reload would clear this marker.
      await live.evaluate(() => { window.__kept = true; });
      await live.getByRole('button', { name: 'Refresh', exact: true }).click();
      await live.waitForTimeout(1500);
      assert.equal(await live.evaluate(() => window.__kept), true, `${label} refresh stays in place`);
    }
    await live.goto(`${base}/invoice`);
    await live.getByRole('textbox').fill(id);
    await live.getByRole('button', { name: 'Check status' }).click();
    await live.waitForURL(`${base}/invoice/${id}`);
    await live.getByAltText('Payment request QR', { exact: true }).waitFor();
    // React renders <noscript> empty in the browser, so in-app navigation adds no reload tag.
    assert.equal(await live.locator('meta[http-equiv=refresh]').count(), 0, 'no reload tag after in-app navigation');
    await fixture({ invoiceStatus: 'confirmed' });
    await live.goto(base + receipt);
    await visible(live.getByRole('button', { name: 'Print' })).waitFor();
    await fixture({ invoiceStatus: 'pending' });
    assert.deepEqual(errors, [], 'no hydration errors');
    await on.close();
    console.log('PASS with JavaScript');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
