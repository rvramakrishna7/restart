const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { FRONTEND_URL } = require("./config/env");

const strategyRoutes = require("./api/routes/strategyRoutes");
const userRoutes = require("./api/routes/userRoutes");
const analyticsRoutes = require("./api/routes/analyticsRoutes");
const authRoutes = require("./api/routes/authRoutes");
const contactRoutes = require("./api/routes/contactRoutes");
const adminRoutes = require("./api/routes/adminRoutes");

// Express app only: no listen, no DB, no broker socket.
// server.js wires those up; tests import this file directly.
const app = express();

// =====================
// MIDDLEWARE
// =====================
// Behind Render's proxy. Rate limits key on CF-Connecting-IP and use req.ip
// only as a fallback (see api/middleware/rateLimits.js).
app.set("trust proxy", 1);
app.use(helmet());
// Only the deployed frontend may call the API from a browser.
app.use(cors({ origin: [FRONTEND_URL.replace(/\/+$/, "")] }));
app.use(express.json());

// =====================
// HEALTH CHECK
// =====================
app.get("/", (req, res) => {
  res.send("Options Engine Running");
});

// =====================
// ROUTES
// =====================
app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/strategy", strategyRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/admin", adminRoutes);

module.exports = app;
