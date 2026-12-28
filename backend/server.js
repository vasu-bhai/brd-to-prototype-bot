const path = require('path');
const fs = require('fs');

// Load .env from project root (or backend folder fallback)
const rootEnv = path.resolve(__dirname, '..', '.env');
const localEnv = path.resolve(__dirname, '.env');
require('dotenv').config({ path: fs.existsSync(rootEnv) ? rootEnv : localEnv });

const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// API routes
app.use('/api', apiRoutes);

// Serve frontend SPA
const publicDir = path.resolve(__dirname, '..', 'frontend', 'public');
app.use(express.static(publicDir));

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    const aiProvider = process.env.GEMINI_API_KEY
      ? 'Gemini'
      : process.env.OPENAI_API_KEY
      ? 'OpenAI'
      : process.env.ANTHROPIC_API_KEY
      ? 'Anthropic Claude'
      : process.env.OLLAMA_MODEL
      ? `Ollama Local (${process.env.OLLAMA_MODEL})`
      : 'Demo Mode (no AI key set)';

    const botProvider = process.env.ATTENDEE_API_KEY
      ? 'Attendee.dev Live'
      : process.env.RECALL_API_KEY
      ? 'Recall.ai Live'
      : 'Simulated Bot (add ATTENDEE_API_KEY or RECALL_API_KEY for live Teams/Meet/Zoom)';

    console.log('====================================================');
    console.log(`  Meeting-to-BRD & Prototype Bot running on:`);
    console.log(`  http://localhost:${PORT}`);
    console.log(`  AI Engine  : ${aiProvider}`);
    console.log(`  Meeting Bot: ${botProvider}`);
    console.log('====================================================');
  });
}

module.exports = app;
