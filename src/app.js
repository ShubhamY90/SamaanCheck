import { PO, SAMPLE_COMMAND, SAMPLE_INVOICE } from './data.js';
import { startRecording } from './record.js';
import { columns, downloadCsv, downloadPdf } from './export.js';
import { parseCommand } from './parse.js';
import { buildOrder, discover, invoiceExtras, newItem } from './order.js';
import { buildRows, assess, canApprove, hasDiscrepancy, applyToInventory, parseInvoice } from './reconcile.js';

const STORE = 'samaancheck-v1';
const OCR_SCRIPT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const $ = (id) => document.getElementById(id);

// Everything user-supplied goes in as text nodes, never as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const load = () => JSON.parse(localStorage.getItem(STORE) ?? 'null') ?? { inventory: {}, approved: null };
let state = load();
let rows = [];
const photos = {};

const locked = () => Boolean(state.approved);
const shown = (n) => (Number.isInteger(n) ? String(n) : '—');

function renderInventory() {
  $('inventory').replaceChildren(...stockRows().map(([name, count]) =>
    el('tr', {}, el('td', {}, name), el('td', {}, String(count)))));
}

// The demo products, then anything else that has been received.
function stockRows() {
  const names = { ...Object.fromEntries(PO.lines.map((l) => [l.id, l.name])), ...state.names };
  return Object.entries(names).map(([id, name]) => [name, state.inventory[id] ?? 0]);
}

function numberCell(row, key) {
  const input = el('input', { type: 'number', min: '0', step: '1', value: row[key] ?? '', disabled: locked() });
  input.setAttribute('aria-label', `${row.name} ${key}`);
  input.addEventListener('input', () => {
    row[key] = input.value === '' ? null : Number(input.value);
    refresh();
  });
  const cell = el('td', {}, input);
  cell.dataset.label = { ordered: 'Ordered', damaged: 'Damaged units', received: 'Received' }[key];
  return cell;
}

function photoCell(row) {
  const input = el('input', { type: 'file', accept: 'image/*', disabled: locked() });
  input.setAttribute('aria-label', `${row.name} damage photo`);
  const preview = el('img', { className: 'thumb', alt: `Damage: ${row.name}`, hidden: !photos[row.id] });
  if (photos[row.id]) preview.src = photos[row.id];
  input.addEventListener('change', async () => {
    if (!input.files[0]) return;
    const bitmap = await createImageBitmap(input.files[0]);
    const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    const canvas = el('canvas', { width: bitmap.width * scale, height: bitmap.height * scale });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    photos[row.id] = preview.src = canvas.toDataURL('image/jpeg', 0.8);
    preview.hidden = false;
    renderDocuments();
  });
  const cell = el('td', {}, input, preview);
  cell.dataset.label = 'Damage photo';
  return cell;
}

function renderRows() {
  $('rows').replaceChildren(...rows.map((row) => {
    const result = el('td');
    result.dataset.result = row.id;
    result.dataset.label = 'Result';
    const fact = (label, value) => {
      const cell = el('td', {}, value);
      cell.dataset.label = label;
      return cell;
    };
    return el('tr', {},
      el('td', {}, row.name, ...row.notes.map((n) => el('div', { className: 'note' }, n))),
      row.added ? numberCell(row, 'ordered') : fact('Ordered', String(row.ordered)),
      fact('Invoiced', shown(row.invoiced)),
      numberCell(row, 'received'),
      numberCell(row, 'damaged'),
      result,
      photoCell(row));
  }));
}

function refresh() {
  for (const row of rows) {
    const { problems, flags } = assess(row);
    const labels = [...flags, ...problems];
    document.querySelector(`[data-result="${row.id}"]`).replaceChildren(
      ...labels.map((f) => el('span', { className: f === 'Matched' ? 'badge good' : 'badge' }, f)));
  }
  const sum = (pick) => rows.reduce((total, row) => total + (pick(row) || 0), 0);
  document.dispatchEvent(new CustomEvent('totals', { detail: {
    ordered: sum((r) => r.ordered),
    received: sum((r) => r.received),
    short: sum((r) => assess(r).short),
    damaged: sum((r) => r.damaged),
  } }));
  const ready = canApprove(rows);
  $('approve').disabled = locked() || !ready || !$('supervisor').value.trim();
  $('approve-status').textContent = locked()
    ? `Approved by ${state.approved.by}. Inventory updated once; reset the demo to start over.`
    : !ready ? 'Fill the missing values to approve.' : '';
  renderDocuments();
}

