/**
 * Meeting Bot Service (Recall.ai adapter for Microsoft Teams & Google Meet)
 * Falls back cleanly to a simulated meeting session when RECALL_API_KEY is not set.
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

function getRecallBaseUrl() {
  const region = process.env.RECALL_REGION || 'us-west-2';
  return `https://${region}.recall.ai/api/v1`;
}

async function dispatchBot({ meetingUrl, botName }) {
  const platform = detectPlatform(meetingUrl);
  const apiKey = process.env.RECALL_API_KEY;
  const resolvedBotName = botName || process.env.RECALL_BOT_NAME || 'Requirement Assistant Bot';

  if (!apiKey) {
    return {
      mode: 'simulated',
      botId: `sim_${Date.now()}`,
      platform,
      status: 'in_call_simulated',
      message:
        'RECALL_API_KEY is not configured. Running in Simulated Bot mode — paste a transcript, upload audio, or load the Sample Customer Call to test BRD & Prototype generation.',
    };
  }

  const response = await fetch(`${getRecallBaseUrl()}/bot/`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${apiKey}`,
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
    botId: data.id,
    platform,
    status: data.status_changes?.slice(-1)?.[0]?.code || 'joining_call',
    raw: data,
  };
}

async function getBotStatus(botId) {
  const apiKey = process.env.RECALL_API_KEY;
  if (!apiKey || botId.startsWith('sim_')) {
    return { botId, status: 'in_call_simulated', mode: 'simulated' };
  }

  const response = await fetch(`${getRecallBaseUrl()}/bot/${botId}/`, {
    headers: { Authorization: `Token ${apiKey}` },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Recall.ai status check failed (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const latestStatus = data.status_changes?.slice(-1)?.[0]?.code || 'unknown';
  return { botId, status: latestStatus, mode: 'live', raw: data };
}

async function fetchBotTranscript(botId) {
  const apiKey = process.env.RECALL_API_KEY;
  if (!apiKey || botId.startsWith('sim_')) {
    return null;
  }

  const response = await fetch(`${getRecallBaseUrl()}/bot/${botId}/transcript/`, {
    headers: { Authorization: `Token ${apiKey}` },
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
  dispatchBot,
  getBotStatus,
  fetchBotTranscript,
};
