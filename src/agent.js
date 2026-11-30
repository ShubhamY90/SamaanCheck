// The hands-free page: listen, act, answer out loud, listen again.
import {
  HEADINGS, ORDER_HEADINGS, applyHeard, billFooter, command, compare, itemRows, newDraft, nextQuestion,
  orderRequest, orderRows, parseOffline, parseOrderOffline, summary,
} from './voicebill.js';
import { rupees } from './money.js';
import { columns, downloadCsv, downloadPdf } from './export.js';
import { $, el, table, button } from './ui.js';

const BILLS = 'samaancheck-agent-bills';
const DRAFT = 'samaancheck-agent-draft';
const speechRecognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;

const stored = (name, fallback) => JSON.parse(localStorage.getItem(name) ?? 'null') ?? fallback;
let bills = stored(BILLS, []); // saved bills and sent purchase orders
let draft = stored(DRAFT, null); // the bill being built
let viewing = null; // a saved bill opened from the list
let pending = null; // 'save' or 'cancel', waiting for yes or no
let asked = null; // the last question, so a short answer has a meaning
let handsFree = false;
let recognition = null;
let busy = false;
let camera = null;

const shown = () => viewing ?? draft;
const isOrder = (record) => record?.kind === 'order';
const offline = (utterance) => (isOrder(draft) ? parseOrderOffline : parseOffline)(utterance, asked);

function persist() {
  try {
    if (draft) localStorage.setItem(DRAFT, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT);
    localStorage.setItem(BILLS, JSON.stringify(bills));
    return true;
  } catch {
    return false; // storage full, usually because of bill photos
  }
}

function log(who, text) {
  const line = el('li', { className: who }, text);
  $('chat').append(line);
  line.scrollIntoView({ block: 'nearest' });
}

function speak(text) {
  log('agent', text);
  if (!handsFree || !window.speechSynthesis) return Promise.resolve();
  return new Promise((resolve) => {
    const voice = Object.assign(new SpeechSynthesisUtterance(text), { lang: 'en-IN', rate: 1.05 });
    // Some browsers never fire onend, so do not wait for ever.
    const timer = setTimeout(resolve, 3000 + text.length * 90);
    voice.onend = voice.onerror = () => { clearTimeout(timer); resolve(); };
    speechSynthesis.cancel();
    speechSynthesis.speak(voice);
  });
}

// ---- listening: one utterance at a time, never while the agent is talking ----

function listen() {
  if (!handsFree || recognition || busy) return;
  const session = Object.assign(new (speechRecognition())(), { lang: $('lang').value, continuous: false, interimResults: true });
  let heard = '';
  session.onresult = (e) => {
    heard = Array.from(e.results, (r) => r[0].transcript.trim()).join(' ');
    $('state').textContent = heard;
  };
  session.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    stopListening(e.error === 'not-allowed' ? 'Microphone permission was refused.' : `Voice stopped: ${e.error}. You can still type.`);
  };
  session.onend = () => {
    recognition = null;
    if (heard) hear(heard);
    else setTimeout(listen, 300);
  };
  recognition = session;
  $('state').textContent = 'Listening…';
  session.start();
}

function stopListening(message = '') {
  handsFree = false;
  recognition?.abort();
  window.speechSynthesis?.cancel();
  $('talk').textContent = '🎙 Start';
  $('state').textContent = message;
}

$('talk').addEventListener('click', async () => {
  if (handsFree) return stopListening();
  if (!speechRecognition()) { $('state').textContent = 'Voice needs Chrome or Edge. You can type below.'; return; }
  handsFree = true;
  $('talk').textContent = '■ Stop';
  busy = true;
  await speak(draft ? `You have an unsaved bill. ${nextQuestion(draft)?.text ?? 'Say save when ready.'}` : 'Say, create a new bill.');
  busy = false;
  listen();
});

// ---- acting ----

async function understand(utterance) {
  // A bare number answering a question needs no model, so reply at once.
  if (asked?.item && /^(rs |rupees )?\d+(\.\d+)?( rupees)?\.?$/i.test(utterance.trim())) return offline(utterance);
  const question = asked?.text ?? '';
  try {
    const response = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ utterance, question, kind: draft.kind ?? 'bill', items: draft.items.map((i) => i.name) }),
      signal: AbortSignal.timeout(65_000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    return body;
  } catch {
    return offline(utterance);
  }
}

