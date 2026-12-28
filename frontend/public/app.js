let sessions = [];
let activeId = null;
let aiProviderName = 'demo';
let isAiBusy = false;

const SAMPLE_TRANSCRIPT = `BA (Priya): Thanks for joining today! Could you walk us through what you want us to build?
Customer (Rohan): We need a Customer Service & Order Portal for our B2B distributors. Right now they email spreadsheets and it takes 3 days to approve orders.
BA (Priya): Got it. What should distributors see when they log in?
Customer (Rohan): First, a clean dashboard with KPIs — total orders, pending approvals, and approved orders. They should also be able to click a "New Request" button to submit an order with product category, priority, budget amount, and delivery notes.
BA (Priya): And how do your managers approve those requests?
Customer (Rohan): Managers need an Approvals screen with a searchable table, status filters like Pending, Approved, and Rejected, and one-click Approve or Reject buttons. Once approved, the status badge should update immediately.
BA (Priya): Any non-functional or mobile requirements?
Customer (Rohan): It must work smoothly on desktop and mobile browsers, load fast, and keep an audit log of who approved each request.`;

function showToast(message, type = 'info') {
  const el = document.getElementById('toast');
  const styles = {
    info: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
    success: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    error: 'bg-rose-50 text-rose-800 border border-rose-200',
  };
  el.className = `mx-6 mt-4 px-4 py-2.5 rounded-lg text-sm font-medium ${styles[type] || styles.info}`;
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), type === 'error' ? 10000 : 6000);
}

function setLoading(btnId, loading, label) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.disabled = loading;
  btn.innerHTML = loading ? `<span class="spinner"></span> ${label}` : label;
}

