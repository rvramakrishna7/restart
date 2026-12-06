require("dns").setDefaultResultOrder("ipv4first");
const { MONGO_URI, PORT } = require("./config/env");
const http = require("http");
const mongoose = require("mongoose");

const app = require("./app");
const { initWebSocket } = require("./services/websocketService");
const { initSocket } = require("./services/socketServer");

const zerodhaService = require("./services/zerodhaService");

const server = http.createServer(app);

initSocket(server);

// =====================
// DATABASE CONNECTION
// =====================
mongoose
  .connect(MONGO_URI, {})
  .then(() => console.log("✅ Mongo Connected"))
  .catch((err) => {
    console.error("❌ Mongo Error:", err);
    process.exit(1); // stop app if DB fails
  });

const positionManager = require("./managers/positionManagerInstance");

(async () => {
  await positionManager.loadPositionsFromDB();
})();

// =====================
// SERVER START
// =====================

server.listen(PORT, () => {
  console.log(`🚀 Trading Engine API running on port ${PORT}`);
});

async function startGlobalWS() {
  try {
    console.log("🌐 Starting Global WebSocket...");

    const User = require("./api/models/User");

    const users = await User.find({
      "broker.accessToken": {
        $exists: true,
        $ne: null,
      },
    });

    let validUser = null;

    for (let u of users) {
      try {
        await zerodhaService.getProfile(u.broker.accessToken);
        validUser = u;
        break;
      } catch (err) {
        console.log("⚠️ Skipping invalid token user:", u._id);
      }
    }

    if (!validUser) {
      console.log("❌ No valid Zerodha session found → WS not started");
      return;
    }

    const token = validUser.broker.accessToken;

    const INDEX_TOKENS = [256265, 260105];

    initWebSocket(
      token,
      INDEX_TOKENS,
      positionManager.handleTicks.bind(positionManager),
    );
  } catch (err) {
    console.log("❌ Global WS Error:", err.message);
  }
}
startGlobalWS();