function followUp() {
  asked = nextQuestion(draft);
  return asked ? asked.text : isOrder(draft) ? 'Say send, or add another item.' : 'Say save, or add another item.';
}

const today = () => new Date().toLocaleDateString('en-CA');

async function sendOrder() {
  let reply;
  try {
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(orderRequest(draft)),
      signal: AbortSignal.timeout(130_000),
    });
    reply = await response.json();
    if (!response.ok) throw new Error(reply.error);
  } catch (error) {
    return `I could not confirm the order was sent: ${error.message}. Check the site before trying again.`;
  }
  const order = { ...draft, id: reply.poNo, date: today(), confirmed: reply.confirmed };
  bills.unshift(order);
  draft = null;
  persist();
  viewing = order;
  return reply.confirmed
    ? `Sent. The site created ${reply.poNo}.`
    : `The site answered ${reply.poNo}, but I could not find it there afterwards. Check the site.`;
}

function saveBill() {
  const number = bills.filter((b) => !isOrder(b)).length + 1;
  const bill = { ...draft, id: `V-${String(number).padStart(3, '0')}`, date: today() };
  bills.unshift(bill);
  draft = null;
  if (!persist()) {
    draft = bills.shift();
    return 'I could not save: browser storage is full. Download this bill as PDF instead.';
  }
  viewing = bill;
  return `Saved as ${bill.id}. Say download PDF, or create a new bill.`;
}

async function act(name) {
  if (name === 'stop') { await speak('Stopping.'); stopListening(); return null; }
  if (name === 'help') return 'Say create a new bill, then tell me each item: how many were promised, delivered, and the price of one. Then say save.';
  if (name === 'new' || name === 'neworder') {
    if (draft?.items.length) return 'You have something unsaved. Say save, or cancel.';
    draft = newDraft(name === 'new' ? 'bill' : 'order');
    viewing = pending = null;
    asked = null;
    return `New ${name === 'new' ? 'bill' : 'purchase order'} started. ${followUp()}`;
  }
  if (name === 'all') return exportAll() ? 'Downloading all bills.' : 'There are no saved bills yet.';
  if (!shown()) return 'Nothing is open. Say create a new bill, or new purchase order.';
  if (name === 'read') return summary(shown());
  if (name === 'pdf') { exportPdf(); return 'Downloading the PDF.'; }
  if (name === 'csv') { exportCsv(); return 'Downloading the spreadsheet.'; }
  if (isOrder(shown()) && ['photo', 'capture', 'upload'].includes(name)) return 'Photos go with bills, not purchase orders.';
  if (name === 'photo') return startCamera();
  if (name === 'capture') return camera ? capture() : 'The camera is not open. Say take a photo.';
  if (name === 'upload') return 'Tap Upload their bill and choose the file, or say take a photo.';
  if (!draft) return 'This is already saved. Say create a new bill, or new purchase order.';
  if (name === 'save') {
    const question = nextQuestion(draft);
    if (question) { asked = question; return `Not yet. ${question.text}`; }
    pending = 'save';
    return `${summary(draft)} ${isOrder(draft) ? 'Shall I send it to the SamaanCheck site?' : 'Shall I save it?'} Say yes or no.`;
  }
  if (name === 'cancel') { pending = 'cancel'; return 'Discard it? Say yes or no.'; }
  if (name === 'yes' && pending === 'save') { pending = null; return isOrder(draft) ? sendOrder() : saveBill(); }
  if (name === 'yes' && pending === 'cancel') {
    pending = draft = asked = null;
    stopCamera();
    return 'Discarded.';
  }
  if (name === 'no') { pending = null; return 'Okay. Tell me what to change.'; }
  return 'There is nothing to confirm.';
}