async function api(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function init() {
  try {
    const status = await api('/api/status');
    aiProviderName = status.aiProvider || 'demo';
    document.getElementById('badge-bot').textContent =
      status.botProvider === 'attendee'
        ? 'Bot: Attendee.dev Live'
        : status.botProvider === 'recall' || status.botMode === 'live'
        ? 'Bot: Recall.ai Live'
        : 'Bot: Simulated Mode';
    document.getElementById('badge-ai').textContent =
      status.aiProvider === 'demo'
        ? 'AI: Demo Mode'
        : status.aiProvider === 'ollama'
        ? `AI: Local (${status.aiModel || 'Ollama'})`
        : `AI: ${status.aiProvider.toUpperCase()}`;
  } catch (err) {
    console.error(err);
  }
  await loadSessions();
}

async function loadSessions(selectId = null) {
  const data = await api('/api/meetings');
  sessions = data.meetings || [];
  document.getElementById('session-count').textContent = sessions.length;
  renderSessionList();

  const targetId = selectId || activeId || (sessions[0]?.id ?? null);
  if (targetId && sessions.some((s) => s.id === targetId)) {
    selectSession(targetId);
  } else {
    activeId = null;
    document.getElementById('workspace').classList.add('hidden');
    document.getElementById('empty-state').classList.remove('hidden');
  }
}

function renderSessionList() {
  const container = document.getElementById('sessions-list');
  if (sessions.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400">No sessions yet.</p>`;
    return;
  }
  container.innerHTML = sessions
    .map((s) => {
      const active = s.id === activeId;
      return `
        <div onclick="selectSession('${s.id}')" class="cursor-pointer p-3 rounded-xl border text-left transition ${
          active
            ? 'bg-indigo-50/70 border-indigo-300'
            : 'bg-white border-slate-200 hover:bg-slate-50'
        }">
          <div class="flex items-start justify-between gap-2">
            <div class="text-sm font-semibold text-slate-900 truncate">${escapeHtml(s.title)}</div>
            <button onclick="deleteSession(event, '${s.id}')" class="text-xs text-slate-400 hover:text-rose-600" title="Delete">&times;</button>
          </div>
          <div class="text-xs text-slate-500 mt-1 flex items-center justify-between">
            <span>${escapeHtml(s.platform || 'Session')}</span>
            <span class="font-medium">${escapeHtml(s.status || 'draft')}</span>
          </div>
        </div>
      `;
    })
    .join('');
}

function getActiveMeeting() {
  return sessions.find((s) => s.id === activeId) || null;
}

function selectSession(id) {
  activeId = id;
  const m = getActiveMeeting();
  if (!m) return;

  renderSessionList();
  document.getElementById('empty-state').classList.add('hidden');
  document.getElementById('workspace').classList.remove('hidden');

  document.getElementById('ws-title').textContent = m.title;
  document.getElementById('ws-platform').textContent = m.platform || 'Session';
  document.getElementById('ws-status').textContent = m.status || 'draft';
  document.getElementById('ws-url').textContent = m.meetingUrl || 'Manual / Uploaded session';
  document.getElementById('transcript-box').value = m.transcript || '';

  const syncBtn = document.getElementById('btn-sync-bot');
  if (m.botId) syncBtn.classList.remove('hidden');
  else syncBtn.classList.add('hidden');

  renderBrd(m.brd);
  renderPrototype(m.prototypeHtml);
}

function switchWorkspaceTab(tab) {
  ['transcript', 'brd', 'prototype'].forEach((t) => {
    document.getElementById(`ws-tab-${t}`).classList.toggle('hidden', t !== tab);
    document.getElementById(`tab-btn-${t}`).classList.toggle('tab-active', t === tab);
  });
}

async function joinMeetingBot() {
  const title = document.getElementById('input-title').value.trim();
  const meetingUrl = document.getElementById('input-url').value.trim();
  if (!meetingUrl) return showToast('Please paste a Teams or Google Meet URL.', 'error');

  setLoading('btn-join-bot', true, 'Joining...');
  try {
    const res = await api('/api/meetings/join-bot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, meetingUrl }),
    });
    document.getElementById('input-title').value = '';
    document.getElementById('input-url').value = '';
    await loadSessions(res.meeting.id);
    switchWorkspaceTab('transcript');
    showToast(res.botMessage || 'Bot dispatched!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading('btn-join-bot', false, 'Send Bot to Meeting');
  }
}

async function createBlankSession() {
  try {
    const res = await api('/api/meetings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'New Customer Requirement Call' }),
    });
    await loadSessions(res.meeting.id);
    switchWorkspaceTab('transcript');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadSampleCall() {
  try {
    const res = await api('/api/meetings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'B2B Distributor Order & Approval Portal',
        platform: 'Google Meet (Sample)',
        transcript: SAMPLE_TRANSCRIPT,
      }),
    });
    await loadSessions(res.meeting.id);
    switchWorkspaceTab('transcript');
    showToast('Sample call loaded! Click "Generate BRD" next.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function syncBot() {
  if (!activeId) return;
  setLoading('btn-sync-bot', true, 'Syncing...');
  try {
    const res = await api(`/api/meetings/${activeId}/sync-bot`, { method: 'POST' });
    await loadSessions(res.meeting.id);
    showToast(`Bot status: ${res.meeting.status}`, 'info');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading('btn-sync-bot', false, 'Sync Bot Transcript');
  }
}

async function uploadAudio() {
  if (!activeId) return;
  const input = document.getElementById('audio-file');
  if (!input.files[0]) return showToast('Select an audio file first.', 'error');

  const form = new FormData();
  form.append('audio', input.files[0]);

  setLoading('btn-upload-audio', true, 'Transcribing...');
  try {
    const res = await api(`/api/meetings/${activeId}/transcribe-audio`, {
      method: 'POST',
      body: form,
    });
    await loadSessions(res.meeting.id);
    showToast(`Audio transcribed via ${res.provider}!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading('btn-upload-audio', false, 'Transcribe Audio');
  }
}

async function saveTranscript() {
  if (!activeId) return;
  const transcript = document.getElementById('transcript-box').value;
  try {
    const res = await api(`/api/meetings/${activeId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript }),
    });
    await loadSessions(res.meeting.id);
    showToast('Transcript saved.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function generateBrd() {
  if (!activeId || isAiBusy) return;
  const transcript = document.getElementById('transcript-box').value;
  isAiBusy = true;
  setLoading('btn-gen-brd', true, 'Generating BRD...');
  if (aiProviderName === 'ollama') {
    showToast('Generating BRD with local Qwen model (usually 20–45s)...', 'info');
  }
  try {
    const res = await api(`/api/meetings/${activeId}/generate-brd`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript }),
    });
    await loadSessions(res.meeting.id);
    switchWorkspaceTab('brd');
    showToast(`BRD generated (${res.provider}). Review it and click Prototype!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    isAiBusy = false;
    setLoading('btn-gen-brd', false, 'Generate BRD');
  }
}

function renderBrd(brd) {
  const empty = document.getElementById('brd-empty');
  const content = document.getElementById('brd-content');
  if (!brd) {
    empty.classList.remove('hidden');
    content.classList.add('hidden');
    return;
  }
  empty.classList.add('hidden');
  content.classList.remove('hidden');
  document.getElementById('brd-json-editor').value = JSON.stringify(brd, null, 2);

  const pretty = document.getElementById('brd-pretty');
  pretty.innerHTML = `
    <div class="border-b border-slate-200 pb-4">
      <div class="text-xs font-semibold uppercase tracking-wider text-indigo-600">Business Requirements Document v${escapeHtml(brd.version || '1.0')}</div>
      <h3 class="text-xl font-bold text-slate-900 mt-1">${escapeHtml(brd.projectTitle || '')}</h3>
      <p class="text-sm text-slate-600 mt-2">${escapeHtml(brd.executiveSummary || '')}</p>
    </div>

    <div>
      <h4 class="text-sm font-bold text-slate-800 mb-2">Business Objectives</h4>
      <ul class="list-disc pl-5 text-sm text-slate-600 space-y-1">
        ${(brd.businessObjectives || []).map((o) => `<li>${escapeHtml(o)}</li>`).join('')}
      </ul>
    </div>

    <div>
      <h4 class="text-sm font-bold text-slate-800 mb-2">User Roles</h4>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        ${(brd.userRoles || [])
          .map(
            (r) => `<div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div class="text-sm font-semibold text-slate-900">${escapeHtml(r.role)}</div>
              <div class="text-xs text-slate-600 mt-1">${escapeHtml(r.description)}</div>
            </div>`
          )
          .join('')}
      </div>
    </div>

    <div>
      <h4 class="text-sm font-bold text-slate-800 mb-2">Functional Requirements</h4>
      <div class="space-y-2.5">
        ${(brd.functionalRequirements || [])
          .map(
            (f) => `<div class="p-3.5 rounded-lg border border-slate-200">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold text-slate-900">${escapeHtml(f.id)} — ${escapeHtml(f.title)}</span>
                <span class="text-xs font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">${escapeHtml(f.priority || 'Medium')}</span>
              </div>
              <p class="text-xs text-slate-600 mt-1">${escapeHtml(f.description)}</p>
              <p class="text-xs text-slate-500 mt-1"><strong>Acceptance Criteria:</strong> ${escapeHtml(f.acceptanceCriteria || '')}</p>
            </div>`
          )
          .join('')}
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <h4 class="text-sm font-bold text-slate-800 mb-2">Screens &amp; Modules</h4>
        <ul class="space-y-1.5 text-xs text-slate-600">
          ${(brd.screens || []).map((s) => `<li><strong>${escapeHtml(s.name)}:</strong> ${escapeHtml(s.purpose)}</li>`).join('')}
        </ul>
      </div>
      <div>
        <h4 class="text-sm font-bold text-slate-800 mb-2">Open Questions</h4>
        <ul class="list-disc pl-5 space-y-1 text-xs text-slate-600">
          ${(brd.openQuestions || []).map((q) => `<li>${escapeHtml(q)}</li>`).join('')}
        </ul>
      </div>
    </div>
  `;
}

function toggleBrdJson() {
  document.getElementById('brd-json-wrap').classList.toggle('hidden');
}

async function saveBrdJson() {
  if (!activeId) return;
  try {
    const parsed = JSON.parse(document.getElementById('brd-json-editor').value);
    const res = await api(`/api/meetings/${activeId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brd: parsed }),
    });
    await loadSessions(res.meeting.id);
    document.getElementById('brd-json-wrap').classList.add('hidden');
    showToast('BRD updated.', 'success');
  } catch (err) {
    showToast(`Invalid JSON: ${err.message}`, 'error');
  }
}

