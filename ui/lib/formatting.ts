// Move the decimal point using digits only. Never trim zeros from an exponent
// or round an API amount through a JavaScript number.
function expandExponent(raw: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(raw);
  if (!match) return raw;
  const [, sign, whole, fraction = "", exponent] = match;
  const shift = Number(exponent);
  // Bound padding even for invalid input. This covers all finite JS numbers.
  if (Math.abs(shift) > 324) return raw;
  const digits = whole + fraction;
  const point = whole.length + shift;
  if (point <= 0) return sign + "0." + "0".repeat(-point) + digits;
  const integer = digits.slice(0, point).padEnd(point, "0").replace(/^0+(?=\d)/, "");
  return sign + integer + (point < digits.length ? "." + digits.slice(point) : "");
}

export const formatXmrAmount = (value: string | number): string => {
  const raw = expandExponent(typeof value === "number" ? value.toString() : value);
  if (!raw) {
    return "";
  }
  const [whole, fraction] = raw.split(".");
  if (!fraction || /[eE]/.test(fraction)) {
    return raw;
  }
  const trimmedFraction = fraction.replace(/0+$/, "");
  return trimmedFraction ? `${whole}.${trimmedFraction}` : whole;
};

// XMR amounts are never localized: they are copied into wallets and must keep
// "." decimals with no grouping. Fiat amounts are display-only.
export const formatFiatAmount = (
  value: number | string,
  currency: string,
  locale = "en-US",
): string => {
  const numeric = typeof value === "string" ? Number.parseFloat(value) : value;
  if (!Number.isFinite(numeric)) {
    return "";
  }
  const code = currency.trim().toUpperCase();
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      // Each currency's standard decimals: 0 for JPY and KRW, 2 for most others.
    }).format(numeric);
  } catch {
    return `${numeric.toFixed(2)} ${code}`;
  }
};

export const formatUsdAmount = (value: number, locale?: string): string =>
  formatFiatAmount(value, "USD", locale);
