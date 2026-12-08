// Token Radar, model radar-2: one snapshot of the protocol universe in, one ranked board out.
//
// The board ranks EVERY protocol that could plausibly launch a token of its own: pre-token by the
// snapshot's own record, and not a wrapped, staked or bridged product of a token that already trades,
// not an exchange, not a versioned pool of another protocol. The watchlist is the floor, never the
// ceiling — the board holds all 198 protocols that pass that test, 40 on the watchlist and 158 more
// the radar exists to find early. Live-token protocols are kept apart and shown as the market's own
// values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, and every constant the model needs is
// computed from the snapshot itself at run time — no protocol name is ever special-cased, and the same
// function scores every row:
//
//   anchor     = median(mcap_usd / tvl_usd) over the snapshot's launched protocols that carry a
//                market cap (the market's own price for a dollar of TVL, read from the data, not set
//                by hand; here about 0.20)
//   category   = the same median inside the protocol's own category (at least 5 launched protocols,
//                else the global anchor), divided by the global anchor, clamped to [0.6, 1.6]:
//                categories whose tokens already trade at a higher multiple are worth more per TVL
//   base       = tvl_usd ^ 0.9 x anchor x category
//                (the 0.9 exponent is diminishing returns: a giant TVL still leads, but a fast-growing
//                mid-size protocol can outrank a stagnant giant — that is the early radar)
//   growth     = clamp(change_7d, -40, +60) per cent;  growthMult = 1 + growth/100 x 0.8
//   maturity   = 0.7 + 0.3 x min(age_days, 1095) / 1095   (age unknown: 365 days)
//                a protocol that has run longer with no token has more pent-up value, up to a plateau
//   chains     = 1 + 0.03 x min(chains - 1, 5): a protocol live on more chains reaches more farmers
//   implied    = max(1, round(base x growthMult x maturity x chains))
//
// Two additive readings sit beside that value and never change it: a risk score (see RiskInfo —
// age, chain count, TVL size, 7-day move and category, all from the snapshot) and an implied-value
// range (see valuationRange — the spread widens with the protocol's 7-day move and its category
// factor). The dashboard shows both, plus a return simulator, a protocol comparison, a key-dates
// timeline and CSV export, all computed in the page from the same snapshot figures.
//
// The dashboard states this formula and shows each row's components, so a reader can check any
// number on the board against the snapshot figures it came from.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  tvl_exponent: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_extra: number;
  category_factor_min: number;
  category_factor_max: number;
  min_category_launched: number;
}

