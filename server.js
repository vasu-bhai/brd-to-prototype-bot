const path = require('path');
const fs = require('fs');

// Load .env from project root (or backend folder fallback)
const rootEnv = path.resolve(__dirname, '.env');
const localEnv = path.resolve(__dirname, 'backend', '.env');
require('dotenv').config({ path: fs.existsSync(rootEnv) ? rootEnv : localEnv });

const express = require('express');
const cors = require('cors');
const apiRoutes = require('./backend/routes/api');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// API routes
app.use('/api', apiRoutes);

// Serve frontend SPA
const publicDir = path.resolve(__dirname, 'frontend', 'public');
app.use(express.static(publicDir));

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Meeting-to-BRD & Prototype Bot running on http://localhost:${PORT}`);
  });
}

module.exports = app;
