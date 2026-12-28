const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');

const store = require('../services/store');
const meetingBot = require('../services/meetingBot');
const transcription = require('../services/transcription');
const aiEngine = require('../services/aiEngine');

const router = express.Router();

const uploadDir = process.env.VERCEL
  ? path.join('/tmp', 'uploads')
  : path.resolve(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir, limits: { fileSize: 50 * 1024 * 1024 } });

// Health & active configuration status
router.get('/status', (req, res) => {
  const botProvider = meetingBot.getBotProvider();
  res.json({
    ok: true,
    aiProvider: aiEngine.getActiveProvider(),
    aiModel: aiEngine.getActiveModel(),
    botProvider,
    botMode: botProvider === 'simulated' ? 'simulated' : 'live',
    sttAvailable: Boolean(process.env.DEEPGRAM_API_KEY || process.env.OPENAI_API_KEY),
  });
});

// List all meetings
router.get('/meetings', (req, res) => {
  res.json({ meetings: store.listMeetings() });
});

// Get single meeting
router.get('/meetings/:id', (req, res) => {
  const meeting = store.getMeeting(req.params.id);
  if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
  res.json({ meeting });
});

// Create meeting & dispatch bot to Teams / Google Meet
router.post('/meetings/join-bot', async (req, res) => {
  try {
    const { title, meetingUrl, botName } = req.body;
    if (!meetingUrl) {
      return res.status(400).json({ error: 'meetingUrl is required' });
    }

    const botResult = await meetingBot.dispatchBot({ meetingUrl, botName });
    const meeting = {
      id: uuidv4(),
      title: title || `${botResult.platform} Discovery Call`,
      meetingUrl,
      platform: botResult.platform,
      botId: botResult.botId,
      botMode: botResult.mode,
      botProvider: botResult.provider,
      status: botResult.status,
      transcript: '',
      brd: null,
      prototypeHtml: '',
      createdAt: new Date().toISOString(),
    };

    store.saveMeeting(meeting);
    res.json({ meeting, botMessage: botResult.message || 'Bot dispatched successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create a quick session (for pasted transcript, audio upload, or sample call)
router.post('/meetings', (req, res) => {
  const { title, transcript = '', platform = 'Manual / Upload' } = req.body;
  const meeting = {
    id: uuidv4(),
    title: title || 'Customer Requirement Session',
    meetingUrl: '',
    platform,
    botId: null,
    botMode: 'manual',
    status: transcript ? 'transcript_ready' : 'draft',
    transcript,
    brd: null,
    prototypeHtml: '',
    createdAt: new Date().toISOString(),
  };
  store.saveMeeting(meeting);
  res.json({ meeting });
});

// Poll live bot status and pull transcript from Recall.ai
router.post('/meetings/:id/sync-bot', async (req, res) => {
  try {
    const meeting = store.getMeeting(req.params.id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
    if (!meeting.botId) return res.status(400).json({ error: 'No bot attached to this meeting' });

    const statusRes = await meetingBot.getBotStatus(meeting.botId, meeting.botProvider);
    meeting.status = statusRes.status;

    if (statusRes.mode === 'live') {
      try {
        const text = await meetingBot.fetchBotTranscript(meeting.botId, meeting.botProvider);
        if (text) meeting.transcript = text;
      } catch {
        // Transcript may not be finalized while call is still active
      }
    }

    store.saveMeeting(meeting);
    res.json({ meeting });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload audio recording and transcribe
router.post('/meetings/:id/transcribe-audio', upload.single('audio'), async (req, res) => {
  try {
    const meeting = store.getMeeting(req.params.id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
    if (!req.file) return res.status(400).json({ error: 'Audio file is required' });

    const result = await transcription.transcribeAudioFile(req.file.path, req.file.originalname);
    fs.unlink(req.file.path, () => {});

    meeting.transcript = result.transcript;
    meeting.status = 'transcript_ready';
    store.saveMeeting(meeting);
    res.json({ meeting, provider: result.provider });
  } catch (err) {
    if (req.file?.path) fs.unlink(req.file.path, () => {});
    res.status(500).json({ error: err.message });
  }
});

// Update transcript or edited BRD
router.put('/meetings/:id', (req, res) => {
  const meeting = store.getMeeting(req.params.id);
  if (!meeting) return res.status(404).json({ error: 'Meeting not found' });

  const { title, transcript, brd } = req.body;
  if (typeof title === 'string') meeting.title = title;
  if (typeof transcript === 'string') meeting.transcript = transcript;
  if (brd !== undefined) meeting.brd = brd;

  store.saveMeeting(meeting);
  res.json({ meeting });
});

// Generate BRD from transcript
router.post('/meetings/:id/generate-brd', async (req, res) => {
  try {
    const meeting = store.getMeeting(req.params.id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });

    const transcript = req.body.transcript ?? meeting.transcript;
    if (!transcript || !transcript.trim()) {
      return res.status(400).json({ error: 'Transcript is empty. Record, upload, or paste customer requirements first.' });
    }

    meeting.transcript = transcript;
    const { provider, brd } = await aiEngine.generateBrd({
      title: meeting.title,
      transcript,
    });

    meeting.brd = brd;
    meeting.status = 'brd_ready';
    store.saveMeeting(meeting);
    res.json({ meeting, provider });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Generate interactive UI prototype from BRD
router.post('/meetings/:id/generate-prototype', async (req, res) => {
  try {
    const meeting = store.getMeeting(req.params.id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });

    const brd = req.body.brd || meeting.brd;
    if (!brd) {
      return res.status(400).json({ error: 'Generate a BRD first before creating a prototype.' });
    }

    meeting.brd = brd;
    const { provider, html } = await aiEngine.generatePrototype({ brd });
    meeting.prototypeHtml = html;
    meeting.status = 'prototype_ready';
    store.saveMeeting(meeting);

    res.json({ meeting, provider });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Refine prototype with natural language instruction
router.post('/meetings/:id/refine-prototype', async (req, res) => {
  try {
    const meeting = store.getMeeting(req.params.id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found' });
    if (!meeting.prototypeHtml) {
      return res.status(400).json({ error: 'Generate a prototype first.' });
    }

    const { instruction } = req.body;
    if (!instruction || !instruction.trim()) {
      return res.status(400).json({ error: 'Instruction is required' });
    }

    const { provider, html } = await aiEngine.refinePrototype({
      brd: meeting.brd,
      currentHtml: meeting.prototypeHtml,
      instruction,
    });

    meeting.prototypeHtml = html;
    store.saveMeeting(meeting);
    res.json({ meeting, provider });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Export BRD as Markdown
router.get('/meetings/:id/export-brd', (req, res) => {
  const meeting = store.getMeeting(req.params.id);
  if (!meeting || !meeting.brd) {
    return res.status(404).json({ error: 'BRD not found' });
  }
  const md = aiEngine.brdToMarkdown(meeting.brd);
  const safeName = (meeting.brd.projectTitle || 'BRD').replace(/[^a-z0-9-_]+/gi, '_');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}_BRD.md"`);
  res.send(md);
});

// Attendee.dev Webhook receiver (bot state changes & live transcript updates)
router.post('/webhooks/attendee', async (req, res) => {
  try {
    const botId = req.body?.bot_id || req.body?.data?.bot_id;
    const trigger = req.body?.trigger;
    const newState = req.body?.data?.new_state || req.body?.data?.state;
    if (botId) {
      const meeting = store.getMeetingByBotId(botId);
      if (meeting) {
        if (newState) meeting.status = newState;
        if (trigger === 'transcript.update' && req.body?.data?.speaker_name) {
          const text =
            typeof req.body.data.transcription === 'string'
              ? req.body.data.transcription
              : req.body.data.transcription?.transcript || '';
          if (text.trim()) {
            const line = `${req.body.data.speaker_name}: ${text.trim()}`;
            meeting.transcript = meeting.transcript ? `${meeting.transcript}\n${line}` : line;
          }
        } else if (newState === 'ended' || newState === 'complete') {
          try {
            const text = await meetingBot.fetchBotTranscript(botId, 'attendee');
            if (text) meeting.transcript = text;
          } catch {
            // ignore transient fetch errors
          }
        }
        store.saveMeeting(meeting);
      }
    }
    res.json({ received: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Recall.ai Webhook receiver (optional for production auto-updates)
router.post('/webhooks/recall', async (req, res) => {
  try {
    const botId = req.body?.data?.bot_id;
    const statusCode = req.body?.data?.status?.code;
    if (botId) {
      const meeting = store.getMeetingByBotId(botId);
      if (meeting) {
        if (statusCode) meeting.status = statusCode;
        if (statusCode === 'done') {
          try {
            const text = await meetingBot.fetchBotTranscript(botId);
            if (text) meeting.transcript = text;
          } catch {
            // ignore transient fetch errors
          }
        }
        store.saveMeeting(meeting);
      }
    }
    res.json({ received: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete meeting
router.delete('/meetings/:id', (req, res) => {
  store.deleteMeeting(req.params.id);
  res.json({ deleted: true });
});

module.exports = router;