async function hear(utterance) {
  if (busy) return;
  busy = true;
  recognition?.abort();
  log('you', utterance);
  $('state').textContent = 'Thinking…';
  try {
    const name = command(utterance);
    let reply;
    if (name) reply = await act(name);
    else {
      pending = null; // anything else means "not saved yet"
      if (!draft) { draft = newDraft(); viewing = null; }
      const result = applyHeard(draft, await understand(utterance));
      draft = result.draft;
      reply = `${result.said} ${followUp()}`;
    }
    persist();
    render();
    if (reply) await speak(reply.trim());
  } catch (error) {
    await speak(`Something went wrong: ${error.message}`);
  } finally {
    busy = false;
    $('state').textContent = '';
    listen();
  }
}

$('typed').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = $('line').value.trim();
  if (!text || busy) return;
  $('line').value = '';
  hear(text);
});

// ---- the supplier's own bill ----

async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = el('canvas', { width: bitmap.width * scale, height: bitmap.height * scale });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

const asDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

/** Attach to the open bill, then read it and list what does not match. */
async function attach(dataUrl, name) {
  const bill = shown();
  bill.upload = { name, dataUrl, problems: null, note: 'Reading their bill…' };
  const kept = persist();
  render();
  const [, mimeType, data] = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  try {
    const response = await fetch('/api/read-bill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, mimeType, names: bill.items.map((i) => i.name) }),
      signal: AbortSignal.timeout(65_000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    bill.upload.problems = compare(bill, body);
    bill.upload.note = bill.upload.problems.length
      ? `${bill.upload.problems.length} difference(s) found. Check them against the paper.`
      : 'No differences found. Still check the paper.';
  } catch (error) {
    bill.upload.note = `Attached, but not read: ${error.message}`;
  }
  if (!persist() || !kept) bill.upload.note += ' Storage is full, so the photo will be lost on reload.';
  render();
  return [bill.upload.note, ...(bill.upload.problems ?? []).slice(0, 4)].join(' ');
}

$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file || !shown() || busy) return;
  busy = true;
  recognition?.abort();
  try {
    const pdf = file.type === 'application/pdf';
    if (pdf && file.size > 2_000_000) await speak('That PDF is over 2 MB. Take a photo instead.');
    else await speak(await attach(pdf ? await asDataUrl(file) : await shrink(file), file.name));
  } catch {
    await speak('I could not open that file.');
  } finally {
    busy = false;
    listen();
  }
});

async function startCamera() {
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } });
  } catch {
    return 'I could not open the camera.';
  }
  $('camera').srcObject = camera;
  $('camera').hidden = $('capture').hidden = false;
  await $('camera').play();
  $('camera').scrollIntoView({ block: 'center' });
  return 'Hold their bill in front of the camera, then say capture.';
}

function stopCamera() {
  camera?.getTracks().forEach((track) => track.stop());
  camera = null;
  $('camera').hidden = $('capture').hidden = true;
}

