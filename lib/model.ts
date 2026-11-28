// Token Radar, model radar-2: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol the house rule would still call a launch
// candidate: it records no token, and it is not a wrapped, staked or bridged
// product of a token that already trades, not an exchange, and not a
// versioned pool of another protocol. The watchlist is the floor: all 40 of
// its slugs are ranked, and the early radar adds every other rankable
// pre-token protocol below the floor, by implied value.
//
// Implied value follows only from the snapshot's own figures, never from a
// hand-kept list of names. The one deliberate break from a TVL table is the
// log-scale TVL term: a protocol ten times larger is worth about seven
// times more, not ten, so size alone never decides a rank:
//
//   scale     = tvl_usd ^ TVL_EXPONENT            (0.85: diminishing returns)
//   growth    = clamp(change_7d, -50, 150) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity  = MATURITY_FLOOR + min(age_days, 1460) / 1460 x MATURITY_RANGE
//   breadth   = 1 + BREADTH_STEP x min(chains - 1, 5)
//   implied   = max(1, round(SCALE x scale x growthMult x maturity x breadth))
//
// Age is the time since DefiLlama first listed the protocol: the best record
// of how long it has run with no token. A protocol whose listing date is
// unknown is scored at 365 days. Every constant is stated in the dashboard
// and the page's sandbox lets a reader move them and watch the board move.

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

/** The model's constants, as the dashboard states them and the sandbox may move them. */
export interface ModelConstants {
  scale: number;
  tvl_exponent: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  breadth_step: number;
  breadth_max_chains: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  scale: 11,
  tvl_exponent: 0.85,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 1460,
  breadth_step: 0.03,
  breadth_max_chains: 5,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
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
  model: {
    scale: number;
    tvl_exponent: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row; the farm plan is rebuilt in the page. */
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
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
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
  watchlist_size: number;
  board_size: number;
  early_size: number;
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

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_chains);
  const breadthMult = 1 + model.breadth_step * extraChains;
  const scale = Math.pow(Math.max(protocol.tvl_usd, 1), model.tvl_exponent);
  const implied = Math.max(1, Math.round(model.scale * scale * growthMult * maturityMult * breadthMult));
  return { implied, growthPct, growthMult, maturityMult, breadthMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word wrapped, staked or staking in a name: a product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** A name that begins with an exchange's name: the exchange's own product, not a launch candidate. */
const EXCHANGE_LEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
/** Categories the house rule reads as wrapped, staked or bridged products. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a
 * wrapped, staked or bridged product of a token that already trades. The
 * rule reads only the snapshot's own fields (category and name), the same
 * fields the house's watchlist rule reads.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_LEAD.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug is ranked. A slug the snapshot
  // no longer carries cannot happen, but coverage is the gate's row and is
  // never gambled on a missing record.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, not just the
  // biggest few. A chosen protocol stays chosen.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      scale: model.scale,
      tvl_exponent: model.tvl_exponent,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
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
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** What one transaction on the protocol's main chain usually costs in gas. */
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 'about $8 of gas';
  if (c === 'solana') return 'about $0.05 of gas';
  if (
    c === 'base' ||
    c === 'arbitrum' ||
    c === 'optimism' ||
    c === 'polygon' ||
    c === 'bsc' ||
    c === 'binance' ||
    c === 'linea' ||
    c === 'scroll' ||
    c === 'zksync' ||
    c === 'mode' ||
    c === 'blast'
  ) {
    return 'about $0.50 of gas';
  }
  return 'about $2 of gas';
}

/** The protocol's kind, from its category alone: one classification point for the action, the weekly step and the exit. */
function kindFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lend';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'dex';
  if (c.includes('perpetual') || c.includes('derivative')) return 'perp';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('curator') || c.includes('allocator')) return 'curator';
  if (c.includes('stable')) return 'stable';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('yield')) return 'yield';
  if (c.includes('liquid')) return 'liquid';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('basis')) return 'basis';
  if (c.includes('staking')) return 'staking';
  if (c.includes('chain')) return 'chain';
  if (c.includes('payments')) return 'payments';
  if (c.includes('card')) return 'card';
  if (c.includes('otc')) return 'otc';
  if (c.includes('governance')) return 'governance';
  if (c.includes('btc')) return 'btc';
  if (c.includes('cedefi')) return 'cedefi';
  if (c.includes('farm')) return 'farm';
  return 'other';
}

