/**
 * IF-06: VS Code UI
 * UF-20 — Interactive Translate Panel
 *
 * Renders an input/output panel where the user can:
 *   1. Type or paste text to translate
 *   2. Choose translation direction (KR→EN or EN→KR)
 *   3. Click Translate and see the result with quality metrics
 *   4. Annotate corrections as [[before→after]] and apply them
 */

import * as vscode from "vscode";
import { TranslationDirection } from "../types";

let currentPanel: vscode.WebviewPanel | undefined;

// ─── Public API ───────────────────────────────────────────────

/**
 * Open (or reveal) the interactive translate panel.
 *
 * @param context          Extension context for lifecycle management.
 * @param initialText      Pre-populate the input textarea.
 * @param onTranslate      Callback invoked when the user clicks Translate.
 * @param initialDirection Initial direction toggle state (default: kr-to-en).
 * @param autoTranslate    If true, trigger translation immediately on open.
 */
export function openTranslatePanel(
  context: vscode.ExtensionContext,
  initialText: string,
  onTranslate: (text: string, direction: TranslationDirection) => Promise<void>,
  initialDirection: TranslationDirection = "kr-to-en",
  autoTranslate = false
): void {
  if (currentPanel) {
    if (initialText) {
      currentPanel.webview.postMessage({ type: "setInput", text: initialText });
    }
    currentPanel.webview.postMessage({ type: "setDirection", direction: initialDirection });
    if (autoTranslate) {
      // Small delay so setInput/setDirection are processed first
      setTimeout(() => currentPanel?.webview.postMessage({ type: "autoTranslate" }), 120);
    }
    currentPanel.reveal(vscode.ViewColumn.Beside);
    return;
  }

  currentPanel = vscode.window.createWebviewPanel(
    "promptTranslatePanel",
    "PromptTranslate",
    vscode.ViewColumn.Beside,
    { enableScripts: true, retainContextWhenHidden: true }
  );

  currentPanel.webview.html = buildPanelHtml(initialText, initialDirection, autoTranslate);

  currentPanel.webview.onDidReceiveMessage(
    async (msg) => {
      if (msg.type === "translate") {
        await onTranslate(msg.text as string, msg.direction as TranslationDirection);
      }
    },
    null,
    context.subscriptions
  );

  currentPanel.onDidDispose(
    () => { currentPanel = undefined; },
    null,
    context.subscriptions
  );
}

/**
 * Post a message to the currently open panel (if any).
 */
export function sendToPanel(message: unknown): void {
  currentPanel?.webview.postMessage(message);
}

