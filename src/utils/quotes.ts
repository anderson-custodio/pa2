type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export interface QuoteResult {
  prices: Record<string, number>;
  failed: string[];
}

const chartUrl = (ticker: string) =>
  `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1d&interval=1d`;

/** Yahoo chart payload: `chart.result[0].meta.regularMarketPrice`, in the instrument's own currency. */
export function parseYahooPrice(payload: unknown): number | undefined {
  const result = (payload as { chart?: { result?: { meta?: { regularMarketPrice?: unknown } }[] } })?.chart?.result;
  const price = result?.[0]?.meta?.regularMarketPrice;
  return typeof price === 'number' && isFinite(price) && price > 0 ? Math.round(price * 10_000) / 10_000 : undefined;
}

/** One failing ticker never blocks the others; callers keep the previous price for `failed`. */
export async function fetchTickerPrices(tickers: string[], doFetch: FetchLike = fetch): Promise<QuoteResult> {
  const settled = await Promise.all(
    tickers.map(async ticker => {
      try {
        const res = await doFetch(chartUrl(ticker));
        if (!res.ok) return [ticker, undefined] as const;
        return [ticker, parseYahooPrice(await res.json())] as const;
      } catch {
        return [ticker, undefined] as const;
      }
    })
  );
  const prices: Record<string, number> = {};
  const failed: string[] = [];
  for (const [ticker, price] of settled) {
    if (price === undefined) failed.push(ticker);
    else prices[ticker] = price;
  }
  return { prices, failed };
}
