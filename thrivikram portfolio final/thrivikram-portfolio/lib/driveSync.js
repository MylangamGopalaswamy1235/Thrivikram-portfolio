const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const CACHE_DIR = IS_SERVERLESS ? os.tmpdir() : path.join(ROOT_DIR, "data");
const DRIVE_CACHE_PATH = path.join(CACHE_DIR, ".drive-cache.json");

function stripExt(filename) {
  return String(filename || "").replace(/\.[^/.]+$/, "").trim();
}

function formatDriveDate(isoDate) {
  if (!isoDate) return "Recent";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "Recent";
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function inferCategory(text) {
  const s = String(text || "").toLowerCase();
  if (/\b(ai|artificial intelligence|machine learning|deep learning|genai|generative|llm|rag|nlp|vision|neural|unsupervised|supervised|reinforcement)\b/.test(s)) {
    return "AI & Machine Learning";
  }
  if (/\b(quantum|qubit)\b/.test(s)) return "Quantum & Emerging Tech";
  if (/\b(aws|cloud|azure|gcp|docker|kubernetes|linux|cyber|security|hackers)\b/.test(s)) {
    return "Cloud & Security";
  }
  if (/\b(ui|ux|ui\/ux|figma|design)\b/.test(s) && !/design-a-thon/.test(s)) {
    return "UI/UX & Design";
  }
  if (/\b(python|java|c|c\+\+|javascript|react|node|web|game|sql|programming)\b/.test(s)) {
    return "Programming";
  }
  return "Verified Certificate";
}

/**
 * Parses certificate filenames like:
 * - "AWS Cloud Practitioner - Amazon - Dec 2026.pdf"
 * - "UI UX BEGINERS-GREAT LEARNING-Oct 2025.jpg"
 * - "DeepLearning Agentic AI - DeepLearning.AI.pdf"
 * - "Docker Essentials.pdf"
 */
function parseCertificateFromDriveFile(file) {
  const base = stripExt(file.name);
  let parts = base.split(/\s+[-|]\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1 && /[-|]/.test(base)) {
    parts = base.split(/\s*[-|]\s*/).map((x) => x.trim()).filter(Boolean);
  }

  const title = parts[0] || base;
  const issuer = parts[1] || "Google Drive Certificate";
  const date = parts[2] || formatDriveDate(file.modifiedTime || file.createdTime);

  return {
    id: `drive-${file.id}`,
    title,
    issuer,
    date,
    category: inferCategory(`${title} ${issuer}`),
    summary: file.description || file.textSummary || "",
    proofUrl: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    source: "google-drive",
  };
}

function parseProjectFromDriveFile(file) {
  const title = stripExt(file.name);
  const rawText = String(file.textContent || "").trim();
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  let category = "Drive Project";
  let period = formatDriveDate(file.modifiedTime || file.createdTime);
  let tech = [];
  let repoUrl = "";
  let proofUrl = "";
  const summaryLines = [];

  for (const line of lines) {
    if (/^category\s*:/i.test(line)) {
      category = line.split(":").slice(1).join(":").trim() || category;
    } else if (/^period\s*:/i.test(line)) {
      period = line.split(":").slice(1).join(":").trim() || period;
    } else if (/^(tech|stack|tools)\s*:/i.test(line)) {
      tech = line
        .split(":")
        .slice(1)
        .join(":")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
    } else if (/^(repo|github|link|demo)\s*:/i.test(line)) {
      repoUrl = line.split(":").slice(1).join(":").trim();
    } else if (/^(drive|proof|certificate)\s*:/i.test(line)) {
      proofUrl = line.split(":").slice(1).join(":").trim();
    } else {
      summaryLines.push(line);
    }
  }

  return {
    id: `drive-${file.id}`,
    title,
    category,
    period,
    summary:
      summaryLines.join(" ").slice(0, 360) ||
      file.description ||
      "Synced directly from Google Drive Projects folder.",
    highlights: [],
    tech,
    proofUrl: proofUrl || file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    repoUrl,
    source: "google-drive",
  };
}

function isTextEntryFile(file) {
  return Boolean(
    file &&
      (typeof file.textContent === "string" ||
        (file.mimeType &&
          (file.mimeType.startsWith("text/") ||
            file.mimeType === "application/vnd.google-apps.document")))
  );
}

function parseInternshipFromDriveFile(file) {
  const role = stripExt(file.name);
  const lines = String(file.textContent || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let company = "";
  let location = "";
  let period = formatDriveDate(file.modifiedTime || file.createdTime);
  let mode = "Internship";
  let proofUrl = "";
  let postUrl = "";
  const highlights = [];

  for (const line of lines) {
    if (/^company\s*:/i.test(line)) company = line.split(":").slice(1).join(":").trim();
    else if (/^location\s*:/i.test(line)) location = line.split(":").slice(1).join(":").trim();
    else if (/^period\s*:/i.test(line)) period = line.split(":").slice(1).join(":").trim();
    else if (/^mode\s*:/i.test(line)) mode = line.split(":").slice(1).join(":").trim();
    else if (/^(certificate|drive|proof)\s*:/i.test(line)) proofUrl = line.split(":").slice(1).join(":").trim();
    else if (/^(linkedin|post)\s*:/i.test(line)) postUrl = line.split(":").slice(1).join(":").trim();
    else highlights.push(line.replace(/^[-*•]\s*/, "").trim());
  }

  return {
    id: `drive-${file.id}`,
    role,
    company,
    location,
    period,
    mode,
    highlights,
    proofUrl: proofUrl || file.webViewLink || "",
    postUrl,
    source: "google-drive",
  };
}

function parseHackathonFromDriveFile(file) {
  const title = stripExt(file.name);
  const lines = String(file.textContent || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let organizer = "";
  let location = "";
  let date = formatDriveDate(file.modifiedTime || file.createdTime);
  let proofUrl = "";
  let postUrl = "";
  const summaryLines = [];

  for (const line of lines) {
    if (/^organizer\s*:/i.test(line)) organizer = line.split(":").slice(1).join(":").trim();
    else if (/^location\s*:/i.test(line)) location = line.split(":").slice(1).join(":").trim();
    else if (/^(date|period)\s*:/i.test(line)) date = line.split(":").slice(1).join(":").trim();
    else if (/^(certificate|drive|proof)\s*:/i.test(line)) proofUrl = line.split(":").slice(1).join(":").trim();
    else if (/^(linkedin|post)\s*:/i.test(line)) postUrl = line.split(":").slice(1).join(":").trim();
    else summaryLines.push(line.replace(/^[-*•]\s*/, "").trim());
  }

  return {
    id: `drive-${file.id}`,
    title,
    organizer,
    location,
    date,
    summary: summaryLines.join(" "),
    proofUrl: proofUrl || file.webViewLink || "",
    postUrl,
    source: "google-drive",
  };
}

function parseVolunteerFromDriveFile(file) {
  const role = stripExt(file.name);
  const lines = String(file.textContent || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let organization = "";
  let period = formatDriveDate(file.modifiedTime || file.createdTime);
  let proofUrl = "";
  const summaryLines = [];

  for (const line of lines) {
    if (/^organization\s*:/i.test(line)) organization = line.split(":").slice(1).join(":").trim();
    else if (/^(period|date)\s*:/i.test(line)) period = line.split(":").slice(1).join(":").trim();
    else if (/^(certificate|drive|proof)\s*:/i.test(line)) proofUrl = line.split(":").slice(1).join(":").trim();
    else summaryLines.push(line.replace(/^[-*•]\s*/, "").trim());
  }

  return {
    id: `drive-${file.id}`,
    role,
    organization,
    period,
    summary: summaryLines.join(" "),
    proofUrl: proofUrl || file.webViewLink || "",
    source: "google-drive",
  };
}

function parseProfileFromText(rawText) {
  const out = {};
  for (const line of String(rawText || "").split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const idx = clean.indexOf(":");
    if (idx === -1) continue;
    const key = clean.slice(0, idx).trim().toLowerCase();
    const val = clean.slice(idx + 1).trim();
    if (!val) continue;
    if (key === "name") out.name = val;
    else if (key === "headline" || key === "subtitle") out.headline = val;
    else if (key === "email") out.email = val;
    else if (key === "bio" || key === "objective") out.objective = val;
    else if (key === "linkedin") out.linkedin = val;
    else if (key === "github") out.github = val;
    else if (key === "twitter" || key === "x") out.twitter = val;
    else if (key === "languages") out.languages = val.split(",").map((x) => x.trim()).filter(Boolean);
    else if (key === "interests") out.interests = val.split(",").map((x) => x.trim()).filter(Boolean);
  }
  return out;
}

function parseSkillsFromText(rawText) {
  const skills = [];
  for (const line of String(rawText || "").split(/\r?\n/)) {
    const clean = line.replace(/^[-*•]\s*/, "").trim();
    if (!clean || /^#/.test(clean)) continue;
    const parts = clean.split("|").map((x) => x.trim());
    if (parts[0]) {
      skills.push({
        name: parts[0],
        category: parts[1] || "Drive Synced",
        level: parts[2] || "Synced",
      });
    }
  }
  return skills;
}

async function listFolderViaApiKey(folderId, apiKey) {
  if (!folderId || !apiKey) return [];
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const fields = encodeURIComponent(
    "files(id,name,mimeType,webViewLink,modifiedTime,createdTime,description)"
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&fields=${fields}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Drive API list failed (${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

async function readTextViaApiKey(file, apiKey) {
  if (!file || !apiKey) return "";
  try {
    if (file.mimeType === "application/vnd.google-apps.document") {
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/plain&key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      return res.ok ? await res.text() : "";
    }
    if (file.mimeType === "application/vnd.google-apps.spreadsheet") {
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/csv&key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      return res.ok ? await res.text() : "";
    }
    if (file.mimeType && file.mimeType.startsWith("text/")) {
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media&key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      return res.ok ? await res.text() : "";
    }
  } catch {
    return "";
  }
  return "";
}

function writeFileIfChanged(destAbsPath, buf) {
  if (fs.existsSync(destAbsPath)) {
    const prev = fs.readFileSync(destAbsPath);
    if (prev.length === buf.length && prev.equals(buf)) {
      return false;
    }
  }
  fs.writeFileSync(destAbsPath, buf);
  return true;
}

async function downloadPdfViaApiKey(fileId, apiKey, destAbsPath) {
  if (!fileId || !apiKey) return false;
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) return false;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.slice(0, 4).toString("ascii") !== "%PDF") return false;
  writeFileIfChanged(destAbsPath, buf);
  return true;
}

function saveProfileImageBuffer(buf, mimeType, modifiedTime) {
  if (!buf || !buf.length) return "";
  const safeMime = mimeType || "image/jpeg";
  if (IS_SERVERLESS) {
    return `data:${safeMime};base64,${buf.toString("base64")}`;
  }
  const ext = safeMime.includes("png") ? ".png" : safeMime.includes("webp") ? ".webp" : ".jpg";
  const filename = `profile-drive${ext}`;
  const destAbs = path.join(ROOT_DIR, "public", "assets", filename);
  writeFileIfChanged(destAbs, buf);
  const version = encodeURIComponent(modifiedTime || Date.now());
  return `assets/${filename}?v=${version}`;
}

function getWritablePdfDest(filename) {
  return IS_SERVERLESS
    ? path.join(os.tmpdir(), filename)
    : path.join(ROOT_DIR, "public", "resume", filename);
}

async function downloadImageViaApiKey(fileId, apiKey, mimeType, modifiedTime) {
  if (!fileId || !apiKey) return "";
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) return "";
  const buf = Buffer.from(await res.arrayBuffer());
  return saveProfileImageBuffer(buf, mimeType, modifiedTime);
}

function normalizeKey(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function dedupeByTitle(baseItems, driveItems, keyField = "title") {
  const seen = new Set();
  const merged = [];
  for (const item of [...driveItems, ...baseItems]) {
    const key = normalizeKey(item[keyField] || item.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

/**
 * Uses Drive items as the live list when Drive is active (so deleting a file
 * in Drive removes it from the site too), while preserving extra metadata like
 * LinkedIn post URLs or bullet highlights from base items when titles match.
 */
function syncDriveWithMetadata(baseItems, driveItems, keyField = "title") {
  const byKey = new Map();
  for (const base of baseItems) {
    const k = normalizeKey(base[keyField] || base.name);
    if (k) byKey.set(k, base);
  }
  return driveItems.map((dItem) => {
    const k = normalizeKey(dItem[keyField] || dItem.name);
    const match = byKey.get(k);
    if (!match) return dItem;
    return {
      ...match,
      ...dItem,
      category:
        dItem.category && dItem.category !== "Verified Certificate"
          ? dItem.category
          : match.category || dItem.category || "",
      postUrl: dItem.postUrl || match.postUrl || "",
      summary: dItem.summary || match.summary || "",
      highlights: (dItem.highlights && dItem.highlights.length) ? dItem.highlights : (match.highlights || []),
      proofUrl: dItem.proofUrl || match.proofUrl || "",
    };
  });
}

function getDriveConfig() {
  return {
    syncUrl: (process.env.DRIVE_SYNC_URL || "").trim(),
    apiKey: (process.env.GOOGLE_DRIVE_API_KEY || "").trim(),
    certsFolderId: (process.env.DRIVE_CERTIFICATES_FOLDER_ID || "").trim(),
    projectsFolderId: (process.env.DRIVE_PROJECTS_FOLDER_ID || "").trim(),
    resumeFolderId: (process.env.DRIVE_RESUME_FOLDER_ID || "").trim(),
    cvFolderId: (process.env.DRIVE_CV_FOLDER_ID || "").trim(),
    profileFolderId: (process.env.DRIVE_PROFILE_FOLDER_ID || "").trim(),
    skillsDocId: (process.env.DRIVE_SKILLS_DOC_ID || "").trim(),
    resumeDriveUrl: (process.env.DRIVE_RESUME_URL || "").trim(),
    cvDriveUrl: (process.env.DRIVE_CV_URL || "").trim(),
    cacheTtlMs: Number(process.env.DRIVE_CACHE_SECONDS || 30) * 1000,
  };
}

function isDriveConfigured() {
  const cfg = getDriveConfig();
  return Boolean(
    cfg.syncUrl ||
      (cfg.apiKey &&
        (cfg.certsFolderId ||
          cfg.projectsFolderId ||
          cfg.resumeFolderId ||
          cfg.cvFolderId ||
          cfg.profileFolderId ||
          cfg.skillsDocId))
  );
}

async function fetchDrivePayload(forceRefresh = false) {
  const cfg = getDriveConfig();
  if (!isDriveConfigured()) {
    return {
      configured: false,
      mode: "local-base",
      resumeDriveUrl: cfg.resumeDriveUrl || "",
      cvDriveUrl: cfg.cvDriveUrl || "",
      profilePhotoUrl: "",
      certificates: [],
      projects: [],
      internships: null,
      hackathons: null,
      volunteering: null,
      profileOverrides: null,
      skills: [],
      resumeText: "",
      cvText: "",
      syncedAt: null,
    };
  }

  // Check short TTL cache unless forced
  if (!forceRefresh && fs.existsSync(DRIVE_CACHE_PATH)) {
    try {
      const cached = JSON.parse(fs.readFileSync(DRIVE_CACHE_PATH, "utf8"));
      if (cached.cachedAt && Date.now() - cached.cachedAt < cfg.cacheTtlMs) {
        return cached.payload;
      }
    } catch {
      // ignore invalid cache
    }
  }

  let payload = {
    configured: true,
    mode: cfg.syncUrl ? "apps-script" : "drive-api",
    resumeDriveUrl: cfg.resumeDriveUrl || "",
    cvDriveUrl: cfg.cvDriveUrl || "",
    profilePhotoUrl: "",
    resumeFileName: "",
    cvFileName: "",
    certificates: [],
    projects: [],
    internships: null,
    hackathons: null,
    volunteering: null,
    profileOverrides: null,
    skills: [],
    resumeText: "",
    cvText: "",
    syncedAt: new Date().toISOString(),
  };

  try {
    if (cfg.syncUrl) {
      const res = await fetch(cfg.syncUrl, { redirect: "follow" });
      if (!res.ok) throw new Error(`Apps Script returned ${res.status}`);
      const data = await res.json();

      payload.certificates = (data.certificates || []).map(parseCertificateFromDriveFile);
      payload.projects = (data.projects || []).filter(isTextEntryFile).map(parseProjectFromDriveFile);
      if (Array.isArray(data.internships)) {
        payload.internships = data.internships.filter(isTextEntryFile).map(parseInternshipFromDriveFile);
      }
      if (Array.isArray(data.hackathons)) {
        payload.hackathons = data.hackathons.filter(isTextEntryFile).map(parseHackathonFromDriveFile);
      }
      if (Array.isArray(data.volunteering)) {
        payload.volunteering = data.volunteering.filter(isTextEntryFile).map(parseVolunteerFromDriveFile);
      }
      if (typeof data.profileText === "string" && data.profileText.trim()) {
        payload.profileOverrides = parseProfileFromText(data.profileText);
      }
      if (Array.isArray(data.skills)) {
        payload.skills = data.skills.map((s) =>
          typeof s === "string" ? { name: s, category: "Drive Synced", level: "Synced" } : s
        );
      } else if (typeof data.skillsText === "string") {
        payload.skills = parseSkillsFromText(data.skillsText);
      }

      if (data.resume?.webViewLink) {
        payload.resumeDriveUrl = data.resume.webViewLink;
        payload.resumeFileName = data.resume.name || "";
      }
      if (data.resume?.pdfBase64) {
        const buf = Buffer.from(data.resume.pdfBase64, "base64");
        if (buf.slice(0, 4).toString("ascii") === "%PDF") {
          writeFileIfChanged(getWritablePdfDest("resume.pdf"), buf);
        }
      }
      if (data.resume?.text) payload.resumeText = data.resume.text;

      if (data.cv?.webViewLink) {
        payload.cvDriveUrl = data.cv.webViewLink;
        payload.cvFileName = data.cv.name || "";
      }
      if (data.cv?.pdfBase64) {
        const buf = Buffer.from(data.cv.pdfBase64, "base64");
        if (buf.slice(0, 4).toString("ascii") === "%PDF") {
          writeFileIfChanged(getWritablePdfDest("cv.pdf"), buf);
        }
      }
      if (data.cv?.text) payload.cvText = data.cv.text;

      if (data.profilePhoto?.imageBase64) {
        const buf = Buffer.from(data.profilePhoto.imageBase64, "base64");
        payload.profilePhotoUrl = saveProfileImageBuffer(
          buf,
          data.profilePhoto.mimeType,
          data.profilePhoto.modifiedTime
        );
      }
    } else {
      // Google Drive API v3 mode
      if (cfg.certsFolderId) {
        const certFiles = await listFolderViaApiKey(cfg.certsFolderId, cfg.apiKey);
        payload.certificates = certFiles.map(parseCertificateFromDriveFile);
      }
      if (cfg.projectsFolderId) {
        const projFiles = await listFolderViaApiKey(cfg.projectsFolderId, cfg.apiKey);
        for (const pf of projFiles) {
          pf.textContent = await readTextViaApiKey(pf, cfg.apiKey);
        }
        payload.projects = projFiles.map(parseProjectFromDriveFile);
      }
      if (cfg.skillsDocId) {
        const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cfg.skillsDocId)}?fields=id,name,mimeType&key=${encodeURIComponent(cfg.apiKey)}`;
        const metaRes = await fetch(metaUrl);
        if (metaRes.ok) {
          const metaFile = await metaRes.json();
          const skillsTxt = await readTextViaApiKey(metaFile, cfg.apiKey);
          payload.skills = parseSkillsFromText(skillsTxt);
        }
      }
      if (cfg.resumeFolderId) {
        const resFiles = await listFolderViaApiKey(cfg.resumeFolderId, cfg.apiKey);
        const latest = resFiles[0];
        if (latest) {
          payload.resumeDriveUrl = latest.webViewLink || `https://drive.google.com/file/d/${latest.id}/view`;
          payload.resumeFileName = latest.name;
          if (latest.mimeType === "application/pdf") {
            await downloadPdfViaApiKey(
              latest.id,
              cfg.apiKey,
              getWritablePdfDest("resume.pdf")
            );
          } else {
            payload.resumeText = await readTextViaApiKey(latest, cfg.apiKey);
          }
        }
      }
      if (cfg.cvFolderId) {
        const cvFiles = await listFolderViaApiKey(cfg.cvFolderId, cfg.apiKey);
        const latestCv = cvFiles[0];
        if (latestCv) {
          payload.cvDriveUrl = latestCv.webViewLink || `https://drive.google.com/file/d/${latestCv.id}/view`;
          payload.cvFileName = latestCv.name;
          if (latestCv.mimeType === "application/pdf") {
            await downloadPdfViaApiKey(
              latestCv.id,
              cfg.apiKey,
              getWritablePdfDest("cv.pdf")
            );
          } else {
            payload.cvText = await readTextViaApiKey(latestCv, cfg.apiKey);
          }
        }
      }
      if (cfg.profileFolderId) {
        const photoFiles = await listFolderViaApiKey(cfg.profileFolderId, cfg.apiKey);
        const latestPhoto = photoFiles.find((f) => f.mimeType && f.mimeType.startsWith("image/"));
        if (latestPhoto) {
          payload.profilePhotoUrl = await downloadImageViaApiKey(
            latestPhoto.id,
            cfg.apiKey,
            latestPhoto.mimeType,
            latestPhoto.modifiedTime
          );
        }
      }
    }

    try {
      fs.writeFileSync(
        DRIVE_CACHE_PATH,
        JSON.stringify({ cachedAt: Date.now(), payload }, null, 2),
        "utf8"
      );
    } catch {
      // ignore cache write failure on read-only environments
    }
  } catch (err) {
    payload.error = err.message;
  }

  return payload;
}

module.exports = {
  dedupeByTitle,
  fetchDrivePayload,
  getDriveConfig,
  isDriveConfigured,
  parseCertificateFromDriveFile,
  parseProjectFromDriveFile,
  parseSkillsFromText,
  syncDriveWithMetadata,
};
