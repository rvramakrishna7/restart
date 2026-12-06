process.env.ZERODHA_API_KEY = "test";
process.env.ZERODHA_API_SECRET = "test";
process.env.MONGO_URI = "mongodb://localhost/test";
process.env.JWT_SECRET = "test_secret";

const mockTrades = [];
jest.mock("../api/models/Trade", () => ({
  findOne: jest.fn(() => ({ sort: () => Promise.resolve(mockTrades.slice().sort((a, b) => b.exitTime - a.exitTime)[0] || null) })),
  deleteMany: jest.fn(async ({ userId }) => {
    for (let i = mockTrades.length - 1; i >= 0; i--) if (mockTrades[i].userId === userId) mockTrades.splice(i, 1);
  }),
  insertMany: jest.fn(async (docs) => {
    await new Promise((r) => setTimeout(r, 10));
    mockTrades.push(...docs);
  }),
}));
jest.mock("../api/models/User", () => ({ findOne: jest.fn(), create: jest.fn() }));

const jwt = require("jsonwebtoken");
const auth = require("../api/middleware/auth");
const Trade = require("../api/models/Trade");
const User = require("../api/models/User");
const { buildSampleTrades, ensureDemoTrades, ensureDemoUser, DEMO_EMAIL } = require("../services/demoService");

const mockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};
const run = (token, method, url) => {
  const req = { headers: { authorization: token }, method, originalUrl: url };
  const res = mockRes();
  const next = jest.fn();
  auth(req, res, next);
  return { req, res, next };
};

describe("demo tokens are read-only", () => {
  const demo = jwt.sign({ id: "demo1", demo: true }, process.env.JWT_SECRET);
  const owner = jwt.sign({ id: "owner1" }, process.env.JWT_SECRET);

  it.each([
    ["GET", "/api/analytics/summary"],
    ["GET", "/api/strategy/paper-positions?strategyType=IRON_FLY"],
    ["POST", "/api/strategy/payoff"],
  ])("allows %s %s", (method, url) => {
    const { next, res } = run(demo, method, url);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([
    ["POST", "/api/strategy/execute-straddle"],
    ["POST", "/api/strategy/execute"],
    ["POST", "/api/strategy/exit-all?mode=paper"],
    ["POST", "/api/strategy/exit-single?mode=live"],
    ["POST", "/api/strategy/preview"],
    ["POST", "/api/user/broker/disconnect"],
    ["PATCH", "/api/user/slippage"],
    ["PATCH", "/api/admin/users/x/paid"],
    ["POST", "/api/auth/create-user"],
    ["POST", "/api/strategy/payoff/../execute"],
    ["DELETE", "/api/anything"],
  ])("blocks %s %s", (method, url) => {
    const { next, res } = run(demo, method, url);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("does not affect normal tokens", () => {
    const { next } = run(owner, "POST", "/api/strategy/execute-straddle");
    expect(next).toHaveBeenCalled();
  });

  it("rejects a demo claim signed with another secret", () => {
    const forged = jwt.sign({ id: "owner1", demo: false }, "other-secret");
    const { next, res } = run(forged, "POST", "/api/strategy/execute");
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe("sample trades", () => {
  const now = new Date("2026-12-06T08:00:00Z");
  const trades = buildSampleTrades("demo1", now);

  it("are closed paper trades owned by the demo user, all in the past", () => {
    expect(trades.length).toBeGreaterThan(25);
    for (const t of trades) {
      expect(t.userId).toBe("demo1");
      expect(t.status).toBe("CLOSED");
      expect(t.mode).toBe("paper");
      expect(t.exitTime.getTime()).toBeLessThanOrEqual(now.getTime());
      expect(t.entryTime.getTime()).toBeLessThan(t.exitTime.getTime());
      expect(t.legs.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("cover every strategy and include both wins and losses", () => {
    expect(new Set(trades.map((t) => t.strategy))).toEqual(
      new Set(["INTRADAY_STRADDLE", "INTRADAY_STRANGLE", "IRON_FLY", "BULL_CALL", "BEAR_PUT"]),
    );
    expect(trades.some((t) => t.netPnl > 0)).toBe(true);
    expect(trades.some((t) => t.netPnl < 0)).toBe(true);
  });

  it("net P&L equals gross minus brokerage, charges and slippage", () => {
    for (const t of trades) {
      expect(t.netPnl).toBeCloseTo(t.totalPnl - t.brokerage - t.charges - t.slippage, 1);
      expect(t.totalPnl).toBeCloseTo(t.legs.reduce((s, l) => s + l.pnl, 0), 1);
    }
  });

  it("are the same on every build", () => {
    expect(buildSampleTrades("demo1", now)).toEqual(trades);
  });
});

describe("ensureDemoTrades", () => {
  beforeEach(() => {
    mockTrades.length = 0;
    jest.clearAllMocks();
  });

  it("seeds once even if two visitors arrive together", async () => {
    await Promise.all([ensureDemoTrades("demo1"), ensureDemoTrades("demo1")]);
    expect(Trade.insertMany).toHaveBeenCalledTimes(1);
    await ensureDemoTrades("demo1");
    expect(Trade.insertMany).toHaveBeenCalledTimes(1);
  });

  it("reseeds stale data and deletes only the demo user's trades", async () => {
    mockTrades.push({ userId: "owner1", exitTime: new Date("2020-01-01") });
    mockTrades.push({ userId: "demo1", exitTime: new Date("2020-01-01") });
    await ensureDemoTrades("demo1");
    expect(Trade.deleteMany).toHaveBeenCalledWith({ userId: "demo1" });
    expect(mockTrades.filter((t) => t.userId === "owner1")).toHaveLength(1);
    expect(mockTrades.filter((t) => t.userId === "demo1").length).toBeGreaterThan(25);
  });
});

describe("ensureDemoUser", () => {
  it("creates the demo user with the demo role and an unknown password", async () => {
    User.findOne.mockResolvedValue(null);
    User.create.mockImplementation(async (u) => ({ _id: "demo1", ...u }));
    const u = await ensureDemoUser();
    expect(u.email).toBe(DEMO_EMAIL);
    expect(u.role).toBe("demo");
    expect(u.password).toMatch(/^\$2[aby]\$/);
  });
});