export const MODEL: ModelConstants = {
  tvl_exponent: 0.9,
  growth_weight: 0.8,
  growth_floor: -40,
  growth_cap: 60,
  maturity_floor: 0.7,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.03,
  chain_max_extra: 5,
  category_factor_min: 0.6,
  category_factor_max: 1.6,
  min_category_launched: 5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The calibration the model reads out of the snapshot at run time. */
export interface Calibration {
  /** Median mcap/TVL over launched protocols that carry a market cap. */
  anchor_ratio: number;
  /** Launched protocols counted for the anchor. */
  launched_count: number;
  /** Per-category factor (category median ratio / global anchor, clamped). */
  category_factors: Record<string, number>;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/**
 * A protocol's risk, derived from the snapshot's own figures only — no outside data, no
 * hand-kept list of names. Five components, each 0..100, combined with fixed weights:
 *
 *   age      (25%): young protocols are unproven; a protocol listed 3+ years with no token
 *                   may never launch at all, so the age curve is U-shaped (young and stale
 *                   both score high, 1–2 years scores lowest)
 *   chains   (20%): one chain is a concentration risk; more chains spread it
 *   size     (25%): small TVL is fragile — one large withdrawal moves it a lot
 *   growth   (20%): a sharp 7-day TVL move either way is volatility; a fall adds more
 *   category (10%): a category whose tokens trade far from the global anchor multiple is
 *                   priced unusually, so its valuation is less certain
 *
 * The score is the weighted sum, 0..100. Level: low < 35, medium 35..54, high >= 55.
 * `top_factor` names the component that contributed most, and `note` says in plain language
 * what that factor means for a farmer. The score never changes the implied value: it is a
 * separate, additive reading of the same snapshot figures.
 */
export interface RiskInfo {
  score: number;
  level: 'low' | 'medium' | 'high';
  note: string;
  top_factor: 'age' | 'chains' | 'size' | 'growth' | 'category';
}

/** A protocol's implied-value range: the board's single value, with a low and a high around it. */
export interface ValuationRange {
  low: number;
  base: number;
  high: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  /** The board's single implied value, with a low/high range around it (base is unchanged). */
  valuation_range: ValuationRange;
  /** The protocol's risk, from the snapshot's own figures (see RiskInfo). */
  risk: RiskInfo;
  model: {
    anchor_ratio: number;
    category_factor: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  /** Low/base/high implied value; base is the board's single implied value, unchanged. */
  val_low: number;
  val_high: number;
  /** Risk score 0..100, level, plain-language note and top factor (see RiskInfo). */
  risk_score: number;
  risk_level: 'low' | 'medium' | 'high';
  risk_note: string;
  risk_top_factor: string;
  anchor_ratio: number;
  category_factor: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The model's calibration, read out of the snapshot itself: the market's own median price for a
 * dollar of TVL among protocols whose token already trades, and the same median per category.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const launched = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const ratios = launched.map((p) => p.mcap_usd! / p.tvl_usd);
  const anchor = ratios.length > 0 ? median(ratios) : 0.2;
  const byCategory = new Map<string, number[]>();
  for (const p of launched) {
    const key = p.category ?? 'Uncategorised';
    const list = byCategory.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    byCategory.set(key, list);
  }
  const factors: Record<string, number> = {};
  for (const [key, list] of byCategory) {
    if (list.length < model.min_category_launched) continue;
    factors[key] = Math.round(clamp(median(list) / anchor, model.category_factor_min, model.category_factor_max) * 10000) / 10000;
  }
  return { anchor_ratio: Math.round(anchor * 10000) / 10000, launched_count: launched.length, category_factors: factors };
}

/** The multipliers and the implied value one protocol gets under the model and calibration. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  cal: Calibration,
  model: ModelConstants = MODEL,
): {
  implied: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  catFactor: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_max_extra);
  const chainMult = 1 + model.chain_step * extraChains;
  const catFactor = protocol.category !== null && cal.category_factors[protocol.category] !== undefined
    ? cal.category_factors[protocol.category]!
    : 1;
  const base = Math.pow(protocol.tvl_usd, model.tvl_exponent) * cal.anchor_ratio * catFactor;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult));
  return { implied, growthPct, growthMult, maturityMult, chainMult, catFactor, age };
}

/** The five risk components (0..100 each) for one protocol, from the snapshot's own figures. */
export function riskComponents(
  protocol: SnapshotProtocol,
  age: number | null,
  catFactor: number,
): { age: number; chains: number; size: number; growth: number; category: number } {
  const ageRisk =
    age === null ? 40 : age < 90 ? 70 : age < 365 ? 40 : age < 730 ? 20 : age < 1095 ? 30 : 45;
  const chainRisk =
    protocol.chains.length <= 1 ? 60 : protocol.chains.length === 2 ? 35 : protocol.chains.length === 3 ? 20 : 10;
  const sizeRisk =
    protocol.tvl_usd < 10_000_000 ? 75 : protocol.tvl_usd < 50_000_000 ? 45 : protocol.tvl_usd < 250_000_000 ? 30 : 15;
  const g = protocol.change_7d;
  const mag = g === null ? 25 : Math.abs(g) >= 30 ? 80 : Math.abs(g) >= 15 ? 50 : Math.abs(g) >= 5 ? 30 : 15;
  const growthRisk = g !== null && g < -5 ? Math.min(100, mag + 10) : mag;
  const dev = Math.abs(catFactor - 1);
  const categoryRisk = dev >= 0.4 ? 50 : dev >= 0.2 ? 35 : 20;
  return { age: ageRisk, chains: chainRisk, size: sizeRisk, growth: growthRisk, category: categoryRisk };
}

/** The risk weights, in the same order as riskComponents: age, chains, size, growth, category. */
export const RISK_WEIGHTS = { age: 0.25, chains: 0.2, size: 0.25, growth: 0.2, category: 0.1 };

/** Plain-language notes for each risk factor, filled with the protocol's own figures. */
function riskNoteFor(factor: RiskInfo['top_factor'], p: SnapshotProtocol, age: number | null): string {
  if (factor === 'age') {
    if (age === null) return 'Listing date unknown — no track record to judge it by.';
    if (age < 90) return `Listed only ${age} days ago — little track record yet.`;
    if (age < 365) return `Listed ${age} days ago — still a short track record.`;
    if (age >= 1095) return `Listed over ${Math.floor(age / 365)} years with no token — it may never launch one.`;
    return `Listed ${age} days ago with no token — a solid track record, which keeps risk down.`;
  }
  if (factor === 'chains') return 'Runs on a single chain — one chain\u2019s outage or fee spike hits everything.';
  if (factor === 'size') return 'Small TVL — a single large withdrawal moves it a lot.';
  if (factor === 'growth') {
    if (p.change_7d === null) return 'No 7-day TVL change reported — its recent direction is unknown.';
    if (p.change_7d < -5) return `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in 7 days — money is leaving.`;
    return `TVL moved ${Math.abs(p.change_7d).toFixed(1)}% in 7 days — sharp moves cut both ways.`;
  }
  return 'Its category trades at an unusual multiple — the valuation is less certain.';
}

/** One protocol's risk: the weighted score, its level, and the plain-language note. */
export function riskOf(protocol: SnapshotProtocol, age: number | null, catFactor: number): RiskInfo {
  const c = riskComponents(protocol, age, catFactor);
  const parts: [RiskInfo['top_factor'], number][] = [
    ['age', c.age * RISK_WEIGHTS.age],
    ['chains', c.chains * RISK_WEIGHTS.chains],
    ['size', c.size * RISK_WEIGHTS.size],
    ['growth', c.growth * RISK_WEIGHTS.growth],
    ['category', c.category * RISK_WEIGHTS.category],
  ];
  const score = Math.round(Math.min(100, Math.max(0, parts.reduce((s, p) => s + p[1], 0))));
  let top = parts[0]!;
  for (const p of parts) if (p[1] > top[1]) top = p;
  const level: RiskInfo['level'] = score < 35 ? 'low' : score < 55 ? 'medium' : 'high';
  return { score, level, note: riskNoteFor(top[0], protocol, age), top_factor: top[0] };
}

/**
 * The implied-value range around the board's single value: the spread widens with the
 * protocol's 7-day move and with how far its category factor sits from 1, so a fast-moving or
 * unusually priced protocol carries a wider range. Base is the board's value, unchanged.
 */
export function valuationRange(implied: number, growthPct: number, catFactor: number): ValuationRange {
  const spread = clamp(
    0.3 + 0.004 * Math.abs(growthPct) + 0.25 * Math.abs(catFactor - 1),
    0.3,
    0.55,
  );
  return {
    low: Math.max(1, Math.round(implied * (1 - spread))),
    base: implied,
    high: Math.round(implied * (1 + spread * 1.5)),
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Exchange names a protocol name must not start with: it is the exchange's own product. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 * product of a token that already trades, not an exchange, not a versioned pool. This is the same
 * test the house's watchlist rule applies, extended to the whole board — so the board never ranks
 * a wrapped bitcoin, a staked ether or a bridge as if it were a protocol still waiting to launch.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  const words = p.name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.includes('wrapped') || words.includes('staked') || words.includes('staking')) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  cal: Calibration,
  model: ModelConstants = MODEL,
): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked, whatever the model says.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, at any size. No TVL cut: a small
  // protocol growing fast is exactly what the radar exists to find early.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, cal, model);
    return { p, ...v };
  });
  scored.sort(
    (a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    valuation_range: valuationRange(s.implied, s.growthPct, s.catFactor),
    risk: riskOf(s.p, s.age, s.catFactor),
    model: {
      anchor_ratio: cal.anchor_ratio,
      category_factor: round4(s.catFactor),
      growth_pct: round4(s.growthPct),
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's main farming action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC to ${name} on ${chain} and borrow a small amount against it, then repay the borrow.`;
  }
  if (c.includes('dex') || c.includes('leveraged farm')) {
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and swap through it once.`;
  }
  if (c.includes('yield') || c.includes('aggregator')) {
    return `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and keep the vault shares.`;
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position, then close it.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} and place one small market position on ${name}, then settle it.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares through one rebalance.`;
  }
  if (c.includes('stable') || c.includes('cdp')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy open.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  }
  if (c.includes('liquid')) {
    return `Deposit $${capital} into ${name}'s liquid position on ${chain} and keep the receipt token.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and use its main feature once.`;
}

/** The category's weekly qualifying action. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'a deposit, a borrow or a repayment';
  if (c.includes('dex')) return 'a swap or a liquidity change';
  if (c.includes('perpetual') || c.includes('derivative')) return 'one small trade';
  if (c.includes('prediction')) return 'one market position';
  if (c.includes('yield') || c.includes('aggregator') || c.includes('curator') || c.includes('allocator')) {
    return 'a deposit, a withdrawal or a vault rebalance';
  }
  if (c.includes('bridge')) return 'one bridge transfer';
  if (c.includes('staking') || c.includes('restak')) return 'a stake or a restake';
  return 'a deposit, a swap or a vote';
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names — the same code writes every protocol's plan.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyFor(p);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline on paper.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one qualifying action each week, such as ${weekly}, so the wallet shows repeated use.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text:
        secondChain !== null
          ? `Repeat the main action once on ${secondChain} as well, so the position is not single-chain only.`
          : `Do the main action a second time with a different amount, so the position is not a single deposit.`,
      cost: `about $${Math.round(capital / 2)} of capital and $3 of gas`,
      time: '10 minutes',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page from its own site and claim only from the link it publishes, and never pay anyone to claim for you.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, then plan the exit: unwind in two steps and revoke the spending approval when you are done.`,
      cost: 'nothing but the log',
      time: '10 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    val_low: row.valuation_range.low,
    val_high: row.valuation_range.high,
    risk_score: row.risk.score,
    risk_level: row.risk.level,
    risk_note: row.risk.note,
    risk_top_factor: row.risk.top_factor,
    anchor_ratio: row.model.anchor_ratio,
    category_factor: row.model.category_factor,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    watchlist: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrate(snapshot, model);
  const board = buildBoard(snapshot, cal, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    calibration: cal,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, watchlist)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (
      typeof p.slug !== 'string' ||
      typeof p.name !== 'string' ||
      typeof p.tvl_usd !== 'number' ||
      !Number.isFinite(p.tvl_usd)
    ) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
