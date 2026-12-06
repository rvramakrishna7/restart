process.env.ZERODHA_API_KEY = "test";
process.env.ZERODHA_API_SECRET = "test";
process.env.MONGO_URI = "mongodb://localhost/test";
process.env.JWT_SECRET = "test_secret";
process.env.FRONTEND_URL = "https://app.example.com";

jest.mock("../api/models/User", () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
}));
jest.mock("../api/models/Contact", () => ({ create: jest.fn() }));
jest.mock("../services/notify", () => ({ sendAlert: jest.fn() }));

const bcrypt = require("bcryptjs");
const User = require("../api/models/User");
const app = require("../app");

let server;
let base;

beforeAll((done) => {
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});

afterAll((done) => {
  server.close(done);
});

const login = (body, ip) =>
  fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
    body: JSON.stringify(body),
  });

describe("login rate limit and the owner", () => {
  it("does not count successful logins", async () => {
    const hash = await bcrypt.hash("pw", 4);
    User.findOne.mockResolvedValue({ _id: "owner", email: "o@x.com", password: hash });
    for (let i = 0; i < 15; i++) {
      const res = await login({ email: "o@x.com", password: "pw" }, "10.0.0.9");
      expect(res.status).toBe(200);
    }
  });
});

describe("security headers", () => {
  it("sets helmet headers", async () => {
    const res = await fetch(`${base}/`);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-powered-by")).toBeNull();
  });
});

describe("CORS", () => {
  it("allows the configured frontend origin", async () => {
    const res = await fetch(`${base}/`, {
      headers: { Origin: "https://app.example.com" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://app.example.com",
    );
  });

  it("does not allow other origins", async () => {
    const res = await fetch(`${base}/`, {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("login", () => {
  it("gives the same answer for an unknown email and a wrong password", async () => {
    const hash = await bcrypt.hash("right-password", 4);
    User.findOne.mockImplementation(async ({ email }) =>
      email === "known@example.com"
        ? { _id: "u1", email, password: hash }
        : null,
    );

    const unknown = await login(
      { email: "nobody@example.com", password: "x" },
      "10.0.0.1",
    );
    const wrong = await login(
      { email: "known@example.com", password: "wrong" },
      "10.0.0.1",
    );

    expect(unknown.status).toBe(wrong.status);
    expect(await unknown.json()).toEqual(await wrong.json());
  });

  it("still logs in with the right password", async () => {
    const res = await login(
      { email: "known@example.com", password: "right-password" },
      "10.0.0.2",
    );
    expect(res.status).toBe(200);
    expect((await res.json()).token).toBeTruthy();
  });

  it("rate limits repeated login attempts from one IP", async () => {
    User.findOne.mockResolvedValue(null);
    const statuses = [];
    for (let i = 0; i < 11; i++) {
      const res = await login({ email: "a@b.com", password: "x" }, "10.0.0.3");
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses[10]).toBe(429);

    // a different IP is not affected
    const other = await login({ email: "a@b.com", password: "x" }, "10.0.0.4");
    expect(other.status).toBe(400);
  });
});
