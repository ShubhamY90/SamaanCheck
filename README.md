# SamaanCheck

When a delivery reaches a warehouse, someone counts the boxes, checks them against the order, and then fills in the same facts again on a few different forms. SamaanCheck lets you just say what you see:

> "Invoice mein 50 Bosch switches hain. 48 mile. Do cartons damaged hain. Baaki sab theek hai."

From that it drafts a Goods Receipt Note (GRN) and a supplier discrepancy report. Stock only changes after a supervisor approves. Hindi, English and Hinglish all work.

It isn't limited to the sample products. Say "50 taps, 40 washer" and you get a line for each. A product that isn't on the order is marked as such, and you can change its ordered quantity. If nothing you mention is on the sample order, the sample products are left out. The Bills page asks you for a rate, since there's no quotation for it.

This is a demo with a made-up purchase order, not something to run a real godown on yet.

## Running it

You need Node 22.9 or newer.

```bash
npm start
```

Then open http://127.0.0.1:5173 in Chrome.

It works without any API key, using a set of hand-written rules. For better understanding of messy speech, put a key in a file called `.env`:

```
GEMINI_API_KEY=your-key
```

Restart after editing. The page always tells you what read your sentence: Gemini or the offline rules.

Please don't commit `.env` (it's already in `.gitignore`). With a key set, each check sends the transcript to Google and counts against your account. On the free tier, voice transcription is limited to 3 recordings a minute.

Gemini can be busy. The app tries `gemini-3.8-flash`, then `gemini-3.6-flash`, then `gemini-3.5-flash-lite`, so a reply can sometimes take 25 seconds or more.

## Trying the demo

1. Click **Use sample invoice**, then **Use sample command** (or say it yourself).
2. Click **Check shipment**. The Bosch switches come up 2 short, with 2 damaged cartons.
3. You can't approve yet. "Two cartons" doesn't say how many switches are broken, so the app asks instead of guessing. Enter the number, and attach a photo if you like.
4. Type a supervisor name and approve. Stock updates and the paperwork loses its DRAFT mark.
5. Use **Print / save PDF** for the documents.

**Reset demo** clears the stock, the approval and any payments you entered.

## Voice agent

Open **Agent** (`/agent.html`), tap **Start** once, then talk:

1. "Create a new bill."
2. "50 Bosch switches promised, 48 delivered, 2 damaged, 120 rupees each." It reads back what it heard and asks for anything missing.
3. "Save", then "yes".
4. "Take a photo" and then "capture", or tap **Upload their bill**. It lists where the supplier's bill differs from what you said.
5. "Download PDF" or "download CSV".

Listening uses the browser's voice recognition, so it needs Chrome or Edge. You can type instead. Choosing a file needs a tap, because browsers don't let a page open the file picker by voice. Understanding free speech and reading bill photos need a Gemini key; without one only fixed phrasing works. Always check numbers on screen: recognition can mishear them. These bills are kept in your browser, separately from the Bills page.

### Purchase orders by voice

If there's no purchase order yet, say "new purchase order" (or press the button), then list what you want: "50 taps at 80 rupees, 40 washers". Name the supplier, say "send", then "yes". The app turns it into a supplier and a list of items and creates it on the SamaanCheck site (`https://samaancheck.vercel.app`, set `SAMAAN_API` to use another). No key is needed.

That site is shared and has no login for creating orders, so don't put anything private in one. The app reads the order back after sending and tells you if it can't find it. The new order doesn't yet become the order on this app's Receiving page.

## Bills, prices and downloads

- **Bills** (`/bills.html`): past bills and the one for your approved shipment, what's paid, what to pay or get back, what to ask the dealer to redeliver, and a message for the dealer that you can speak into, edit, remove, copy or download.
- **Prices** (`/prices.html`): past quotations and how each rate changed.
- Records download as CSV or PDF. The built-in PDF handles English text only, so use **Print** for Hindi names or damage photos.

The past bills, quotations, rates and 18% GST are made up (`src/history.js`). The amount to pay assumes you pay only for good units, at the lower of the quoted and billed rate. Check that against your supplier's terms.

## What's real and what isn't

- **Voice** is transcribed by `gemini-3.5-transcribe` when a Gemini key is set: record, press Stop, and the text appears. The recording goes to Google. You can switch to Chrome's built-in live recognition in the dropdown, which also needs internet and also sends audio to Google. If Gemini's limit is hit, the page switches to browser voice and asks you to say it again. Recordings stop at two minutes.
- **Wispr Flow** also works: with its desktop app running, click in the transcript box and dictate with your Flow shortcut instead of using the mic button. This is plain dictation, not an API integration.
- **Invoice photos** are read by Tesseract.js, loaded from a CDN. English only, and it struggles with anything but simple layouts.
- **The purchase order** is hard-coded in `src/data.js`.
- **Stock and approvals** live in your browser's local storage. There's no login, so the supervisor name is taken on trust.
- **Photos** disappear when you reload.

We haven't measured how accurately any of this understands real warehouse speech. Microphone input, invoice photo OCR and printing still need a proper test.

## Where the code is

| File | What it does |
| --- | --- |
| `src/parse.js` | The offline rules |
| `src/site.js` | Sending purchase orders to the shared site |
| `src/order.js` | Products that aren't on the order |
| `src/gemini.js` | Gemini transcription and understanding |
| `src/extract.js` | The prompt and checks on the model's reply |
| `src/record.js` | Microphone recording |
| `src/reconcile.js` | Ordered vs invoiced vs received, and what goes into stock |
| `src/app.js` | The page |
| `src/agent.js`, `src/voicebill.js`, `src/assistant.js` | Voice agent: page, bill logic, model prompts |
| `src/money.js`, `src/export.js` | Bill calculations and downloads |
| `src/fx.js` | Animations only |
| `server.js` | Serves the page and keeps API keys away from the browser |

Run the tests with `npm test`. They use stand-ins for Gemini, so they check our code, not how good the models are.

## An idea we haven't built: an offline app

Basements and godowns often have bad signal, so the next step we'd like to explore is a phone app that does the whole job on the device. None of this exists yet, and it's separate from the website above.

Rather than one big model, we'd use three small ones:

| Job | Candidates | Rough size |
| --- | --- | --- |
| Speech to text | Whisper small (whisper.cpp) or AI4Bharat's Indic speech models | 100–600 MB |
| Picking out product, quantity and damage | A small tagger fine-tuned from MuRIL or IndicBERT | 50–250 MB |
| Reading invoices | ML Kit on-device or PaddleOCR | tens of MB |

The sizes are estimates, and licences and versions need checking.

We lean towards a tagger for the middle step because it labels words the worker actually said, so it's much less likely to invent a number. Its weak spot is corrections like "48, nahi 46". A small language model (a compact Gemma or Qwen) would cope better with that, but it's around 1 GB or more and harder on the phone.

The app would ask the worker to confirm anything it's unsure of, queue approved GRNs, and sync them when the signal returns.

We suspect hearing correctly is harder than understanding: noise, accents, brand names and mixed languages. So before choosing models we'd record 100–200 commands in a noisy room, write down the right answers, and compare wrong quantities, speed, memory and app size on a cheap Android phone.

## Other things to do

- Import real purchase orders and invoices.
- Add a database, user logins and an audit trail.
