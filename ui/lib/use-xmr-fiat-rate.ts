import { useEffect, useState } from "react";
import { snapshotFor, watchRate } from "./xmr-fiat-rate";

export const useXmrFiatRate = (currency: string | null) => {
  const normalized = currency?.trim().toLowerCase() ?? "";
  const [snapshot, setSnapshot] = useState(() => snapshotFor(normalized));
  if (snapshot.currency !== normalized) {
    setSnapshot(snapshotFor(normalized));
  }
  const current =
    snapshot.currency === normalized ? snapshot : snapshotFor(normalized);

  useEffect(() => watchRate(normalized, setSnapshot), [normalized]);

  return { ...current, source: "coingecko" as const };
};
