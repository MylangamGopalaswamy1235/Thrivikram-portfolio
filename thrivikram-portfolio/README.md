# Surya Thrivikram Udayagiri — Google Drive Auto-Synced Portfolio

An automated portfolio website managed directly from **Google Drive** (no website admin panel and no manual code edits needed):

- **Drop a certificate in Google Drive (`Certificates` folder)** → automatically appears as a styled Certificate card on the website + updates the AI chatbot.
- **Upload/replace your resume in Google Drive (`Resume` folder)** → automatically updates the **"Preview Resume in Google Drive"** button (opens in Google Drive for preview & download) + parses the PDF text so the AI chatbot knows your latest resume.
- **Add projects or skills in Google Drive (`Projects` folder / `Skills` doc)** → renders in the exact same HTML/CSS template + updates the AI chatbot.

## Quick Setup for Google Drive Sync

1. Copy `.env.example` to `.env`.
2. Choose **either**:
   - **Option A (Easiest — works with private Drive folders, zero API keys):**
     Follow the instructions inside `google-apps-script/Code.gs`, deploy it as a Google Apps Script Web App, and set `DRIVE_SYNC_URL=...` in `.env`.
   - **Option B (Google Drive API v3):**
     Share your Drive folders as *"Anyone with the link can view"*, create a Google API key with Drive API enabled, and set `GOOGLE_DRIVE_API_KEY` + folder IDs (`DRIVE_CERTIFICATES_FOLDER_ID`, `DRIVE_PROJECTS_FOLDER_ID`, `DRIVE_RESUME_FOLDER_ID`, etc.) in `.env`.
3. Optional: add `GEMINI_API_KEY` or `OPENAI_API_KEY` in `.env` for live LLM answers (without a key, the built-in local sync agent still answers from your live portfolio & Drive data).
4. Start the server:
   ```powershell
   node server.js
   ```
   Open `http://127.0.0.1:3000`.

## Deploy to Vercel

1. Push this repository (`thrivikram-portfolio`) to GitHub.
2. Import the project into **Vercel** (leave Framework Preset as **Other**; `public/` is served statically and `api/portfolio.js` + `api/chat.js` run as Serverless Functions via `vercel.json`).
3. In Vercel **Project Settings → Environment Variables**, add:
   - `DRIVE_SYNC_URL` (your deployed Google Apps Script `/exec` URL)
   - `DRIVE_CACHE_SECONDS` (e.g. `30`)
   - Optional: `GEMINI_API_KEY` or `OPENAI_API_KEY`
4. Deploy.
