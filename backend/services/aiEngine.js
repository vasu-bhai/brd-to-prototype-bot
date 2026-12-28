/**
 * AI Engine for:
 *  1) Transcript -> Structured BRD JSON
 *  2) BRD JSON -> Self-contained interactive HTML/Tailwind/JS UI Prototype
 *  3) Iterative Prototype Refinement
 *
 * Supports Gemini, OpenAI, and Anthropic Claude automatically based on .env.
 * Falls back to a rich Demo Mode when no API key is configured.
 */

function getActiveProvider() {
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OLLAMA_MODEL) return 'ollama';
  return 'demo';
}

function getActiveModel() {
  const provider = getActiveProvider();
  if (provider === 'gemini') return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (provider === 'openai') return process.env.OPENAI_MODEL || 'gpt-4o';
  if (provider === 'anthropic') return process.env.ANTHROPIC_MODEL || 'claude-3-7-sonnet-latest';
  if (provider === 'ollama') return process.env.OLLAMA_MODEL;
  return 'demo';
}

async function callLLM({ systemPrompt, userPrompt, expectJson = false, maxTokens = 0 }) {
  const provider = getActiveProvider();

  if (provider === 'gemini') {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: expectJson ? 0.2 : 0.4,
        ...(expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Gemini API error (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  if (provider === 'openai') {
    const model = process.env.OPENAI_MODEL || 'gpt-4o';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: expectJson ? 0.2 : 0.4,
        ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI API error (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || '';
  }

  if (provider === 'anthropic') {
    const model = process.env.ANTHROPIC_MODEL || 'claude-3-7-sonnet-latest';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) {
      throw new Error(`Anthropic API error (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data?.content?.[0]?.text || '';
  }

  if (provider === 'ollama') {
    const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const model = process.env.OLLAMA_MODEL;
    let res;
    try {
      res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          ...(expectJson ? { format: 'json' } : {}),
          options: {
            temperature: expectJson ? 0.2 : 0.4,
            num_ctx: 4096,
            num_predict: maxTokens || (expectJson ? 1200 : 3000),
          },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
    } catch (err) {
      throw new Error(`Could not connect to Ollama at ${baseUrl}. Make sure Ollama is running. (${err.message})`);
    }
    if (!res.ok) {
      throw new Error(`Ollama API error (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data?.message?.content || '';
  }

  return null;
}

function extractJson(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI response did not contain valid JSON.');
  }
}

function extractHtml(text) {
  let html = text;
  const match = text.match(/```html\s*([\s\S]*?)```/i);
  if (match) {
    html = match[1].trim();
  } else {
    const docIdx = text.search(/<!doctype html|<html/i);
    if (docIdx >= 0) html = text.slice(docIdx).trim();
    else html = text.trim();
  }
  // Fix common small-model mistake: Tailwind CDN placed in <link> instead of <script>
  html = html.replace(
    /<link[^>]*href=["']https:\/\/cdn\.tailwindcss\.com[^"']*["'][^>]*>/gi,
    '<script src="https://cdn.tailwindcss.com"></script>'
  );
  return html;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderLocalPrototypeHtml(brd, spec) {
  const title = brd?.projectTitle || spec?.appName || 'Interactive Portal';
  const summary = brd?.executiveSummary || spec?.tagline || '';
  const accent = /^#[0-9a-f]{6}$/i.test(spec?.accentColor || '') ? spec.accentColor : '#4f46e5';
  const entity = spec?.entityName || 'Record';
  const statuses = Array.isArray(spec?.statuses) && spec.statuses.length >= 2
    ? spec.statuses.map(String).slice(0, 4)
    : ['Pending', 'In Progress', 'Completed'];
  const columns = Array.isArray(spec?.columns) && spec.columns.length > 0
    ? spec.columns
        .filter((c) => c && c.key && c.label)
        .slice(0, 5)
        .map((c) => ({ key: String(c.key).replace(/[^a-zA-Z0-9_]/g, ''), label: String(c.label) }))
    : [
        { key: 'title', label: `${entity} Name` },
        { key: 'owner', label: 'Owner' },
        { key: 'priority', label: 'Priority' },
      ];
  if (columns.length === 0) {
    columns.push({ key: 'title', label: `${entity} Name` });
  }
  const formFields = Array.isArray(spec?.formFields) && spec.formFields.length > 0
    ? spec.formFields
        .filter((f) => f && f.key && f.label)
        .slice(0, 6)
        .map((f) => ({
          key: String(f.key).replace(/[^a-zA-Z0-9_]/g, ''),
          label: String(f.label),
          type: ['text', 'number', 'date', 'select'].includes(f.type) ? f.type : 'text',
          options: Array.isArray(f.options) ? f.options.map(String) : [],
        }))
    : columns.map((c) => ({ key: c.key, label: c.label, type: 'text', options: [] }));
  const sampleRows = Array.isArray(spec?.sampleRows) && spec.sampleRows.length > 0
    ? spec.sampleRows.slice(0, 8).map((r, i) => ({
        id: r.id ? String(r.id) : `${entity.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'R')}-${101 + i}`,
        status: statuses.includes(r.status) ? r.status : statuses[i % statuses.length],
        ...columns.reduce((acc, col) => {
          acc[col.key] = r[col.key] !== undefined && r[col.key] !== null ? String(r[col.key]) : '-';
          return acc;
        }, {}),
      }))
    : (brd?.functionalRequirements || []).slice(0, 4).map((fr, i) => {
        const base = {
          id: fr.id || `${entity.slice(0, 3).toUpperCase()}-${101 + i}`,
          status: statuses[i % statuses.length],
        };
        columns.forEach((col, ci) => {
          base[col.key] = ci === 0 ? fr.title : ci === 1 ? fr.priority || 'High' : 'Sample';
        });
        return base;
      });
  const screens = Array.isArray(brd?.screens) && brd.screens.length > 0 ? brd.screens : [];
  const nav = {
    dashboard: screens[0]?.name || 'Dashboard',
    records: screens[1]?.name || `${entity} List`,
    create: screens[2]?.name || `+ New ${entity}`,
    settings: screens[3]?.name || 'Settings & Roles',
  };
  const roles = Array.isArray(brd?.userRoles) ? brd.userRoles : [];
  const questions = Array.isArray(brd?.openQuestions) ? brd.openQuestions : [];
  const primaryAction = spec?.primaryAction || `Advance Status`;

  const payload = JSON.stringify({
    title,
    summary,
    entity,
    statuses,
    columns,
    formFields,
    rows: sampleRows,
    roles,
    questions,
    nav,
    primaryAction,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f1f5f9;
    --surface: #ffffff;
    --surface-alt: #f8fafc;
    --border: #e2e8f0;
    --text: #0f172a;
    --muted: #64748b;
    --accent: ${accent};
    --sidebar: #0f172a;
    --radius: 12px;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); font-size: 14px; }
  .app { display: flex; min-height: 100vh; }
  .sidebar { width: 248px; background: var(--sidebar); color: #cbd5e1; display: flex; flex-direction: column; flex-shrink: 0; transition: transform .2s ease; z-index: 40; }
  .brand { padding: 20px 18px; border-bottom: 1px solid rgba(148,163,184,0.16); display: flex; align-items: center; gap: 10px; }
  .logo { width: 34px; height: 34px; border-radius: 9px; background: var(--accent); color: #fff; font-weight: 800; display: grid; place-items: center; flex-shrink: 0; }
  .brand-name { font-size: 14px; font-weight: 700; color: #fff; line-height: 1.2; }
  .brand-sub { font-size: 11px; color: #94a3b8; }
  .nav { padding: 14px 10px; flex: 1; display: flex; flex-direction: column; gap: 4px; }
  .nav-btn { border: 0; background: transparent; color: #cbd5e1; padding: 10px 12px; border-radius: 8px; text-align: left; font-size: 13px; font-weight: 500; cursor: pointer; display: flex; justify-content: space-between; align-items: center; }
  .nav-btn:hover { background: rgba(255,255,255,0.08); color: #fff; }
  .nav-btn.active { background: var(--accent); color: #fff; font-weight: 600; }
  .nav-pill { font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: rgba(255,255,255,0.18); color: #fff; }
  .sidebar-foot { padding: 14px; border-top: 1px solid rgba(148,163,184,0.16); font-size: 11px; color: #94a3b8; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .topbar { background: var(--surface); border-bottom: 1px solid var(--border); padding: 14px 22px; display: flex; align-items: center; justify-content: space-between; gap: 12px; position: sticky; top: 0; z-index: 20; }
  .topbar-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .menu-btn { display: none; border: 1px solid var(--border); background: #fff; border-radius: 8px; padding: 6px 10px; cursor: pointer; }
  h1 { font-size: 18px; margin: 0; }
  .sub { font-size: 12px; color: var(--muted); margin: 2px 0 0; }
  .content { padding: 20px 22px 40px; max-width: 1280px; width: 100%; }
  .screen { display: none; }
  .screen.active { display: block; }
  .btn { border: 1px solid transparent; border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .btn-primary { background: var(--accent); color: #fff; }
  .btn-primary:hover { filter: brightness(0.92); }
  .btn-secondary { background: #fff; color: var(--text); border-color: var(--border); }
  .btn-secondary:hover { background: var(--surface-alt); }
  .btn-danger { background: #fef2f2; color: #dc2626; border-color: #fecaca; }
  .btn-xs { padding: 4px 9px; font-size: 12px; border-radius: 6px; }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
  .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; }
  .kpi-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
  .kpi-val { font-size: 28px; font-weight: 800; margin-top: 6px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; margin-bottom: 16px; }
  .card-head { padding: 13px 16px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .card-title { font-size: 14px; font-weight: 700; margin: 0; }
  .card-body { padding: 16px; }
  .toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .pills { display: flex; gap: 6px; flex-wrap: wrap; }
  .pill { border: 1px solid var(--border); background: #fff; color: var(--muted); padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .pill.active { background: #eef2ff; color: var(--accent); border-color: #c7d2fe; }
  .input, .select { border: 1px solid var(--border); border-radius: 8px; padding: 8px 11px; font-size: 13px; background: #fff; color: var(--text); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--muted); background: var(--surface-alt); border-bottom: 1px solid var(--border); }
  td { padding: 10px 12px; border-bottom: 1px solid var(--border); }
  tr:last-child td { border-bottom: 0; }
  .mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
  .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .b0 { background: #fffbeb; color: #b45309; }
  .b1 { background: #eef2ff; color: #4338ca; }
  .b2 { background: #ecfdf5; color: #047857; }
  .b3 { background: #f0f9ff; color: #0369a1; }
  .form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .field label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 4px; color: #334155; }
  .field .input, .field .select { width: 100%; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .audit-item { padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
  .audit-item:last-child { border-bottom: 0; }
  .audit-meta { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .toast { position: fixed; right: 18px; bottom: 18px; background: #0f172a; color: #fff; padding: 10px 15px; border-radius: 10px; font-size: 13px; opacity: 0; transform: translateY(10px); transition: all .2s; pointer-events: none; z-index: 60; }
  .toast.show { opacity: 1; transform: translateY(0); }
  @media (max-width: 960px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .grid-2, .form-grid { grid-template-columns: 1fr; } }
  @media (max-width: 720px) { .sidebar { position: fixed; inset: 0 auto 0 0; transform: translateX(-100%); } .sidebar.open { transform: translateX(0); } .menu-btn { display: inline-flex; } }
</style>
</head>
<body>
<div class="app">
  <aside class="sidebar" id="sidebar">
    <div class="brand">
      <div class="logo" id="brand-logo">P</div>
      <div>
        <div class="brand-name" id="brand-name"></div>
        <div class="brand-sub">Interactive Prototype</div>
      </div>
    </div>
    <nav class="nav">
      <button class="nav-btn active" data-screen="dashboard" onclick="go('dashboard')"><span id="nav-dashboard"></span></button>
      <button class="nav-btn" data-screen="records" onclick="go('records')"><span id="nav-records"></span><span class="nav-pill" id="nav-count">0</span></button>
      <button class="nav-btn" data-screen="create" onclick="go('create')"><span id="nav-create"></span></button>
      <button class="nav-btn" data-screen="settings" onclick="go('settings')"><span id="nav-settings"></span></button>
    </nav>
    <div class="sidebar-foot">Generated locally by Ollama (qwen2.5-coder:3b)</div>
  </aside>

  <div class="main">
    <header class="topbar">
      <div class="topbar-left">
        <button class="menu-btn" onclick="document.getElementById('sidebar').classList.toggle('open')">&#9776;</button>
        <div>
          <h1 id="page-title"></h1>
          <p class="sub" id="page-sub"></p>
        </div>
      </div>
      <button class="btn btn-primary" onclick="go('create')" id="top-cta"></button>
    </header>

    <main class="content">
      <section class="screen active" id="screen-dashboard">
        <div class="kpis" id="kpi-grid"></div>
        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h2 class="card-title" id="dash-list-title"></h2>
              <button class="btn btn-secondary btn-xs" onclick="go('records')">View All &rarr;</button>
            </div>
            <div class="table-wrap"><table><thead id="dash-thead"></thead><tbody id="dash-tbody"></tbody></table></div>
          </div>
          <div class="card">
            <div class="card-head"><h2 class="card-title">Live Activity &amp; Audit Log</h2></div>
            <div class="card-body" id="audit-feed"></div>
          </div>
        </div>
      </section>

      <section class="screen" id="screen-records">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title" id="records-title"></h2>
            <button class="btn btn-primary btn-xs" onclick="go('create')" id="records-cta"></button>
          </div>
          <div class="card-body">
            <div class="toolbar">
              <div class="pills" id="status-pills"></div>
              <input class="input" id="search-box" type="search" placeholder="Search records..." oninput="renderRecords()" style="min-width:220px;" />
            </div>
            <div class="table-wrap"><table><thead id="rec-thead"></thead><tbody id="rec-tbody"></tbody></table></div>
          </div>
        </div>
      </section>

      <section class="screen" id="screen-create">
        <div class="card">
          <div class="card-head"><h2 class="card-title" id="create-title"></h2></div>
          <div class="card-body">
            <form onsubmit="addRecord(event)">
              <div class="form-grid" id="dynamic-form"></div>
              <div style="margin-top:16px; display:flex; gap:8px;">
                <button type="submit" class="btn btn-primary" id="submit-btn"></button>
                <button type="button" class="btn btn-secondary" onclick="go('records')">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      </section>

      <section class="screen" id="screen-settings">
        <div class="grid-2">
          <div class="card">
            <div class="card-head"><h2 class="card-title">User Roles (from BRD)</h2></div>
            <div class="card-body" id="roles-list"></div>
          </div>
          <div class="card">
            <div class="card-head"><h2 class="card-title">Open Questions (from BRD)</h2></div>
            <div class="card-body" id="questions-list"></div>
          </div>
        </div>
      </section>
    </main>
  </div>
</div>
<div class="toast" id="toast"></div>
<script>
  const DATA = ${payload};
  let statusFilter = 'ALL';
  let nextNum = DATA.rows.length + 101;
  const audit = [{ ts: new Date().toLocaleTimeString(), text: 'Loaded prototype with ' + DATA.rows.length + ' sample ' + DATA.entity + ' records.' }];

  function esc(v) { return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function statusClass(s) { const i = DATA.statuses.indexOf(s); return 'b' + ((i >= 0 ? i : 0) % 4); }
  function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(window.__t); window.__t = setTimeout(()=>t.classList.remove('show'), 2600); }
  function logAudit(text) { audit.unshift({ ts: new Date().toLocaleTimeString(), text }); }

  function go(name) {
    document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === 'screen-' + name));
    document.querySelectorAll('.nav-btn').forEach(el => el.classList.toggle('active', el.dataset.screen === name));
    document.getElementById('page-title').textContent = DATA.nav[name] || name;
    document.getElementById('sidebar').classList.remove('open');
    renderAll();
  }

  function advanceStatus(id) {
    const row = DATA.rows.find(r => r.id === id);
    if (!row) return;
    const idx = DATA.statuses.indexOf(row.status);
    const next = DATA.statuses[(idx + 1) % DATA.statuses.length];
    const prev = row.status;
    row.status = next;
    logAudit(row.id + ' changed: ' + prev + ' → ' + next);
    toast(row.id + ' updated to ' + next);
    renderAll();
  }

  function removeRow(id) {
    DATA.rows = DATA.rows.filter(r => r.id !== id);
    logAudit('Removed ' + id);
    toast('Removed ' + id);
    renderAll();
  }

  function setFilter(f) { statusFilter = f; renderRecords(); }

  function renderKpis() {
    const cards = [{ label: 'Total ' + DATA.entity + 's', val: DATA.rows.length }];
    DATA.statuses.slice(0, 3).forEach(st => {
      cards.push({ label: st, val: DATA.rows.filter(r => r.status === st).length });
    });
    document.getElementById('kpi-grid').innerHTML = cards.map(c => '<div class="kpi"><div class="kpi-label">' + esc(c.label) + '</div><div class="kpi-val">' + c.val + '</div></div>').join('');
    document.getElementById('nav-count').textContent = DATA.rows.length;
  }

  function renderTableHeaders(elId) {
    document.getElementById(elId).innerHTML = '<tr><th>ID</th>' + DATA.columns.map(c => '<th>' + esc(c.label) + '</th>').join('') + '<th>Status</th><th>Actions</th></tr>';
  }

  function rowHtml(r) {
    return '<tr><td class="mono"><strong>' + esc(r.id) + '</strong></td>' +
      DATA.columns.map(c => '<td>' + esc(r[c.key] ?? '-') + '</td>').join('') +
      '<td><span class="badge ' + statusClass(r.status) + '">' + esc(r.status) + '</span></td>' +
      '<td style="display:flex;gap:6px;"><button class="btn btn-primary btn-xs" onclick="advanceStatus(\\'' + esc(r.id) + '\\')">' + esc(DATA.primaryAction) + '</button>' +
      '<button class="btn btn-danger btn-xs" onclick="removeRow(\\'' + esc(r.id) + '\\')">&times;</button></td></tr>';
  }

  function renderDashboard() {
    renderKpis();
    renderTableHeaders('dash-thead');
    document.getElementById('dash-tbody').innerHTML = DATA.rows.slice(0, 5).map(rowHtml).join('') || '<tr><td colspan="9">No records yet.</td></tr>';
    document.getElementById('audit-feed').innerHTML = audit.slice(0, 6).map(a => '<div class="audit-item"><div>' + esc(a.text) + '</div><div class="audit-meta">' + esc(a.ts) + '</div></div>').join('');
  }

  function renderRecords() {
    const counts = { ALL: DATA.rows.length };
    DATA.statuses.forEach(s => { counts[s] = DATA.rows.filter(r => r.status === s).length; });
    document.getElementById('status-pills').innerHTML = ['ALL', ...DATA.statuses].map(s =>
      '<button class="pill ' + (statusFilter === s ? 'active' : '') + '" onclick="setFilter(\\'' + esc(s) + '\\')">' + (s === 'ALL' ? 'All' : esc(s)) + ' (' + counts[s] + ')</button>'
    ).join('');
    const q = (document.getElementById('search-box').value || '').toLowerCase().trim();
    const filtered = DATA.rows.filter(r => {
      const mS = statusFilter === 'ALL' || r.status === statusFilter;
      const mQ = !q || JSON.stringify(r).toLowerCase().includes(q);
      return mS && mQ;
    });
    renderTableHeaders('rec-thead');
    document.getElementById('rec-tbody').innerHTML = filtered.map(rowHtml).join('') || '<tr><td colspan="9">No matching records.</td></tr>';
  }

  function renderForm() {
    document.getElementById('dynamic-form').innerHTML = DATA.formFields.map(f => {
      if (f.type === 'select' && f.options.length > 0) {
        return '<div class="field"><label>' + esc(f.label) + '</label><select class="select" name="' + esc(f.key) + '">' + f.options.map(o => '<option value="' + esc(o) + '">' + esc(o) + '</option>').join('') + '</select></div>';
      }
      return '<div class="field"><label>' + esc(f.label) + '</label><input class="input" type="' + esc(f.type) + '" name="' + esc(f.key) + '" required placeholder="Enter ' + esc(f.label) + '" /></div>';
    }).join('');
  }

  function addRecord(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    const prefix = DATA.entity.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'R') || 'ID';
    const rec = { id: prefix + '-' + nextNum++, status: DATA.statuses[0] };
    DATA.columns.forEach(c => { rec[c.key] = fd.get(c.key) || '-'; });
    DATA.formFields.forEach(f => { rec[f.key] = fd.get(f.key) || rec[f.key] || '-'; });
    DATA.rows.unshift(rec);
    logAudit('Created ' + rec.id + ' (' + rec.status + ')');
    e.target.reset();
    toast('Created ' + rec.id);
    go('records');
  }

  function renderSettings() {
    document.getElementById('roles-list').innerHTML = (DATA.roles || []).map(r => '<div class="audit-item"><strong>' + esc(r.role) + '</strong><div class="audit-meta">' + esc(r.description) + '</div></div>').join('') || '<div class="audit-meta">No roles specified.</div>';
    document.getElementById('questions-list').innerHTML = (DATA.questions || []).map(q => '<div class="audit-item">' + esc(q) + '</div>').join('') || '<div class="audit-meta">No open questions.</div>';
  }

  function init() {
    document.getElementById('brand-name').textContent = DATA.title;
    document.getElementById('brand-logo').textContent = DATA.title.slice(0, 2).toUpperCase();
    document.getElementById('page-title').textContent = DATA.nav.dashboard;
    document.getElementById('page-sub').textContent = DATA.summary;
    document.getElementById('top-cta').textContent = '+ New ' + DATA.entity;
    document.getElementById('records-cta').textContent = '+ New ' + DATA.entity;
    document.getElementById('dash-list-title').textContent = 'Recent ' + DATA.entity + 's';
    document.getElementById('records-title').textContent = DATA.nav.records;
    document.getElementById('create-title').textContent = 'Create New ' + DATA.entity;
    document.getElementById('submit-btn').textContent = 'Create ' + DATA.entity;
    Object.keys(DATA.nav).forEach(k => { const el = document.getElementById('nav-' + k); if (el) el.textContent = DATA.nav[k]; });
    renderForm();
    renderSettings();
    renderAll();
  }

  function renderAll() { renderDashboard(); renderRecords(); }
  init();
</script>
</body>
</html>`;
}

function buildDemoBrd(title, transcript) {
  const snippet = (transcript || '').slice(0, 180).replace(/\s+/g, ' ').trim();
  return {
    projectTitle: title || 'Customer Order & Approval Portal',
    version: '1.0',
    executiveSummary:
      'A centralized web portal enabling customers to submit purchase/service requests, track real-time approval status, upload supporting documents, and receive automated status notifications. ' +
      (snippet ? `(Derived from call notes: "${snippet}...")` : ''),
    businessObjectives: [
      'Reduce manual email and spreadsheet back-and-forth during order intake by 60%.',
      'Give customers real-time visibility into request status and approval stages.',
      'Provide managers with one-click approve/reject controls and an audit trail.',
    ],
    userRoles: [
      {
        role: 'Customer',
        description: 'Submits new requests, attaches files, and tracks live status.',
      },
      {
        role: 'Operations Manager',
        description: 'Reviews incoming requests, approves or rejects with comments, and monitors SLA metrics.',
      },
      {
        role: 'System Admin',
        description: 'Manages users, approval thresholds, and notification rules.',
      },
    ],
    functionalRequirements: [
      {
        id: 'FR-01',
        title: 'Dashboard & Live KPI Summary',
        priority: 'High',
        description: 'Display total requests, pending approvals, approved orders, and average turnaround time.',
        acceptanceCriteria: 'KPI cards update immediately when a request is created or approved.',
      },
      {
        id: 'FR-02',
        title: 'New Request Submission Form',
        priority: 'High',
        description: 'Allow customers to submit a request with category, priority, budget amount, due date, and notes.',
        acceptanceCriteria: 'Submitting a valid form adds the request to the live list with Pending status.',
      },
      {
        id: 'FR-03',
        title: 'Approval Queue & Status Workflow',
        priority: 'High',
        description: 'Managers can filter by status, inspect request details, and click Approve or Reject.',
        acceptanceCriteria: 'Status changes reflect immediately with timestamp and reviewer note.',
      },
      {
        id: 'FR-04',
        title: 'Search, Filters & Export',
        priority: 'Medium',
        description: 'Filter requests by status, priority, or keyword search.',
        acceptanceCriteria: 'Table updates instantaneously on typing or changing filter pills.',
      },
    ],
    nonFunctionalRequirements: [
      'Responsive layout usable on desktop and mobile browsers.',
      'Page load time under 2 seconds for lists up to 1,000 records.',
      'Role-based access control and full audit logging of approvals.',
    ],
    screens: [
      { name: 'Overview Dashboard', purpose: 'KPI cards, recent activity, and quick-create button' },
      { name: 'Requests & Approvals', purpose: 'Searchable table with status filter and Approve/Reject actions' },
      { name: 'New Request Form', purpose: 'Guided intake form with validation' },
      { name: 'Settings & Roles', purpose: 'Configure approval thresholds and email alerts' },
    ],
    openQuestions: [
      'Should requests above a certain dollar amount require two-level approval?',
      'Which ERP or CRM system should approved requests sync with?',
      'Do customers need SSO login or email/password authentication?',
    ],
  };
}

function buildDemoPrototypeHtml(brd) {
  const title = (brd?.projectTitle || 'Customer Portal Prototype').replace(/</g, '&lt;');
  const summary = (brd?.executiveSummary || '').replace(/</g, '&lt;');
  const reqs = Array.isArray(brd?.functionalRequirements) ? brd.functionalRequirements : [];
  const screens = Array.isArray(brd?.screens) && brd.screens.length > 0
    ? brd.screens
    : [
        { name: 'Dashboard', purpose: 'KPI overview and quick actions' },
        { name: 'Requests', purpose: 'Approval queue and filtering' },
        { name: 'New Request', purpose: 'Submit a new customer requirement' },
      ];

  const reqJson = JSON.stringify(
    reqs.map((r, i) => ({
      id: r.id || `REQ-10${i + 1}`,
      title: r.title || `Requirement ${i + 1}`,
      customer: ['Acme Corp', 'Horizon Logistics', 'Vertex Retail', 'BlueSky Tech'][i % 4],
      priority: r.priority || 'High',
      amount: [4500, 12800, 2950, 8400][i % 4],
      status: i === 0 ? 'Pending' : i === 1 ? 'Approved' : 'Pending',
      desc: r.description || '',
    }))
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Interactive Prototype</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-50 text-slate-900 font-sans min-h-screen flex">
  <aside class="w-60 bg-slate-900 text-slate-100 flex flex-col p-5 shrink-0">
    <div class="mb-8">
      <span class="inline-block text-xs font-semibold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 px-2.5 py-1 rounded-full mb-2">Interactive Prototype</span>
      <h1 class="text-lg font-bold leading-snug">${title}</h1>
    </div>
    <nav class="space-y-1.5 flex-1">
      <button onclick="switchTab('dashboard')" id="nav-dashboard" class="nav-btn w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium bg-indigo-600 text-white">Dashboard</button>
      <button onclick="switchTab('requests')" id="nav-requests" class="nav-btn w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800">Requests &amp; Approvals</button>
      <button onclick="switchTab('create')" id="nav-create" class="nav-btn w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800">+ New Request</button>
      <button onclick="switchTab('screens')" id="nav-screens" class="nav-btn w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800">BRD Screen Map</button>
    </nav>
    <div class="pt-4 border-t border-slate-800 text-xs text-slate-400">
      Demo Prototype Mode<br/>Add an AI key in .env for custom AI-coded screens.
    </div>
  </aside>

  <main class="flex-1 p-6 md:p-8 overflow-y-auto">
    <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div>
        <h2 id="page-title" class="text-2xl font-bold text-slate-900">Overview Dashboard</h2>
        <p class="text-sm text-slate-500 mt-0.5 max-w-2xl">${summary}</p>
      </div>
      <button onclick="switchTab('create')" class="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-sm">+ New Request</button>
    </header>

    <section id="tab-dashboard" class="tab-panel space-y-6">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-slate-500 uppercase">Total Requests</div>
          <div id="kpi-total" class="text-3xl font-bold text-slate-900 mt-1">0</div>
        </div>
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-amber-600 uppercase">Pending Approval</div>
          <div id="kpi-pending" class="text-3xl font-bold text-amber-600 mt-1">0</div>
        </div>
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-emerald-600 uppercase">Approved</div>
          <div id="kpi-approved" class="text-3xl font-bold text-emerald-600 mt-1">0</div>
        </div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 class="font-semibold text-slate-800">Recent Activity</h3>
          <button onclick="switchTab('requests')" class="text-xs font-medium text-indigo-600 hover:underline">View all &rarr;</button>
        </div>
        <div id="recent-list" class="divide-y divide-slate-100"></div>
      </div>
    </section>

    <section id="tab-requests" class="tab-panel hidden space-y-4">
      <div class="flex flex-wrap gap-3 items-center">
        <input id="search-input" oninput="renderTables()" placeholder="Search requests..." class="px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm w-64 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <select id="status-filter" onchange="renderTables()" class="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm">
          <option value="All">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th class="px-4 py-3">ID</th>
              <th class="px-4 py-3">Requirement / Item</th>
              <th class="px-4 py-3">Customer</th>
              <th class="px-4 py-3">Priority</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody id="requests-tbody" class="divide-y divide-slate-100"></tbody>
        </table>
      </div>
    </section>

    <section id="tab-create" class="tab-panel hidden max-w-xl">
      <form onsubmit="addRequest(event)" class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <h3 class="text-lg font-semibold">Submit New Request</h3>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Title</label>
          <input id="f-title" required placeholder="e.g., Automated Invoice Approval" class="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Customer</label>
            <input id="f-customer" required placeholder="Client name" class="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Priority</label>
            <select id="f-priority" class="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm">
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Details</label>
          <textarea id="f-desc" rows="3" placeholder="Describe the requirement..." class="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm"></textarea>
        </div>
        <button type="submit" class="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-5 py-2.5 rounded-lg">Create Request</button>
      </form>
    </section>

    <section id="tab-screens" class="tab-panel hidden">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${screens
          .map(
            (s) => `<div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <h4 class="font-semibold text-slate-900">${String(s.name || '').replace(/</g, '&lt;')}</h4>
              <p class="text-sm text-slate-500 mt-1">${String(s.purpose || '').replace(/</g, '&lt;')}</p>
            </div>`
          )
          .join('')}
      </div>
    </section>
  </main>

  <script>
    let items = ${reqJson};

    function switchTab(tab) {
      document.querySelectorAll('.tab-panel').forEach(el => el.classList.add('hidden'));
      document.getElementById('tab-' + tab).classList.remove('hidden');
      document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('bg-indigo-600', 'text-white');
        btn.classList.add('text-slate-300');
      });
      const active = document.getElementById('nav-' + tab);
      active.classList.add('bg-indigo-600', 'text-white');
      active.classList.remove('text-slate-300');
      const titles = { dashboard: 'Overview Dashboard', requests: 'Requests & Approvals', create: 'New Request', screens: 'BRD Screen Map' };
      document.getElementById('page-title').textContent = titles[tab] || 'Dashboard';
    }

    function updateStatus(id, status) {
      items = items.map(item => item.id === id ? { ...item, status } : item);
      renderTables();
    }

    function addRequest(e) {
      e.preventDefault();
      items.unshift({
        id: 'REQ-' + (100 + items.length + 1),
        title: document.getElementById('f-title').value,
        customer: document.getElementById('f-customer').value,
        priority: document.getElementById('f-priority').value,
        status: 'Pending',
        desc: document.getElementById('f-desc').value
      });
      e.target.reset();
      renderTables();
      switchTab('requests');
    }

    function badgeClass(status) {
      if (status === 'Approved') return 'bg-emerald-100 text-emerald-700';
      if (status === 'Rejected') return 'bg-rose-100 text-rose-700';
      return 'bg-amber-100 text-amber-700';
    }

    function renderTables() {
      document.getElementById('kpi-total').textContent = items.length;
      document.getElementById('kpi-pending').textContent = items.filter(i => i.status === 'Pending').length;
      document.getElementById('kpi-approved').textContent = items.filter(i => i.status === 'Approved').length;

      document.getElementById('recent-list').innerHTML = items.slice(0, 4).map(i => \`
        <div class="px-5 py-3.5 flex items-center justify-between">
          <div>
            <div class="font-medium text-sm text-slate-900">\${i.title}</div>
            <div class="text-xs text-slate-500">\${i.id} &middot; \${i.customer}</div>
          </div>
          <span class="text-xs font-semibold px-2.5 py-1 rounded-full \${badgeClass(i.status)}">\${i.status}</span>
        </div>
      \`).join('');

      const q = (document.getElementById('search-input')?.value || '').toLowerCase();
      const sf = document.getElementById('status-filter')?.value || 'All';
      const filtered = items.filter(i =>
        (sf === 'All' || i.status === sf) &&
        (i.title.toLowerCase().includes(q) || i.customer.toLowerCase().includes(q) || i.id.toLowerCase().includes(q))
      );

      document.getElementById('requests-tbody').innerHTML = filtered.map(i => \`
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-3 font-mono text-xs text-slate-500">\${i.id}</td>
          <td class="px-4 py-3 font-medium text-slate-900">\${i.title}</td>
          <td class="px-4 py-3 text-slate-600">\${i.customer}</td>
          <td class="px-4 py-3 text-slate-600">\${i.priority}</td>
          <td class="px-4 py-3"><span class="text-xs font-semibold px-2.5 py-1 rounded-full \${badgeClass(i.status)}">\${i.status}</span></td>
          <td class="px-4 py-3 text-right space-x-1.5">
            <button onclick="updateStatus('\${i.id}','Approved')" class="text-xs font-medium px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100">Approve</button>
            <button onclick="updateStatus('\${i.id}','Rejected')" class="text-xs font-medium px-2.5 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100">Reject</button>
          </td>
        </tr>
      \`).join('');
    }

    renderTables();
  </script>
</body>
</html>`;
}

async function generateBrd({ title, transcript }) {
  const provider = getActiveProvider();
  if (provider === 'demo') {
    return { provider: 'demo', brd: buildDemoBrd(title, transcript) };
  }

  const systemPrompt = `You are a Principal Business Analyst. Convert customer meeting transcripts into a crisp, actionable Business Requirements Document (BRD) in STRICT JSON format.
Return ONLY valid JSON with this exact schema:
{
  "projectTitle": "string",
  "version": "1.0",
  "executiveSummary": "string",
  "businessObjectives": ["string"],
  "userRoles": [{ "role": "string", "description": "string" }],
  "functionalRequirements": [
    {
      "id": "FR-01",
      "title": "string",
      "priority": "High | Medium | Low",
      "description": "string",
      "acceptanceCriteria": "string"
    }
  ],
  "nonFunctionalRequirements": ["string"],
  "screens": [{ "name": "string", "purpose": "string" }],
  "openQuestions": ["string"]
}`;

  const userPrompt = `Meeting Title: ${title || 'Customer Discovery Call'}

Transcript:
${transcript}`;

  const raw = await callLLM({ systemPrompt, userPrompt, expectJson: true, maxTokens: 1200 });
  return { provider, brd: extractJson(raw) };
}

async function generatePrototype({ brd }) {
  const provider = getActiveProvider();
  if (provider === 'demo') {
    return { provider: 'demo', html: buildDemoPrototypeHtml(brd) };
  }

  // For local Ollama models (e.g. qwen2.5-coder:3b), generate a compact JSON UI blueprint
  // and render it into a guaranteed-working, fast, responsive HTML prototype.
  if (provider === 'ollama') {
    const systemPrompt = `You are a Product Designer. Given a BRD JSON, return a compact JSON UI blueprint for an interactive dashboard prototype.
Return ONLY valid JSON with this exact schema:
{
  "appName": "string",
  "tagline": "string",
  "accentColor": "#4f46e5",
  "entityName": "singular noun e.g. Indent or Ticket or Order",
  "statuses": ["Pending", "Approved", "Completed"],
  "primaryAction": "2-word button label e.g. Next Stage",
  "columns": [{ "key": "camelCaseKey", "label": "Column Label" }],
  "formFields": [{ "key": "sameKeyAsColumn", "label": "Field Label", "type": "text|number|date|select", "options": ["opt1"] }],
  "sampleRows": [{ "id": "IND-101", "status": "Pending", "camelCaseKey": "realistic value" }]
}
Include 3-4 columns, 3-5 formFields, and 5 realistic domain sampleRows.`;

    const userPrompt = `Project: ${brd.projectTitle}
Summary: ${brd.executiveSummary}
Functional Requirements: ${(brd.functionalRequirements || []).map((f) => `${f.id} ${f.title}: ${f.description}`).join(' | ')}`;

    const raw = await callLLM({ systemPrompt, userPrompt, expectJson: true, maxTokens: 1400 });
    const spec = extractJson(raw);
    return { provider, html: renderLocalPrototypeHtml(brd, spec) };
  }

  const systemPrompt = `You are an expert Senior Product Designer and Frontend Engineer.
Given a structured BRD JSON, build a complete, polished, self-contained single-file HTML5 interactive UI prototype using Tailwind CSS via CDN (<script src="https://cdn.tailwindcss.com"></script>) and vanilla JavaScript.
Rules:
- Include multi-screen navigation matching the BRD's screens/modules.
- Populate realistic sample data and make interactive controls actually work (tabs, search/filter, forms that add records, status toggles, modals).
- Make the visual design clean, modern, and responsive.
- Return ONLY the complete HTML document starting with <!DOCTYPE html>.`;

  const userPrompt = `Generate an interactive UI prototype for this BRD:

${JSON.stringify(brd, null, 2)}`;

  const raw = await callLLM({ systemPrompt, userPrompt, expectJson: false });
  return { provider, html: extractHtml(raw) };
}

async function refinePrototype({ brd, currentHtml, instruction }) {
  const provider = getActiveProvider();
  if (provider === 'demo') {
    const banner = `<div style="position:fixed;bottom:14px;right:14px;background:#1e293b;color:#fff;padding:10px 14px;border-radius:10px;font-size:12px;z-index:9999;box-shadow:0 6px 20px rgba(0,0,0,.2)">Demo Mode: Set OLLAMA_MODEL or add GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY in .env to apply AI edits ("${instruction.replace(/"/g, '&quot;')}")</div>`;
    return { provider: 'demo', html: currentHtml.replace('</body>', `${banner}</body>`) };
  }

  const systemPrompt = `You are an expert Frontend Engineer. Update the provided single-file HTML/Tailwind/JS prototype according to the user's change request while preserving working interactivity and BRD alignment. Return ONLY the complete updated HTML starting with <!DOCTYPE html>.`;

  const userPrompt = `Change request: ${instruction}

BRD context:
${JSON.stringify(brd, null, 2)}

Current Prototype HTML:
${currentHtml}`;

  const raw = await callLLM({ systemPrompt, userPrompt, expectJson: false });
  return { provider, html: extractHtml(raw) };
}

function brdToMarkdown(brd) {
  if (!brd) return '';
  const lines = [
    `# ${brd.projectTitle || 'Business Requirements Document'}`,
    `**Version:** ${brd.version || '1.0'}`,
    '',
    '## Executive Summary',
    brd.executiveSummary || '',
    '',
    '## Business Objectives',
    ...(brd.businessObjectives || []).map((o) => `- ${o}`),
    '',
    '## User Roles',
    ...(brd.userRoles || []).map((r) => `- **${r.role}:** ${r.description}`),
    '',
    '## Functional Requirements',
    ...(brd.functionalRequirements || []).map(
      (f) =>
        `### ${f.id} — ${f.title} (${f.priority})
${f.description}
- **Acceptance Criteria:** ${f.acceptanceCriteria}`
    ),
    '',
    '## Non-Functional Requirements',
    ...(brd.nonFunctionalRequirements || []).map((n) => `- ${n}`),
    '',
    '## Screens & Modules',
    ...(brd.screens || []).map((s) => `- **${s.name}:** ${s.purpose}`),
    '',
    '## Open Questions',
    ...(brd.openQuestions || []).map((q) => `- ${q}`),
  ];
  return lines.join('\n');
}

module.exports = {
  getActiveProvider,
  getActiveModel,
  generateBrd,
  generatePrototype,
  refinePrototype,
  brdToMarkdown,
};