async function capture() {
  const video = $('camera');
  const canvas = el('canvas', { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext('2d').drawImage(video, 0, 0);
  const photo = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  stopCamera();
  return attach(await shrink(photo), 'bill-photo.jpg');
}

// ---- downloads ----

const heading = (bill) => `${isOrder(bill) ? 'Purchase order' : 'Bill'} ${bill.id ?? 'DRAFT'} - ${bill.supplier ?? 'supplier not given'} - ${bill.date ?? 'not saved'}`;
const grid = (record) => (isOrder(record) ? [ORDER_HEADINGS, ...orderRows(record)] : [HEADINGS, ...itemRows(record)]);

function pdfLines(bill) {
  return [
    heading(bill), '',
    ...(bill.items.length ? columns(grid(bill)) : ['No items.']), '',
    ...(isOrder(bill) ? [] : billFooter(bill).map(([name, value]) => `${name}: ${value}`)),
    ...(bill.upload ? ['', `Their bill: ${bill.upload.name}`, bill.upload.note, ...(bill.upload.problems ?? [])] : []),
  ];
}

const fileName = (bill) => bill.id ?? `${bill.kind ?? 'bill'}-DRAFT`;
const exportPdf = () => downloadPdf(fileName(shown()), pdfLines(shown()));
const exportCsv = () => downloadCsv(fileName(shown()),
  [[heading(shown())], ...grid(shown()), ...(isOrder(shown()) ? [] : [[], ...billFooter(shown())])]);

function exportAll() {
  const saved = bills.filter((b) => !isOrder(b));
  const orders = bills.filter(isOrder);
  if (!bills.length) return false;
  const section = (list, label, headings, rows) => (list.length
    ? [[label, 'Date', 'Supplier', ...headings], ...list.flatMap((b) => rows(b).map((row) => [b.id, b.date, b.supplier, ...row])), []]
    : []);
  downloadCsv('voice-records', [
    ...section(saved, 'Bill', HEADINGS, itemRows),
    ...section(orders, 'Order', ORDER_HEADINGS, orderRows),
  ]);
  return true;
}

// ---- drawing ----

function render() {
  const bill = shown();
  $('current').hidden = !bill;
  $('their-bill').hidden = isOrder(bill);
  if (isOrder(bill)) {
    $('sheet').replaceChildren(
      el('h2', {}, bill.id ? `Purchase order ${bill.id}` : 'New purchase order (not sent)'),
      el('p', { className: 'hint' }, `${bill.supplier ?? 'Supplier not given yet'}${bill.date ? ` · sent ${bill.date}` : ''}`),
      bill.items.length ? table(ORDER_HEADINGS, orderRows(bill)) : el('p', {}, 'No items yet.'),
    );
  } else if (bill) {
    const upload = bill.upload;
    const parts = [
      el('h2', {}, bill.id ? `Bill ${bill.id}` : 'New bill (not saved)'),
      el('p', { className: 'hint' }, `${bill.supplier ?? 'Supplier not given yet'}${bill.date ? ` · ${bill.date}` : ''}`),
      bill.items.length ? table(HEADINGS, itemRows(bill)) : el('p', {}, 'No items yet.'),
      el('div', { className: 'stats money' }, ...billFooter(bill).slice(0, 4)
        .map(([name, value]) => el('div', { className: 'stat' }, el('b', {}, value), el('span', {}, name)))),
      el('p', { className: 'hint' }, `Payable counts only good units, up to the promised number. GST ${bill.gstPercent}% (say "GST 18" to add it).`),
      upload && el('h2', { className: 'sub' }, 'Their bill'),
      upload && el('p', {}, upload.note),
      upload?.problems?.length ? el('ul', { className: 'warnings' }, ...upload.problems.map((p) => el('li', {}, p))) : null,
      upload?.dataUrl.startsWith('data:image/') ? el('img', { className: 'billphoto', src: upload.dataUrl, alt: 'Supplier bill' }) : null,
      upload && el('a', { className: 'btn secondary no-print', href: upload.dataUrl, download: upload.name }, 'Download their bill'),
    ];
    $('sheet').replaceChildren(...parts.filter(Boolean));
  }
  $('save').hidden = !draft || bill !== draft;
  $('save').textContent = isOrder(bill) ? 'Send to site' : 'Save bill';
  $('saved').replaceChildren(bills.length
    ? table(['Number', 'Date', 'Supplier', 'Balance', ''], bills.map((b) => [
        b.id, b.date, b.supplier, isOrder(b) ? 'Order' : billFooter(b)[3][1],
        button('Open', () => { viewing = b; stopCamera(); render(); $('current').scrollIntoView(); }),
      ]))
    : el('p', { className: 'hint' }, 'Nothing saved yet.'));
}

const run = async (name) => {
  if (busy) return;
  busy = true;
  recognition?.abort();
  try {
    const reply = await act(name);
    persist();
    render();
    if (reply) await speak(reply);
  } finally {
    busy = false;
    listen();
  }
};

$('save').addEventListener('click', () => run('save').then(() => {
  const question = isOrder(draft) ? 'Send this order to the SamaanCheck site? Anyone using the site can see it.' : 'Save this bill?';
  if (pending === 'save' && !handsFree && confirm(question)) run('yes');
}));
$('new-bill').addEventListener('click', () => run('new'));
$('new-order').addEventListener('click', () => run('neworder'));
$('photo').addEventListener('click', () => run('photo'));
$('capture').addEventListener('click', () => run('capture'));
$('pdf').addEventListener('click', exportPdf);
$('csv').addEventListener('click', exportCsv);
$('all').addEventListener('click', exportAll);
$('print').addEventListener('click', () => window.print());

asked = draft ? nextQuestion(draft) : null;
render();
// Linked from the receiving page: "No purchase order? Make one by voice".
if (location.hash === '#order') run('neworder');
