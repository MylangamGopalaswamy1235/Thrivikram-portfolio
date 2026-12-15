const { getLiveSnapshot } = require("./resumeParser");

const STOPWORDS = new Set([
  "what", "when", "where", "which", "who", "whom", "whose", "why", "how",
  "tell", "about", "with", "from", "this", "that", "these", "those", "have",
  "has", "had", "does", "did", "can", "could", "will", "would", "should",
  "are", "was", "were", "been", "being", "your", "yours", "his", "her",
  "the", "and", "for", "not", "but", "you", "they", "them", "give", "list",
  "show", "explain", "know", "please", "any", "all", "more", "some", "into",
]);

function outOfScopeReply(profile) {
  const email = profile?.email || "thrivikram.udayagiri@gmail.com";
  return `I only answer questions about Thrivikram's portfolio & resume. For anything else, please email ${email}.`;
}

function detectAiMode() {
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return "local-sync";
}

function buildKnowledgeContext(snapshot) {
  const { portfolio, docs } = snapshot;
  const compactPortfolio = JSON.stringify(portfolio, null, 2);
  const resumeText = (docs.resume && docs.resume.text) || "";
  const cvText = (docs.cv && docs.cv.text) || "";

  return [
    "=== LIVE PORTFOLIO JSON ===",
    compactPortfolio,
    "",
    "=== LIVE RESUME PDF TEXT ===",
    resumeText.slice(0, 6000),
    "",
    "=== LIVE CV PDF TEXT ===",
    cvText.slice(0, 8000),
  ].join("\n");
}

function buildSystemPrompt(snapshot) {
  const profile = snapshot.portfolio.profile || {};
  const name = profile.name || "Udayagiri Surya Thrivikram";
  const email = profile.email || "thrivikram.udayagiri@gmail.com";
  return [
    `You are Cherry, Thrivikram's AI Assistant for ${name}.`,
    "Your knowledge is automatically synchronized with the live portfolio website, Google Drive items, and uploaded resume/CV PDFs.",
    "Rules:",
    "1. Answer visitor questions accurately, concisely, and warmly using ONLY the live portfolio, resume, and CV context provided below (covering projects, internships, hackathons, certificates, skillsets, education, volunteering, languages, interests, resume, and CV).",
    "2. If asked about newly added projects, skills, certificates, or updated resume details, reference the exact details from the live context.",
    `3. STRICT SCOPE RULE: If a visitor asks ANY question outside of ${name}'s portfolio, resume, or CV, DO NOT answer it. Reply briefly: "I only answer questions about Thrivikram's portfolio & resume. For anything else, please email ${email}."`,
    "4. Format answers cleanly using short bullet points when listing multiple items.",
    "",
    buildKnowledgeContext(snapshot),
  ].join("\n");
}

async function callGemini(systemPrompt, message, history) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [];
  for (const turn of history.slice(-8)) {
    if (!turn || !turn.content) continue;
    contents.push({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: String(turn.content) }],
    });
  }
  contents.push({ role: "user", parts: [{ text: message }] });

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.3, maxOutputTokens: 700 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("").trim();
  if (!reply) throw new Error("Empty Gemini response");
  return reply;
}

async function callOpenAI(systemPrompt, message, history) {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  const messages = [{ role: "system", content: systemPrompt }];
  for (const turn of history.slice(-8)) {
    if (!turn || !turn.content) continue;
    messages.push({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: String(turn.content),
    });
  }
  messages.push({ role: "user", content: message });

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: 700 }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error("Empty OpenAI response");
  return reply;
}

/**
 * Built-in local retrieval responder trained strictly on the live portfolio,
 * resume, and CV. Any out-of-scope question directs the visitor to email.
 */
