let portfolioState = null;
let metaState = null;
let currentPanel = null;
let activeFilter = "All";
let lastPortfolioHash = "";
let lastSyncAtMs = 0;
let syncInFlight = null;
const chatHistory = [];

const LOCAL_API_BASE = "http://127.0.0.1:3000";
const FALLBACK_DRIVE_SYNC_URL =
  "https://script.google.com/macros/s/AKfycbzqn0SkXNgOMkZ6L5sKYpuM9tmE0x-7cvJzcDu4Mom8DBD_uA8M1TJxj8Bv7slQXauzgg/exec";
const VALID_PANELS = new Set([
  "projects",
  "experience",
  "hackathons",
  "skills",
  "certificates",
  "education",
  "volunteer",
]);

const $ = (sel) => document.querySelector(sel);

function cloneTemplate(id) {
  return document.getElementById(id).content.firstElementChild.cloneNode(true);
}

function addLink(container, label, url) {
  if (!url) return;
  const a = document.createElement("a");
  a.className = "card-link";
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = label;
  container.appendChild(a);
}

function buildItemCard({ kicker, title, subtitle, period, summary, highlights, tags, links }) {
  const el = cloneTemplate("item-card-template");
  const kickerEl = el.querySelector(".card-kicker");
  if (kicker) kickerEl.textContent = kicker;
  else kickerEl.remove();

  el.querySelector(".item-title").textContent = title || "";

  const subEl = el.querySelector(".item-subtitle");
  if (subtitle) subEl.textContent = subtitle;
  else subEl.remove();

  const perEl = el.querySelector(".badge-period");
  if (period) perEl.textContent = period;
  else perEl.remove();

  const sumEl = el.querySelector(".item-summary");
  if (summary) sumEl.textContent = summary;
  else sumEl.remove();

  const ul = el.querySelector(".bullet-list");
  if (highlights && highlights.length) {
    for (const h of highlights) {
      const li = document.createElement("li");
      li.textContent = h;
      ul.appendChild(li);
    }
  } else {
    ul.remove();
  }

  const tagRow = el.querySelector(".tag-row");
  if (tags && tags.length) {
    for (const t of tags) {
      const span = document.createElement("span");
      span.className = "tag-chip";
      span.textContent = t;
      tagRow.appendChild(span);
    }
  } else {
    tagRow.remove();
  }

  const linksEl = el.querySelector(".card-links");
  let hasLinks = false;
  for (const l of links || []) {
    if (l.url) {
      addLink(linksEl, l.label, l.url);
      hasLinks = true;
    }
  }
  if (!hasLinks) linksEl.remove();

  return el;
}

function renderHome(data, meta) {
  const p = data.profile || {};
  $("#hero-name").textContent = p.name || "";
  $("#hero-subtitle").textContent = p.headline || "SRMIST '28 — AI, ML & Software Builder";
  $("#hero-objective").textContent = p.objective || "";
  $("#footer-name").textContent = p.name || "";
  $("#footer-year").textContent = new Date().getFullYear();

  if (p.photo && $("#hero-photo").getAttribute("src") !== p.photo) {
    $("#hero-photo").src = p.photo;
  }
  if (p.links) {
    $("#connect-linkedin").href = p.links.linkedin || "#";
    $("#connect-github").href = p.links.github || "#";
    $("#connect-twitter").href = p.links.twitter || "#";
  }
  if (p.email) {
    const emailTextEl = $("#hero-email-text");
    emailTextEl.href = `mailto:${p.email}`;
    emailTextEl.textContent = p.email;
  }
  const cgpaText = data.education?.[0]?.score || "";
  if (cgpaText) {
    $("#hero-cgpa").textContent = cgpaText;
  }

  const resumeConfig = data.resume || {};
  const resumeUrl =
    meta?.resume?.driveUrl || resumeConfig.resumeDriveUrl || resumeConfig.resumeFile || "resume/resume.pdf";
  const cvUrl =
    meta?.cv?.driveUrl || resumeConfig.cvDriveUrl || resumeConfig.cvFile || "resume/cv.pdf";

  $("#open-resume-drive").href = resumeUrl;
  $("#open-cv-drive").href = cvUrl;
}

