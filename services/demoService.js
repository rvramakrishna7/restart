// Read-only demo account for visitors (recruiters) who have no login.
// The demo user only ever sees its own sample trades; the auth middleware
// blocks every write request made with a demo token.
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../api/models/User");
const Trade = require("../api/models/Trade");

const DEMO_EMAIL = "demo@restartoptions.app";
const RESEED_AFTER_DAYS = 14;

// ── small deterministic PRNG so every reseed looks the same ──
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const symbol = (index, strike, type, date) =>
  `${index}${String(date.getUTCFullYear()).slice(2)}${MONTHS[date.getUTCMonth()]}${strike}${type}`;

// IST wall-clock time on a given UTC day
const ist = (day, h, m) => new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, m) - 330 * 60000);

const STRATEGIES = [
  { key: "INTRADAY_STRADDLE", weight: 3 },
  { key: "INTRADAY_STRANGLE", weight: 3 },
  { key: "IRON_FLY", weight: 2 },
  { key: "BULL_CALL", weight: 1 },
  { key: "BEAR_PUT", weight: 1 },
];

function pick(rand) {
  const total = STRATEGIES.reduce((s, x) => s + x.weight, 0);
  let r = rand() * total;
  for (const s of STRATEGIES) {
    if ((r -= s.weight) < 0) return s.key;
  }
  return STRATEGIES[0].key;
}

// Builds ~45 trading days of closed paper trades ending yesterday.
function buildSampleTrades(userId, now = new Date()) {
  const rand = rng(20261206);
  const trades = [];
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let tradingDays = 0;
  while (tradingDays < 45) {
    day.setUTCDate(day.getUTCDate() - 1);
    const dow = day.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    tradingDays++;
    if (rand() < 0.15) continue; // no trade that day

    const key = pick(rand);
    const index = rand() < 0.75 ? "NIFTY" : "BANKNIFTY";
    const lotSize = index === "NIFTY" ? 65 : 30;
    const step = index === "NIFTY" ? 50 : 100;
    const spot = index === "NIFTY" ? 23800 + Math.round(rand() * 900) : 51500 + Math.round(rand() * 2500);
    const atm = Math.round(spot / step) * step;
    const qty = lotSize;
    const win = rand() < 0.5;
    const legs = [];
    const adjustments = [];
    const leg = (strike, type, side, entry, exit) => {
      const pnl = side === "SELL" ? (entry - exit) * qty : (exit - entry) * qty;
      legs.push({ symbol: symbol(index, strike, type, day), type: side, qty, entryPrice: entry, exitPrice: exit, pnl: Number(pnl.toFixed(2)), status: "CLOSED" });
    };
    const r2 = (x) => Math.round(x * 20) / 20;
    let entryTime = ist(day, 9, 20 + Math.floor(rand() * 15));
    let exitTime = ist(day, 15, 20);

    if (key === "INTRADAY_STRADDLE" || key === "INTRADAY_STRANGLE") {
      const off = key === "INTRADAY_STRANGLE" ? step * 2 : 0;
      const ce = r2(110 + rand() * 90 - off / 4);
      const pe = r2(105 + rand() * 90 - off / 4);
      const move = win ? 0.55 + rand() * 0.3 : 1.1 + rand() * 0.5;
      leg(atm + off, "CE", "SELL", ce, r2(ce * (win ? move : rand() < 0.5 ? move : 0.6)));
      leg(atm - off, "PE", "SELL", pe, r2(pe * (win ? move : rand() < 0.5 ? 0.6 : move)));
      if (rand() < 0.45) {
        const t = new Date(entryTime.getTime() + (60 + Math.floor(rand() * 180)) * 60000);
        adjustments.push({ timestamp: t, reason: key === "INTRADAY_STRADDLE" ? "SHIFT_TO_STRANGLE" : "ROLL_UNTESTED_LEG" });
      }
      if (!win && rand() < 0.5) exitTime = new Date(entryTime.getTime() + (90 + Math.floor(rand() * 200)) * 60000);
    } else if (key === "IRON_FLY") {
      const ce = r2(120 + rand() * 60), pe = r2(115 + rand() * 60);
      const wing = step * 4;
      const ceW = r2(ce * 0.35), peW = r2(pe * 0.35);
      const decay = win ? 0.6 + rand() * 0.25 : 1.15 + rand() * 0.3;
      leg(atm, "CE", "SELL", ce, r2(ce * decay));
      leg(atm, "PE", "SELL", pe, r2(pe * (win ? decay : 0.7)));
      leg(atm + wing, "CE", "BUY", ceW, r2(ceW * (win ? 0.5 : 1.6)));
      leg(atm - wing, "PE", "BUY", peW, r2(peW * 0.5));
      entryTime = ist(day, 15, 20);
      const next = new Date(day.getTime() + 86400000 * (day.getUTCDay() === 5 ? 3 : 1));
      exitTime = ist(next, 10 + Math.floor(rand() * 5), 5);
    } else {
      const type = key === "BULL_CALL" ? "CE" : "PE";
      const buy = r2(150 + rand() * 60), sell = r2(buy * 0.55);
      const f = win ? 1.25 + rand() * 0.4 : 0.55 + rand() * 0.3;
      leg(atm, type, "BUY", buy, r2(buy * f));
      leg(type === "CE" ? atm + step * 2 : atm - step * 2, type, "SELL", sell, r2(sell * (win ? f * 0.9 : f * 1.1)));
      const hold = 1 + Math.floor(rand() * 3);
      exitTime = ist(new Date(day.getTime() + 86400000 * hold), 13, 45);
    }
    if (exitTime > now) continue;

    const totalPnl = Number(legs.reduce((s, l) => s + l.pnl, 0).toFixed(2));
    const brokerage = 40 * legs.length;
    const charges = Number((legs.reduce((s, l) => s + (l.entryPrice + l.exitPrice) * l.qty, 0) * 0.0009).toFixed(2));
    const slippage = Number((legs.length * qty * (index === "NIFTY" ? 1.5 : 2.5)).toFixed(2));
    trades.push({
      userId, strategy: key, strategyType: key, instrument: index, mode: "paper", status: "CLOSED",
      lots: 1, entryTime, exitTime, legs, adjustments, totalPnl, brokerage, charges, slippage,
      netPnl: Number((totalPnl - brokerage - charges - slippage).toFixed(2)),
    });
  }
  return trades;
}

