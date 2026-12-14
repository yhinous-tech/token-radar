// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find.
//
// Implied value is a comparable multiple, not a fixed constant. Every live-token protocol in the
// snapshot is a comparable for its own category: the model takes the median market-cap-to-TVL
// multiple of those peers, and applies it to a pre-token protocol of the same category:
//
//   peer       = median(mcap_usd / tvl_usd) of the live-token protocols in the same category
//                (at least 3 peers; else the median over every live-token protocol)
//   base       = tvl_usd x peer
//   growthMult = 1 + clamp(change_7d, -50, 150) / 100 x 0.6
//   maturity   = 0.65 + min(age_days, 1460) / 1460 x 0.35   (age unknown: 730 days)
//   implied    = max(1, round(base x growthMult x maturity))
//
// No protocol name is special-cased: the same three multipliers score every row, and the peer
// multiple comes from the snapshot's own market-cap figures. The dashboard states the constants
// and shows each protocol's peers, multiplier and math.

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
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  min_peers: number;
  implied_cap: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 1460,
  unknown_age_days: 730,
  min_peers: 3,
  implied_cap: 100_000_000_000_000,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 300;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 40;

/** One peer group: the median market-cap-to-TVL multiple of a category's live-token protocols. */
export interface PeerMultiple {
  category: string | null;
  multiple: number;
  peers: number;
}

/** A TVL band's peer multiple: bigger protocols trade at lower multiples, so size is the next best peer set. */
export interface PeerBand {
  label: string;
  lo: number;
  hi: number;
  multiple: number;
  peers: number;
}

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
  peer_multiple: number;
  peer_count: number;
  peer_basis: string;
  model: {
    base_value_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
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
  peer_multiple: number;
  peer_count: number;
  peer_basis: string;
  base_value_usd: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watch: boolean;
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
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, the peers and the model it runs. */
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
  peers: PeerMultiple[];
  bands: PeerBand[];
  overall_multiple: number;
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

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a live-token protocol is usable as a comparable: it trades and its TVL is known. */
export function isComparable(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX';
}

/** The median of a list of numbers (0 when empty). */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** The multiple is a market multiple: keep it in a range one protocol can honestly carry. */
const MULTIPLE_FLOOR = 0.02;
const MULTIPLE_CAP = 3;

/** Every category's peer multiple, from the snapshot's own live-token market caps. */
/** The TVL bands a fallback multiple uses: a protocol's own size is its second-best peer set. */
const BAND_EDGES = [0, 100_000_000, 1_000_000_000, 10_000_000_000, Number.POSITIVE_INFINITY];
const BAND_LABELS = ['under $100M', '$100M to $1B', '$1B to $10B', 'over $10B'];

/** Every category's and every TVL band's peer multiple, from the snapshot's live-token market caps. */
export function peerMultiples(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { peers: PeerMultiple[]; bands: PeerBand[]; overall: number } {
  const groups = new Map<string, number[]>();
  const bucket: number[][] = BAND_EDGES.slice(0, -1).map(() => []);
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isComparable(p)) continue;
    const m = clamp(p.mcap_usd! / p.tvl_usd, MULTIPLE_FLOOR, MULTIPLE_CAP);
    all.push(m);
    const key = p.category ?? '';
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [m]);
    else list.push(m);
    for (let b = 0; b < bucket.length; b++) {
      if (p.tvl_usd >= BAND_EDGES[b]! && p.tvl_usd < BAND_EDGES[b + 1]!) {
        bucket[b]!.push(m);
        break;
      }
    }
  }
  const overall = round4(clamp(median(all), MULTIPLE_FLOOR, MULTIPLE_CAP));
  const peers: PeerMultiple[] = [];
  for (const [key, list] of groups) {
    if (list.length < model.min_peers) continue;
    peers.push({ category: key === '' ? null : key, multiple: round4(clamp(median(list), MULTIPLE_FLOOR, MULTIPLE_CAP)), peers: list.length });
  }
  peers.sort((a, b) => (b.category ?? '').localeCompare(a.category ?? ''));
  const bands: PeerBand[] = [];
  for (let b = 0; b < bucket.length; b++) {
    const list = bucket[b]!;
    if (list.length === 0) continue;
    bands.push({
      label: BAND_LABELS[b]!,
      lo: BAND_EDGES[b]!,
      hi: BAND_EDGES[b + 1]!,
      multiple: round4(clamp(median(list), MULTIPLE_FLOOR, MULTIPLE_CAP)),
      peers: list.length,
    });
  }
  return { peers, bands, overall };
}

