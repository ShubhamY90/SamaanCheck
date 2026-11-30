// Rule-based extraction for Hindi / English / Hinglish receiving commands.
// It never guesses a quantity: anything it cannot place becomes a warning.

const DEVANAGARI = {
  'इनवॉइस': 'invoice', 'इनवाइस': 'invoice', 'बिल': 'bill', 'में': 'mein', 'से': 'se',
  'मिले': 'mile', 'मिला': 'mila', 'मिली': 'mili', 'आए': 'aaye', 'आये': 'aaye',
  'है': 'hai', 'हैं': 'hain', 'और': 'aur', 'लेकिन': 'lekin',
  'डैमेज': 'damaged', 'डैमेज्ड': 'damaged', 'खराब': 'kharab', 'ख़राब': 'kharab', 'टूटे': 'toote', 'टूटा': 'toota',
  'कार्टन': 'carton', 'कार्टून': 'carton', 'डिब्बे': 'dabbe', 'पीस': 'piece',
  'कम': 'kam', 'ज्यादा': 'zyada', 'ज़्यादा': 'zyada', 'एक्स्ट्रा': 'extra',
  'बाकी': 'baaki', 'बाक़ी': 'baaki', 'सब': 'sab', 'ठीक': 'theek', 'नहीं': 'nahi', 'कोई': 'koi',
  'बॉश': 'bosch', 'बोश': 'bosch', 'स्विच': 'switch', 'स्विचेस': 'switches',
  'हैवेल्स': 'havells', 'एमसीबी': 'mcb', 'एंकर': 'anchor', 'सॉकेट': 'socket', 'सॉकेट्स': 'sockets',
  'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'chaar', 'पांच': 'paanch', 'पाँच': 'paanch',
  'छह': 'chhah', 'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das',
  'बीस': 'bees', 'तीस': 'tees', 'चालीस': 'chalis', 'अड़तालीस': 'adtalis', 'पचास': 'pachas',
};

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, saat: 7,
  aath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, chaalis: 40, adtalis: 48, pachas: 50, pachaas: 50,
};
const TENS = new Set([20, 30, 40, 50]);

const CARTON = /^(cartons?|box|boxes|dabba|dabbe|peti|petiyan)$/;
const DAMAGE = /^(damage|damaged|damages|toota|toote|tooti|tuta|tute|tuti|kharab|broken|defective)$/;
const SHORT = /^(kam|missing|short|shortage)$/;
const EXTRA = /^(extra|zyada|jyada|excess|additional)$/;
const RECEIVED = /^(mile|mila|mili|aaye|aaya|aayi|aye|received|receive|got|delivered|pahunche)$/;
const REFERENCE = /^(invoice|bill|po|order|ordered|challan)$/;
const NEGATION = /^(no|not|nahi|nahin|koi)$/;
const OK = /^(theek|thik|ok|okay|fine|sahi|good)$/;
const REST = /^(baaki|baki|rest|everything|sab|all)$/;
const CLAUSE_END = /^(hai|hain|mile|mila|mili|aaye|aaya|aayi)$/;
const CONJUNCTION = /^(aur|and|lekin|but|par|magar)$/;
// A bare "do" is only the number two when followed by something countable.
const AFTER_DO = (t) => !t || CARTON.test(t) || DAMAGE.test(t) || SHORT.test(t) || EXTRA.test(t) ||
  RECEIVED.test(t) || /^(piece|pieces|unit|units|nag)$/.test(t);

export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
    .replace(/[ऀ-ॣॱ-ॿ]+/g, (w) => DEVANAGARI[w] ?? w)
    .replace(/।/g, '.');
}

export const singular = (w) => w.replace(/(ches|shes|xes)$/, (m) => m.slice(0, -2)).replace(/([^s])s$/, '$1');

export const itemId = (name) => `x-${name.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).map(singular).join('-')}`;

// Words that are never part of a product's name.
const FILLER = /^(the|a|an|of|is|are|was|were|we|i|have|has|had|only|came|arrived|out|check|there|total|qty|quantity|ke|ka|ki|ko|hue|hua|kiye|tha|thi|the|bhi|sirf|wale|wala|please|add|item|items|rupees|rupaye|price|rate|each|at|do|and|with|from|today|piece|pieces|unit|units|nag|nos|pcs)$/;
const GRAMMAR = [CARTON, DAMAGE, SHORT, EXTRA, RECEIVED, REFERENCE, NEGATION, OK, REST, CLAUSE_END, CONJUNCTION, FILLER, /^(mein|me|main|se)$/];
const isName = (t) => !/^\d+$/.test(t) && !(t in NUMBER_WORDS) && !GRAMMAR.some((re) => re.test(t));

/** The product words of every clause that also gives a count. */
export function productClauses(transcript) {
  return splitClauses(transcript)
    .filter((tokens) => numbersIn(tokens, new Set(tokens.filter(isName).map(singular))).length)
    .map((tokens) => tokens.filter(isName))
    .filter((words) => words.length);
}

function itemsIn(tokens, items) {
  const words = new Set(tokens.map(singular));
  const scored = items
    .map((item) => ({ item, score: item.keywords.filter((k) => words.has(singular(k))).length }))
    .filter((s) => s.score > 0);
  const best = Math.max(0, ...scored.map((s) => s.score));
  return scored.filter((s) => s.score === best).map((s) => s.item);
}

