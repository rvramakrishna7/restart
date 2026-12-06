const positionManager = require("../../managers/positionManagerInstance");

exports.getLivePositions = (req, res) => {
  try {
    // The engine holds every user's positions; return only the caller's,
    // and never the Zerodha access token stored on each position.
    const positions = positionManager
      .getPositions()
      .filter((p) => String(p.userId) === String(req.user))
      .map((p) => {
        const copy = typeof p.toObject === "function" ? p.toObject() : { ...p };
        delete copy.token;
        return copy;
      });

    res.json({
      success: true,
      data: positions
    });

  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};