function exportBrd() {
  if (!activeId) return;
  window.location.href = `/api/meetings/${activeId}/export-brd`;
}

async function generatePrototype() {
  if (!activeId || isAiBusy) return;
  isAiBusy = true;
  setLoading('btn-gen-proto', true, 'Building UI...');
  setLoading('btn-gen-proto-brd', true, 'Building UI...');
  if (aiProviderName === 'ollama') {
    showToast('Building interactive prototype with local Qwen model (usually 25–50s)...', 'info');
  }
  try {
    const res = await api(`/api/meetings/${activeId}/generate-prototype`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await loadSessions(res.meeting.id);
    switchWorkspaceTab('prototype');
    showToast(`Interactive prototype ready (${res.provider})!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    isAiBusy = false;
    setLoading('btn-gen-proto', false, 'Prototype');
    setLoading('btn-gen-proto-brd', false, 'Build Prototype →');
  }
}

function renderPrototype(html) {
  const empty = document.getElementById('proto-empty');
  const stage = document.getElementById('proto-stage');
  if (!html) {
    empty.classList.remove('hidden');
    stage.classList.add('hidden');
    return;
  }
  empty.classList.add('hidden');
  stage.classList.remove('hidden');
  document.getElementById('prototype-frame').srcdoc = html;
}

function setViewport(width) {
  document.getElementById('prototype-frame').style.width = width;
}

function downloadPrototypeHtml() {
  const m = getActiveMeeting();
  if (!m?.prototypeHtml) return;
  const blob = new Blob([m.prototypeHtml], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(m.title || 'prototype').replace(/[^a-z0-9-_]+/gi, '_')}.html`;
  a.click();
}

function openPrototypeNewTab() {
  const m = getActiveMeeting();
  if (!m?.prototypeHtml) return;
  const blob = new Blob([m.prototypeHtml], { type: 'text/html' });
  window.open(URL.createObjectURL(blob), '_blank');
}

async function refinePrototype(e) {
  e.preventDefault();
  if (!activeId) return;
  const input = document.getElementById('refine-input');
  const instruction = input.value.trim();
  if (!instruction) return;

  setLoading('btn-refine', true, 'Updating...');
  try {
    const res = await api(`/api/meetings/${activeId}/refine-prototype`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction }),
    });
    input.value = '';
    await loadSessions(res.meeting.id);
    showToast('Prototype updated!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading('btn-refine', false, 'Update Prototype');
  }
}

async function deleteSession(e, id) {
  e.stopPropagation();
  if (!confirm('Delete this session?')) return;
  await api(`/api/meetings/${id}`, { method: 'DELETE' });
  if (activeId === id) activeId = null;
  await loadSessions();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

init();
