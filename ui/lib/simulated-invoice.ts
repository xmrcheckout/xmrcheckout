export type SimulatedStatus = "pending" | "payment_detected" | "confirmed" | "expired" | "invalid";
export const simulatedStatuses: SimulatedStatus[] = ["pending", "payment_detected", "confirmed", "expired", "invalid"];

// Obviously not a payable address: it shows where the real one appears.
export const SAMPLE_ADDRESS = "4DEMO_ADDRESS_EXAMPLE_ONLY_DO_NOT_USE_FOR_PAYMENTS_XXXXXXXXXXXXXXXXXXXXXX";

export type SimulatedEvent = "created" | "detected" | "confirmed" | "expired";
export type SampleTimes = { createdAt: string; expiresAt: string; detectedAt?: string | null; confirmedAt?: string | null };

const MINUTE = 60000;
const shift = (value: string, milliseconds: number) => new Date(Date.parse(value) + milliseconds).toISOString();

// What a sample invoice shows in a chosen state. Its own times are kept unless they would contradict that
// state: an expired sample expired five minutes ago, and one awaiting payment is still open.
export function simulatedInvoice(status: SimulatedStatus, target: number, times: SampleTimes, now: string) {
  const effectiveStatus = target === 0 && status === "payment_detected" ? "confirmed" : status;
  const untilExpiry = Date.parse(times.expiresAt) - Date.parse(now);
  const move = effectiveStatus === "expired" && untilExpiry > 0 ? -untilExpiry - 5 * MINUTE
    : effectiveStatus === "pending" && untilExpiry <= 0 ? Date.parse(now) - Date.parse(times.createdAt) - 5 * MINUTE
      : 0;
  const createdAt = shift(times.createdAt, move);
  const expiresAt = shift(times.expiresAt, move);
  const detectedAt = times.detectedAt || shift(createdAt, MINUTE);
  const timeline: { event: SimulatedEvent; value: string }[] = [{ event: "created", value: createdAt }];
  if (effectiveStatus === "payment_detected" || effectiveStatus === "confirmed") timeline.push({ event: "detected", value: detectedAt });
  if (effectiveStatus === "confirmed") timeline.push({ event: "confirmed", value: times.confirmedAt || shift(detectedAt, MINUTE) });
  if (effectiveStatus === "expired") timeline.push({ event: "expired", value: expiresAt });
  return { status: effectiveStatus, target, confirmations: effectiveStatus === "confirmed" ? target : effectiveStatus === "payment_detected" ? Math.max(0, target - 1) : 0, createdAt, expiresAt, timeline };
}
// Fixed example prices of 1 XMR in fiat, used only by demo pages.
export const demoRates: Record<string, number> = { USD: 200, EUR: 180, GBP: 160 };