async function ensureDemoUser() {
  const existing = await User.findOne({ email: DEMO_EMAIL });
  if (existing) return existing;
  // random password nobody knows: the demo account can only be entered via /api/auth/demo
  const password = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
  return User.create({ name: "Demo", email: DEMO_EMAIL, password, role: "demo" });
}

let seeding = null;
async function ensureDemoTrades(userId) {
  if (seeding) return seeding;
  seeding = (async () => {
    const newest = await Trade.findOne({ userId }).sort({ exitTime: -1 });
    const stale = newest && Date.now() - new Date(newest.exitTime).getTime() > RESEED_AFTER_DAYS * 86400000;
    if (newest && !stale) return;
    if (stale) await Trade.deleteMany({ userId }); // only the demo user's own sample trades
    await Trade.insertMany(buildSampleTrades(userId));
  })().finally(() => {
    seeding = null;
  });
  return seeding;
}

// ── Simulated live market for demo visitors ──
// Prices are a pure function of time, so every poll moves them a little and
// every visitor sees the same numbers. Nothing here touches the real engine,
// the broker or the tick feed. Instrument tokens are far outside Zerodha's
// range so they never match a real tick.
const DEMO_TOKEN_BASE = 990000000;

function demoSpot(index, now = Date.now()) {
  const t = now / 1000;
  const base = index === "BANKNIFTY" ? 52480 : 24215;
  const amp = index === "BANKNIFTY" ? 160 : 55;
  const wave = Math.sin(t / 540) * amp + Math.sin(t / 97) * amp * 0.35 + Math.sin(t / 23) * amp * 0.12;
  const step = index === "BANKNIFTY" ? 0.05 : 0.05;
  return Math.round((base + wave) / step) * step;
}

