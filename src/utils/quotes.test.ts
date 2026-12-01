import { describe, expect, it } from 'vitest';
import { fetchTickerPrices, parseYahooPrice } from './quotes';

const payload = (price: unknown) => ({ chart: { result: [{ meta: { regularMarketPrice: price } }] } });
const reply = (ok: boolean, status: number, body: unknown) => async () => ({ ok, status, json: async () => body });

describe('parseYahooPrice', () => {
  it('reads the regular market price and rounds to 4 decimals', () => {
    expect(parseYahooPrice(payload(12.345678))).toBe(12.3457);
  });
  it('rejects missing, zero, negative and non-numeric prices', () => {
    for (const bad of [undefined, 0, -1, '12', NaN, null]) expect(parseYahooPrice(payload(bad))).toBeUndefined();
    expect(parseYahooPrice({ chart: { result: null } })).toBeUndefined();
    expect(parseYahooPrice(undefined)).toBeUndefined();
  });
});

describe('fetchTickerPrices', () => {
  it('returns the prices it could read and lists the failures', async () => {
    const calls: string[] = [];
    const doFetch = async (url: string) => {
      calls.push(url);
      if (url.includes('/AAA?')) return reply(true, 200, payload(10.5))();
      if (url.includes('/BBB?')) return reply(false, 404, {})();
      if (url.includes('/CCC?')) return reply(true, 200, { chart: { result: null } })();
      throw new Error('network down');
    };
    const result = await fetchTickerPrices(['AAA', 'BBB', 'CCC', 'DDD'], doFetch);
    expect(result).toEqual({ prices: { AAA: 10.5 }, failed: ['BBB', 'CCC', 'DDD'] });
    expect(calls).toHaveLength(4);
  });

  it('encodes tickers that contain special characters', async () => {
    const calls: string[] = [];
    await fetchTickerPrices(['BRK-B', 'A/B'], async url => (calls.push(url), reply(true, 200, payload(1))()));
    expect(calls[1]).toContain('/A%2FB?');
  });
});
