const RATE_TTL_MS = 5 * 60 * 1000;
const RETRY_MS = 60 * 1000;

type RateSnapshot = {
  currency: string;
  rate: number | null;
  updatedAt: number | null;
  status: "idle" | "loading" | "ready" | "error";
};

type Entry = { snapshot: RateSnapshot; refreshAt: number };

const cachedRates = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();

const fetchRate = async (currency: string): Promise<Entry> => {
  try {
    const response = await fetch(
      `/api/core/public/rates/${encodeURIComponent(currency)}`,
      { cache: "no-store", signal: AbortSignal.timeout(15_000) },
    );
    if (!response.ok) throw new Error("Rate unavailable");

    const data = (await response.json()) as {
      rate?: string | number;
      quoted_at?: string;
    };
    const rate = Number(data.rate);
    const now = Date.now();
    const updatedAt = data.quoted_at ? Date.parse(data.quoted_at) : Number.NaN;
    // A server clock ahead of the browser must not extend the refresh interval.
    const refreshAt = Math.min(now, updatedAt) + RATE_TTL_MS;
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(updatedAt) || refreshAt <= now) {
      throw new Error("Invalid or expired rate");
    }
    return { snapshot: { currency, rate, updatedAt, status: "ready" }, refreshAt };
  } catch {
    return {
      snapshot: { currency, rate: null, updatedAt: null, status: "error" },
      refreshAt: Date.now() + RETRY_MS,
    };
  }
};

const freshEntry = (currency: string) => {
  const entry = cachedRates.get(currency);
  return entry && entry.refreshAt > Date.now() ? entry : null;
};

export const snapshotFor = (currency: string): RateSnapshot =>
  freshEntry(currency)?.snapshot ?? {
    currency,
    rate: null,
    updatedAt: null,
    status: currency ? "loading" : "idle",
  };

const requestRate = (currency: string) => {
  const pending = inflight.get(currency);
  if (pending) return pending;

  const request = fetchRate(currency).then((entry) => {
    cachedRates.set(currency, entry);
    inflight.delete(currency);
    return entry;
  });
  inflight.set(currency, request);
  return request;
};

export function watchRate(currency: string, publish: (snapshot: RateSnapshot) => void) {
  if (!currency) return;

  let active = true;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function refresh(event?: Event) {
    clearTimeout(timer);
    if (!active || document.hidden || pending) return;

    let entry = freshEntry(currency);
    if (!entry) {
      pending = true;
      // Clear a potentially hours-old estimate on return. During a scheduled
      // refresh keep the disclosure mounted until the request succeeds or fails.
      if (event) publish(snapshotFor(currency));
      entry = await requestRate(currency);
      pending = false;
      if (!active || document.hidden) return;
    }
    publish(entry.snapshot);
    timer = setTimeout(refresh, Math.max(0, entry.refreshAt - Date.now()));
  }

  document.addEventListener("visibilitychange", refresh);
  void refresh();
  return () => {
    active = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}
