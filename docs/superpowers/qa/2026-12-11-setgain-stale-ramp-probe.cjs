const { chromium } = require('C:/Users/yanni/Documents/SHOPPING APP/node_modules/playwright-core');
const ts = require('C:/Users/yanni/Documents/sr-live-input-meter/node_modules/typescript');
const fs = require('fs');
const [file, label] = process.argv.slice(2);
const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText.replace(/^export /gm, '');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true });
  const p = await b.newPage(); await p.goto('about:blank');
  const r = await p.evaluate(async ({ js }) => {
    const HostMixer = new Function(js + '; return HostMixer;')();
    const sr = 8000, secs = 30, T = [2, 6, 11, 13, 16, 21, 28]; const srcs = [];
    const real = new OfflineAudioContext(1, sr * secs, sr);
    // OfflineAudioContext lacks createMediaElementSource / createMediaStreamDestination: stand in a constant 1.0 source and a plain gain
    const ctx = new Proxy(real, {
      get(t, k) {
        if (k === 'state') return 'running';
        if (k === 'createMediaElementSource') return () => { const c = real.createConstantSource(); c.offset.value = srcs.length === 0 ? 1 : 0; c.start(); srcs.push(c); return c; };
        if (k === 'createMediaStreamDestination') return () => { const g = real.createGain(); g.connect(real.destination); g.stream = {}; return g; };
        const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
      },
    });
    const m = new HostMixer(() => ctx);
    await m.start();
    const active = m.addFileElement({}), alt = m.addFileElement({});
    m.setGain(alt, 0);
    // t=0: a 12 s crossfade starts. t=4: the host presses play on another track -> abortCrossfade
    m.rampGain(active, 0, 12); m.rampGain(alt, 1, 12);
    real.suspend(4).then(() => { m.setGain(alt, 0); m.setGain(active, 1); real.resume(); });
    // t=20: the next crossfade starts (incoming deck must fade IN from 0, not start at full)
    real.suspend(20).then(() => { srcs[1].offset.value = 1; m.rampGain(active, 0, 6); m.rampGain(alt, 1, 6); real.resume(); });
    const out = (await real.startRendering()).getChannelData(0);
    return T.map((t) => +out[Math.floor(t * sr)].toFixed(2));
  }, { js });
  console.log(label.padEnd(10), 'master level at t=' + [2, 6, 11, 13, 16, 21, 28].join(','), '->', JSON.stringify(r));
  await b.close();
})();