function renderFilters(items, key) {
  const bar = $("#detail-filters");
  bar.innerHTML = "";
  if (!key) return;
  const cats = ["All", ...new Set(items.map((i) => i[key]).filter(Boolean))];
  for (const cat of cats) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `filter-chip${cat === activeFilter ? " active" : ""}`;
    btn.textContent = cat;
    btn.addEventListener("click", () => {
      activeFilter = cat;
      renderPanel(currentPanel, { animate: false });
    });
    bar.appendChild(btn);
  }
}

function renderPanel(panel, { animate = true } = {}) {
  if (!portfolioState || !VALID_PANELS.has(panel)) return;
  currentPanel = panel;
  if (window.location.hash !== `#${panel}`) {
    history.replaceState(null, "", `#${panel}`);
  }
  const data = portfolioState;
  const container = $("#detail-content");
  container.innerHTML = "";
  container.classList.toggle("skills-layout", panel === "skills");
  container.classList.toggle("education-layout", panel === "education");

  $("#home-view").classList.add("hidden");
  const detailView = $("#detail-view");
  const wasHidden = detailView.classList.contains("hidden");
  detailView.classList.remove("hidden");
  if (animate && wasHidden) {
    detailView.style.animation = "none";
    void detailView.offsetWidth;
    detailView.style.animation = "";
  }

  if (panel === "projects") {
    $("#detail-eyebrow").textContent = "EXPLORE";
    $("#detail-title").textContent = "Projects";
    renderFilters([], null);
    for (const pr of data.projects || []) {
      container.appendChild(
        buildItemCard({
          kicker: pr.category || "Project",
          title: pr.title,
          period: pr.period,
          summary: pr.summary,
          highlights: pr.highlights,
          tags: pr.tech,
          links: [
            { label: "Certificate / Drive ↗", url: pr.proofUrl },
            { label: "GitHub / Demo ↗", url: pr.repoUrl || pr.link },
          ],
        })
      );
    }
  } else if (panel === "experience") {
    $("#detail-eyebrow").textContent = "EXPLORE";
    $("#detail-title").textContent = "Internships";
    renderFilters([], null);
    for (const exp of data.experience || []) {
      container.appendChild(
        buildItemCard({
          kicker: exp.mode || "Internship",
          title: exp.role,
          subtitle: `${exp.company} • ${exp.location || ""}`,
          period: exp.period,
          highlights: exp.highlights,
          links: [
            { label: "Certificate ↗", url: exp.proofUrl },
            { label: "LinkedIn Post ↗", url: exp.postUrl },
          ],
        })
      );
    }
  } else if (panel === "hackathons") {
    $("#detail-eyebrow").textContent = "EXPLORE";
    $("#detail-title").textContent = "Hackathons & Workshops";
    renderFilters([], null);
    for (const h of data.hackathons || []) {
      container.appendChild(
        buildItemCard({
          title: h.title,
          subtitle: `${h.organizer}${h.location ? " • " + h.location : ""}`,
          period: h.date,
          summary: h.summary,
          links: [
            { label: "Certificate ↗", url: h.proofUrl },
            { label: "LinkedIn Post ↗", url: h.postUrl },
          ],
        })
      );
    }
  } else if (panel === "skills") {
    $("#detail-eyebrow").textContent = "EXPLORE";
    $("#detail-title").textContent = "Skillsets";
    const skills = data.skills || [];
    renderFilters(skills, "category");
    const filtered = activeFilter === "All" ? skills : skills.filter((s) => s.category === activeFilter);
    for (const s of filtered) {
      const el = cloneTemplate("skill-template");
      el.querySelector(".skill-name").textContent = s.name;
      el.querySelector(".skill-meta").textContent = s.level || s.category || "Skill";
      container.appendChild(el);
    }
  } else if (panel === "certificates") {
    $("#detail-eyebrow").textContent = "CREDENTIALS";
    $("#detail-title").textContent = "Certificates";
    const certs = data.certificates || [];
    renderFilters(certs, "category");
    const filtered = activeFilter === "All" ? certs : certs.filter((c) => c.category === activeFilter);
    for (const c of filtered) {
      container.appendChild(
        buildItemCard({
          kicker: c.category || "Certificate",
          title: c.title,
          subtitle: c.issuer,
          period: c.date,
          summary: c.summary,
          links: [
            { label: "View Certificate ↗", url: c.proofUrl },
            { label: "LinkedIn Post ↗", url: c.postUrl },
          ],
        })
      );
    }
  } else if (panel === "education") {
    $("#detail-eyebrow").textContent = "CREDENTIALS";
    $("#detail-title").textContent = "Education";
    renderFilters([], null);
    for (const ed of data.education || []) {
      container.appendChild(
        buildItemCard({
          kicker: ed.score,
          title: ed.institution,
          subtitle: `${ed.degree} • ${ed.location || ""}`,
          period: ed.period,
        })
      );
    }
  } else if (panel === "volunteer") {
    $("#detail-eyebrow").textContent = "CREDENTIALS";
    $("#detail-title").textContent = "Volunteering & Profile";
    renderFilters([], null);
    for (const v of data.volunteer || []) {
      container.appendChild(
        buildItemCard({
          kicker: "Volunteering",
          title: v.role,
          subtitle: v.organization,
          period: v.period,
          summary: v.summary,
          links: [{ label: "Certificate / Proof ↗", url: v.proofUrl }],
        })
      );
    }
    container.appendChild(
      buildItemCard({
        kicker: "Languages",
        title: "Languages Known",
        tags: data.profile?.languages || [],
      })
    );
    container.appendChild(
      buildItemCard({
        kicker: "Personal",
        title: "Interests & Hobbies",
        tags: data.profile?.interests || [],
      })
    );
  }

  Array.from(container.children).forEach((child, idx) => {
    child.style.setProperty("--i", String(idx));
    if (!animate) child.style.animation = "none";
  });
}

