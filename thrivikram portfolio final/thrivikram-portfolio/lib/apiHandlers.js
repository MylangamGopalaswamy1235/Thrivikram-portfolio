const { getLiveSnapshot } = require("./resumeParser");
const { detectAiMode, handleChat } = require("./chatbot");

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  setCorsHeaders(res);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return req.body.trim() ? JSON.parse(req.body) : {};
  const raw = await readBody(req);
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

async function handlePortfolioApi(req, res) {
  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  const urlObj = new URL(req.url || "/api/portfolio", `http://${req.headers?.host || "localhost"}`);
  const forceRefresh = req.query?.refresh === "1" || urlObj.searchParams.get("refresh") === "1";
  const snapshot = await getLiveSnapshot(forceRefresh);

  sendJson(res, 200, {
    portfolio: snapshot.portfolio,
    meta: {
      aiMode: detectAiMode(),
      driveConfigured: snapshot.drive.configured,
      driveMode: snapshot.drive.mode,
      driveSyncedAt: snapshot.drive.syncedAt,
      driveError: snapshot.drive.error || null,
      portfolioUpdatedAt: snapshot.portfolioUpdatedAt,
      syncedAt: snapshot.syncedAt,
      resume: {
        exists: snapshot.docs.resume?.exists || false,
        updatedAt: snapshot.docs.resume?.updatedAt || null,
        pages: snapshot.docs.resume?.pages || 0,
        file: snapshot.docs.resume?.rel || "resume/resume.pdf",
        driveUrl: snapshot.portfolio.resume?.resumeDriveUrl || "",
        driveFileName: snapshot.drive.resumeFileName || "",
      },
      cv: {
        exists: snapshot.docs.cv?.exists || false,
        updatedAt: snapshot.docs.cv?.updatedAt || null,
        pages: snapshot.docs.cv?.pages || 0,
        file: snapshot.docs.cv?.rel || "resume/cv.pdf",
        driveUrl: snapshot.portfolio.resume?.cvDriveUrl || "",
        driveFileName: snapshot.drive.cvFileName || "",
      },
    },
  });
}

async function handleChatApi(req, res) {
  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  const body = await readJsonBody(req);
  const message = String(body.message || "").trim();
  if (!message) {
    sendJson(res, 400, { error: "Message is required" });
    return;
  }
  const history = Array.isArray(body.history) ? body.history : [];
  const result = await handleChat(message, history);
  sendJson(res, 200, result);
}

module.exports = {
  handleChatApi,
  handlePortfolioApi,
  sendJson,
  setCorsHeaders,
};
