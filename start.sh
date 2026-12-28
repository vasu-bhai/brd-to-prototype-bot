#!/usr/bin/env bash
set -e

echo "==================================================="
echo "  Meeting-to-BRD & Live Prototype Bot"
echo "==================================================="

if [ ! -f ".env" ]; then
  echo "Creating .env from .env.example..."
  cp .env.example .env
fi

cd backend
if [ ! -d "node_modules" ]; then
  echo "Installing backend dependencies..."
  npm install
fi

echo ""
echo "Starting server at http://localhost:4000 ..."
npm start