function showHome() {
  currentPanel = null;
  activeFilter = "All";
  if (window.location.hash) {
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
  $("#detail-view").classList.add("hidden");
  $("#home-view").classList.remove("hidden");
}

function stripExt(filename) {
  return String(filename || "").replace(/\.[^/.]+$/, "").trim();
}

function formatDriveDate(isoDate) {
  if (!isoDate) return "Recent";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "Recent";
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function inferCertCategory(text) {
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

function parseDriveCertificate(file) {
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
    category: inferCertCategory(`${title} ${issuer}`),
    summary: file.description || "",
    proofUrl: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    source: "google-drive",
  };
}

function normalizeSyncKey(str) {
  return String(str || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function mergeDriveWithBase(baseItems, driveItems, keyField = "title") {
  const byKey = new Map();
  for (const base of baseItems || []) {
    const k = normalizeSyncKey(base[keyField] || base.name);
    if (k) byKey.set(k, base);
  }
  return (driveItems || []).map((dItem) => {
    const k = normalizeSyncKey(dItem[keyField] || dItem.name);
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
      highlights: dItem.highlights && dItem.highlights.length ? dItem.highlights : match.highlights || [],
      proofUrl: dItem.proofUrl || match.proofUrl || "",
    };
  });
}

async function fetchDirectDriveFallback() {
  let base = {};
  try {
    const baseRes = await fetch("../data/portfolio.json", { cache: "no-store" });
    if (baseRes.ok) base = await baseRes.json();
  } catch {
    base = {};
  }

  const driveRes = await fetch(FALLBACK_DRIVE_SYNC_URL, { redirect: "follow", cache: "no-store" });
  if (!driveRes.ok) throw new Error("Drive endpoint unavailable");
  const data = await driveRes.json();

  const driveCerts = Array.isArray(data.certificates) ? data.certificates.map(parseDriveCertificate) : [];
  const mergedCerts = driveCerts.length
    ? mergeDriveWithBase(base.certificates || [], driveCerts, "title")
    : base.certificates || [];

  const mergedPortfolio = {
    ...base,
    certificates: mergedCerts,
    resume: {
      ...(base.resume || {}),
      resumeDriveUrl: data.resume?.webViewLink || base.resume?.resumeDriveUrl || "",
      cvDriveUrl: data.cv?.webViewLink || base.resume?.cvDriveUrl || "",
    },
  };

  if (data.profilePhoto?.imageBase64 && data.profilePhoto?.mimeType) {
    mergedPortfolio.profile = {
      ...(mergedPortfolio.profile || {}),
      photo: `data:${data.profilePhoto.mimeType};base64,${data.profilePhoto.imageBase64}`,
    };
  }

  return {
    portfolio: mergedPortfolio,
    meta: {
      aiMode: "direct-drive-fallback",
      driveConfigured: true,
      driveMode: "apps-script-browser",
      driveSyncedAt: data.syncedAt || new Date().toISOString(),
      resume: { driveUrl: mergedPortfolio.resume.resumeDriveUrl },
      cv: { driveUrl: mergedPortfolio.resume.cvDriveUrl },
    },
  };
}

async function fetchPortfolioPayload(forceRefresh = false) {
  const suffix = forceRefresh ? "/api/portfolio?refresh=1" : "/api/portfolio";
  try {
    const res = await fetch(suffix, { cache: "no-store" });
    if (res.ok) return await res.json();
  } catch {
    // ignore and try local API / direct Drive fallback
  }

  if (window.location.origin !== LOCAL_API_BASE) {
    try {
      const res = await fetch(`${LOCAL_API_BASE}${suffix}`, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch {
      // local node server is not running; fall back to direct Drive sync
    }
  }

  try {
    return await fetchDirectDriveFallback();
  } catch {
    const res = await fetch("../data/portfolio.json", { cache: "no-store" });
    return {
      portfolio: await res.json(),
      meta: { aiMode: "static-fallback" },
    };
  }
}

async function loadPortfolio(forceRefresh = false) {
  if (syncInFlight) return syncInFlight;

  const syncBtn = $("#sync-drive-btn");
  if (syncBtn && forceRefresh) {
    syncBtn.disabled = true;
    syncBtn.textContent = "Syncing...";
  }

  syncInFlight = (async () => {
    try {
      const payload = await fetchPortfolioPayload(forceRefresh);
      lastSyncAtMs = Date.now();
      const nextHash = JSON.stringify(payload.portfolio || {});
      const changed = nextHash !== lastPortfolioHash;
      lastPortfolioHash = nextHash;

      portfolioState = payload.portfolio;
      metaState = payload.meta;

      if (changed) {
        renderHome(portfolioState, metaState);
        if (currentPanel) renderPanel(currentPanel, { animate: false });
      }
    } finally {
      syncInFlight = null;
      if (syncBtn) {
        syncBtn.disabled = false;
        syncBtn.textContent = "↻ Sync";
      }
    }
  })();

  return syncInFlight;
}

function appendMessage(role, text) {
  const box = $("#chat-messages");
  const msg = document.createElement("div");
  msg.className = `msg ${role === "user" ? "msg-user" : "msg-bot"}`;
  msg.textContent = text;
  box.appendChild(msg);
  box.scrollTop = box.scrollHeight;
  return msg;
}

async function sendChatMessage(text) {
  const clean = text.trim();
  if (!clean) return;
  appendMessage("user", clean);
  chatHistory.push({ role: "user", content: clean });

  const pending = appendMessage("assistant", "Thinking...");
  try {
    let res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: clean, history: chatHistory }),
    }).catch(() => null);

    if ((!res || !res.ok) && window.location.origin !== LOCAL_API_BASE) {
      res = await fetch(`${LOCAL_API_BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, history: chatHistory }),
      });
    }

    if (!res || !res.ok) throw new Error("Chat backend unavailable");
    const data = await res.json();
    const reply = data.reply || data.error || "Sorry, I could not generate a response.";
    pending.textContent = reply;
    chatHistory.push({ role: "assistant", content: reply });
  } catch {
    pending.textContent = "Chat backend is offline. Start `node server.js` to chat.";
  }
}

function initUI() {
  const initialHash = window.location.hash.replace(/^#/, "");
  if (VALID_PANELS.has(initialHash)) {
    currentPanel = initialHash;
  }

  document.querySelectorAll("[data-panel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = "All";
      renderPanel(btn.getAttribute("data-panel"), { animate: true });
    });
  });

  $("#back-home-btn").addEventListener("click", showHome);

  const syncBtn = $("#sync-drive-btn");
  if (syncBtn) {
    syncBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      loadPortfolio(true);
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastSyncAtMs > 45000) {
      loadPortfolio(false);
    }
  });

  $("#chat-fab").addEventListener("click", () => {
    $("#chat-drawer").classList.toggle("hidden");
  });
  $("#chat-close").addEventListener("click", () => {
    $("#chat-drawer").classList.add("hidden");
  });

  $("#chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#chat-input");
    const val = input.value;
    input.value = "";
    sendChatMessage(val);
  });

  document.querySelectorAll(".suggestion-chip").forEach((chip) => {
    chip.addEventListener("click", () => sendChatMessage(chip.textContent));
  });

  appendMessage(
    "assistant",
    "Hi! I'm Cherry, Thrivikram's AI assistant. Ask me about projects, internships, certificates, skills, or the latest resume!"
  );
}

initUI();
loadPortfolio();
