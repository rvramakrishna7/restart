const jwt = require("jsonwebtoken");
const { JWT_SECRET } = require("../../config/env");

module.exports = (req, res, next) => {
  const token = req.headers.authorization;
  if (!token) return res.status(401).json({ msg: "No token" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded.id;
    // Demo tokens (from POST /api/auth/demo) are read-only: block every
    // request that could change state. Payoff is a pure calculation.
    if (decoded.demo === true) {
      req.isDemo = true;
      const readOnly = ["GET", "HEAD", "OPTIONS"].includes(req.method);
      const pureCalc = req.method === "POST" && /\/api\/strategy\/payoff\/?$/.test(req.originalUrl.split("?")[0]);
      if (!readOnly && !pureCalc) {
        const msg = "Demo mode is read-only. Watch the video to see live trading.";
        return res.status(403).json({ success: false, msg, message: msg });
      }
    }
    next();
  } catch {
    res.status(401).json({ msg: "Invalid token" });
  }
};