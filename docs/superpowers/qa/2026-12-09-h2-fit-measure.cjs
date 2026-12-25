// H2 host console: fit-every-screen measurements (plan 2026-12-09-host-console-h2-fit-all-screens.md).
// Needs playwright-core and a Chromium build, installed OUTSIDE this repo:
//   npm i playwright-core (in a scratch folder) ; npx playwright install chromium
// Run from that folder:  node <this file> <baseUrl> <outDir> <off|live>
// <baseUrl> serves a page that renders AdminConsole with a fake Supabase (see the plan's Task 0).
// "live" means the page under test was forced on air (only ever in a throwaway worktree).
// ONLY=<regex> limits the run to matching sizes.
// Prints one line per check: PASS/FAIL, size, check, measured value. Exit code 1 if any FAIL.
const { chromium } = require('playwright-core');
const [base, out, mode] = process.argv.slice(2);
const live = mode === 'live';

function wav(sec, tags) {
  const sr = 8000, n = sr * sec;
  let info = Buffer.alloc(0);
  if (tags) {
    const sub = (id, v) => { const s = Buffer.from(v + '\0'); const pad = s.length % 2; const b = Buffer.alloc(8 + s.length + pad); b.write(id, 0); b.writeUInt32LE(s.length, 4); s.copy(b, 8); return b; };
    const body = Buffer.concat([Buffer.from('INFO'), sub('IART', tags.artist), sub('IPRD', tags.album), sub('ICRD', tags.year)]);
    info = Buffer.concat([Buffer.from('LIST'), Buffer.alloc(4), body]); info.writeUInt32LE(body.length, 4);
  }
  const b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n + info.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); b.fill(128, 44);
  return Buffer.concat([b, info]);
}
const BASE_NAMES = ['Subspace Resonator - Galaxy 604', 'Nightmare In Heaven', 'Subspace Disturbance (Original Mix)', 'The Subspace Theory', 'Quantum Mechanics (Unreleased Edit With A Very Long Name)', 'Defying Gravity', 'Interstellar Future', 'Return Signal'];
const trackFiles = (count) => Array.from({ length: count }, (_, i) => ({
  name: `${BASE_NAMES[i % 8]}${i >= 8 ? ` (Take ${Math.floor(i / 8) + 1})` : ''}.wav`,
  mimeType: 'audio/wav',
  buffer: wav(3 + (i % 8), i === 2 ? { artist: 'Subspace Resonator', album: 'The Continuum', year: '2026' } : null),
}));

// [name, w, h, touch, tracks, checks]
const SIZES = [
  ['2560x1440', 2560, 1440, false, 20, ['overflow']],
  ['1920x940', 1920, 940, false, 20, ['overflow', 'card', 'colStill']],
  ['1920x880', 1920, 880, false, 20, ['overflow', 'card', 'colStill']],
  ['1536x730', 1536, 730, false, 20, ['overflow']],
  ['1440x860', 1440, 860, false, 20, ['overflow', 'colStill']],
  ['1366x657', 1366, 657, false, 20, ['overflow', 'rows7', 'card', 'expand3']],
  ['1280x610', 1280, 610, false, 20, ['overflow', 'rows6', 'card']],
  ['960x1000m', 960, 1000, false, 20, ['overflow']],
  ['683x657m', 683, 657, false, 20, ['overflow', 'rowFit', 'hoverNext']],
  ['1024x768t', 1024, 768, true, 20, ['overflow']],
  ['768x1024t', 768, 1024, true, 20, ['overflow']],
  ['412x800t', 412, 800, true, 50, ['overflow', 'name280', 'actions', 'phoneReach', 'oneScroll', 'seg44', 'bar', 'offGain']],
  ['393x760t', 393, 760, true, 50, ['overflow', 'actions', 'phoneReach', 'oneScroll', 'seg44', 'bar']],
  ['360x690t', 360, 690, true, 50, ['overflow', 'name230', 'actions', 'phoneReach', 'oneScroll', 'seg44', 'bar']],
  ['915x412t', 915, 412, true, 20, ['overflow']],
];