// ─── HTML ─────────────────────────────────────────────────────

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function buildPanelHtml(
  initialText: string,
  initialDirection: TranslationDirection,
  autoTranslate: boolean
): string {
  const initDir = initialDirection;
  const initPlaceholder = initDir === "kr-to-en"
    ? "번역할 텍스트를 입력하거나 붙여넣으세요..."
    : "Enter or paste the text to translate...";

  return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>PromptTranslate</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-editor-foreground);
    background: var(--vscode-editor-background);
    padding: 16px;
    margin: 0;
  }
  /* ── Header ── */
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
  }
  .header h2 { font-size: 1.05em; margin: 0; }
  .dir-toggle {
    display: flex;
    background: var(--vscode-editor-inactiveSelectionBackground);
    border-radius: 6px;
    padding: 2px;
    gap: 2px;
  }
  .dir-btn {
    padding: 4px 14px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 0.83em;
    font-family: inherit;
    background: transparent;
    color: var(--vscode-descriptionForeground);
    transition: background 0.12s, color 0.12s;
  }
  .dir-btn.active {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  /* ── Section labels ── */
  .lbl {
    font-size: 0.76em;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--vscode-descriptionForeground);
    font-weight: 600;
    margin-bottom: 5px;
  }
  /* ── Textarea (shared by input and output) ── */
  textarea {
    width: 100%;
    min-height: 160px;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 6px;
    padding: 10px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.9em;
    line-height: 1.55;
    resize: vertical;
  }
  textarea:focus { outline: 1px solid var(--vscode-focusBorder); border-color: var(--vscode-focusBorder); }
  #out {
    background: var(--vscode-editor-inactiveSelectionBackground);
    border-color: transparent;
  }
  #out:focus { border-color: var(--vscode-focusBorder); }
  /* ── Action rows ── */
  .actions { display: flex; justify-content: flex-end; margin: 8px 0 4px; }
  .btn-primary {
    padding: 6px 20px;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: none; border-radius: 5px; cursor: pointer;
    font-size: 0.88em; font-family: inherit; font-weight: 500;
  }
  .btn-primary:hover { background: var(--vscode-button-hoverBackground); }
  .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-secondary {
    padding: 3px 12px;
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none; border-radius: 4px; cursor: pointer;
    font-size: 0.8em; font-family: inherit;
  }
  .btn-secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  /* ── Status ── */
  .status {
    font-size: 0.79em;
    color: var(--vscode-descriptionForeground);
    min-height: 1.3em;
    text-align: center;
    margin: 4px 0;
  }
  .status.err { color: var(--vscode-errorForeground); }
  /* ── Out-actions ── */
  .out-actions { display: flex; justify-content: flex-end; margin-top: 5px; gap: 6px; }
  /* ── Divider ── */
  hr { border: none; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.2)); margin: 14px 0; }
  /* ── Correction log ── */
  .correction-hint {
    font-size: 0.79em;
    color: var(--vscode-descriptionForeground);
    margin: 0 0 8px;
    line-height: 1.5;
  }
  .correction-hint code {
    font-family: var(--vscode-editor-font-family, monospace);
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,0.2));
    padding: 1px 5px;
    border-radius: 3px;
  }
  .corr-entry {
    font-size: 0.81em;
    padding: 4px 0;
    border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.15));
    display: flex;
    gap: 6px;
    align-items: baseline;
  }
  .corr-before { color: var(--vscode-errorForeground); text-decoration: line-through; }
  .corr-after  { color: #4ec9b0; }
  /* ── Quality scorecard ── */
  .quality { display: none; }
  .scorecard { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px; }
  .sc-item { background: var(--vscode-editor-inactiveSelectionBackground); border-radius: 6px; padding: 8px 10px; }
  .sc-lbl { font-size: 0.74em; color: var(--vscode-descriptionForeground); }
  .sc-val { font-size: 1.15em; font-weight: bold; margin-top: 2px; }
  .good { color: #4ec9b0; } .warn { color: #ce9178; } .bad { color: #f44747; }
  .meta { font-size: 0.76em; color: var(--vscode-descriptionForeground); margin-top: 10px; }
</style>
</head>
<body>

<div class="header">
  <h2>🌐 PromptTranslate</h2>
  <div class="dir-toggle">
    <button class="dir-btn" data-dir="kr-to-en" onclick="setDir(this)">KR → EN</button>
    <button class="dir-btn" data-dir="en-to-kr" onclick="setDir(this)">EN → KR</button>
  </div>
</div>

<div class="lbl">Input</div>
<textarea id="inp" placeholder="${esc(initPlaceholder)}">${esc(initialText)}</textarea>

<div class="actions">
  <button class="btn-primary" id="tBtn" onclick="doTranslate()">▶ Translate</button>
</div>
<div class="status" id="status"></div>

<hr>

<div class="lbl">Output</div>
<textarea id="out" placeholder="번역 결과가 여기에 표시됩니다." readonly></textarea>
<div class="out-actions">
  <button class="btn-secondary" id="correctBtn" style="display:none" onclick="applyCorrections()">✏ Correct</button>
  <button class="btn-secondary" id="copyBtn"    style="display:none" onclick="copyOut()">Copy</button>
</div>

<!-- Correction section: shown after first translation -->
<div id="correctionArea" style="display:none">
  <hr style="margin-top:10px">
  <div class="lbl">Corrections</div>
  <p class="correction-hint">
    Mark corrections directly in the output as <code>[[original-&gt;corrected]]</code>,
    then click <strong>✏ Correct</strong> to apply. Each correction is recorded below.
  </p>
  <div id="correctionLog"></div>
</div>

<div class="quality" id="quality"></div>

<script>
  const vscode = acquireVsCodeApi();
  let dir = '${initDir}';

  // ── Sync direction toggle on load ───────────────────────────
  (function syncDir() {
    document.querySelectorAll('.dir-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.dir === dir);
    });
  })();

  function setDir(btn) {
    document.querySelectorAll('.dir-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    dir = btn.dataset.dir;
    document.getElementById('inp').placeholder = dir === 'kr-to-en'
      ? '번역할 텍스트를 입력하거나 붙여넣으세요...'
      : 'Enter or paste the text to translate...';
  }

  // ── Translate ────────────────────────────────────────────────
  function doTranslate() {
    const text = document.getElementById('inp').value.trim();
    if (!text) return;
    const btn = document.getElementById('tBtn');
    btn.disabled = true;
    btn.textContent = '⏳ Translating...';
    setStatus('Translating...', false);
    resetOutput();
    vscode.postMessage({ type: 'translate', text, direction: dir });
  }

  function resetOutput() {
    const out = document.getElementById('out');
    out.value = '';
    out.readOnly = true;
    document.getElementById('copyBtn').style.display = 'none';
    document.getElementById('correctBtn').style.display = 'none';
    document.getElementById('correctionArea').style.display = 'none';
    document.getElementById('correctionLog').innerHTML = '';
    document.getElementById('quality').style.display = 'none';
  }

  function copyOut() {
    navigator.clipboard.writeText(document.getElementById('out').value || '');
    const btn = document.getElementById('copyBtn');
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
  }

  // ── Correction: parse [[before→after]] markers and apply ────
  function applyCorrections() {
    const out = document.getElementById('out');
    const text = out.value;
    const pattern = /\[\[(.+?)→(.+?)\]\]/g;
    const corrections = [];
    let m;
    while ((m = pattern.exec(text)) !== null) {
      corrections.push({ from: m[1], to: m[2], full: m[0] });
    }
    if (corrections.length === 0) {
      setStatus('No [[before→after]] markers found in output.', true);
      return;
    }

    let corrected = text;
    for (const c of corrections) {
      corrected = corrected.split(c.full).join(c.to);
    }
    out.value = corrected;

    // Append to correction log
    const log = document.getElementById('correctionLog');
    corrections.forEach(c => {
      const entry = document.createElement('div');
      entry.className = 'corr-entry';
      entry.innerHTML =
        '<span class="corr-before">' + e(c.from) + '</span>' +
        '<span style="color:var(--vscode-descriptionForeground)">→</span>' +
        '<span class="corr-after">'  + e(c.to)   + '</span>';
      log.appendChild(entry);
    });

    setStatus('✓ ' + corrections.length + ' correction(s) applied.', false);
  }

  // ── Helpers ──────────────────────────────────────────────────
  function setStatus(msg, isErr) {
    const el = document.getElementById('status');
    el.textContent = msg;
    el.className = 'status' + (isErr ? ' err' : '');
  }

  function sc(v) { return v >= 0.9 ? 'good' : v >= 0.75 ? 'warn' : 'bad'; }
  function pct(v) { return (v * 100).toFixed(1) + '%'; }
  function e(s)   { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  function card(label, value, cls) {
    return '<div class="sc-item"><div class="sc-lbl">' + label +
           '</div><div class="sc-val ' + cls + '">' + value + '</div></div>';
  }

  // ── Message listener ─────────────────────────────────────────
  window.addEventListener('message', ({ data: msg }) => {

    if (msg.type === 'setInput') {
      document.getElementById('inp').value = msg.text;
    }

    if (msg.type === 'setDirection') {
      dir = msg.direction;
      document.querySelectorAll('.dir-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.dir === dir);
      });
      document.getElementById('inp').placeholder = dir === 'kr-to-en'
        ? '번역할 텍스트를 입력하거나 붙여넣으세요...'
        : 'Enter or paste the text to translate...';
    }

    if (msg.type === 'autoTranslate') {
      doTranslate();
    }

    if (msg.type === 'status') {
      setStatus(msg.text, false);
    }

    if (msg.type === 'error') {
      const btn = document.getElementById('tBtn');
      btn.disabled = false;
      btn.textContent = '▶ Translate';
      setStatus(msg.message, true);
    }

    if (msg.type === 'result') {
      const btn = document.getElementById('tBtn');
      btn.disabled = false;
      btn.textContent = '▶ Translate';

      const r = msg.result;
      const d = msg.direction;

      // Populate editable output textarea
      const out = document.getElementById('out');
      out.value = r.translatedText;
      out.readOnly = false;
      document.getElementById('copyBtn').style.display = 'block';
      document.getElementById('correctBtn').style.display = 'block';
      document.getElementById('correctionArea').style.display = 'block';

      // Quality scorecard
      const qr = r.qualityReport;
      const tc = r.tokenComparison;
      const gpPct = qr.glossaryPreservation === -1 ? 'N/A' : pct(qr.glossaryPreservation);
      const gpCls = qr.glossaryPreservation === -1 ? ''    : sc(qr.glossaryPreservation);
      const tokenLbl = d === 'en-to-kr' ? 'Token Ratio' : 'Token Savings';
      const tokenVal = tc.savingsPct.toFixed(1) + '%';
      const tokenCls = tc.savingsPct > 0 ? 'good' : 'warn';
      const tokenSub = d === 'kr-to-en'
        ? ' (' + tc.krTokens + '→' + tc.enTokens + ')'
        : ' (' + tc.enTokens + '→' + tc.krTokens + ')';

      const qEl = document.getElementById('quality');
      qEl.style.display = 'block';
      qEl.innerHTML =
        '<hr style="margin-top:0">' +
        '<div class="lbl">Quality Report</div>' +
        '<div class="scorecard">' +
          card('Overall Score', (qr.overallScore * 100).toFixed(1) + '/100', sc(qr.overallScore)) +
          card('Term Preservation', gpPct, gpCls) +
          card('Intensity Accuracy', pct(qr.intensityAccuracy), sc(qr.intensityAccuracy)) +
          card('Structure Preserved', pct(qr.structurePreservation), sc(qr.structurePreservation)) +
          card('Semantic Fidelity', pct(qr.semanticFidelity), sc(qr.semanticFidelity)) +
          '<div class="sc-item"><div class="sc-lbl">' + tokenLbl + '</div>' +
            '<div class="sc-val ' + tokenCls + '">' + tokenVal +
              '<span style="font-size:0.62em;font-weight:normal">' + tokenSub + '</span>' +
            '</div></div>' +
        '</div>' +
        '<div class="meta">Model: ' + e(r.meta.model) +
          ' · ' + r.meta.generationTimeMs + 'ms' +
          ' · Retries: ' + r.meta.retryCount + '</div>';

      const score = (qr.overallScore * 100).toFixed(0);
      const tokenNote = d === 'kr-to-en'
        ? 'Saved ' + tc.savingsPct.toFixed(0) + '% tokens'
        : 'Expanded by ' + Math.abs(tc.savingsPct).toFixed(0) + '% tokens';
      setStatus('✓ Done · Score: ' + score + '/100 · ' + tokenNote, false);
    }
  });

  // ── Auto-translate on initial load (context-menu shortcut) ───
  ${autoTranslate ? 'doTranslate();' : ''}
</script>
</body>
</html>`;
}
