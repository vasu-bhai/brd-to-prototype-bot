/**
 * Optional Self-Hosted Meeting Bot Starter (Playwright)
 * Usage: node joinMeeting.js "<meeting_url>" "<bot_name>"
 *
 * Note: For production reliability across Teams & Google Meet UI updates,
 * Recall.ai (configured in backend/.env) is recommended. Use this worker
 * if you want to build a fully self-hosted headless Chromium audio bot.
 */
const { chromium } = require('playwright');

async function main() {
  const meetingUrl = process.argv[2];
  const botName = process.argv[3] || 'Requirement Assistant Bot';

  if (!meetingUrl) {
    console.error('Usage: node joinMeeting.js "<meeting_url>" "[bot_name]"');
    process.exit(1);
  }

  console.log(`Launching browser to join: ${meetingUrl} as "${botName}"`);
  const browser = await chromium.launch({
    headless: false, // Switch to true inside Docker + Xvfb + PulseAudio
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--disable-blink-features=AutomationControlled',
    ],
  });

  const context = await browser.newContext({
    permissions: ['microphone', 'camera'],
  });
  const page = await context.newPage();

  await page.goto(meetingUrl, { waitUntil: 'domcontentloaded' });
  console.log('Opened meeting link. Attempting guest join...');

  if (meetingUrl.includes('meet.google.com')) {
    const nameInput = page.locator('input[placeholder*="name" i], input[aria-label*="name" i]').first();
    if (await nameInput.isVisible({ timeout: 10000 }).catch(() => false)) {
      await nameInput.fill(botName);
    }
    const joinBtn = page.locator('button:has-text("Ask to join"), button:has-text("Join now")').first();
    if (await joinBtn.isVisible({ timeout: 10000 }).catch(() => false)) {
      await joinBtn.click();
      console.log('Clicked Google Meet join button. Waiting for host admission...');
    }
  } else if (meetingUrl.includes('teams.microsoft.com') || meetingUrl.includes('teams.live.com')) {
    const webBtn = page.locator('button:has-text("Continue on this browser")').first();
    if (await webBtn.isVisible({ timeout: 8000 }).catch(() => false)) {
      await webBtn.click();
    }
    const nameInput = page.locator('input[placeholder*="name" i]').first();
    if (await nameInput.isVisible({ timeout: 10000 }).catch(() => false)) {
      await nameInput.fill(botName);
    }
    const joinBtn = page.locator('button:has-text("Join now")').first();
    if (await joinBtn.isVisible({ timeout: 10000 }).catch(() => false)) {
      await joinBtn.click();
      console.log('Clicked Teams Join button.');
    }
  }

  console.log('Bot is active. Press Ctrl+C to leave the meeting.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