let failed = 0;
const report = (ok, size, check, value) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${size.padEnd(11)} ${check.padEnd(12)} ${value}`); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (process.env.LOCALAPPDATA + '/ms-playwright/chromium-1243/chrome-win64/chrome.exe') });
  for (const [size, w, h, touch, count, checks] of SIZES.filter(([s]) => !process.env.ONLY || new RegExp(process.env.ONLY).test(s))) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log(size, 'PAGEERR', e.message));
    await p.goto(base); await p.waitForTimeout(1200);
    if (touch) {
      const ok = await p.evaluate(() => matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0);
      if (!ok) { console.log(`ABORT ${size}: touch emulation not active`); process.exit(2); }
    }
    await p.locator('input[type=file]').first().setInputFiles(trackFiles(count));
    await p.waitForTimeout(1600);
    await p.evaluate(() => scrollTo(0, 0));
    await p.screenshot({ path: `${out}/${mode}-${size}.png` });

    const m = await p.evaluate(() => {
      const vw = innerWidth, vh = innerHeight;
      const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0'; };
      const all = [...document.querySelectorAll('body *')].filter(visible);
      const overflow = all.filter((e) => e.getBoundingClientRect().right > vw + 1).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 24));
      // Text past a box that already clips it (truncate) is not visible overflow.
      const clipped = (d, sec, sr) => { for (let a = d.parentElement; a && a !== sec; a = a.parentElement) { if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= sr.right + 1) return true; } return false; };
      // Text wider than its own button/chip spills onto its neighbour without leaving the panel.
      const spill = all.filter((e) => (e.tagName === 'BUTTON' || e.tagName === 'LABEL' || e.getAttribute('role') === 'status') && getComputedStyle(e).overflowX === 'visible' && e.scrollWidth > e.clientWidth + 1).map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24));
      const rackPoke = [];
      for (const sec of document.querySelectorAll('section[aria-label]')) {
        const sr = sec.getBoundingClientRect(); if (!sr.width) continue;
        for (const d of sec.querySelectorAll('*')) { if (!visible(d)) continue; const r = d.getBoundingClientRect(); if (r.right > sr.right + 1 && !clipped(d, sec, sr)) { rackPoke.push(`${sec.getAttribute('aria-label')}:${(d.getAttribute('aria-label') || d.textContent || d.tagName).trim().slice(0, 18)}`); break; } }
      }
      const ul = document.querySelector('ul[aria-label=Playlist]');
      const box = ul && ul.parentElement;
      let rows = 0;
      if (box) {
        const br = box.getBoundingClientRect();
        const head = box.querySelector('[aria-hidden="true"].sticky');
        const top = head && visible(head) ? head.getBoundingClientRect().bottom : br.top;
        rows = [...ul.querySelectorAll('li')].filter((li) => { const r = li.getBoundingClientRect(); return r.top >= top - 0.5 && r.bottom <= Math.min(br.bottom, vh) + 0.5; }).length;
      }
      const nameW = [...document.querySelectorAll('[data-track-name]')].filter(visible).slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().width));
      const card = document.querySelector('section[aria-label="Track info"]');
      const cardInfo = card && visible(card) ? { h: Math.round(card.getBoundingClientRect().height), title: /TITLE/.test(card.textContent) && [...card.querySelectorAll('dt')].some((d) => d.textContent === 'TITLE' && visible(d)) } : null;
      const prog = document.querySelector('section[aria-label="Program"]');
      const colStill = prog ? prog.scrollHeight <= prog.clientHeight + 1 : true;
      const seg = [...document.querySelectorAll('[aria-label="Now playing visibility"] button')].filter(visible).map((e) => Math.round(e.getBoundingClientRect().width));
      const bar = [...document.querySelectorAll('*')].find((e) => getComputedStyle(e).position === 'sticky' && getComputedStyle(e).bottom === '0px');
      return { overflow, rackPoke, spill, rows, nameW, cardInfo, colStill, seg, barH: bar ? Math.round(bar.getBoundingClientRect().height) : 0, boxFlat: box ? box.scrollHeight <= box.clientHeight + 1 : true };
    });

    for (const c of checks) {
      if (c === 'overflow') report(m.overflow.length === 0 && m.rackPoke.length === 0 && m.spill.length === 0, size, c, JSON.stringify({ page: m.overflow.slice(0, 3), rack: m.rackPoke.slice(0, 3), spill: m.spill.slice(0, 3) }));
      if (c === 'rows7' && live) report(m.rows >= 7, size, c, `${m.rows} rows`);
      if (c === 'rows6' && live) report(m.rows >= 6, size, c, `${m.rows} rows`);
      if (c === 'card') {
        await p.locator('[data-track-name]').nth(2).click(); await p.waitForTimeout(500);
        const ci = await p.evaluate(() => { const c = document.querySelector('section[aria-label="Track info"]'); if (!c || !c.getBoundingClientRect().height) return null; return { h: Math.round(c.getBoundingClientRect().height), title: [...c.querySelectorAll('dt')].some((d) => d.textContent === 'TITLE' && d.getBoundingClientRect().height > 0 && d.getBoundingClientRect().bottom <= c.getBoundingClientRect().bottom), tags: /ARTIST/.test(c.textContent) }; });
        report(!!ci && ci.h >= 60 && ci.title, size, c, JSON.stringify(ci));
        await p.locator('[data-track-name]').nth(2).click(); await p.waitForTimeout(200);
      }
      if (c === 'colStill') {
        await p.locator('[data-track-name]').nth(2).click(); await p.waitForTimeout(500);
        const still = await p.evaluate(() => { const s = document.querySelector('section[aria-label="Program"]'); return s ? `${s.scrollHeight}/${s.clientHeight}` : 'none'; });
        const [sh, ch] = still.split('/').map(Number);
        report(still === 'none' || sh <= ch + 1, size, c, still);
        await p.locator('[data-track-name]').nth(2).click(); await p.waitForTimeout(200);
      }
      if (c === 'expand3') {
        await p.getByRole('button', { name: 'EXPAND' }).click(); await p.waitForTimeout(400);
        const e = await p.evaluate(() => { const ul = document.querySelector('ul[aria-label=Playlist]'); const lefts = new Set([...ul.querySelectorAll('li')].map((li) => Math.round(li.getBoundingClientRect().left))); const nw = [...document.querySelectorAll('[data-track-name]')].slice(0, 3).map((x) => Math.round(x.getBoundingClientRect().width)); return { cols: lefts.size, nw }; });
        await p.screenshot({ path: `${out}/${mode}-${size}-expand.png` });
        report(e.cols === 3 && Math.min(...e.nw) >= 180, size, c, JSON.stringify(e));
        await p.getByRole('button', { name: 'COLLAPSE' }).click(); await p.waitForTimeout(300);
      }
      if (c === 'rowFit') {
        const fit = await p.evaluate(() => [...document.querySelectorAll('ul[aria-label=Playlist] li')].slice(0, 6).every((li) => [...li.querySelectorAll('*')].every((d) => { const r = d.getBoundingClientRect(); const lr = li.getBoundingClientRect(); return !r.height || (r.bottom <= lr.bottom + 1 && r.top >= lr.top - 1) || d.classList.contains('absolute'); })));
        report(fit, size, c, String(fit));
      }
      if (c === 'hoverNext') {
        await p.locator('ul[aria-label=Playlist] li').nth(4).hover(); await p.waitForTimeout(300);
        const clear = await p.evaluate(() => { const li = document.querySelectorAll('ul[aria-label=Playlist] li')[4]; const nx = li.querySelector('[aria-label$=" next"]'); const nm = li.querySelector('[data-track-name] [title]'); if (!nx) return 'no-next'; const a = nx.getBoundingClientRect(), t = nm.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(nm); const tr = range.getBoundingClientRect(); return tr.right <= a.left + 1 || t.bottom <= a.top || t.top >= a.bottom ? 'clear' : `covers text (text right ${Math.round(tr.right)} > next left ${Math.round(a.left)})`; });
        report(clear === 'clear' || clear === 'no-next', size, c, clear);
      }
      if (c === 'name230') report(m.nameW.length > 0 && Math.min(...m.nameW) >= 230, size, c, JSON.stringify(m.nameW));
      if (c === 'name280') report(m.nameW.length > 0 && Math.min(...m.nameW) >= 280, size, c, JSON.stringify(m.nameW));
      if (c === 'actions') {
        await p.locator('[data-track-name]').nth(4).click(); await p.waitForTimeout(400);
        const a = await p.evaluate(() => { const row = document.querySelector('[data-testid="row-actions"]'); if (!row) return null; const bs = [...row.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); const gaps = bs.slice(1).map((r, i) => Math.round(r.left - bs[i].right)); return { n: bs.length, minH: Math.min(...bs.map((r) => Math.round(r.height))), minGap: gaps.length ? Math.min(...gaps.filter((g) => g >= 0)) : 99 }; });
        report(!!a && a.n >= 2 && a.minH >= 44 && a.minGap >= 8, size, c, JSON.stringify(a));
        await p.locator('[data-track-name]').nth(4).click(); await p.waitForTimeout(200);
      }
      if (c === 'phoneReach' && live) {
        const where = async () => p.evaluate(() => { const vh = innerHeight; const f = (sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().height > 0); if (!e) return 'missing'; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= vh ? 'in' : `out(${Math.round(r.top)})`; }; return { pause: f('[aria-label="Play or pause the deck"]'), next: f('[aria-label="Skip to next track"]'), vol: f('[aria-label="File volume down"]'), end: f('[data-testid="end-btn"]') }; });
        const top = await where();
        await p.getByRole('button', { name: 'EXPAND' }).click(); // the phone deck window (D11) hides row 40 until then
        await p.locator('ul[aria-label=Playlist] li').nth(39).scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
        const deep = await where();
        await p.screenshot({ path: `${out}/${mode}-${size}-row40.png` });
        const ok = [top, deep].every((o) => Object.values(o).every((v) => v === 'in'));
        report(ok, size, c, JSON.stringify({ top, deep }));
        await p.evaluate(() => scrollTo(0, 0));
      }
      if (c === 'oneScroll') report(m.boxFlat, size, c, String(m.boxFlat));
      if (c === 'seg44' && live) report(m.seg.length > 0 && Math.min(...m.seg) >= 44, size, c, JSON.stringify(m.seg));
      if (c === 'bar' && live) report(m.barH > 0 && m.barH <= 120, size, c, `${m.barH}px`);
      if (c === 'offGain' && !live) { const v = await p.evaluate(() => { const e = document.querySelector('[aria-label="FILE GAIN"]'); return !!e && e.getBoundingClientRect().height > 0; }); report(v, size, c, String(v)); }
    }
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
})();