function table(headings, data) {
  return el('table', {},
    el('thead', {}, el('tr', {}, ...headings.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...data.map((cells) => el('tr', {}, ...cells.map((c) => el('td', {}, c))))));
}

function heading(title, number) {
  const status = state.approved
    ? el('p', {}, `Approved by ${state.approved.by} on ${new Date(state.approved.at).toLocaleString('en-IN')}`)
    : el('p', { className: 'draft' }, 'DRAFT: awaiting supervisor approval');
  return [el('h2', {}, `${title} ${number}`), el('p', {}, `Supplier: ${PO.supplier} · Against ${PO.number}`), status];
}

function renderDocuments() {
  const suffix = PO.number.replace(/^PO-/, '');
  $('grn').replaceChildren(
    ...heading('Goods Receipt Note', `GRN-${suffix}`),
    table(['Item', 'Ordered', 'Invoiced', 'Received', 'Damaged', 'Accepted to stock'], rows.map((r) => {
      const a = assess(r);
      const accepted = a.problems.length ? 'Pending' : String(a.accepted);
      return [r.name, shown(r.ordered), shown(r.invoiced), shown(r.received), shown(r.damaged), accepted];
    })));

  const bad = rows.filter(hasDiscrepancy);
  $('report').replaceChildren(
    ...heading('Supplier Discrepancy Report', `DR-${suffix}`),
    bad.length
      ? table(['Item', 'Findings', 'Evidence'], bad.map((r) => [
          r.name,
          [...assess(r).flags.filter((f) => f !== 'Needs review'), ...assess(r).problems,
            r.damagedCartons ? `${r.damagedCartons} carton(s) damaged` : null].filter(Boolean).join('; '),
          photos[r.id] ? el('img', { className: 'thumb', src: photos[r.id], alt: `Damage: ${r.name}` }) : 'No photo',
        ]))
      : el('p', {}, 'No discrepancies found.'));
}

function show(nextRows) {
  rows = nextRows;
  $('review').hidden = $('documents').hidden = false;
  renderRows();
  refresh();
}

// AI model first; the offline rules take over if the server or API is unavailable.
async function understand(transcript) {
  try {
    const response = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript }),
      signal: AbortSignal.timeout(65_000),
    });
    const body = await response.json();
    if (!response.ok) throw Object.assign(new Error(body.error), { noKey: response.status === 503 });
    return { parsed: body, engine: `Understood by ${body.provider}. Verify the counts below.` };
  } catch (error) {
    const added = discover(transcript, PO.lines);
    return {
      parsed: parseCommand(transcript, [...PO.lines, ...added]),
      added,
      engine: error.noKey
        ? 'Read by the built-in rules (no API key needed). Verify the counts below.'
        : `Using offline rules, not an AI model: ${error.message}`,
    };
  }
}

$('process').addEventListener('click', async () => {
  if (locked()) {
    $('warnings').replaceChildren(el('li', {}, 'This PO is already approved. Reset the demo to count again.'));
    return;
  }
  const transcript = $('transcript').value;
  if (!transcript.trim()) {
    $('warnings').replaceChildren(el('li', {}, 'Speak or type an inspection first.'));
    return;
  }
  $('process').disabled = true;
  $('engine').textContent = 'Understanding…';
  $('warnings').replaceChildren();
  const { parsed, engine, added: offlineExtras = [] } = await understand(transcript);
  $('process').disabled = false;
  $('engine').textContent = engine;
  if (load().approved) return; // approved while we were waiting
  const nothing = !Object.keys(parsed.lines).length && !parsed.restOk;
  if (nothing && !parsed.warnings.length) parsed.warnings.push('No quantities understood. Try the sample command.');
  $('warnings').replaceChildren(...parsed.warnings.map((w) => el('li', {}, w)));
  const invoiceText = $('invoice-text').value;
  const extras = invoiceExtras(invoiceText, PO.lines);
  // The model names new products itself; the offline rules need them found first.
  const spoken = parsed.newNames ? parsed.newNames.map(newItem) : offlineExtras;
  const order = buildOrder(PO, parsed, spoken, parseInvoice(invoiceText, [...PO.lines, ...extras.map((e) => e.item)]), extras);
  show(buildRows(order.po, parsed, order.invoiceQty));
});

$('sample').addEventListener('click', () => { $('transcript').value = SAMPLE_COMMAND; });
$('invoice-sample').addEventListener('click', () => { $('invoice-text').value = SAMPLE_INVOICE; });
$('supervisor').addEventListener('input', refresh);
$('print').addEventListener('click', () => window.print());

// Reads what is on screen, so downloads always match the paperwork shown.
const paperwork = () => [...document.querySelectorAll('#grn, #report')].map((doc) => ({
  heading: [...doc.querySelectorAll('h2, p')].map((n) => n.textContent),
  rows: [...doc.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) =>
    (td.querySelector('img') ? 'Photo attached (see Print)' : td.textContent))),
}));
const paperName = () => `${PO.number}-paperwork${state.approved ? '' : '-DRAFT'}`;
$('paper-pdf').addEventListener('click', () => downloadPdf(paperName(), paperwork().flatMap((doc) =>
  [...doc.heading, '', ...(doc.rows.length ? columns(doc.rows) : []), '', ''])));
$('paper-csv').addEventListener('click', () => downloadCsv(paperName(), paperwork().flatMap((doc) =>
  [...doc.heading.map((line) => [line]), ...doc.rows, []])));
$('stock-csv').addEventListener('click', () => downloadCsv('inventory',
  [['Item', 'In stock'], ...stockRows()]));

