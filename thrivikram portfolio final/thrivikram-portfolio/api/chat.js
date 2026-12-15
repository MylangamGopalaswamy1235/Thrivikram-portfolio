const { handleChatApi, sendJson } = require("../lib/apiHandlers");

module.exports = async function handler(req, res) {
  try {
    await handleChatApi(req, res);
  } catch (err) {
    console.error("Chat API error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
};