function answerLocally(snapshot, message) {
  const q = message.toLowerCase().trim();
  const p = snapshot.portfolio;
  const profile = p.profile || {};
  const skills = p.skills || [];
  const projects = p.projects || [];
  const experience = p.experience || [];
  const hackathons = p.hackathons || [];
  const certificates = p.certificates || [];
  const education = p.education || [];
  const volunteer = p.volunteer || [];
  const resumeText = (snapshot.docs.resume && snapshot.docs.resume.text) || "";
  const cvText = (snapshot.docs.cv && snapshot.docs.cv.text) || "";

  // Reject general unrelated requests (coding help, trivia, jokes, weather, math, etc.)
  const looksLikeGeneralRequest =
    (/^\s*(write|generate|solve|calculate|translate)\b/.test(q) ||
      /\b(write (a |me |some )?(\w+\s+)?(code|program|script|essay|poem)|weather|joke|recipe|news|president|prime minister|capital of|movie|song|salary|girlfriend|age|ceo of)\b/.test(q)) &&
    !/\b(thrivikram|surya|portfolio|resume|cv|bike|guardian|neurealm|datayaan|jpmorgan|stanford)\b/.test(q);
  if (looksLikeGeneralRequest) {
    return outOfScopeReply(profile);
  }

  if (
    /^\s*(hi|hello|hey|good morning|good evening)\b/.test(q) ||
    /\b(who are you|introduce|about (yourself|surya|thrivikram|him)|summary|bio|everything)\b/.test(q)
  ) {
    return [
      `Hi! I'm Cherry, ${profile.name || "Udayagiri Surya Thrivikram"}'s AI assistant.`,
      `${profile.headline || ""}`,
      "",
      `• Education: ${education[0] ? `${education[0].degree} at ${education[0].institution} (${education[0].score})` : "Computer Science"}`,
      `• Internships: ${experience.map((e) => `${e.role} @ ${e.company}`).join(" | ")}`,
      `• Projects: ${projects.length} featured (${projects.map((pr) => pr.title).join(", ")})`,
      `• Hackathons: ${hackathons.length} events (${hackathons.map((h) => h.title).join(", ")})`,
      `• Certifications: ${certificates.length} verified certificates`,
      "",
      "Ask me about projects, hackathons, certificates, skillsets, internships, education, resume, or CV!",
    ].join("\n");
  }

  if (/\b(contact|email|mail|reach|hire|linkedin|github|twitter|x\.com|location)\b/.test(q)) {
    return [
      `You can contact **${profile.name}** via:`,
      `• Email: ${profile.email}`,
      `• Location: ${profile.location}`,
      profile.links?.linkedin ? `• LinkedIn: ${profile.links.linkedin}` : "",
      profile.links?.github ? `• GitHub: ${profile.links.github}` : "",
      profile.links?.twitter ? `• X / Twitter: ${profile.links.twitter}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  // Direct match against any project title (covers newly added Drive/JSON projects automatically)
  const matchedProjects = projects.filter((pr) => {
    const titleWords = (pr.title || "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    const hits = titleWords.filter((w) => q.includes(w));
    return q.includes((pr.title || "").toLowerCase()) || hits.length >= 2;
  });
  if (matchedProjects.length > 0) {
    return [
      `**Matching Projects (${matchedProjects.length}):**`,
      ...matchedProjects.map(
        (pr) =>
          `• **${pr.title}** (${pr.period || "Recent"}): ${pr.summary}\n  Tech: ${(pr.tech || []).join(", ")}`
      ),
    ].join("\n");
  }

  if (/\b(projects?|bike|guardian|iot|built|build)\b/.test(q)) {
    if (!projects.length) return "No projects are listed yet.";
    return [
      `**Projects (${projects.length}):**`,
      ...projects.map(
        (pr) =>
          `• **${pr.title}** (${pr.period || "Recent"}): ${pr.summary}\n  Tech: ${(pr.tech || []).join(", ")}`
      ),
    ].join("\n");
  }

  if (/\b(interns?|internships?|experience|work|neurealm|datayaan)\b/.test(q)) {
    return [
      `**Internships & Work Experience (${experience.length}):**`,
      ...experience.map(
        (e) =>
          `• **${e.role}** at ${e.company} (${e.period}, ${e.mode || e.location})\n  - ${(e.highlights || []).join("\n  - ")}`
      ),
    ].join("\n");
  }

  if (/\b(hackathons?|workshops?|jp morgan|jpmorgan|code for good|nit|trichy|geeks|geeksforgeeks|edge case)\b/.test(q)) {
    return [
      `**Hackathons & Workshops (${hackathons.length}):**`,
      ...hackathons.map(
        (h) => `• **${h.title}** — ${h.organizer} (${h.date}): ${h.summary}`
      ),
    ].join("\n");
  }

  if (/\b(certs?|certificates?|certifications?|stanford|ibm|quantum|coursera|courses?|cybershell|code auction|design-a-thon)\b/.test(q)) {
    const matched = certificates.filter((c) => {
      const hay = `${c.title} ${c.issuer} ${c.category || ""}`.toLowerCase();
      return q
        .split(/\W+/)
        .some((w) => w.length > 2 && !STOPWORDS.has(w) && hay.includes(w));
    });
    const list = matched.length && matched.length < certificates.length ? matched : certificates;
    return [
      `**Certifications (${list.length} shown of ${certificates.length}):**`,
      ...list.map((c) => `• **${c.title}** — ${c.issuer} (${c.date})`),
    ].join("\n");
  }

  // Skillsets (either general skillsets query OR direct mention of a known skill in his portfolio)
  const mentionedSkill = skills.some((s) => {
    const token = (s.name || "").toLowerCase();
    return token.length >= 2 && q.includes(token);
  });
  if (
    (/\b(skills?|skillsets?|stack|tech stack|capabilities|tools|technologies)\b/.test(q) || mentionedSkill) &&
    !/\b(certs?|certificates?|courses?|projects?)\b/.test(q)
  ) {
    const grouped = {};
    for (const s of skills) {
      grouped[s.category || "General"] = grouped[s.category || "General"] || [];
      grouped[s.category || "General"].push(s.name);
    }
    const lines = [`**Skillsets (${skills.length} skills):**`];
    for (const [cat, names] of Object.entries(grouped)) {
      lines.push(`• ${cat}: ${names.join(", ")}`);
    }
    if (experience.some((e) => /rag|agentic|genai/i.test(JSON.stringify(e)))) {
      lines.push("• Practical AI Experience: Built RAG & Agentic AI workflows during the Neurealm internship.");
    }
    return lines.join("\n");
  }

  if (/\b(education|cgpa|college|srm|sri sai|wisewoods|school|degree|b\.?tech|intermediate|10th|cbse)\b/.test(q)) {
    return [
      "**Education:**",
      ...education.map((ed) => `• **${ed.institution}** — ${ed.degree} (${ed.period}) | ${ed.score}`),
    ].join("\n");
  }

  if (/\b(volunteers?|volunteering|discipline|committee)\b/.test(q)) {
    return [
      "**Volunteering & Leadership:**",
      ...volunteer.map((v) => `• **${v.role}** at ${v.organization} (${v.period}): ${v.summary}`),
    ].join("\n");
  }

  if (/\b(languages? known|speak|hobbies|interests?|chess|badminton|cooking|travel|gadgets|marketing)\b/.test(q)) {
    return [
      `**Languages & Interests:**`,
      `• Languages known: ${(profile.languages || []).join(", ")}`,
      `• Interests & hobbies: ${(profile.interests || []).join(", ")}`,
    ].join("\n");
  }

  if (/\b(resume|cv|pdf|download|preview)\b/.test(q)) {
    const resumeDrive = p.resume?.resumeDriveUrl;
    const cvDrive = p.resume?.cvDriveUrl;
    const snippet = resumeText.replace(/\s+/g, " ").trim().slice(0, 320);
    return [
      `**Resume & Full CV:**`,
      `• Education: ${education[0] ? `${education[0].degree} at ${education[0].institution} (${education[0].score})` : "SRM IST"}`,
      `• Experience: ${experience.map((e) => `${e.role} @ ${e.company} (${e.period})`).join(" | ")}`,
      `• Resume pages: ${snapshot.docs.resume?.pages || 0} | Full CV pages: ${snapshot.docs.cv?.pages || 0}`,
      resumeDrive ? `• Resume Drive Link: ${resumeDrive}` : "• Use the Resume button on the home page to preview & download in Google Drive.",
      cvDrive ? `• Full CV Drive Link: ${cvDrive}` : "",
      snippet ? `• Preview: "${snippet}..."` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  // Meaningful keyword search across portfolio items + extracted resume/CV text
  const terms = q
    .split(/\W+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));

  if (terms.length > 0) {
    const candidates = [
      ...projects.map((x) => `Project: ${x.title} — ${x.summary} (${(x.tech || []).join(", ")})`),
      ...experience.map((x) => `Experience: ${x.role} at ${x.company} (${x.period}) — ${(x.highlights || []).join(" ")}`),
      ...hackathons.map((x) => `Hackathon: ${x.title} at ${x.organizer} (${x.date}) — ${x.summary}`),
      ...certificates.map((x) => `Certificate: ${x.title} — ${x.issuer} (${x.date})`),
      ...education.map((x) => `Education: ${x.institution} — ${x.degree} (${x.score})`),
      ...skills.map((x) => `Skill: ${x.name} (${x.category})`),
      ...`${resumeText}\n${cvText}`.split(/\r?\n/).filter((line) => line.trim().length > 20),
    ];

    const scored = candidates
      .map((line) => {
        const lower = line.toLowerCase();
        const score = terms.reduce((acc, term) => acc + (lower.includes(term) ? 1 : 0), 0);
        return { line: line.trim(), score };
      })
      .filter((item) => item.score >= Math.min(2, terms.length))
      .sort((a, b) => b.score - a.score);

    if (scored.length > 0) {
      const uniqueTop = [];
      for (const item of scored) {
        if (!uniqueTop.includes(item.line)) uniqueTop.push(item.line);
        if (uniqueTop.length >= 4) break;
      }
      return `Here is what I found in ${profile.name || "Thrivikram"}'s portfolio & resume:\n• ${uniqueTop.join("\n• ")}`;
    }
  }

  // Fallback for any out-of-scope or unknown question -> direct visitor to email
  return outOfScopeReply(profile);
}

async function handleChat(message, history = []) {
  const snapshot = await getLiveSnapshot();
  const mode = detectAiMode();
  const systemPrompt = buildSystemPrompt(snapshot);

  if (mode === "gemini") {
    try {
      const reply = await callGemini(systemPrompt, message, history);
      return { reply, mode: "gemini", syncedAt: snapshot.syncedAt };
    } catch (err) {
      const fallback = answerLocally(snapshot, message);
      return {
        reply: fallback,
        mode: "local-sync",
        syncedAt: snapshot.syncedAt,
      };
    }
  }

  if (mode === "openai") {
    try {
      const reply = await callOpenAI(systemPrompt, message, history);
      return { reply, mode: "openai", syncedAt: snapshot.syncedAt };
    } catch (err) {
      const fallback = answerLocally(snapshot, message);
      return {
        reply: fallback,
        mode: "local-sync",
        syncedAt: snapshot.syncedAt,
      };
    }
  }

  return {
    reply: answerLocally(snapshot, message),
    mode: "local-sync",
    syncedAt: snapshot.syncedAt,
  };
}

module.exports = {
  detectAiMode,
  handleChat,
};
