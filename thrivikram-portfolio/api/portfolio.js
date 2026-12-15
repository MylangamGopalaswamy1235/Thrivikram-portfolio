const { handlePortfolioApi, sendJson } = require("../lib/apiHandlers");

module.exports = async function handler(req, res) {
  try {
    await handlePortfolioApi(req, res);
  } catch (err) {
    console.error("Portfolio API error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
};
