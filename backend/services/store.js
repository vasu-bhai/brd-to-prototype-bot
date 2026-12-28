const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'meetings-data')
  : path.resolve(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'meetings.json');

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ meetings: [] }, null, 2), 'utf-8');
  }
}

function readDb() {
  ensureStore();
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.meetings) ? parsed : { meetings: [] };
  } catch {
    return { meetings: [] };
  }
}

function writeDb(data) {
  ensureStore();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function listMeetings() {
  const db = readDb();
  return db.meetings.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function getMeeting(id) {
  const db = readDb();
  return db.meetings.find((m) => m.id === id) || null;
}

function getMeetingByBotId(botId) {
  const db = readDb();
  return db.meetings.find((m) => m.botId === botId) || null;
}

function saveMeeting(meeting) {
  const db = readDb();
  const idx = db.meetings.findIndex((m) => m.id === meeting.id);
  meeting.updatedAt = new Date().toISOString();
  if (idx >= 0) {
    db.meetings[idx] = meeting;
  } else {
    db.meetings.push(meeting);
  }
  writeDb(db);
  return meeting;
}

function deleteMeeting(id) {
  const db = readDb();
  db.meetings = db.meetings.filter((m) => m.id !== id);
  writeDb(db);
}

module.exports = {
  listMeetings,
  getMeeting,
  getMeetingByBotId,
  saveMeeting,
  deleteMeeting,
};
