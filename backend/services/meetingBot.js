/**
 * Meeting Bot Service (Attendee.dev & Recall.ai adapters for Microsoft Teams, Google Meet & Zoom)
 * Falls back cleanly to a simulated meeting session when no bot API key is configured.
 */

function detectPlatform(url = '') {
  const lower = url.toLowerCase();
  if (lower.includes('teams.microsoft.com') || lower.includes('teams.live.com')) {
    return 'Microsoft Teams';
  }
  if (lower.includes('meet.google.com')) {
    return 'Google Meet';
  }
  if (lower.includes('zoom.us')) {
    return 'Zoom';
  }
  return 'Web Meeting';
}

function getBotProvider() {
  if (process.env.ATTENDEE_API_KEY) return 'attendee';
  if (process.env.RECALL_API_KEY) return 'recall';
  return 'simulated';
}

function getAttendeeBaseUrl() {
  const base = (process.env.ATTENDEE_BASE_URL || 'https://app.attendee.dev').replace(/\/+$/, '');
  return base.endsWith('/api/v1') ? base : `${base}/api/v1`;
}

function getRecallBaseUrl() {
  const region = process.env.RECALL_REGION || 'us-west-2';
  return `https://${region}.recall.ai/api/v1`;
}

async function dispatchBot({ meetingUrl, botName }) {
  const platform = detectPlatform(meetingUrl);
  const provider = getBotProvider();
  const resolvedBotName =
    botName || process.env.BOT_NAME || process.env.RECALL_BOT_NAME || 'Requirement Assistant Bot';

  if (provider === 'attendee') {
    const response = await fetch(`${getAttendeeBaseUrl()}/bots`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${process.env.ATTENDEE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        meeting_url: meetingUrl,
        bot_name: resolvedBotName,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Attendee.dev bot creation failed (${response.status}): ${errText}`);
    }

    const data = await response.json();
    return {
      mode: 'live',
      provider: 'attendee',
      botId: data.id,
      platform,
      status: data.state || 'joining',
      message: `Attendee.dev bot dispatched to ${platform}! Click "Sync Bot Transcript" after speaking.`,
      raw: data,
    };
  }

  if (provider === 'recall') {
    const response = await fetch(`${getRecallBaseUrl()}/bot/`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${process.env.RECALL_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        meeting_url: meetingUrl,
        bot_name: resolvedBotName,
        transcription_options: {
          provider: 'meeting_captions',
        },
        real_time_transcription: {
          partial_results: false,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Recall.ai bot creation failed (${response.status}): ${errText}`);
    }

    const data = await response.json();
    return {
      mode: 'live',
      provider: 'recall',
      botId: data.id,
      platform,
      status: data.status_changes?.slice(-1)?.[0]?.code || 'joining_call',
      message: `Recall.ai bot dispatched to ${platform}!`,
      raw: data,
    };
  }

  return {
    mode: 'simulated',
    provider: 'simulated',
    botId: `sim_${Date.now()}`,
    platform,
    status: 'in_call_simulated',
    message:
      'No meeting bot API key configured. Add ATTENDEE_API_KEY (or RECALL_API_KEY) in .env to join live Teams/Meet/Zoom calls.',
  };
}

async function getBotStatus(botId, explicitProvider) {
  const provider = explicitProvider || getBotProvider();
  if (!botId || botId.startsWith('sim_') || provider === 'simulated') {
    return { botId, status: 'in_call_simulated', mode: 'simulated', provider: 'simulated' };
  }

  if (provider === 'attendee') {
    if (!process.env.ATTENDEE_API_KEY) {
      throw new Error('ATTENDEE_API_KEY is missing in .env.');
    }
    const response = await fetch(`${getAttendeeBaseUrl()}/bots/${botId}`, {
      headers: { Authorization: `Token ${process.env.ATTENDEE_API_KEY}` },
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Attendee.dev status check failed (${response.status}): ${errText}`);
    }
    const data = await response.json();
    const status = data.state || 'unknown';
    return {
      botId,
      status,
      transcriptionState: data.transcription_state || null,
      mode: 'live',
      provider: 'attendee',
      raw: data,
    };
  }

  if (!process.env.RECALL_API_KEY) {
    throw new Error('RECALL_API_KEY is missing in .env.');
  }
  const response = await fetch(`${getRecallBaseUrl()}/bot/${botId}/`, {
    headers: { Authorization: `Token ${process.env.RECALL_API_KEY}` },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Recall.ai status check failed (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const latestStatus = data.status_changes?.slice(-1)?.[0]?.code || 'unknown';
  return { botId, status: latestStatus, mode: 'live', provider: 'recall', raw: data };
}

async function fetchBotTranscript(botId, explicitProvider) {
  const provider = explicitProvider || getBotProvider();
  if (!botId || botId.startsWith('sim_') || provider === 'simulated') {
    return null;
  }

  if (provider === 'attendee') {
    if (!process.env.ATTENDEE_API_KEY) return null;
    const response = await fetch(`${getAttendeeBaseUrl()}/bots/${botId}/transcript`, {
      headers: { Authorization: `Token ${process.env.ATTENDEE_API_KEY}` },
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Attendee.dev transcript fetch failed (${response.status}): ${errText}`);
    }
    const segments = await response.json();
    if (!Array.isArray(segments)) return '';

    return segments
      .map((seg) => {
        const speaker = seg.speaker_name || seg.speaker || 'Speaker';
        const text =
          typeof seg.transcription === 'string'
            ? seg.transcription
            : seg.transcription?.transcript || seg.text || '';
        return text.trim() ? `${speaker}: ${text.trim()}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }

  if (!process.env.RECALL_API_KEY) return null;
  const response = await fetch(`${getRecallBaseUrl()}/bot/${botId}/transcript/`, {
    headers: { Authorization: `Token ${process.env.RECALL_API_KEY}` },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Recall.ai transcript fetch failed (${response.status}): ${errText}`);
  }

  const segments = await response.json();
  if (!Array.isArray(segments)) return '';

  return segments
    .map((seg) => {
      const speaker = seg.speaker || 'Speaker';
      const words = Array.isArray(seg.words)
        ? seg.words.map((w) => w.text).join(' ')
        : seg.text || '';
      return `${speaker}: ${words.trim()}`;
    })
    .filter(Boolean)
    .join('\n');
}

module.exports = {
  detectPlatform,
  getBotProvider,
  dispatchBot,
  getBotStatus,
  fetchBotTranscript,
};
