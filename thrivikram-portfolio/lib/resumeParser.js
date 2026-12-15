const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { dedupeByTitle, fetchDrivePayload, syncDriveWithMetadata } = require("./driveSync");

const ROOT_DIR = path.resolve(__dirname, "..");
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_PATH = path.join(ROOT_DIR, "data", "portfolio.json");
const CACHE_PATH = IS_SERVERLESS
  ? path.join(os.tmpdir(), ".resume-cache.json")
  : path.join(ROOT_DIR, "data", ".resume-cache.json");
const EXTRACTOR_SCRIPT = path.join(__dirname, "extract_pdf.py");

function runPdfExtractor(absPdfPath) {
  return new Promise((resolve) => {
    const pythonCmd = process.env.PYTHON_BIN || "python";
    execFile(
      pythonCmd,
      [EXTRACTOR_SCRIPT, absPdfPath],
      { timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve({ pages: 0, text: "", error: err.message });
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve({ pages: 0, text: "", error: "Failed to parse PDF output" });
        }
      }
    );
  });
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function getFileMeta(absPath) {
  if (!fs.existsSync(absPath)) {
    return { exists: false, mtimeMs: 0, size: 0, updatedAt: null };
  }
  const stat = fs.statSync(absPath);
  return {
    exists: true,
    mtimeMs: Math.floor(stat.mtimeMs),
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
  };
}

/**
 * Ensures extracted text for resume.pdf and cv.pdf stays synced with file
 * modification timestamps (including PDFs pulled down from Google Drive).
 */
async function syncDocumentCache(portfolio) {
  const cache = readJsonSafe(CACHE_PATH, { files: {} });
  const resumeRel = (portfolio.resume && portfolio.resume.resumeFile) || "resume/resume.pdf";
  const cvRel = (portfolio.resume && portfolio.resume.cvFile) || "resume/cv.pdf";

  const tmpResume = path.join(os.tmpdir(), "resume.pdf");
  const tmpCv = path.join(os.tmpdir(), "cv.pdf");
  const targets = [
    {
      key: "resume",
      rel: resumeRel,
      abs: IS_SERVERLESS && fs.existsSync(tmpResume) ? tmpResume : path.join(ROOT_DIR, "public", resumeRel),
    },
    {
      key: "cv",
      rel: cvRel,
      abs: IS_SERVERLESS && fs.existsSync(tmpCv) ? tmpCv : path.join(ROOT_DIR, "public", cvRel),
    },
  ];

  let dirty = false;
  const result = {};

  for (const target of targets) {
    const meta = getFileMeta(target.abs);
    const cached = cache.files[target.key];
    if (!meta.exists) {
      result[target.key] = { ...meta, rel: target.rel, pages: 0, text: "" };
      if (cached) {
        delete cache.files[target.key];
        dirty = true;
      }
      continue;
    }

    if (!cached || cached.mtimeMs !== meta.mtimeMs || cached.size !== meta.size) {
      const extracted = await runPdfExtractor(target.abs);
      cache.files[target.key] = {
        mtimeMs: meta.mtimeMs,
        size: meta.size,
        updatedAt: meta.updatedAt,
        pages: extracted.pages || 0,
        text: extracted.text || "",
      };
      dirty = true;
    }

    result[target.key] = {
      ...meta,
      rel: target.rel,
      pages: cache.files[target.key].pages,
      text: cache.files[target.key].text,
    };
  }

  if (dirty) {
    try {
      fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), "utf8");
    } catch {
      // ignore cache write failure on read-only environments
    }
  }

  return result;
}

/**
 * Loads portfolio.json merged with live Google Drive items & synced resume/CV text.
 */
async function getLiveSnapshot(forceDriveRefresh = false) {
  const portfolioStat = getFileMeta(DATA_PATH);
  const basePortfolio = readJsonSafe(DATA_PATH, {});
  const drive = await fetchDrivePayload(forceDriveRefresh);

  const useDriveAsPrimary = drive.configured && !drive.error;
  const projects =
    useDriveAsPrimary && Array.isArray(drive.projects) && drive.projects.length > 0
      ? syncDriveWithMetadata(basePortfolio.projects || [], drive.projects, "title")
      : basePortfolio.projects || [];
  const certificates = useDriveAsPrimary
    ? syncDriveWithMetadata(basePortfolio.certificates || [], drive.certificates || [], "title")
    : dedupeByTitle(basePortfolio.certificates || [], drive.certificates || [], "title");

  const po = drive.profileOverrides || {};
  const mergedLinks = {
    ...(basePortfolio.profile?.links || {}),
    ...(po.linkedin ? { linkedin: po.linkedin } : {}),
    ...(po.github ? { github: po.github } : {}),
    ...(po.twitter ? { twitter: po.twitter } : {}),
  };

  const mergedPortfolio = {
    ...basePortfolio,
    profile: {
      ...(basePortfolio.profile || {}),
      ...(po.name ? { name: po.name } : {}),
      ...(po.headline ? { headline: po.headline } : {}),
      ...(po.email ? { email: po.email } : {}),
      ...(po.objective ? { objective: po.objective } : {}),
      ...(po.languages ? { languages: po.languages } : {}),
      ...(po.interests ? { interests: po.interests } : {}),
      links: mergedLinks,
      photo: drive.profilePhotoUrl || basePortfolio.profile?.photo || "assets/profile.jpg",
    },
    skills: dedupeByTitle(basePortfolio.skills || [], drive.skills || [], "name"),
    projects,
    certificates,
    experience:
      useDriveAsPrimary && Array.isArray(drive.internships) && drive.internships.length > 0
        ? syncDriveWithMetadata(basePortfolio.experience || [], drive.internships, "role")
        : basePortfolio.experience || [],
    hackathons:
      useDriveAsPrimary && Array.isArray(drive.hackathons) && drive.hackathons.length > 0
        ? syncDriveWithMetadata(basePortfolio.hackathons || [], drive.hackathons, "title")
        : basePortfolio.hackathons || [],
    volunteer:
      useDriveAsPrimary && Array.isArray(drive.volunteering) && drive.volunteering.length > 0
        ? syncDriveWithMetadata(basePortfolio.volunteer || [], drive.volunteering, "role")
        : basePortfolio.volunteer || [],
    resume: {
      ...(basePortfolio.resume || {}),
      resumeDriveUrl: drive.resumeDriveUrl || basePortfolio.resume?.resumeDriveUrl || "",
      cvDriveUrl: drive.cvDriveUrl || basePortfolio.resume?.cvDriveUrl || "",
    },
  };

  const docs = await syncDocumentCache(mergedPortfolio);
  if (drive.resumeText && !docs.resume.text) docs.resume.text = drive.resumeText;
  if (drive.cvText && !docs.cv.text) docs.cv.text = drive.cvText;

  return {
    portfolio: mergedPortfolio,
    portfolioUpdatedAt: portfolioStat.updatedAt,
    drive,
    docs,
    syncedAt: new Date().toISOString(),
  };
}

module.exports = {
  DATA_PATH,
  ROOT_DIR,
  getLiveSnapshot,
};
