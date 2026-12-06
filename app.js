const express = require("express");
const cors = require("cors");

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
app.use(cors());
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