// rough option price: intrinsic + time value that shrinks away from the strike
function demoPremium(index, strike, type, spot) {
  const width = index === "BANKNIFTY" ? 900 : 320;
  const atmValue = index === "BANKNIFTY" ? 290 : 118;
  const intrinsic = type === "CE" ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  const timeValue = atmValue * Math.exp(-(((spot - strike) / width) ** 2));
  return Math.max(0.5, Math.round((intrinsic + timeValue) * 20) / 20);
}

function todayIst(now, h, m) {
  const d = new Date(now + 330 * 60000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m) - 330 * 60000);
}

function livePositions(now = Date.now()) {
  const nifty = demoSpot("NIFTY", now);
  const expiry = new Date(now + 4 * 86400000).toISOString().split("T")[0];
  const sym = (strike, type) => `NIFTY${expiry.slice(2, 4)}${MONTHS[Number(expiry.slice(5, 7)) - 1]}${strike}${type}`;
  // Entry prices are what the same model gave at an earlier spot, plus a
  // little premium the sold legs have since lost, so P&L moves around a
  // small profit as the simulated market drifts.
  const ENTRY_SPOT = 24190;
  const at = (strike, type, spot = ENTRY_SPOT) => demoPremium("NIFTY", strike, type, spot);
  const r = (x) => Math.round(x * 20) / 20;
  const leg = (strike, type, entry, n, extra = {}) => ({
    symbol: sym(strike, type), strike, type, token: DEMO_TOKEN_BASE + n, entryPremium: r(entry),
    currentPrice: demoPremium("NIFTY", strike, type, nifty), openedAt: todayIst(now, 9, 20).toISOString(), ...extra,
  });
  const qty = 65;
  const entry = todayIst(now, 9, 20);

  const straddle = {
    userId: "demo", strategyType: "INTRADAY_STRADDLE", index: "NIFTY", expiry, mode: "paper",
    lots: 1, lotSize: qty, quantity: qty, isClosed: false, entryTime: entry.getTime(),
    st_legs: [leg(24200, "CE", at(24200, "CE") * 1.08, 1), leg(24200, "PE", at(24200, "PE") * 1.08, 2)],
    history: [],
  };
  const ironFly = {
    userId: "demo", strategyType: "IRON_FLY", index: "NIFTY", expiry, mode: "paper",
    lots: 1, lotSize: qty, quantity: qty, isClosed: false, entryTime: entry.getTime(),
    if_ceSell: leg(24200, "CE", at(24200, "CE") * 1.1, 3), if_peSell: leg(24200, "PE", at(24200, "PE") * 1.1, 4),
    if_ceBuy: leg(24400, "CE", at(24400, "CE") * 0.97, 5, { isBuy: true }),
    if_peBuy: leg(24000, "PE", at(24000, "PE") * 0.97, 6, { isBuy: true }),
    history: [],
  };
  const buyStrike = 24150, sellStrike = 24300;
  const spread = {
    userId: "demo", strategyType: "DEBIT_SPREAD", index: "NIFTY", expiry, mode: "paper",
    lots: 1, quantity: qty, buyQty: qty, sellQty: qty, isClosed: false,
    entryTime: todayIst(now - 86400000, 14, 5).getTime(),
    buyStrike, sellStrike, buySymbol: sym(buyStrike, "CE"), sellSymbol: sym(sellStrike, "CE"),
    buyToken: DEMO_TOKEN_BASE + 7, sellToken: DEMO_TOKEN_BASE + 8,
    buyAvgPrice: r(at(buyStrike, "CE", 24120)), sellAvgPrice: r(at(sellStrike, "CE", 24120)),
    currentBuyPrice: demoPremium("NIFTY", buyStrike, "CE", nifty),
    currentSellPrice: demoPremium("NIFTY", sellStrike, "CE", nifty),
    history: [],
  };
  return [straddle, ironFly, spread];
}

module.exports = { DEMO_EMAIL, buildSampleTrades, ensureDemoUser, ensureDemoTrades, demoSpot, livePositions };
