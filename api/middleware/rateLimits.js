const rateLimit = require("express-rate-limit");

// Render sits behind Cloudflare, which sets CF-Connecting-IP to the real
// client address and overwrites any value the client sends. Fall back to
// req.ip (local dev, tests without the header).
const clientKey = (req) => req.headers["cf-connecting-ip"] || req.ip;

// 10 failed login attempts per IP per 15 minutes, against password guessing.
// Successful logins do not count, so the owner cannot lock themselves out.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: clientKey,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { msg: "Too many login attempts. Try again later." },
});

// Public contact form: 5 submissions per IP per hour, against spam.
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: clientKey,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many messages. Try again later." },
});

// Demo logins: 30 per IP per hour; each one issues a short-lived token.
const demoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: clientKey,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { msg: "Too many demo sessions. Try again later." },
});

module.exports = { loginLimiter, contactLimiter, demoLimiter };