function numbersIn(tokens, names) {
  const found = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    let value = null;
    if (/^\d+$/.test(t)) value = Number(t);
    else if (t in NUMBER_WORDS) {
      if (t === 'do' && !(AFTER_DO(tokens[i + 1]) || names.has(singular(tokens[i + 1])))) continue;
      value = NUMBER_WORDS[t];
      const next = NUMBER_WORDS[tokens[i + 1]];
      // "forty eight" -> 48
      if (TENS.has(value) && next > 0 && next < 10 && tokens[i + 1] !== 'do') {
        found.push({ value: value + next, at: i, end: i + 1 });
        i++;
        continue;
      }
    }
    if (value !== null) found.push({ value, at: i, end: i });
  }
  return found;
}

function splitClauses(text) {
  const clauses = [];
  for (const sentence of normalize(text).split(/[.!?;\n,]+/)) {
    let current = [];
    const flush = () => { if (current.length) clauses.push(current); current = []; };
    for (const token of sentence.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)) {
      if (CONJUNCTION.test(token)) { flush(); continue; }
      current.push(token);
      // Speech transcripts often have no punctuation; Hindi is verb-final.
      const hasFact = current.some((t) => /^\d+$/.test(t) || t in NUMBER_WORDS || DAMAGE.test(t) || OK.test(t));
      if (CLAUSE_END.test(token) && hasFact) flush();
    }
    flush();
  }
  return clauses.filter((c) => !c.every((t) => CLAUSE_END.test(t)));
}

/**
 * @param {string} transcript
 * @param {{id:string,name:string,keywords:string[]}[]} items purchase-order lines
 */
export function parseCommand(transcript, items) {
  const result = { lines: {}, restOk: false, warnings: [] };
  const names = new Set(items.flatMap((i) => i.keywords.map(singular)));
  let context = items.length === 1 ? items[0] : null;

  const line = (id) => (result.lines[id] ??= {
    invoiced: null, received: null, damaged: null, damagedCartons: null,
    short: null, extra: null, ok: false,
  });
  const add = (record, key, value) => { record[key] = (record[key] ?? 0) + value; };

  for (const tokens of splitClauses(transcript)) {
    const phrase = tokens.join(' ');
    const has = (re) => tokens.some((t) => re.test(t));
    const mentioned = itemsIn(tokens, items);
    const numbers = numbersIn(tokens, names);

    if (has(REST) && has(OK)) { result.restOk = true; continue; }

    if (mentioned.length > 1) {
      result.warnings.push(`Which product? "${phrase}" matches ${mentioned.map((m) => m.name).join(' and ')}.`);
      context = null;
      continue;
    }
    if (mentioned.length === 1) context = mentioned[0];

    const factual = numbers.length || has(DAMAGE) || has(SHORT) || has(EXTRA) || has(OK);
    if (!factual) continue;
    if (!context) {
      result.warnings.push(`No product named for "${phrase}". Say the product name or edit the table.`);
      continue;
    }
    const record = line(context.id);

    if (!numbers.length) {
      if (has(DAMAGE) && has(NEGATION)) record.damaged = 0;
      else if (has(DAMAGE) || has(SHORT) || has(EXTRA)) {
        result.warnings.push(`${context.name}: "${phrase}" has no quantity.`);
      } else if (has(OK)) record.ok = true;
      continue;
    }

    // "50 taps" and nothing else: a count of what is in front of the worker.
    const keys = new Set(context.keywords.map(singular));
    if (numbers.length === 1 && mentioned.length === 1
      && tokens.every((t, i) => (i >= numbers[0].at && i <= numbers[0].end) || keys.has(singular(t)) || /^(piece|pieces|unit|units|nag)$/.test(t))) {
      record.received = numbers[0].value;
      continue;
    }

    numbers.forEach((n, index) => {
      // Words belonging to this number: up to the neighbouring numbers.
      const before = tokens.slice(index ? numbers[index - 1].end + 1 : 0, n.at);
      const after = tokens.slice(n.end + 1, numbers[index + 1]?.at ?? tokens.length);
      const near = [...after, ...(index === 0 ? before : [])];
      const tail = after.join(' ');
      const isTotal = /^(\S+ ){0,3}?(me|mein|main) se\b/.test(tail) || before.slice(-2).join(' ') === 'out of';

      if (isTotal) record.invoiced = n.value;
      else if (near.some((t) => DAMAGE.test(t))) {
        add(record, near.some((t) => CARTON.test(t)) ? 'damagedCartons' : 'damaged', n.value);
      } else if (near.some((t) => SHORT.test(t))) add(record, 'short', n.value);
      else if (near.some((t) => EXTRA.test(t))) add(record, 'extra', n.value);
      else if (near.some((t) => RECEIVED.test(t))) record.received = n.value;
      else if (near.some((t) => REFERENCE.test(t))) record.invoiced = n.value;
      else result.warnings.push(`${context.name}: not sure what "${n.value}" means in "${phrase}".`);
    });
  }
  return result;
}
