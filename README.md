# SamaanCheck

When a delivery reaches a warehouse, someone counts the boxes, checks them against the order, and then fills in the same facts again on a few different forms. SamaanCheck lets you just say what you see:

> "Invoice mein 50 Bosch switches hain. 48 mile. Do cartons damaged hain. Baaki sab theek hai."

From that it drafts a Goods Receipt Note (GRN) and a supplier discrepancy report. Stock only changes after a supervisor approves. Hindi, English and Hinglish all work.

This is a demo with made-up data, not something to run a real godown on yet.

![The SamaanCheck home page](docs/home.png)

## Contents

- [Quick start](#quick-start)
- [A tour](#a-tour)
- [How a delivery flows through the site](#how-a-delivery-flows-through-the-site)
- [Architecture](#architecture)
- [With and without a key](#with-and-without-a-key)
- [What's real and what isn't](#whats-real-and-what-isnt)
- [Project layout](#project-layout)

## Quick start

You need Node 22.9 or newer. There are no packages to install and no key is required.

```bash
git clone https://github.com/ShubhamY90/SamaanCheck.git
```

```bash
cd SamaanCheck
```

```bash
npm start
```

Then open http://127.0.0.1:5173 in Chrome.

For better understanding of messy speech you can add a Gemini key in a file called `.env`, then restart:

```
GEMINI_API_KEY=your-key
```

Don't commit `.env` (it's already in `.gitignore`).

| Setting | What it does | Default |
| --- | --- | --- |
| `GEMINI_API_KEY` | Turns on the Gemini features | not set |
| `PORT` | Port for the local server | `5173` |
| `SAMAAN_API` | Where purchase orders are sent | `https://samaancheck.vercel.app/api` |

### Try it in a minute

1. Click **Use sample invoice**, then **Use sample command** (or say it yourself).
2. Click **Check shipment**. The Bosch switches come up 2 short, with 2 damaged cartons.
3. You can't approve yet. "Two cartons" doesn't say how many switches are broken, so enter the number.
4. Type a supervisor name and approve.
5. Open **Bills** to see what to pay and what to tell the dealer.

**Reset demo** clears the stock, the approval and any payments you entered.

## A tour

### Receiving

Add the invoice (type it or upload a photo), then describe the delivery. Ordered, invoiced, received and damaged sit side by side, and anything unclear is flagged for you to fill in.

![Checking a delivery: two switches short and a missing damage count](docs/verify.png)

It isn't limited to the sample products. Say "50 taps, 40 washer" and you get a line for each. A product that isn't on the order is marked as such, and you can change its ordered quantity. If nothing you mention is on the sample order, the sample products are left out.

After approval you get the GRN and the discrepancy report, to print or download.

![Goods Receipt Note and supplier discrepancy report](docs/paperwork.png)

### Voice agent

Hands-free, apart from the first tap on **Start**.

1. "Create a new bill."
2. "50 Bosch switches promised, 48 delivered, 2 damaged, 120 rupees each." It reads back what it heard and asks for anything missing.
3. "Save", then "yes".
4. "Take a photo" and then "capture", or tap **Upload their bill**.
5. "Download PDF" or "download CSV".

![A bill built by the voice agent](docs/agent-bill.png)

Listening uses the browser's voice recognition, so it needs Chrome or Edge, and you can type instead. Choosing a file needs a tap, because browsers don't let a page open the file picker by voice. These bills are kept separately from the Bills page.

### Purchase orders by voice

No purchase order yet? Say "new purchase order", then list what you want: "50 taps at 80 rupees, 40 washers". Name the supplier, say "send", then "yes". Your words become a supplier and a list of items, which is created on the shared [SamaanCheck site](https://samaancheck.vercel.app).

![A purchase order ready to send](docs/agent-order.png)

That site has no login for creating orders, so don't put anything private in one. The app reads the order back after sending and tells you if it can't find it.

### Bills

What's been paid, what to pay or get back, what the dealer needs to redeliver, and a message for the dealer that you can speak into, edit, remove, copy or download. A product with no quotation shows "Rate needed" until you type its rate.

![A bill showing billed, payable and balance](docs/bills.png)

### Prices

Past quotations and how each rate changed.

![Price history for each product](docs/prices.png)

## How a delivery flows through the site

```mermaid
flowchart TD
    A([Goods are expected]) --> B{Purchase order exists?}
    B -- No --> C[Agent page: speak the order]
    C --> D[Confirm with yes]
    D --> E[(Order created on the SamaanCheck site)]
    B -- Yes --> F[Receiving: add the invoice]
    F --> G[Speak or type the inspection]
    G --> H[Compare ordered, invoiced, received, damaged]
    H --> I{Anything missing or unclear?}
    I -- Yes --> J[Person fills it in]
    J --> H
    I -- No --> K[Supervisor approves]
    K --> L[Stock updated]
    K --> M[GRN and discrepancy report]
    K --> N[Bills: payable amount and balance]
    N --> O[Message the dealer]
    M --> P([Print or download PDF and CSV])
    N --> P
```

An order created on the shared site doesn't yet become the order on the Receiving page; that still uses the sample order.

The voice agent has its own shorter loop:

```mermaid
flowchart LR
    A[Listen] --> B{Short command?}
    B -- Yes --> E[Do it: save, send, download, photo]
    B -- No --> C[Turn the sentence into items and numbers]
    C --> D[Update the draft and read it back]
    D --> F[Ask for anything missing]
    E --> G[Speak the reply]
    F --> G
    G --> A
```

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        direction TB
        UI[Pages: Receiving, Agent, Bills, Prices]
        Logic[Rules, matching, money and exports]
        Store[(localStorage)]
        Speech[Browser speech recognition]
        OCR[Tesseract.js from a CDN]
        UI --> Logic
        Logic --> Store
        Speech --> UI
        OCR --> UI
    end
    subgraph Local["Local Node server (server.js)"]
        direction TB
        Static[Serves an allow-list of files]
        API[/api endpoints/]
    end
    Gemini[[Gemini API, optional]]
    Site[[SamaanCheck site]]

    Static --> UI
    UI --> API
    API -- only with a key --> Gemini
    API -- confirmed orders --> Site
```

There's no framework, no build step and no npm packages. Models only turn speech into words and fields. Matching quantities and working out money is ordinary code with tests.

| Endpoint | Used for | Needs a key |
| --- | --- | --- |
| `GET /api/voice` | Is Gemini transcription available? | No |
| `POST /api/transcribe` | Recording to text | Yes |
| `POST /api/parse` | Inspection sentence to quantities | Yes |
| `POST /api/agent` | Agent sentence to items and prices | Yes |
| `POST /api/read-bill` | Read a supplier's bill photo or PDF | Yes |
| `POST /api/orders` | Create a purchase order on the shared site | No |

Without a key the browser does the understanding itself with hand-written rules. The server only accepts requests addressed to `localhost` or `127.0.0.1`, and the key never reaches the browser.

## With and without a key

| | Without a key | With a Gemini key |
| --- | --- | --- |
| Voice on Receiving and dealer message | Browser recognition | Gemini transcription, or the browser |
| Voice on the Agent page | Browser recognition | Browser recognition |
| Understanding | Rules; simple phrasing works best | Free-form Hindi, English and Hinglish |
| Supplier's bill on the Agent page | Attached, not read | Read and compared with your count |
| Paperwork, money, downloads, orders | Yes | Yes |

With a key set, transcripts, recordings and bill photos you check are sent to Google and count against your account. On the free tier, voice transcription is limited to 3 recordings a minute, with a daily cap too. If the limit is hit, Receiving switches to browser voice and asks you to say it again.

Gemini can be busy. The app tries `gemini-3.8-flash`, then `gemini-3.6-flash`, then `gemini-3.5-flash-lite`, so a reply can sometimes take 25 seconds or more. Transcription uses `gemini-3.5-transcribe`.

## What's real and what isn't

- **Sample data** is made up: the purchase order (`src/data.js`), past bills, quotations and 18% GST (`src/history.js`).
- **Amount to pay** assumes you pay only for good units. On the Bills page it uses the lower of the quoted and billed rate. Check that against your supplier's terms.
- **Stock, bills and approvals** live in your browser's local storage. There's no login, so the supervisor name is taken on trust.
- **Browser voice** needs internet, and Chrome sends the audio to Google even without a key.
- **Invoice photos** on Receiving are read by Tesseract.js. English only, and it struggles with anything but simple layouts. Damage photos disappear when you reload.
- **PDF downloads** handle English text only, so use **Print** for Hindi names or damage photos.
- **Wispr Flow** works as dictation: with its desktop app running, click in a text box and use your Flow shortcut. It isn't an API integration.

We haven't measured how accurately any of this understands real warehouse speech. Microphone input, camera, invoice photo OCR and printing still need a proper test.

## Project layout

| File | What it does |
| --- | --- |
| `index.html`, `src/app.js` | Receiving page |
| `agent.html`, `src/agent.js` | Voice agent page |
| `bills.html`, `src/bills.js` | Bills and dealer message |
| `prices.html`, `src/prices.js` | Price history |
| `src/parse.js`, `src/order.js` | Offline rules, and products that aren't on the order |
| `src/voicebill.js` | What the agent understands without a model, and its arithmetic |
| `src/reconcile.js` | Ordered vs invoiced vs received, and what goes into stock |
| `src/money.js`, `src/export.js` | Bill calculations and downloads |
| `src/record.js`, `src/dictate.js` | Microphone recording and dictation |
| `src/gemini.js`, `src/extract.js`, `src/assistant.js` | Gemini calls, prompts and checks on replies |
| `src/site.js` | Sending purchase orders to the shared site |
| `src/fx.js`, `styles.css` | Look and animations |
| `server.js` | Serves the pages and keeps the key away from the browser |
| `test/` | Tests |
| `submission/` | Pitch PDF, demo video and voiceover script (the video shows an earlier version) |

Run the tests with `npm test`. They use stand-ins for Gemini and the shared site, so they check our code, not how good the models are.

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
- Use orders from the shared site on the Receiving page.
- Add a database, user logins and an audit trail, then host it online.
