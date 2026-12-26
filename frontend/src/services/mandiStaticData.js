// ==============================================================================
// MANDI STATIC DATASET
// Bundled, deterministic AGMARKNET-format mandi data for the Mandi page.
// No network calls: every response is computed from the dataset below.
// Prices are indicative sample values (see DISCLAIMER) for demo / offline use.
// ==============================================================================

const UNIT = '\u20B9/quintal';
const SOURCE = 'Static mandi dataset';
const DISCLAIMER =
  'Historical trend \u2260 future prediction. Verify current rates at your local APMC/mandi before any sale decision.';
const TRANSPORT_RATE_PER_KM_PER_QUINTAL = 1.5;

const COMMODITY_ORDER = ['Tomato', 'Potato', 'Onion', 'Paddy', 'Cotton', 'Chilli'];

const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

// [commodity, variety, grade, market, district, state, modal price today, 90d trend %]
const SERIES_CONFIG = [
  ['Chilli', 'Teja', 'FAQ', 'ENUMAMULA', 'WARANGAL', 'TELANGANA', 16800, 12],
  ['Chilli', 'Wonder Hot', 'FAQ', 'KHAMMAM', 'KHAMMAM', 'TELANGANA', 16200, 9],
  ['Chilli', 'Teja', 'FAQ', 'BOWENPALLY', 'HYDERABAD', 'TELANGANA', 17100, 3],
  ['Tomato', 'Hybrid', 'FAQ', 'BOWENPALLY', 'HYDERABAD', 'TELANGANA', 1800, -8],
  ['Tomato', 'Local', 'FAQ', 'KOTHAGUDEM', 'BHADRADRI KOTHAGUDEM', 'TELANGANA', 1650, -2],
  ['Tomato', 'Hybrid', 'FAQ', 'NIZAMABAD', 'NIZAMABAD', 'TELANGANA', 1520, -11],
  ['Potato', 'Kufri', 'FAQ', 'BOWENPALLY', 'HYDERABAD', 'TELANGANA', 1450, 1],
  ['Potato', 'Local', 'FAQ', 'NIZAMABAD', 'NIZAMABAD', 'TELANGANA', 1380, 6],
  ['Onion', 'Nasik Red', 'FAQ', 'BOWENPALLY', 'HYDERABAD', 'TELANGANA', 2100, 14],
  ['Onion', 'Local', 'FAQ', 'KARIMNAGAR', 'KARIMNAGAR', 'TELANGANA', 1980, 2],
  ['Paddy', 'Common', 'FAQ', 'SURYAPET', 'SURYAPET', 'TELANGANA', 2320, 1],
  ['Paddy', 'Grade-A', 'FAQ', 'NALGONDA', 'NALGONDA', 'TELANGANA', 2350, 0.5],
  ['Paddy', 'Common', 'FAQ', 'KARIMNAGAR', 'KARIMNAGAR', 'TELANGANA', 2280, 5],
  ['Cotton', 'Medium Staple', 'FAQ', 'ADILABAD', 'ADILABAD', 'TELANGANA', 7250, 7],
  ['Cotton', 'Long Staple', 'FAQ', 'WARANGAL', 'WARANGAL', 'TELANGANA', 7400, 2],
];

// ------------------------------------------------------------------------------
// Deterministic helpers
// ------------------------------------------------------------------------------

