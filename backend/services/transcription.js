const fs = require('fs');
const path = require('path');

/**
 * Transcribes an uploaded audio file using Deepgram Nova-2 (with speaker diarization)
 * or OpenAI Whisper as a fallback.
 */
async function transcribeAudioFile(filePath, originalName = 'recording.webm') {
  const deepgramKey = process.env.DEEPGRAM_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (deepgramKey) {
    const audioBuffer = fs.readFileSync(filePath);
    const ext = path.extname(originalName).toLowerCase();
    const mimeMap = {
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.m4a': 'audio/mp4',
      '.ogg': 'audio/ogg',
      '.webm': 'audio/webm',
    };
    const contentType = mimeMap[ext] || 'audio/webm';

    const res = await fetch(
      'https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&diarize=true&utterances=true',
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${deepgramKey}`,
          'Content-Type': contentType,
        },
        body: audioBuffer,
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Deepgram transcription failed (${res.status}): ${errText}`);
    }

    const data = await res.json();
    const utterances = data?.results?.utterances;
    if (Array.isArray(utterances) && utterances.length > 0) {
      return {
        provider: 'deepgram',
        transcript: utterances
          .map((u) => `Speaker ${u.speaker + 1}: ${u.transcript}`)
          .join('\n'),
      };
    }

    const fallbackText =
      data?.results?.channels?.[0]?.alternatives?.[0]?.transcript || '';
    return { provider: 'deepgram', transcript: fallbackText };
  }

  if (openaiKey) {
    const audioBuffer = fs.readFileSync(filePath);
    const blob = new Blob([audioBuffer]);
    const form = new FormData();
    form.append('file', blob, originalName);
    form.append('model', 'whisper-1');

    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openaiKey}` },
      body: form,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI Whisper transcription failed (${res.status}): ${errText}`);
    }

    const data = await res.json();
    return { provider: 'openai-whisper', transcript: data.text || '' };
  }

  throw new Error(
    'No transcription API key configured. Add DEEPGRAM_API_KEY or OPENAI_API_KEY to .env, or paste the transcript text directly.'
  );
}

module.exports = { transcribeAudioFile };