$('approve').addEventListener('click', () => {
  const stored = load();
  if (stored.approved) state = stored; // approved in another tab: do not add stock twice
  else {
    state = {
      inventory: applyToInventory(stored.inventory, rows),
      names: { ...stored.names, ...Object.fromEntries(rows.map((r) => [r.id, r.name])) },
      approved: { by: $('supervisor').value.trim(), at: Date.now(), rows },
    };
    localStorage.setItem(STORE, JSON.stringify(state));
    document.dispatchEvent(new Event('approved'));
  }
  rows = state.approved.rows;
  renderRows();
  refresh();
  renderInventory();
});

$('reset').addEventListener('click', () => {
  if (!confirm('Clear the demo inventory and approval?')) return;
  localStorage.removeItem(STORE);
  localStorage.removeItem('samaancheck-payments');
  location.reload();
});

$('invoice-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const status = $('invoice-status');
  try {
    status.textContent = 'Reading invoice…';
    if (!window.Tesseract) {
      await new Promise((resolve, reject) =>
        document.head.append(el('script', { src: OCR_SCRIPT, onload: resolve, onerror: reject })));
    }
    const { data } = await window.Tesseract.recognize(file, 'eng');
    $('invoice-text').value = data.text;
    status.textContent = `Matched ${Object.keys(parseInvoice(data.text, PO.lines)).length} of ${PO.lines.length} lines. Check the text.`;
  } catch {
    status.textContent = 'OCR failed. Type the invoice lines instead.';
  }
});

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const IDLE = '🎙 Start speaking';
let session = null; // browser recognition
let recording = null; // audio being recorded for Gemini
const stopped = () => { session = null; $('engine-voice').disabled = false; $('mic').textContent = IDLE; };

function listenInBrowser() {
    if (!Recognition) { $('mic-status').textContent = 'Browser voice needs Chrome or Edge.'; return; }
    session = Object.assign(new Recognition(), { lang: $('lang').value, continuous: true, interimResults: true });
    const existing = $('transcript').value.trim();
    session.onresult = (e) => {
      // No punctuation added: fragments can split a number from its meaning.
      const heard = Array.from(e.results, (r) => r[0].transcript.trim()).join(' ');
      $('transcript').value = [existing, heard].filter(Boolean).join(' ');
    };
    session.onerror = (e) => { $('mic-status').textContent = `Mic error: ${e.error}`; };
    session.onend = stopped;
    $('mic-status').textContent = '';
    $('mic').textContent = '■ Stop';
    session.start();
}

async function recordForGemini() {
  const mic = $('mic');
  mic.disabled = true;
  $('mic-status').textContent = '';
  try {
    recording = await startRecording();
  } catch (error) {
    $('mic-status').textContent = `Mic error: ${error.name}`;
    mic.disabled = false;
    return;
  }
  mic.disabled = false;
  mic.textContent = '■ Stop';
  $('engine-voice').disabled = true;
  $('mic-status').textContent = 'Recording. Press Stop when done.';
  try {
    const audio = await recording.audio;
    mic.disabled = true;
    mic.textContent = 'Transcribing…';
    $('mic-status').textContent = '';
    const response = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio }),
      signal: AbortSignal.timeout(60_000),
    });
    const body = await response.json();
    if (response.status === 429) {
      // The recording cannot be replayed into browser recognition, so ask for it again.
      $('engine-voice').value = 'browser';
      showVoiceOptions();
      $('mic-status').textContent = Recognition
        ? `${body.error}. Switched to browser voice: press Start speaking and say it again.`
        : `${body.error}. Browser voice is not available here, so please type it.`;
      return;
    }
    if (!response.ok) throw new Error(body.error);
    $('transcript').value = [$('transcript').value.trim(), body.text].filter(Boolean).join(' ');
    $('mic-status').textContent = body.text ? 'Check the text, then press Check shipment.' : 'No speech heard.';
  } catch (error) {
    $('mic-status').textContent = `${error.message}. Try again or switch to browser voice.`;
  } finally {
    recording = null;
    mic.disabled = false;
    stopped();
  }
}

$('mic').addEventListener('click', () => {
  if (recording) return recording.stop();
  if (session) return session.stop();
  if ($('engine-voice').value === 'gemini') recordForGemini();
  else {
    listenInBrowser();
    if (session) $('engine-voice').disabled = true;
  }
});

const showVoiceOptions = () => { $('lang').hidden = $('engine-voice').value === 'gemini'; };
$('engine-voice').addEventListener('change', showVoiceOptions);
fetch('/api/voice')
  .then((r) => r.json())
  .catch(() => ({ available: false }))
  .then(({ available }) => {
    $('engine-voice').value = available ? 'gemini' : 'browser';
    $('engine-voice').options[0].disabled = !available;
    showVoiceOptions();
  });

$('po-info').textContent = `${PO.number} · ${PO.supplier} · demo data`;
renderInventory();
if (state.approved) show(state.approved.rows);