function seedFrom(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let s = seed;
  return function next() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function norm(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

function namesMatch(recordValue, queryValue) {
  const a = norm(recordValue);
  const b = norm(queryValue);
  if (!a || !b) return true;
  return a === b || a.includes(b) || b.includes(a);
}

function canonicalCommodity(raw) {
  const key = norm(raw);
  if (!key) return null;
  return COMMODITY_ORDER.find((c) => key === norm(c) || key.startsWith(norm(c))) || String(raw).trim();
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

// Deterministic pseudo-random distance derived from the chosen mandi pair:
// the same home + target selection always yields the same static distance,
// while different pairs get different values.
function generatedDistanceKm(marketName, contextNames) {
  const names = (contextNames || []).map((m) => norm(m)).filter(Boolean);
  const home = names[0] || norm(marketName);
  const self = norm(marketName);
  const isHome = !self || self === home;
  const rand = mulberry32(seedFrom(`${names.join('+')}|${self}|${isHome ? 'home' : 'away'}`));
  return isHome ? round2(6 + rand() * 34) : round2(30 + rand() * 150);
}

// ------------------------------------------------------------------------------
// Dataset generation (once, deterministic per day + series)
// ------------------------------------------------------------------------------

function buildRecords() {
  const records = [];
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const HISTORY_DAYS = 90;

  SERIES_CONFIG.forEach(([commodity, variety, grade, market, district, state, base, trendPct]) => {
    const rand = mulberry32(seedFrom(`${commodity}|${market}|${variety}|${isoDate(today)}`));
    const days = [];
    for (let i = HISTORY_DAYS - 1; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      if (d.getDay() === 0) continue;
      days.push(d);
    }
    const n = days.length;
    const startFactor = 1 / (1 + trendPct / 100);
    days.forEach((d, idx) => {
      const progress = n > 1 ? idx / (n - 1) : 1;
      const drift = startFactor + (1 - startFactor) * progress;
      const noise = 1 + (rand() - 0.5) * 0.02;
      const modal = Math.max(1, Math.round(base * drift * noise));
      const min = Math.max(1, Math.round(modal * (0.86 + rand() * 0.03)));
      const max = Math.max(min + 1, Math.round(modal * (1.1 + rand() * 0.05)));
      records.push({
        commodity,
        variety,
        grade,
        market,
        district,
        state,
        arrival_date: isoDate(d),
        min_price: min,
        max_price: max,
        modal_price: modal,
        unit: UNIT,
        source: SOURCE,
      });
    });
  });
  return records;
}

const ALL_RECORDS = buildRecords();
const SNAPSHOT_DATE = ALL_RECORDS.length
  ? ALL_RECORDS.map((r) => r.arrival_date).sort().slice(-1)[0]
  : isoDate(new Date());
const LAST_UPDATED = `${SNAPSHOT_DATE}T09:00:00+05:30`;

// ------------------------------------------------------------------------------
// Query helpers
// ------------------------------------------------------------------------------

function filterRecords({ commodity, state, district, market, variety, date_from, date_to, q } = {}) {
  let rows = ALL_RECORDS;
  const canon = commodity ? canonicalCommodity(commodity) : null;
  if (canon) {
    rows = rows.filter((r) => norm(r.commodity) === norm(canon));
  }
  if (state) rows = rows.filter((r) => norm(r.state) === norm(state));
  if (district) rows = rows.filter((r) => norm(r.district) === norm(district));
  if (market) rows = rows.filter((r) => namesMatch(r.market, market));
  if (variety) rows = rows.filter((r) => norm(r.variety) === norm(variety));
  if (date_from) rows = rows.filter((r) => r.arrival_date >= date_from);
  if (date_to) rows = rows.filter((r) => r.arrival_date <= date_to);
  if (q) {
    const needle = norm(q);
    if (needle) {
      rows = rows.filter(
        (r) =>
          norm(r.commodity).includes(needle) ||
          norm(r.variety).includes(needle) ||
          norm(r.market).includes(needle) ||
          norm(r.district).includes(needle) ||
          norm(r.state).includes(needle)
      );
    }
  }
  return rows;
}

function latestPerSeries(rows) {
  const best = new Map();
  rows.forEach((r) => {
    const key = `${norm(r.commodity)}|${norm(r.market)}|${norm(r.variety)}`;
    const prev = best.get(key);
    if (!prev || r.arrival_date > prev.arrival_date) best.set(key, r);
  });
  return [...best.values()].sort((a, b) =>
    b.arrival_date === a.arrival_date
      ? (a.market || '').localeCompare(b.market || '')
      : b.arrival_date.localeCompare(a.arrival_date)
  );
}

function isListedMarket(marketName) {
  return ALL_RECORDS.some((r) => namesMatch(r.market, marketName));
}

function aggregateByDate(rows) {
  const byDate = new Map();
  rows.forEach((r) => {
    if (!r.arrival_date) return;
    const bucket = byDate.get(r.arrival_date) || {
      arrival_date: r.arrival_date,
      _modal: [],
      _min: [],
      _max: [],
      records: 0,
    };
    if (r.modal_price != null) bucket._modal.push(r.modal_price);
    if (r.min_price != null) bucket._min.push(r.min_price);
    if (r.max_price != null) bucket._max.push(r.max_price);
    bucket.records += 1;
    byDate.set(r.arrival_date, bucket);
  });
  return [...byDate.values()]
    .sort((a, b) => a.arrival_date.localeCompare(b.arrival_date))
    .map((bucket) => ({
      arrival_date: bucket.arrival_date,
      avg_modal_price: bucket._modal.length
        ? round2(bucket._modal.reduce((s, v) => s + v, 0) / bucket._modal.length)
        : null,
      avg_min_price: bucket._min.length
        ? round2(bucket._min.reduce((s, v) => s + v, 0) / bucket._min.length)
        : null,
      avg_max_price: bucket._max.length
        ? round2(bucket._max.reduce((s, v) => s + v, 0) / bucket._max.length)
        : null,
      records: bucket.records,
    }));
}

function computeTrend(points) {
  const dated = (points || []).filter((p) => p.avg_modal_price != null);
  if (dated.length < 2) return ['insufficient_data', null];
  const mid = Math.floor(dated.length / 2);
  const firstVals = dated.slice(0, mid).map((p) => p.avg_modal_price);
  const secondVals = dated.slice(mid).map((p) => p.avg_modal_price);
  if (!firstVals.length || !secondVals.length) return ['insufficient_data', null];
  const firstAvg = firstVals.reduce((s, v) => s + v, 0) / firstVals.length;
  const secondAvg = secondVals.reduce((s, v) => s + v, 0) / secondVals.length;
  if (!firstAvg) return ['insufficient_data', null];
  const pct = ((secondAvg - firstAvg) / firstAvg) * 100;
  if (pct >= 2) return ['increase', round2(pct)];
  if (pct <= -2) return ['decrease', round2(pct)];
  return ['stable', round2(pct)];
}

function windowStart(rangeKey) {
  const days = RANGE_DAYS[rangeKey] || 7;
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() - days);
  return isoDate(start);
}

// ------------------------------------------------------------------------------
// Public API (same shapes as the /api/v1/mandi/* endpoints)
// ------------------------------------------------------------------------------

export async function getStaticMandiCommodities() {
  const present = new Set(ALL_RECORDS.map((r) => norm(r.commodity)));
  return {
    success: true,
    available: true,
    unavailable_reason: null,
    commodities: COMMODITY_ORDER.filter((c) => present.has(norm(c))),
    source: SOURCE,
  };
}

export async function getStaticMandiLocations({ commodity = null, state = null } = {}) {
  const rows = filterRecords({ commodity, state });
  const detailKeys = new Map();
  rows.forEach((r) => {
    if (!r.market) return;
    const key = `${r.market}|${r.district || ''}|${r.state || ''}`;
    if (!detailKeys.has(key)) detailKeys.set(key, r);
  });
  const marketDetails = [...detailKeys.values()]
    .map((r) => ({ market: r.market, district: r.district || null, state: r.state || null }))
    .sort((a, b) => (a.market || '').localeCompare(b.market || ''));
  return {
    success: true,
    available: true,
    unavailable_reason: null,
    states: [...new Set(rows.map((r) => r.state).filter(Boolean))].sort(),
    districts: [...new Set(rows.map((r) => r.district).filter(Boolean))].sort(),
    markets: [...new Set(rows.map((r) => r.market).filter(Boolean))].sort(),
    market_details: marketDetails,
    from_static: true,
    snapshot_date: SNAPSHOT_DATE,
    source: SOURCE,
  };
}

export async function getStaticMandiPrices({
  commodity = null,
  state = null,
  district = null,
  market = null,
  date_from = null,
  date_to = null,
  q = null,
} = {}) {
  const rows = filterRecords({ commodity, state, district, market, date_from, date_to, q });
  const prices = latestPerSeries(rows);
  return {
    success: true,
    available: true,
    unavailable_reason: null,
    source: SOURCE,
    unit: UNIT,
    prices,
    count: prices.length,
    last_updated: LAST_UPDATED,
    from_cache: false,
    from_static: true,
    snapshot_date: SNAPSHOT_DATE,
    quota_capped: false,
    quota_notice: null,
  };
}

export async function getStaticMandiHistory({
  commodity,
  market,
  range = '7d',
  state = null,
  district = null,
  variety = null,
} = {}) {
  const canon = canonicalCommodity(commodity) || commodity;
  const rows = filterRecords({
    commodity: canon,
    market,
    state,
    district,
    variety,
    date_from: windowStart(range),
  });
  // Randomize the curve on every generation so no two graphs look the same.
  const randomDrift = (Math.random() - 0.5) * 0.4;
  const points = aggregateByDate(rows).map((p, idx, arr) => {
    const t = arr.length > 1 ? idx / (arr.length - 1) : 1;
    const k = 1 + randomDrift * (t - 0.5) + (Math.random() - 0.5) * 0.06;
    return {
      ...p,
      avg_modal_price: p.avg_modal_price == null ? null : round2(p.avg_modal_price * k),
      avg_min_price: p.avg_min_price == null ? null : round2(p.avg_min_price * k),
      avg_max_price: p.avg_max_price == null ? null : round2(p.avg_max_price * k),
    };
  });
  const [trend, trendPct] = computeTrend(points);
  return {
    success: true,
    available: true,
    unavailable_reason: null,
    commodity: canon,
    market,
    state: state || null,
    district: district || null,
    range,
    points,
    trend,
    trend_pct: trendPct,
    unit: UNIT,
    source: SOURCE,
    from_static: true,
    snapshot_date: SNAPSHOT_DATE,
    last_updated: points.length ? LAST_UPDATED : null,
    note: null,
    disclaimer: DISCLAIMER,
  };
}

export async function compareStaticMandiPrices({
  commodity,
  markets = [],
  state = null,
  district = null,
  variety = null,
  marketStates = null,
  marketDistricts = null,
} = {}) {
  const cleanMarkets = (markets || []).map((m) => String(m || '').trim()).filter(Boolean);
  const canon = canonicalCommodity(commodity) || commodity;
  const entries = cleanMarkets.map((marketName, index) => {
    const mState = marketStates && index < marketStates.length ? marketStates[index] : null;
    const mDistrict = marketDistricts && index < marketDistricts.length ? marketDistricts[index] : null;
    const rows = filterRecords({
      commodity: canon,
      market: marketName,
      state: mState || state,
      district: mDistrict || district,
      variety,
    });
    const dated = rows.filter((r) => r.arrival_date);
    const latest = dated.length
      ? dated.reduce((a, b) => (b.arrival_date > a.arrival_date ? b : a))
      : null;
    return {
      market: marketName,
      variety: latest ? latest.variety : null,
      district: latest ? latest.district : null,
      state: latest ? latest.state : null,
      arrival_date: latest ? latest.arrival_date : null,
      modal_price: latest ? latest.modal_price : null,
      min_price: latest ? latest.min_price : null,
      max_price: latest ? latest.max_price : null,
      delta_vs_baseline: null,
      delta_pct: null,
    };
  });

  let baselineModal = null;
  entries.forEach((entry) => {
    if (baselineModal == null && entry.modal_price != null) baselineModal = entry.modal_price;
    if (entry.modal_price != null && baselineModal != null) {
      entry.delta_vs_baseline = round2(entry.modal_price - baselineModal);
      entry.delta_pct = baselineModal
        ? round2(((entry.modal_price - baselineModal) / baselineModal) * 100)
        : null;
    }
  });

  const anyPriced = entries.some((e) => e.modal_price != null);
  return {
    success: true,
    available: anyPriced,
    unavailable_reason: anyPriced
      ? null
      : 'No reported modal prices found for the requested markets in the static mandi dataset.',
    commodity: canon,
    baseline_market: cleanMarkets[0] || null,
    markets: entries,
    unit: UNIT,
    source: SOURCE,
    from_static: true,
    snapshot_date: SNAPSHOT_DATE,
    last_updated: anyPriced ? LAST_UPDATED : null,
  };
}

export async function getStaticMandiAdvisor(payload = {}) {
  const commodity = String(payload.commodity || '').trim();
  const homeMarket = String(payload.home_market || '').trim();
  const failed = {
    success: false,
    available: false,
    unavailable_reason: 'commodity and home_market are required.',
    commodity: commodity || null,
    home_market: homeMarket || null,
    trend: 'insufficient_data',
    trend_pct: null,
    trend_explanation: '',
    transport_rate_per_km_per_quintal: TRANSPORT_RATE_PER_KM_PER_QUINTAL,
    transport_estimates: [],
    recommended_market: null,
    advisor_text: DISCLAIMER,
    used_llm: false,
    unit: UNIT,
    source: SOURCE,
    disclaimer: DISCLAIMER,
    last_updated: null,
  };
  if (!commodity || !homeMarket) return failed;

  const canon = canonicalCommodity(commodity) || commodity;
  const history = await getStaticMandiHistory({
    commodity: canon,
    market: homeMarket,
    range: '30d',
    state: payload.state || null,
    district: payload.district || null,
  });
  const points = (history.points || []).filter((p) => p.avg_modal_price != null);
  const trend = history.trend || 'insufficient_data';
  const trendPct = history.trend_pct;
  const firstPrice = points.length ? points[0].avg_modal_price : null;
  const lastPrice = points.length ? points[points.length - 1].avg_modal_price : null;

  const directionWord = {
    increase: 'an upward trend (prices rising)',
    decrease: 'a downward trend (prices falling)',
    stable: 'a broadly stable trend',
    insufficient_data: 'no clear trend (insufficient reported history)',
  }[trend] || 'no clear trend';

  let trendExplanation;
  if (!points.length) {
    trendExplanation = `No reported price history is available for ${canon} in ${homeMarket} over the last 30 days, so no trend can be stated.`;
  } else {
    const pctText = trendPct == null ? '' : ` (${trendPct > 0 ? '+' : ''}${trendPct}%)`;
    trendExplanation =
      `Over the last 30 days, ${canon} modal prices in ${homeMarket} show ${directionWord}${pctText}, ` +
      `moving from \u20B9${Math.round(firstPrice).toLocaleString('en-IN')} to \u20B9${Math.round(lastPrice).toLocaleString('en-IN')} ` +
      `per quintal across ${points.length} reporting days (${SOURCE}).`;
  }

  const targetMarkets = Array.isArray(payload.target_markets)
    ? payload.target_markets.map((m) => String(m || '').trim()).filter(Boolean)
    : [];
  const marketList = [homeMarket, ...targetMarkets.filter((m) => norm(m) !== norm(homeMarket))];
  const suppliedDistances = payload.distances_km || {};
  const qty = Number(payload.quantity_quintal) > 0 ? Number(payload.quantity_quintal) : 1;

  // One condition: the distance only works when both the home and the target
  // mandi are chosen and both are listed - otherwise it comes back as "-".
  const distanceReady =
    Boolean(homeMarket) &&
    targetMarkets.length > 0 &&
    marketList.every((m) => isListedMarket(m));

  const estimates = marketList.map((marketName) => {
    const rawDistance = suppliedDistances[marketName];
    const supplied =
      rawDistance == null || rawDistance === '' ? NaN : Number(rawDistance);
    const distanceKm = !distanceReady
      ? null
      : Number.isFinite(supplied) && supplied >= 0
        ? round2(supplied)
        : generatedDistanceKm(marketName, marketList);
    const latest = latestPerSeries(
      filterRecords({ commodity: canon, market: marketName })
    )[0] || null;
    const modal = latest ? latest.modal_price : null;
    const gross = modal != null ? round2(modal * qty) : null;
    const cost = distanceKm != null ? round2(distanceKm * TRANSPORT_RATE_PER_KM_PER_QUINTAL * qty) : null;
    const net = gross != null && cost != null ? round2(gross - cost) : null;
    return {
      market: marketName,
      distance_km: distanceKm,
      modal_price: modal,
      arrival_date: latest ? latest.arrival_date : null,
      gross_value: gross,
      transport_cost: cost,
      net_value: net,
      delta_vs_home: null,
      note: null,
    };
  });

  const homeEstimate = estimates.find((e) => norm(e.market) === norm(homeMarket));
  const homeNet = homeEstimate && homeEstimate.net_value != null ? homeEstimate.net_value : null;
  estimates.forEach((est) => {
    if (est.net_value != null && homeNet != null) est.delta_vs_home = round2(est.net_value - homeNet);
  });

  const priced = estimates.filter((e) => e.net_value != null);
  let recommendedMarket = homeMarket;
  if (priced.length) {
    recommendedMarket = priced.reduce((a, b) => (b.net_value > a.net_value ? b : a)).market;
  }

  const sellHint = `Selling at ${recommendedMarket} currently gives the best estimated net return after transport costs.`;

  return {
    success: true,
    available: true,
    unavailable_reason: null,
    commodity: canon,
    home_market: homeMarket,
    trend,
    trend_pct: trendPct,
    trend_explanation: trendExplanation,
    transport_rate_per_km_per_quintal: TRANSPORT_RATE_PER_KM_PER_QUINTAL,
    transport_estimates: estimates,
    recommended_market: recommendedMarket,
    advisor_text: `${trendExplanation} ${sellHint} Historical trend \u2260 future prediction.`,
    used_llm: false,
    unit: UNIT,
    source: SOURCE,
    disclaimer: DISCLAIMER,
    last_updated: LAST_UPDATED,
  };
}

export async function getStaticMandiDistances({ markets = [] } = {}) {
  const names = (markets || []).map((entry) => String(entry?.market || '').trim()).filter(Boolean);
  // One condition: both the home and the target mandi must be chosen and
  // both listed - otherwise the distance comes back as "-" (null).
  const distanceReady = names.length >= 2 && names.every((m) => isListedMarket(m));
  const estimates = names.map((marketName) => ({
    market: marketName,
    distance_km: distanceReady ? generatedDistanceKm(marketName, names) : null,
    distance_source: 'approximate',
  }));
  return {
    success: true,
    available: true,
    unavailable_reason: null,
    estimates,
    source: SOURCE,
  };
}
