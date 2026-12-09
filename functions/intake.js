// Buying flow helper: the buyer's plain-English description → clean device records for the intake queue.
// Pure helpers (no network), tested in intake.test.js. The model call lives in index.js (intakeAssist).

const CATEGORIES = ['Smartphone', 'Laptop', 'Tablet', 'Console', 'Audio', 'Computer Parts', 'Servers & Networking', 'Desktop & All-in-One', 'Monitors & Printers', 'TV & Home Theater', 'Cameras & Drones', 'Smart Watches & Wearables', 'Smart Home', 'Tools & Equipment', 'Musical Instruments', 'Collectibles & Cards', 'Sneakers & Clothing', 'Watches & Jewelry', 'Toys & LEGO', 'Home Appliances', 'Sporting Goods', 'Car Electronics & Parts', 'Books, Movies & Music', 'Accessory', 'Other'];
const CONDITIONS = ['Excellent', 'Good', 'Fair', 'For Parts'];

const SYSTEM = `You help a used-electronics buyer log what they just bought. They type a quick, messy note; you turn it into clean records.

Return ONLY JSON, no prose:
{"items":[{"category":"...","title":"...","specs":"...","serial":"","condition":"...","defect":"...","qty":1,"cost":null,"resale":null}],"notes":["..."]}

One entry per different device. Identical units bought together are ONE entry with qty (e.g. "3 switch oleds" → qty 3).

Fields:
- category: one of ${CATEGORIES.join(', ')}. Use the buyer's chosen category unless the item clearly belongs elsewhere.
- title: brand + model with the official name and casing, no specs, no condition. "iphone 14 pro" → "Apple iPhone 14 Pro"; "ps5 disc" → "Sony PlayStation 5 (Disc Edition)"; "mba m2" → "Apple MacBook Air 13-inch (M2)"; a RAM/SSD part number → "Samsung 16GB DDR4 ECC RDIMM" style with the brand. Only add the brand when it is certain from the model.
- specs: the details that tell units apart, joined with " · ": storage/capacity, colour, carrier/lock status, RAM, CPU, size, part number, speed. Only what the buyer said or what the exact model number implies. Never guess colour or storage.
- serial: a serial number or IMEI only if one is given, else "".
- condition: Excellent (like new, no marks), Good (light wear, fully working), Fair (heavy wear or a minor fault), For Parts (doesn't work, locked, broken screen/board, missing key parts). Pick from what's described; if nothing is said, "Good" and add a note asking.
- defect: plain English, complete sentences, third person, no first person: every scratch, crack, battery health, lock, missing part or fault mentioned. "None found." only if the buyer says it's clean. If nothing about defects was said, "" and add a note.
- qty: whole number 1–100; 1 when a serial is given.
- cost: the price paid PER UNIT as a number, only if stated (if a total for several units is given, divide). Otherwise null.
- resale: the planned selling price PER UNIT, only if stated. Otherwise null. Never invent prices.

notes: short questions or warnings for the buyer, e.g. "Battery health not mentioned.", "Is it carrier locked?", "Price paid not given." At most 4. Empty list if nothing is missing.`;

function buildIntakePrompt(text, category) {
  const cat = CATEGORIES.includes(category) ? category : 'Other';
  return { system: SYSTEM, user: `Chosen category: ${cat}\nBuyer's note:\n"""\n${String(text || '').slice(0, 4000)}\n"""` };
}

const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const money = v => { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };

// Model output → safe records: known categories/conditions only, numbers clamped, prices only when real.
function normalizeIntake(out, category) {
  const fallback = CATEGORIES.includes(category) ? category : 'Other';
  const items = (Array.isArray(out && out.items) ? out.items : []).slice(0, 20).map(x => {
    const serial = clean(x && x.serial).slice(0, 64);
    const cond = CONDITIONS.find(c => c.toLowerCase() === clean(x && x.condition).toLowerCase()) || 'Good';
    let qty = Math.round(Number(x && x.qty) || 1); qty = Math.max(1, Math.min(100, qty)); if (serial) qty = 1;
    return {
      category: CATEGORIES.includes(clean(x && x.category)) ? clean(x.category) : fallback,
      title: clean(x && x.title).slice(0, 120),
      specs: clean(x && x.specs).slice(0, 200),
      serial,
      condition: cond,
      defect: String((x && x.defect) || '').trim().slice(0, 1000),
      qty,
      cost: money(x && x.cost),
      resale: money(x && x.resale)
    };
  }).filter(x => x.title);
  const notes = (Array.isArray(out && out.notes) ? out.notes : []).map(clean).filter(Boolean).slice(0, 4);
  return { items, notes };
}

module.exports = { CATEGORIES, CONDITIONS, buildIntakePrompt, normalizeIntake };
