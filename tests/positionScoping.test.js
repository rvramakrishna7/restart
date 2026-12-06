process.env.ZERODHA_API_KEY = "test";
process.env.ZERODHA_API_SECRET = "test";
process.env.MONGO_URI = "mongodb://localhost/test";
process.env.JWT_SECRET = "test_secret";

// In-memory engine shared by every user, as in production.
const mockMgr = {
  positions: [],
  getPositions() {
    return this.positions;
  },
  recordClosedTrade: jest.fn(async () => {}),
};

jest.mock("../managers/positionManagerInstance", () => mockMgr);
jest.mock("../services/tradingService", () => ({
  getPositions: () => mockMgr.positions,
}));
jest.mock("../api/models/Position", () => ({
  findByIdAndUpdate: jest.fn(async () => {}),
}));
jest.mock("../api/models/User", () => ({ findById: jest.fn() }));
jest.mock("../api/models/Trade", () => ({}));
jest.mock("../services/zerodhaService", () => ({}));
jest.mock("../services/notify", () => ({ sendAlert: jest.fn() }));
jest.mock("../services/strategyControllerBridge", () => ({
  getTickMap: () => ({}),
}));

const { getLivePositions } = require("../api/controllers/positionController");
const controller = require("../api/controllers/strategyController");

const ACCESS_TOKEN = "secret-zerodha-access-token";

function straddle(userId, prefix) {
  return {
    _id: `${prefix}-pos`,
    userId,
    strategyType: "INTRADAY_STRADDLE",
    index: "NIFTY",
    mode: "paper",
    token: ACCESS_TOKEN,
    quantity: 65,
    lots: 1,
    isClosed: false,
    st_legs: [
      { symbol: `${prefix}CE`, type: "CE", token: 1, entryPremium: 100 },
      { symbol: `${prefix}PE`, type: "PE", token: 2, entryPremium: 90 },
    ],
  };
}

const mockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

beforeEach(() => {
  mockMgr.positions = [straddle("userA", "A"), straddle("userB", "B")];
});

describe("live-engine-positions", () => {
  it("returns only the caller's positions", () => {
    const res = mockRes();
    getLivePositions({ user: "userA" }, res);
    const data = res.json.mock.calls[0][0].data;
    expect(data.map((p) => p.userId)).toEqual(["userA"]);
  });

  it("never returns the broker access token", () => {
    const res = mockRes();
    getLivePositions({ user: "userA" }, res);
    const body = JSON.stringify(res.json.mock.calls[0][0]);
    expect(body).not.toContain(ACCESS_TOKEN);
  });

  it("does not change the engine's own copy", () => {
    getLivePositions({ user: "userA" }, mockRes());
    expect(mockMgr.positions[0].token).toBe(ACCESS_TOKEN);
  });
});

describe("paper-positions", () => {
  it("returns only the caller's legs", async () => {
    const res = mockRes();
    await controller.getPaperPositions({ user: "userA", query: {} }, res);
    const symbols = res.json.mock.calls[0][0].data.map((l) => l.symbol);
    expect(symbols).toEqual(expect.arrayContaining(["ACE", "APE"]));
    expect(symbols).not.toEqual(expect.arrayContaining(["BCE"]));
    expect(symbols).not.toEqual(expect.arrayContaining(["BPE"]));
  });
});

describe("paper exit-all", () => {
  it("closes the caller's positions and leaves other users' open", async () => {
    const [a, b] = mockMgr.positions;
    await controller.exitAll({ user: "userA", query: { mode: "paper" } }, mockRes());
    expect(a.isClosed).toBe(true);
    expect(b.isClosed).toBe(false);
    expect(mockMgr.positions).toContain(b);
  });
});

describe("paper exit-single", () => {
  it("cannot close another user's leg", async () => {
    const b = mockMgr.positions[1];
    await controller.exitSingle(
      { user: "userA", query: { mode: "paper" }, body: { symbol: "BCE", qty: 65 } },
      mockRes(),
    );
    expect(b.st_legs[0].closed).toBeFalsy();
  });

  it("still closes the caller's own leg", async () => {
    const a = mockMgr.positions[0];
    await controller.exitSingle(
      { user: "userA", query: { mode: "paper" }, body: { symbol: "ACE", qty: 65 } },
      mockRes(),
    );
    expect(a.st_legs[0].closed).toBe(true);
  });
});

describe("demo visitors", () => {
  it("see simulated sample positions, never real ones", async () => {
    const res = mockRes();
    await controller.getPaperPositions({ user: "demoUser", isDemo: true, query: {} }, res);
    const legs = res.json.mock.calls[0][0].data;
    expect(legs.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(legs)).not.toMatch(/ACE|BCE|SECRET|secret-zerodha/);
    expect(legs.every((l) => l.status === "OPEN")).toBe(true);
  });

  it("see prices that move over time", async () => {
    const { livePositions } = require("../services/demoService");
    const a = livePositions(Date.UTC(2026, 11, 6, 6, 0, 0));
    const b = livePositions(Date.UTC(2026, 11, 6, 6, 0, 9));
    expect(a[0].st_legs[0].currentPrice).not.toBe(b[0].st_legs[0].currentPrice);
  });
});

describe("engine events", () => {
  it("only include the caller's positions", async () => {
    mockMgr.positions[0].history = [{ type: "SHIFT_A", time: "2026-12-04T05:00:00Z" }];
    mockMgr.positions[1].history = [{ type: "SHIFT_B", time: "2026-12-04T05:00:00Z" }];
    const res = mockRes();
    await controller.getEngineEvents({ user: "userA", query: {} }, res);
    const types = res.json.mock.calls[0][0].data.map((e) => e.type);
    expect(types).toEqual(["SHIFT_A"]);
  });
});