/** The gas token of the protocol's main chain, when it is one of the well-known ones. */
function gasTokenFor(chain: string): string | null {
  const c = chain.toLowerCase();
  if (
    c === 'ethereum' ||
    c === 'base' ||
    c === 'arbitrum' ||
    c === 'optimism' ||
    c === 'linea' ||
    c === 'scroll' ||
    c === 'zksync' ||
    c === 'zksync era' ||
    c === 'mode' ||
    c === 'blast' ||
    c === 'mantle' ||
    c === 'morph' ||
    c === 'ink' ||
    c === 'world chain' ||
    c === 'tempo' ||
    c === 'rise' ||
    c === 'fluent' ||
    c === 'strato'
  )
    return 'ETH';
  if (c === 'solana') return 'SOL';
  if (c === 'binance' || c === 'bsc') return 'BNB';
  if (c === 'polygon') return 'MATIC';
  if (c === 'avalanche') return 'AVAX';
  if (c === 'sui') return 'SUI';
  if (c === 'aptos') return 'APT';
  if (c === 'tron') return 'TRX';
  if (c === 'bitcoin') return 'BTC';
  return null;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const kind = kindFor(p);
  const name = p.name;
  if (kind === 'lend')
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (kind === 'dex')
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (kind === 'perp')
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (kind === 'prediction')
    return `Fund $${capital} and place one market position on ${name}.`;
  if (kind === 'curator')
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (kind === 'stable')
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (kind === 'rwa')
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (kind === 'insurance')
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (kind === 'yield')
    return `Deposit $${capital} of USDC into ${name}'s highest-TVL vault on ${chain} and keep the shares.`;
  if (kind === 'liquid')
    return `Deposit $${capital} of the staking asset through ${name} on ${chain} and keep the receipt token.`;
  if (kind === 'bridge')
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (kind === 'basis')
    return `Deposit $${capital} of USDC into ${name}'s basis strategy on ${chain} and keep the position open.`;
  if (kind === 'staking')
    return `Stake $${capital} of the staking asset through ${name} on ${chain} and keep the stake.`;
  if (kind === 'chain')
    return `Deposit $${capital} of USDC into ${name} on ${chain} and use its apps to keep the position active.`;
  if (kind === 'payments')
    return `Route $${capital} of USDC through ${name} on ${chain} and keep the volume flowing.`;
  if (kind === 'card')
    return `Spend $${capital} through ${name}'s card on ${chain} and keep the balance topped up.`;
  if (kind === 'otc')
    return `Place $${capital} of USDC in one OTC quote through ${name} on ${chain}.`;
  if (kind === 'governance')
    return `Deposit $${capital} of USDC into ${name} on ${chain} and vote each week to keep the incentives flowing.`;
  if (kind === 'btc')
    return `Deposit $${capital} of USDC into ${name}'s BTC-backed position on ${chain} and hold it.`;
  if (kind === 'cedefi')
    return `Deposit $${capital} of USDC into ${name}'s vault on ${chain} and keep the position open.`;
  if (kind === 'farm')
    return `Deposit $${capital} of USDC into ${name}'s farm on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly action, matched to the protocol's kind: what to do each week to stay eligible. */
function weeklyFor(p: SnapshotProtocol, kind: string, chain: string): string {
  const name = p.name;
  if (kind === 'lend') return `On ${name}, supply or borrow a little each week so the position stays active.`;
  if (kind === 'dex') return `On ${name}, swap or add a little liquidity each week so the pool position stays active.`;
  if (kind === 'perp') return `On ${name}, open or close one small position each week so the margin account stays active.`;
  if (kind === 'prediction') return `On ${name}, place one small market position each week so the account stays active.`;
  if (kind === 'curator') return `On ${name}, top up the vault a little each week so the shares keep working.`;
  if (kind === 'stable') return `On ${name}, mint or move a little of the stable asset each week so the position stays active.`;
  if (kind === 'rwa') return `On ${name}, top up the yield asset a little each week so the position keeps accruing.`;
  if (kind === 'insurance') return `On ${name}, check the cover each week and keep the policy funded so it stays live.`;
  if (kind === 'yield') return `On ${name}, compound or top up the vault a little each week so the yield keeps building.`;
  if (kind === 'liquid') return `On ${name}, stake a little more each week so the receipt token balance keeps growing.`;
  if (kind === 'bridge') return `On ${name}, bridge a small amount each week so the volume keeps flowing.`;
  if (kind === 'basis') return `On ${name}, check the basis position each week and roll it when the funding turns against you.`;
  if (kind === 'staking') return `On ${name}, stake a little more each week so the staked balance keeps growing.`;
  if (kind === 'chain') return `On ${name}, use one of its apps each week so the wallet stays active on ${chain}.`;
  if (kind === 'payments') return `On ${name}, route one payment each week so the volume keeps flowing.`;
  if (kind === 'card') return `On ${name}, spend a little through the card each week and keep the balance topped up.`;
  if (kind === 'otc') return `On ${name}, take one small OTC quote each week so the account stays active.`;
  if (kind === 'governance') return `On ${name}, vote on one proposal each week so the incentives keep flowing.`;
  if (kind === 'btc') return `On ${name}, top up the BTC-backed position a little each week so it keeps growing.`;
  if (kind === 'cedefi') return `On ${name}, check the vault each week and top it up a little so the position stays active.`;
  if (kind === 'farm') return `On ${name}, harvest or top up the farm a little each week so the position keeps earning.`;
  return `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`;
}

/** The exit, matched to the protocol's kind: how to unwind without giving the position away. */
function exitFor(p: SnapshotProtocol, kind: string, chain: string): string {
  if (kind === 'lend') return `Plan the exit before the token launches: repay any borrow, then withdraw half the supply first and the rest once the claim is confirmed.`;
  if (kind === 'dex') return `Plan the exit before the token launches: remove half the liquidity first, then the rest once the claim is confirmed.`;
  if (kind === 'perp') return `Plan the exit before the token launches: close the hedge first, then withdraw half the margin and the rest once the claim is confirmed.`;
  if (kind === 'prediction') return `Plan the exit before the token launches: close the open market position first, then withdraw half and the rest once the claim is confirmed.`;
  if (kind === 'curator') return `Plan the exit before the token launches: redeem half the vault shares first, then the rest once the claim is confirmed.`;
  if (kind === 'stable') return `Plan the exit before the token launches: redeem half the stable asset first, then the rest once the claim is confirmed.`;
  if (kind === 'rwa') return `Plan the exit before the token launches: redeem half the yield asset first, then the rest once the claim is confirmed.`;
  if (kind === 'insurance') return `Plan the exit before the token launches: keep the cover until the claim is confirmed, then cancel and withdraw in two halves.`;
  if (kind === 'yield') return `Plan the exit before the token launches: redeem half the vault shares first, then the rest once the claim is confirmed.`;
  if (kind === 'liquid') return `Plan the exit before the token launches: redeem half the receipt token first, then the rest once the claim is confirmed.`;
  if (kind === 'bridge') return `Plan the exit before the token launches: withdraw half the bridged funds first, then the rest once the claim is confirmed.`;
  if (kind === 'basis') return `Plan the exit before the token launches: close half the basis position first, then the rest once the claim is confirmed.`;
  if (kind === 'staking') return `Plan the exit before the token launches: unstake half first, then the rest once the claim is confirmed.`;
  if (kind === 'chain') return `Plan the exit before the token launches: move half the funds off ${chain} first, then the rest once the claim is confirmed.`;
  if (kind === 'payments') return `Plan the exit before the token launches: stop routing new payments, then withdraw half first and the rest once the claim is confirmed.`;
  if (kind === 'card') return `Plan the exit before the token launches: stop spending on the card, then withdraw half the balance first and the rest once the claim is confirmed.`;
  if (kind === 'otc') return `Plan the exit before the token launches: close any open quote first, then withdraw half and the rest once the claim is confirmed.`;
  if (kind === 'governance') return `Plan the exit before the token launches: stop voting, then withdraw half first and the rest once the claim is confirmed.`;
  if (kind === 'btc') return `Plan the exit before the token launches: redeem half the BTC-backed position first, then the rest once the claim is confirmed.`;
  if (kind === 'cedefi') return `Plan the exit before the token launches: redeem half the vault position first, then the rest once the claim is confirmed.`;
  if (kind === 'farm') return `Plan the exit before the token launches: harvest first, then withdraw half the farm position and the rest once the claim is confirmed.`;
  return `Plan the exit before the token launches: withdraw half the position first, then the rest once the claim is confirmed.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a
 * time. The plan is derived from the protocol's own record (category,
 * chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const kind = kindFor(p);
  const name = p.name;
  const token = gasTokenFor(chain);
  return [
    {
      text:
        token === null
          ? `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`
          : `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Keep a little ${token} in it for gas on ${chain}.`,
      cost: 'nothing but the wallet',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p, kind, chain),
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw from ${name}, open its own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: exitFor(p, kind, chain),
      cost: `${gas} per withdrawal`,
      time: '15 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction for ${name} on ${chain} in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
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

/** A board row's compact form for data.js, with the farm plan rebuilt in the page. */
export function radarRow(row: BoardRow): RadarRow {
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
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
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
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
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
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) {
      const row = board.find((r) => r.rank === ranks[i]);
      return `rank ${i + 1} is ${ranks[i]}${row === undefined ? '' : ` (${row.slug})`}`;
    }
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} (${board[i]!.slug}) outranks row ${i} (${board[i - 1]!.slug}) on implied value`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
