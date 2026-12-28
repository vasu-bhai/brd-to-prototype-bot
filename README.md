# Meeting-to-BRD & Live Prototype Bot

An end-to-end web application that dispatches a bot to **Microsoft Teams** or **Google Meet**, listens to customer requirements, transcribes the conversation with speaker labels, generates an editable **Business Requirements Document (BRD)**, and builds an **interactive UI prototype** with one click.

## Features
- **Join Teams & Google Meet Calls:** Dispatches a bot via Recall.ai (or optional self-hosted Playwright worker in `bot-worker/`).
- **Audio Upload & Demo Call:** Upload `.mp3`, `.wav`, `.m4a`, or `.webm` call recordings (transcribed with Deepgram Nova-2 or OpenAI Whisper), paste a transcript, or load a sample customer discovery call to test immediately.
- **Structured BRD Generator:** Converts customer conversations into a clean, editable BRD (Executive Summary, User Roles, Functional & Non-Functional Requirements, Screens/Modules, Workflows, and Open Questions) with one-click Markdown/HTML export.
- **One-Click Interactive Prototype:** Click **Generate Prototype** to turn the BRD into a live, clickable multi-screen web prototype inside an interactive preview sandbox (Desktop / Tablet / Mobile views + Download HTML).
- **Live Refinement Chat:** Type natural-language changes (e.g., *"Add a dark sidebar"* or *"Include an approval status badge"*) to update the prototype on the fly.
- **Works Out-of-the-Box:** Runs in **Demo Mode** if no API keys are configured yet, and automatically switches to **Live AI / Bot Mode** once you add keys to `.env`.

## Prerequisites
- **Node.js 18 or newer** (includes built-in `fetch` and `FormData`)

## Quick Start

### Option 1: One-Click Start
- **Windows:** Double-click `start.bat`
- **macOS / Linux:** Run `chmod +x start.sh && ./start.sh`

### Option 2: Manual Start
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and add at least one AI key (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`).
   - Add `RECALL_API_KEY` to send a real bot into Microsoft Teams and Google Meet calls.
   - Add `DEEPGRAM_API_KEY` (or `OPENAI_API_KEY`) to transcribe uploaded audio files.
3. Install dependencies and start the server:
   ```bash
   cd backend
   npm install
   npm start
   ```
4. Open **http://localhost:4000** in your browser.

## Project Structure
```text
MeetingToBRDPrototype/
├── .env.example              # API keys & server settings
├── start.bat / start.sh      # One-click launch scripts
├── backend/
│   ├── server.js             # Express server + static UI host
│   ├── routes/api.js         # All REST & webhook endpoints
│   └── services/
│       ├── store.js          # JSON file database (backend/data/meetings.json)
│       ├── meetingBot.js     # Recall.ai Teams & Google Meet bot integration
│       ├── transcription.js  # Deepgram Nova-2 + OpenAI Whisper audio STT
│       └── aiEngine.js       # Gemini / OpenAI / Claude BRD & Prototype engine
├── frontend/public/
│   ├── index.html            # Main dashboard UI
│   ├── app.js                # Client state, BRD editor, live prototype sandbox
│   └── styles.css            # Custom styles
└── bot-worker/
    ├── package.json          # Optional self-hosted Playwright bot dependencies
    └── joinMeeting.js        # Optional headless Chromium bot starter
```

## Optional: Self-Hosted Playwright Bot (`bot-worker/`)
If you prefer not to use Recall.ai, see `bot-worker/joinMeeting.js`:
```bash
cd bot-worker
npm install
npx playwright install chromium
node joinMeeting.js "https://meet.google.com/xxx-yyyy-zzz" "Requirement Bot"
```