/** The peer multiple one protocol gets: its category's, else the band of its own TVL. */
export function peerFor(
  protocol: SnapshotProtocol,
  peers: PeerMultiple[],
  bands: PeerBand[],
  overall: number,
  model: ModelConstants = MODEL,
): { multiple: number; count: number; basis: string } {
  const key = protocol.category ?? '';
  const hit = peers.find((p) => (p.category ?? '') === key);
  if (hit !== undefined && hit.peers >= model.min_peers) {
    return { multiple: hit.multiple, count: hit.peers, basis: `median of ${hit.peers} live-token ${hit.category ?? 'uncategorised'} protocols` };
  }
  const band = bands.find((b) => protocol.tvl_usd >= b.lo && protocol.tvl_usd < b.hi);
  if (band !== undefined && band.peers >= model.min_peers) {
    return { multiple: band.multiple, count: band.peers, basis: `median of ${band.peers} live-token protocols with TVL ${band.label} (this category has fewer than 3 peers)` };
  }
  return { multiple: overall, count: 0, basis: 'median of every live-token protocol (too few peers in this category and this size band)' };
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The three multipliers and the implied value one protocol gets. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peer: { multiple: number; count: number; basis: string },
  model: ModelConstants = MODEL,
): { implied: number; base: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (clamp(ageForModel, 0, model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = protocol.tvl_usd * peer.multiple;
  const implied = Math.max(1, Math.min(model.implied_cap, Math.round(base * growthMult * maturityMult)));
  return { implied, base, growthPct, growthMult, maturityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const { peers, bands, overall } = peerMultiples(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const peer = peerFor(p, peers, bands, overall, model);
    const r = impliedValue(p, snapshot.as_of, peer, model);
    return { p, peer, r };
  });
  scored.sort((a, b) => b.r.implied - a.r.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    age_days: s.r.age,
    implied_value_usd: s.r.implied,
    peer_multiple: s.peer.multiple,
    peer_count: s.peer.count,
    peer_basis: s.peer.basis,
    model: {
      base_value_usd: Math.round(s.r.base),
      growth_pct: s.r.growthPct,
      growth_multiplier: round4(s.r.growthMult),
      maturity_multiplier: round4(s.r.maturityMult),
      age_days: s.r.age,
    },
    farm_steps: farmSteps(s.p, s.r.age).map(stepText),
  }));
}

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

