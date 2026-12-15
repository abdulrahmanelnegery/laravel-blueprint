// End-to-end check and screenshots for laravel-blueprint.
//
// Expects the app on http://127.0.0.1:8000 (php artisan serve) with a fresh
// SQLite database migrated and seeded by DatabaseSeeder (customers 1 and 2
// active, 3 inactive). Calls POST /api/invoices for every outcome, asserts
// each one, checks the audit log written by LogInvoiceCreated, then draws
// docs/screenshots/*.png from the responses it got. Exits non-zero on the
// first failed check.
//
//   node tools/screenshots/run.mjs
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const API = 'http://127.0.0.1:8000';
const out = resolve('docs/screenshots');
mkdirSync(out, { recursive: true });
const year = new Date().getUTCFullYear();

let failures = 0;
let checks = 0;
const check = (ok, what) => {
  checks++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
};

const steps = [];
// rawBody lets one request carry an integer larger than a JS number can hold.
const post = async (group, title, body, rawBody) => {
  const text = rawBody ?? JSON.stringify(body);
  const res = await fetch(`${API}/api/invoices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: text,
  });
  const json = await res.json();
  if (group) steps.push({ group, title, body: rawBody ? JSON.parse(rawBody.replace(/9223372036854775807/g, '"9223372036854775807"')) : body, status: res.status, response: json });
  return { status: res.status, body: json };
};
const line = (description, quantity, unit) => ({ description, quantity, unit_amount_minor_units: unit });
const code = (r) => r.body?.error?.code;

// 1. Invoices that go through.
const created = [];
const a = await post('created', 'Northwind Studio: design and hosting', {
  customer_id: 1, currency: 'usd', lines: [line('Design work', 2, 5000), line('Hosting', 1, 1500)],
});
check(a.status === 201 && a.body.data.number === `INV-${year}-0001`, `first invoice answers 201 as INV-${year}-0001`);
check(a.body.data.subtotal_minor_units === 11500, 'subtotal is 2 x 5000 + 1 x 1500 = 11500 minor units');
check(a.body.data.currency === 'USD' && a.body.data.status === 'draft', 'currency upper-cased, status draft');
created.push(a);
const b = await post('created', 'Blue Harbor Cafe: one line, EUR', {
  customer_id: 2, currency: 'EUR', lines: [line('Menu photography', 1, 32000)],
});
check(b.status === 201 && b.body.data.number === `INV-${year}-0002`, 'second invoice takes the next number');
created.push(b);

// 2. What is refused, and where.
const empty = await post('rejected', 'No lines (business rule, in CreateInvoice)', { customer_id: 1, currency: 'USD', lines: [] });
check(empty.status === 422 && code(empty) === 'invoice_empty', 'no lines answers 422 invoice_empty');
const zero = await post('rejected', 'A zero amount (business rule)', { customer_id: 1, currency: 'USD', lines: [line('Free consult', 1, 0)] });
check(zero.status === 422 && code(zero) === 'line_amount_not_positive', 'a zero amount answers 422 line_amount_not_positive');
const inactive = await post('rejected', 'Inactive customer Old Mill Bakery (business rule)', { customer_id: 3, currency: 'USD', lines: [line('Logo', 1, 9000)] });
check(inactive.status === 422 && code(inactive) === 'customer_inactive', 'an inactive customer answers 422 customer_inactive');
const huge = await post('rejected', 'A total too large to store (Money)', null,
  '{"customer_id":1,"currency":"USD","lines":[{"description":"Huge line","quantity":2,"unit_amount_minor_units":9223372036854775807}]}');
check(huge.status === 422 && code(huge) === 'amount_too_large', 'an overflowing total answers 422 amount_too_large');
const shape = await post('rejected', 'Bad shape: 2-letter currency, unknown customer (FormRequest)', { customer_id: 999, currency: 'US', lines: [line('x', 1, 100)] });
check(shape.status === 422 && Boolean(shape.body.errors?.currency) && Boolean(shape.body.errors?.customer_id),
  'a malformed request answers 422 with field errors for currency and customer_id');

// 3. Numbering stays gap-free across the refused requests.
for (let i = 0; i < 6; i++) {
  const r = await post(null, null, { customer_id: (i % 2) + 1, currency: 'USD', lines: [line(`Retainer month ${i + 1}`, 1, 25000 + i * 5000)] });
  created.push(r);
}
const numbers = created.map((r) => r.body.data?.number);
const expected = created.map((_, i) => `INV-${year}-${String(i + 1).padStart(4, '0')}`);
check(JSON.stringify(numbers) === JSON.stringify(expected), `8 invoices numbered 0001..0008 with no gaps after 5 refused requests (${numbers.at(-1)})`);

// 4. The InvoiceCreated listener wrote one audit line per created invoice.
const log = readFileSync('storage/logs/laravel.log', 'utf8').split('\n').filter((l) => l.includes('invoice.created'));
check(log.length === created.length, `laravel.log has ${log.length} invoice.created lines for ${created.length} invoices`);

// ---- Screenshots -------------------------------------------------------------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const pretty = (v) => esc(JSON.stringify(v ?? null, null, 2));
const css = `body{margin:0;padding:28px;background:#0d1117;color:#e6edf3;font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;width:1100px}
  h1{font:600 20px system-ui,sans-serif;margin:0 0 18px}
  .step{border:1px solid #30363d;border-radius:8px;margin-bottom:16px;overflow:hidden}
  .head{display:flex;gap:12px;align-items:center;padding:10px 14px;background:#161b22;border-bottom:1px solid #30363d;font-family:system-ui,sans-serif}
  .m{font:700 12px ui-monospace,monospace;padding:2px 8px;border-radius:4px;background:#1f6feb}
  .s{margin-left:auto;font-weight:700}.ok{color:#3fb950}.bad{color:#f85149}
  .cols{display:grid;grid-template-columns:1fr 1fr}.cols pre{margin:0;padding:12px 14px;white-space:pre-wrap;word-break:break-all}
  .cols pre+pre{border-left:1px solid #30363d}.label{color:#8b949e;font-size:12px}
  .log{border:1px solid #30363d;border-radius:8px;padding:12px 14px;white-space:pre-wrap;word-break:break-all;margin:0}`;
const cards = (title, items) => `<!doctype html><meta charset="utf-8"><style>${css}</style><h1>${esc(title)}</h1>${items.map((s) => `<div class="step">
  <div class="head"><span class="m">POST</span><code>/api/invoices</code><span>${esc(s.title)}</span>
  <span class="s ${s.status < 400 ? 'ok' : 'bad'}">${s.status}</span></div>
  <div class="cols"><pre><span class="label">request</span>\n${pretty(s.body).replace('"9223372036854775807"', '9223372036854775807')}</pre>
  <pre><span class="label">response</span>\n${pretty(s.response)}</pre></div></div>`).join('')}`;

// Measured: subtotal of every invoice created in this run, per invoice number.
const totalsChart = () => {
  const rows = created.map((r) => ({ n: r.body.data.number, c: r.body.data.customer.name, cur: r.body.data.currency, v: r.body.data.subtotal_minor_units }));
  const max = Math.max(...rows.map((r) => r.v));
  const W = 1040, left = 330, span = 560, rowH = 40, top = 10;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${top + rows.length * rowH + 10}" font-family="system-ui,sans-serif">
    ${rows.map((r, i) => {
      const y = top + i * rowH;
      const w = Math.max((r.v / max) * span, 1);
      return `<text x="12" y="${y + 24}" fill="#e6edf3" font-size="14">${esc(r.n)}</text>
        <text x="150" y="${y + 24}" fill="#8b949e" font-size="13">${esc(r.c)}</text>
        <rect x="${left}" y="${y + 8}" width="${w}" height="24" rx="3" fill="${r.cur === 'USD' ? '#1f6feb' : '#a371f7'}"/>
        <text x="${left + w + 8}" y="${y + 25}" fill="#e6edf3" font-size="13">${(r.v / 100).toFixed(2)} ${esc(r.cur)}</text>`;
    }).join('')}
  </svg>`;
  return `<!doctype html><meta charset="utf-8"><style>${css}</style><h1>Invoices created in this run, by subtotal (from the 201 responses)</h1>
    <p style="font-family:system-ui;color:#8b949e;margin:-8px 0 16px">Numbers are consecutive although 5 requests in between were refused: a refused request never reaches the number counter.</p>${svg}`;
};
const auditPage = () => `<!doctype html><meta charset="utf-8"><style>${css}</style>
  <h1>storage/logs/laravel.log: one line per InvoiceCreated event (${log.length} lines)</h1>
  <pre class="log">${esc(log.join('\n'))}</pre>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1160, height: 400 }, deviceScaleFactor: 1 });
for (const [key, title] of [
  ['created', 'POST /api/invoices: two invoices created'],
  ['rejected', 'What is refused, and which layer refuses it'],
]) {
  await tab.setContent(cards(title, steps.filter((s) => s.group === key)));
  await tab.screenshot({ path: `${out}/${key}.png`, fullPage: true });
}
await tab.setContent(totalsChart());
await tab.screenshot({ path: `${out}/invoice-totals.png`, fullPage: true });
await tab.setContent(auditPage());
await tab.screenshot({ path: `${out}/audit-log.png`, fullPage: true });
await browser.close();

console.log(failures === 0 ? `all ${checks} checks passed` : `${failures} of ${checks} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
