const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const axePath = require.resolve('axe-core/axe.min.js');
const base = process.argv[2] || 'http://127.0.0.1:3336';
const { contrast } = require('./browser-contrast.cjs');
async function scan(page, name) {
  await page.addScriptTag({path:axePath});
  const result = await page.evaluate(async()=>window.axe.run(document.querySelector('[role=dialog]') || document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}));
  console.log(JSON.stringify({scan:name,violations:result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),incomplete:result.incomplete.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))}));
  assert.deepEqual(result.violations.map(v=>v.id),[],name);
  assert.deepEqual(result.incomplete.filter(v=>v.id!=='color-contrast').map(v=>v.id),[],name+' unresolved checks');
  console.log(JSON.stringify({resolvedContrast:name,samples:await contrast(page)}));
}
async function keyboard(page, dialog) {
  const controls=dialog.locator('summary,a[href],button:not([disabled]),input:not([disabled]),textarea,select,[tabindex="0"]').filter({visible:true});
  const first=controls.first(), last=controls.last();
  await first.focus();await page.keyboard.press('Shift+Tab');assert.ok(await last.evaluate(e=>e===document.activeElement),'backward wrap');
  await page.keyboard.press('Tab');assert.ok(await first.evaluate(e=>e===document.activeElement),'forward wrap');
  for(let n=0;n<await controls.count();n++) {
    const control=controls.nth(n);await control.focus();
    assert.ok(await control.evaluate(e=>{const s=getComputedStyle(e);return (s.outlineStyle!=='none' && parseFloat(s.outlineWidth)>0) || s.boxShadow!=='none';}),'visible focus '+await control.evaluate(e=>e.outerHTML.slice(0,80)));
  }
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 try {
  for(const width of (process.env.A11Y_WIDTHS || '320,390,768,1440').split(',').map(Number)) {
   const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
   await page.goto(base+'/demo?tab=invoice',{waitUntil:'networkidle'});
   const preview=page.getByRole('region',{name:'Simulated checkout preview'});
   const states=page.getByRole('group',{name:'Preview payment state'});
   assert.deepEqual(await states.locator('[aria-pressed=true]').allTextContents(),['Awaiting payment']);
   for(const [status,count,events] of [['Awaiting payment','0/2',['Invoice created']],['Payment detected','1/2',['Invoice created','Payment detected']],['Confirmed','2/2',['Invoice created','Payment detected','Payment confirmed']],['Expired','0/2',['Invoice created','Invoice expired']],['Invalid','0/2',['Invoice created']]]) {
    await states.getByRole('button',{name:status,exact:true}).click();
    assert.deepEqual(await states.locator('[aria-pressed=true]').allTextContents(),[status]);
    assert.equal(await preview.getByRole('img',{name:'QR preview placeholder — not scannable'}).count(), status === 'Awaiting payment' ? 1 : 0);
    assert.equal(await page.getByTestId('context-confirmations').innerText(),count);
    assert.deepEqual(await page.locator('#tour-invoice-timeline + ol li > p:first-child').allTextContents(),events);
    // Measure contrast after the selected and previous buttons finish changing color.
    await states.evaluate(group=>Promise.all(group.getAnimations({subtree:true}).map(animation=>animation.finished)));
    await scan(page,`tour ${width} ${status}`);
   }
   assert.match(await preview.ariaSnapshot(),/Simulated—no payment requested/);
   await page.goto(base+'/demo?tab=invoices',{waitUntil:'networkidle'});
   await scan(page,`invoices ${width}`);
   const create=page.getByRole('button',{name:'Create invoice',exact:true});
   for(const close of ['Escape','Close','Cancel','Done']) {
    await create.focus();await create.click();const dialog=page.getByRole('dialog');
    await page.locator('#wizard_amount_mode').waitFor();assert.equal(await page.locator('#wizard_amount_mode').evaluate(e=>e===document.activeElement),true);
    await dialog.locator('summary').first().click();
    if(close==='Escape') {
     const mode=dialog.locator('#wizard_expiry_mode');
     await mode.selectOption('custom');
     assert.equal(await dialog.getByLabel('Expiry date',{exact:true}).getAttribute('type'),'date');
     assert.equal(await dialog.getByLabel('Expiry time',{exact:true}).getAttribute('type'),'time');
     await keyboard(page,dialog);
     await scan(page,`custom expiry ${width}`);
     await mode.selectOption('default');
     assert.equal(await dialog.locator('input[type=date],input[type=time]').count(),0);
    }
    await keyboard(page,dialog);
    await dialog.locator('summary').first().click();await keyboard(page,dialog);
    await scan(page,`create ${width} ${close}`);
    if(close==='Done') {
     const target=width===320?0:width===390?1:2;
     await dialog.locator('summary').first().click();
     await page.locator('#wizard_confirmation_mode').selectOption('custom');
     await page.locator('#wizard_confirmation_target').fill(String(target));
     await dialog.getByLabel('Amount (XMR)',{exact:true}).fill('0.125');await dialog.locator('button[type=submit]').click();
     await page.getByText('Simulated invoice ready. Nothing was saved.',{exact:true}).waitFor();await keyboard(page,dialog);await scan(page,`success ${width}`);
     const state=dialog.getByRole('group',{name:'Preview payment state'});
     assert.equal(await state.getByRole('button',{name:'Payment detected',exact:true}).count(),target===0?0:1);
     await state.getByRole('button',{name:'Confirmed',exact:true}).click();
     await dialog.getByRole('heading',{name:target===0?/^Payment seen on the network/:/^Payment confirmed on-chain/}).waitFor();
    }
    if(close==='Escape') await page.keyboard.press('Escape');else await dialog.getByRole('button',{name:close,exact:true}).click();
    await dialog.waitFor({state:'detached'});assert.ok(await create.evaluate(e=>e===document.activeElement),'creation focus return');
   }
   await page.goto(base,{waitUntil:'networkidle'});await scan(page,`home ${width}`);
   const trigger=page.getByRole('button',{name:'Connect view-only wallet',exact:true}).filter({visible:true}).first();
   for(const close of ['Escape','Close login modal']) {
    await trigger.focus();await trigger.click();const dialog=page.getByRole('dialog');await dialog.waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='payment_address');
    await page.getByText('Where do I find these?',{exact:true}).click();
    await page.locator('summary').filter({hasText:/^Cake Wallet$/}).click();
    await keyboard(page,dialog);await scan(page,`wallet ${width}`);
    const size=await dialog.locator('button[type=submit]').evaluate(e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height}));assert.ok(size.w>=44 && size.h>=44);
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'enlarged wallet overflow');
    await dialog.getByRole('button',{name:'Close login modal'}).scrollIntoViewIfNeeded();
    if(close==='Escape') await page.keyboard.press('Escape');else await dialog.getByRole('button',{name:close}).click();
    await dialog.waitFor({state:'detached'});assert.ok(await trigger.evaluate(e=>e===document.activeElement),'wallet focus return');
    await page.evaluate(()=>document.documentElement.style.fontSize='');
   }
   await page.close();console.log('Accessibility completed',width);
  }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