/** The category's mechanics, in the words a farmer can follow, and the risk to watch. */
function mechanicsFor(p: SnapshotProtocol, capital: number, chain: string): { action: string; repeat: string; risk: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      action: `Supply $${capital} of USDC to ${name} on ${chain}, then borrow at most $${Math.round(capital * 0.3)} of a major asset against it.`,
      repeat: `Each week add a small supply or repay part of the borrow, so the wallet shows a lending record, not one deposit.`,
      risk: `Keep the health factor above 1.8: a TVL drop of ${(Math.abs(finite(p.change_7d, 0)) + 10).toFixed(0)}% in a week is possible.`,
    };
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) {
    return {
      action: `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain}, choosing the pair that holds your capital value.`,
      repeat: `Each week compound the fees once and add or remove a small amount, so the position is seen active.`,
      risk: `Impermanent loss on a pair that moves ${Math.abs(finite(p.change_7d, 0)).toFixed(0)}% in seven days.`,
    };
  }
  if (c.includes('bridge')) {
    return {
      action: `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside its app once.`,
      repeat: `Each week move one small amount back and forth across the bridge, and use whatever app it opens into.`,
      risk: `Bridge risk: keep the amount to what you can lose for a month, and check the route before the first transfer.`,
    };
  }
  if (c.includes('staking') || c.includes('restak')) {
    return {
      action: `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`,
      repeat: `Each week stake a little more, or delegate the receipt where ${name} allows it, and vote on one proposal.`,
      risk: `Unbonding can take days: do not stake money you may need inside that window.`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) {
    return {
      action: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position on ${chain}.`,
      repeat: `Each week close and reopen one position of about $${Math.round(capital / 4)}, keeping the margin in place.`,
      risk: `Funding and liquidation: keep the margin at three times the position size.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      action: `Fund $${Math.min(capital, 50)} on ${name} and place one market position on ${chain}.`,
      repeat: `Each week take one position and resolve it, so the wallet shows repeated use rather than a deposit.`,
      risk: `Resolution risk: place only positions you can lose in full.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return {
      action: `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`,
      repeat: `Each week deposit a small amount into a second vault, so more than one curator sees the wallet.`,
      risk: `Curator risk: read which strategies the vault names before you deposit.`,
    };
  }
  if (c.includes('stable')) {
    return {
      action: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the receipt.`,
      repeat: `Each week mint a small amount and repay part of it, so both sides of the market see the wallet.`,
      risk: `Peg risk: check the collateral list before minting more than $${capital}.`,
    };
  }
  if (c.includes('rwa') || c.includes('real world')) {
    return {
      action: `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it in the same wallet.`,
      repeat: `Each week check the yield and mint a small additional amount while the asset is open.`,
      risk: `Redemption terms: RWA exits can take days or need a whitelist.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      action: `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`,
      repeat: `Each week add cover to one more protocol, so the wallet shows a portfolio of policies.`,
      risk: `Cover is only as good as the underwriter: check who backs the policy.`,
    };
  }
  return {
    action: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    repeat: `Each week make one more deposit, withdrawal or swap in the app, so the wallet is not a one-time visitor.`,
    risk: `Read the app's own docs before the first deposit.`,
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  const { action, repeat, risk } = mechanicsFor(p, capital, chain);
  const ageText = age === null ? 'its launch date is not recorded, so treat it as new' : `it has run ${age} days with no token`;
  return [
    {
      text: `Open a fresh wallet for ${p.name} only, write its seed phrase offline, and fund it from an exchange you already use.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 to 30 minutes to set up',
    },
    {
      text: repeat,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days: ${ageText}, and a points window rarely lasts less than a month.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Watch ${risk}`,
      cost: 'no fee to watch, and withdraw part of the position if it happens',
      time: '5 minutes a week',
    },
    {
      text: `Check ${p.name}'s own page, X account and docs for a points or rewards program before you withdraw, and claim only from the link that page publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet address, the dates, the amounts and every transaction in a farm log, so the position can be repeated or unwound without guesswork.`,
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
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const { peers, bands, overall } = peerMultiples(snapshot, model);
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
    peers,
    bands,
    overall_multiple: overall,
    rows: board.map((row) => ({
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
      peer_multiple: row.peer_multiple,
      peer_count: row.peer_count,
      peer_basis: row.peer_basis,
      base_value_usd: row.model.base_value_usd,
      growth_pct: row.model.growth_pct,
      growth_multiplier: row.model.growth_multiplier,
      maturity_multiplier: row.model.maturity_multiplier,
      watch: snapshot.watchlist.includes(row.slug),
      farm_steps: row.farm_steps,
    })),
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
  const protocols = o.protocols.map((v: unknown, i: number) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c: unknown): c is string => typeof c === 'string') : [],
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

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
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
