process.env.ZERODHA_API_KEY = "test";
process.env.ZERODHA_API_SECRET = "test";
process.env.MONGO_URI = "mongodb://localhost/test";
process.env.JWT_SECRET = "test_secret";
process.env.FRONTEND_URL = "https://app.example.com";

jest.mock("../services/demoService", () => ({
  ensureDemoUser: jest.fn(async () => ({ _id: "demo1", email: "demo@restartoptions.app" })),
  ensureDemoTrades: jest.fn(async () => {}),
}));
jest.mock("../services/notify", () => ({ sendAlert: jest.fn() }));

const jwt = require("jsonwebtoken");
const app = require("../app");

let server, base;
beforeAll((done) => {
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});
afterAll((done) => {
  server.close(done);
});

describe("POST /api/auth/demo", () => {
  it("returns a short-lived read-only token for the demo user", async () => {
    const res = await fetch(`${base}/api/auth/demo`, { method: "POST", headers: { "CF-Connecting-IP": "10.1.0.1" } });
    expect(res.status).toBe(200);
    const body = await res.json();
    const decoded = jwt.verify(body.token, process.env.JWT_SECRET);
    expect(decoded).toMatchObject({ id: "demo1", demo: true });
    expect(decoded.exp - decoded.iat).toBe(2 * 60 * 60);
    expect(body.demo).toBe(true);
  });

  it("the token cannot place a trade through the real router", async () => {
    const { token } = await (await fetch(`${base}/api/auth/demo`, { method: "POST", headers: { "CF-Connecting-IP": "10.1.0.2" } })).json();
    const res = await fetch(`${base}/api/strategy/execute-straddle`, {
      method: "POST",
      headers: { Authorization: token, "Content-Type": "application/json" },
      body: JSON.stringify({ instrument: "NIFTY", expiry: "2026-12-10", lots: 1, mode: "live" }),
    });
    expect(res.status).toBe(403);
  });

  it("is rate limited per IP", async () => {
    let last;
    for (let i = 0; i < 31; i++) {
      last = await fetch(`${base}/api/auth/demo`, { method: "POST", headers: { "CF-Connecting-IP": "10.1.0.3" } });
    }
    expect(last.status).toBe(429);
  });
});
