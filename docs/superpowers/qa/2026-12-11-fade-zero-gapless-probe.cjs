// Real-Chrome measurement of the FADE 0 hand-over (spec 2026-12-11-fade-zero-gapless-design.md).
// Needs playwright-core and Chrome installed OUTSIDE the repo; edit the two paths below, then:  node <this file>
// Track A (440 Hz) and B (660 Hz) are 30 s stereo WAVs. Output is recorded in 256-sample blocks (5.8 ms):
// a quiet block between the tones is a GAP, a block louder than one tone alone is an OVERLAP.
// 'swap' = today's hard cut (src swapped on ended). 'gapless' = the shipped method: B preloaded when 2 s remain,
// started by a timer aimed 15 ms before the end (GAPLESS_LEAD_MS), only when B is ready (readyState >= 3).
const { chromium } = require('C:/Users/yanni/Documents/SHOPPING APP/node_modules/playwright-core');
const CHROME = 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe';
const LEAD_MS = Number(process.env.LEAD_MS || 15);
(async () => {
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage(); await p.goto('about:blank');
  const run = (mode) => p.evaluate(async ({ mode, LEAD_MS }) => {
    const sr = 44100, secs = 30;
    function wavUrl(freq) {
      const n = sr * secs, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
      const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
      for (let i = 0; i < n; i++) { const x = Math.round(Math.sin(2 * Math.PI * freq * i / sr) * 0.5 * 32767); v.setInt16(44 + i * 4, x, true); v.setInt16(46 + i * 4, x, true); }
      return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    const urlA = wavUrl(440), urlB = wavUrl(660);
    const ctx = new AudioContext({ sampleRate: sr }); await ctx.resume();
    const mix = ctx.createGain(); const sp = ctx.createScriptProcessor(256, 1, 1); const blocks = [];
    sp.onaudioprocess = (e) => { const d = e.inputBuffer.getChannelData(0); let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i]; blocks.push(Math.sqrt(s / d.length)); };
    mix.connect(sp); sp.connect(ctx.destination);
    const elA = new Audio(); ctx.createMediaElementSource(elA).connect(mix);
    let elB = elA;
    if (mode !== 'swap') { elB = new Audio(); ctx.createMediaElementSource(elB).connect(mix); }
    elA.src = urlA; await new Promise((r) => { elA.oncanplaythrough = r; elA.load(); });
    elA.currentTime = secs - 4; // start 4 s from the end
    let started = false;
    await new Promise((res) => {
      if (mode === 'swap') elA.onended = () => { elA.src = urlB; elA.play(); setTimeout(res, 2500); };
      else {
        let armed = false;
        elA.ontimeupdate = () => {
          if (armed || !elA.duration) return;
          const rem = (elA.duration - elA.currentTime) * 1000;
          if (rem <= 2000) { armed = true; elB.src = urlB; elB.currentTime = 0; elB.load();
            const go = () => { if (elB.readyState >= 3) { started = true; elB.play(); } else { elA.onended = () => { elB.play(); }; } setTimeout(res, 2500); };
            if (mode === 'gapless') setTimeout(go, Math.max(0, rem - LEAD_MS));
            else setTimeout(() => { const fresh = (elA.duration - elA.currentTime) * 1000; setTimeout(go, Math.max(0, fresh - LEAD_MS)); }, Math.max(0, rem - 150)); }
        };
      }
      elA.play();
    });
    const rms = blocks; const BLOCK_MS = 256 / sr * 1000;
    const tone = 0.5 / Math.SQRT2; // RMS of one 0.5-amplitude sine
    const loud = rms.map((r) => r > tone * 0.3);
    const first = loud.indexOf(true), last = loud.lastIndexOf(true);
    let gap = 0, run = 0, overlap = 0;
    for (let i = first; i <= last; i++) { if (!loud[i]) { run++; gap = Math.max(gap, run); } else run = 0; if (rms[i] > tone * 1.25) overlap++; }
    return { gapMs: +(gap * BLOCK_MS).toFixed(1), overlapMs: +(overlap * BLOCK_MS).toFixed(1), started };
  }, { mode, LEAD_MS });
  for (const mode of (process.env.MODES || 'swap,gapless,gapless2').split(',')) {
    const r = []; for (let i = 0; i < Number(process.env.RUNS || 10); i++) r.push(await run(mode));
    console.log(mode.padEnd(8), 'gap ms:', JSON.stringify(r.map((x) => x.gapMs)), ' overlap ms:', JSON.stringify(r.map((x) => x.overlapMs)), mode !== 'swap' ? ' started-by-timer:' + r.filter((x) => x.started).length + '/' + (process.env.RUNS || 10) : '');
  }
  console.log('lead', LEAD_MS, 'ms, Chrome', b.version());
  await b.close();
})();
