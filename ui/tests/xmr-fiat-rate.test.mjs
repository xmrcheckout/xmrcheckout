import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { snapshotFor, watchRate } from "../lib/xmr-fiat-rate.ts";

const minute = 60_000;

function setup(t, respond) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 11, 1) });
  const doc = new EventTarget();
  globalThis.document = doc;
  t.after(() => { delete globalThis.document; });
  const fetch = t.mock.method(globalThis, "fetch", respond);
  return {
    calls: () => fetch.mock.callCount(),
    async advance(ms) {
      t.mock.timers.tick(ms);
      await setImmediate();
    },
    hide(hidden) {
      doc.hidden = hidden;
      doc.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

function quote(rate, age = 0) {
  return Response.json({ rate, quoted_at: new Date(Date.now() - age).toISOString() });
}

test("consumers share requests and refresh at the original quote expiry", async (t) => {
  let rate = 200;
  const { calls, advance } = setup(t, () => quote(rate++, minute));
  const first = [], second = [];
  const stop = watchRate("usd", s => first.push(s));
  const stopSecond = watchRate("usd", s => second.push(s));
  await advance(0);
  assert.equal(calls(), 1);
  assert.equal(first.at(-1).rate, 200);
  assert.equal(first.at(-1).updatedAt, Date.now() - minute);
  stopSecond();
  await advance(2 * minute);
  const resume = watchRate("usd", s => second.push(s));
  await advance(2 * minute - 1);
  assert.equal(calls(), 1);
  await advance(1);
  assert.equal(calls(), 2);
  assert.equal(first.at(-1).rate, 201);
  assert.equal(second.at(-1).rate, 201);
  await advance(4 * minute);
  assert.equal(calls(), 3);
  stop();
  resume();
  await advance(5 * minute);
  assert.equal(calls(), 3);
});

test("hidden tabs resume only when due and disabled consumers stay idle", async (t) => {
  const { calls, advance, hide } = setup(t, () => quote(100));
  hide(true);
  assert.equal(snapshotFor("").status, "idle");
  watchRate("", assert.fail);
  const stop = watchRate("eur", () => {});
  assert.equal(calls(), 0);
  hide(false);
  await advance(0);
  hide(true);
  await advance(minute);
  hide(false);
  assert.equal(calls(), 1);
  hide(true);
  await advance(3 * 60 * minute);
  assert.equal(calls(), 1);
  hide(false);
  await advance(0);
  assert.equal(calls(), 2);
  stop();
  hide(true);
  await advance(6 * minute);
  hide(false);
  assert.equal(calls(), 2);
});

test("failed refresh and already expired responses clear the estimate and retry after a minute", async (t) => {
  const results = [() => quote(200), () => Response.error(), () => quote(210, 5 * minute), () => quote(220)];
  const { calls, advance } = setup(t, () => results.shift()());
  let current;
  const stop = watchRate("gbp", s => { current = s; });
  await advance(0);
  assert.equal(current.rate, 200);
  await advance(5 * minute);
  assert.deepEqual(current, { currency: "gbp", status: "error", rate: null, updatedAt: null });
  await advance(minute);
  assert.equal(current.status, "error");
  await advance(minute - 1);
  assert.equal(calls(), 3);
  await advance(1);
  assert.equal(current.rate, 220);
  stop();
});

test("a late response cannot replace a different currency or restart its timer", async (t) => {
  const delayed = Promise.withResolvers();
  const { calls, advance } = setup(t, url => url.endsWith("/cad") ? delayed.promise : quote(350));
  let current;
  const publish = s => { current = s; };
  const cancel = watchRate("cad", publish);
  cancel();
  const stop = watchRate("aud", publish);
  await advance(0);
  delayed.resolve(quote(250));
  await advance(0);
  assert.equal(current.currency, "aud");
  assert.equal(current.rate, 350);
  stop();
  await advance(5 * minute);
  assert.equal(calls(), 2);
});

test("returning after hours clears the stale estimate while a single request is pending", async (t) => {
  const delayed = Promise.withResolvers();
  let initial = true;
  const { calls, advance, hide } = setup(t, () => initial ? quote(350) : delayed.promise);
  let current;
  const stop = watchRate("chf", s => { current = s; });
  await advance(0);
  assert.equal(current.rate, 350);
  initial = false;
  hide(true);
  await advance(120 * minute);
  hide(false);
  assert.equal(current.rate, null);
  hide(true);
  hide(false);
  assert.equal(calls(), 2);
  delayed.resolve(quote(400));
  await advance(0);
  assert.equal(current.rate, 400);
  stop();
});
