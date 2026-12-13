'use strict';
// AI fill for eBay item details: ask the model only for the details that are still empty, give it eBay's
// allowed values, and keep only answers that pass the same rules eBay applies. Pure helpers (tested).
const { matchSuggestion } = require('./ebaysell');

function buildAspectPrompt({ title, category, rows, notes, specs, condition }, aspects) {
  const system = 'You fill eBay item specifics for a used-electronics reseller. Answer only from the item information given and well-known facts about that exact model or part number (for example, a DDR4 RDIMM has 288 pins; an M.2 2280 NVMe SSD uses a PCIe interface). If you are not sure, leave the value as an empty string. Never invent serial numbers, dates or measurements. For a detail with allowed values, answer with one of them exactly. Reply with JSON only: {"Detail name": "value", ...}.';
  const list = aspects.map(a => `- ${a.name}${a.required ? ' (required)' : ''}${a.options && a.options.length ? `${a.selectOnly ? ' — pick one of' : ' — eBay suggests'}: ${a.options.slice(0, 40).join(' | ')}` : ''}`).join('\n');
  const user = `Item title: ${title || ''}\neBay category: ${category || ''}\nCondition: ${condition || ''}\nSpecs: ${specs || ''}\nDetails already known:\n${(rows || []).map(r => `- ${r.label}: ${r.value}`).join('\n') || '- none'}\nSeller notes: ${String(notes || '').slice(0, 1500)}\n\nFill these eBay item details:\n${list}`;
  return { system, user };
}

function parseAspectAnswer(raw, aspects) {
  let obj = {};
  try { obj = JSON.parse(String(raw || '').replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch (e) { return {}; }
  const out = {};
  for (const a of aspects) {
    let v = obj[a.name]; if (Array.isArray(v)) v = v[0];
    v = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (!v || /^(n\/?a|unknown|none|not specified|-)$/i.test(v)) continue;
    if (a.options && a.options.length) { const m = matchSuggestion(v, a.options); if (a.selectOnly && !m) continue; if (m) v = m; }
    out[a.name] = v.slice(0, 65);
  }
  return out;
}

module.exports = { buildAspectPrompt, parseAspectAnswer };
