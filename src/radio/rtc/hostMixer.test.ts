import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HostMixer } from './hostMixer';

// ---- Minimal Web Audio stubs ----

function makeNode() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function makeGainNode(value = 1) {
  return {
    ...makeNode(),
    gain: {
      value,
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    },
  };
}

function makeAnalyserNode() {
  return {
    ...makeNode(),
    fftSize: 2048,
    frequencyBinCount: 1024,
    getFloatFrequencyData: vi.fn(),
    getFloatTimeDomainData: vi.fn(),
  };
}

function makeMediaStreamDestination() {
  const node = makeNode();
  const stream = { getTracks: () => [] } as unknown as MediaStream;
  return { ...node, stream };
}

function makeMediaStreamSource() {
  return makeNode();
}

function makeMediaElementSource() {
  return makeNode();
}

function makeAudioContextMock() {
  const gainNode = makeGainNode();
  const analyserNode = makeAnalyserNode();
  const destinationNode = makeMediaStreamDestination();
  const streamSourceNode = makeMediaStreamSource();
  const elementSourceNode = makeMediaElementSource();

  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createGain: vi.fn().mockReturnValue(gainNode),
    createAnalyser: vi.fn().mockReturnValue(analyserNode),
    createMediaStreamDestination: vi.fn().mockReturnValue(destinationNode),
    createMediaStreamSource: vi.fn().mockReturnValue(streamSourceNode),
    createMediaElementSource: vi.fn().mockReturnValue(elementSourceNode),
    _gainNode: gainNode,
    _analyserNode: analyserNode,
    _destinationNode: destinationNode,
    _streamSourceNode: streamSourceNode,
    _elementSourceNode: elementSourceNode,
  };
  return ctx;
}

type CtxMock = ReturnType<typeof makeAudioContextMock>;

// ---- Tests ----

describe('HostMixer', () => {
  let ctxMock: CtxMock;
  let mixer: HostMixer;

  beforeEach(() => {
    ctxMock = makeAudioContextMock();
    mixer = new HostMixer(() => ctxMock as unknown as AudioContext);
  });

  // --- graph construction ---

  it('start() builds master → analyser → destination node chain', async () => {
    await mixer.start();

    expect(ctxMock.createGain).toHaveBeenCalled();
    expect(ctxMock.createAnalyser).toHaveBeenCalled();
    expect(ctxMock.createMediaStreamDestination).toHaveBeenCalled();

    // master → analyser → destination
    expect(ctxMock._gainNode.connect).toHaveBeenCalledWith(ctxMock._analyserNode);
    expect(ctxMock._analyserNode.connect).toHaveBeenCalledWith(ctxMock._destinationNode);
  });

  it('start() returns the destination stream', async () => {
    const stream = await mixer.start();
    expect(stream).toBe(ctxMock._destinationNode.stream);
  });

  it('start() resumes a suspended context', async () => {
    ctxMock.state = 'suspended';
    await mixer.start();
    expect(ctxMock.resume).toHaveBeenCalled();
  });

  it('resume() re-wakes the context only when suspended', async () => {
    await mixer.start();
    ctxMock.resume.mockClear();

    await mixer.resume(); // state 'running' → no-op
    expect(ctxMock.resume).not.toHaveBeenCalled();

    ctxMock.state = 'suspended';
    await mixer.resume();
    expect(ctxMock.resume).toHaveBeenCalled();
  });

  // --- addFileElement ---

  it('addFileElement() creates a MediaElementSource and routes through a gain node', async () => {
    await mixer.start();
    const audioEl = {} as HTMLAudioElement;
    const id = mixer.addFileElement(audioEl);

    expect(ctxMock.createMediaElementSource).toHaveBeenCalledWith(audioEl);
    // element source node should connect to a (new) gain node
    expect(ctxMock._elementSourceNode.connect).toHaveBeenCalled();
    expect(id).toBeTruthy();
  });

  it('addFileElement() registers the source in entries', async () => {
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    expect(mixer.entries).toContainEqual(expect.objectContaining({ id, kind: 'file', gain: 1 }));
  });

  it('addFileElement() throws before start() is called', () => {
    expect(() => mixer.addFileElement({} as HTMLAudioElement)).toThrow('start()');
  });

  // --- setGain ---

  it('setGain() updates the gain node value', async () => {
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);

    // createGain is called for master + one per source; find the source gain
    const calls = ctxMock.createGain.mock.results;
    const sourceGainNode = calls[calls.length - 1].value as ReturnType<typeof makeGainNode>;

    mixer.setGain(id, 0.5);
    expect(sourceGainNode.gain.value).toBe(0.5);
  });

  it('setGain() clamps to [0, 2]', async () => {
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    const calls = ctxMock.createGain.mock.results;
    const sourceGain = calls[calls.length - 1].value as ReturnType<typeof makeGainNode>;

    mixer.setGain(id, -1);
    expect(sourceGain.gain.value).toBe(0);
    mixer.setGain(id, 99);
    expect(sourceGain.gain.value).toBe(2);
  });

  it('setGain() is a no-op for unknown ids', async () => {
    await mixer.start();
    expect(() => mixer.setGain('ghost', 1)).not.toThrow();
  });

  // --- rampGain (crossfade) ---

  it('rampGain() schedules a linear ramp to the target on the source gain', async () => {
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    const calls = ctxMock.createGain.mock.results;
    const sourceGain = calls[calls.length - 1].value as ReturnType<typeof makeGainNode>;

    mixer.rampGain(id, 0, 5);
    expect(sourceGain.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(sourceGain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
  });

  it('rampGain() clamps the target to [0, 2]', async () => {
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    const calls = ctxMock.createGain.mock.results;
    const sourceGain = calls[calls.length - 1].value as ReturnType<typeof makeGainNode>;

    mixer.rampGain(id, 99, 3);
    expect(sourceGain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(2, expect.any(Number));
  });

  it('rampGain() is a no-op for unknown ids', async () => {
    await mixer.start();
    expect(() => mixer.rampGain('ghost', 1, 5)).not.toThrow();
  });

  // --- removeSource ---

  it('removeSource() disconnects nodes and removes from entries', async () => {
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    expect(mixer.entries).toHaveLength(1);
    mixer.removeSource(id);
    expect(mixer.entries).toHaveLength(0);
    expect(ctxMock._elementSourceNode.disconnect).toHaveBeenCalled();
  });

  // --- analysis ---

  it('analysis returns null before start()', () => {
    expect(mixer.analysis).toBeNull();
  });

  it('analysis returns an object with getFrequencyData/getTimeDomainData after start()', async () => {
    await mixer.start();
    const a = mixer.analysis;
    expect(a).not.toBeNull();
    expect(typeof a!.getFrequencyData).toBe('function');
    expect(typeof a!.getTimeDomainData).toBe('function');
  });

  // --- stop ---

  it('stop() closes the AudioContext', async () => {
    await mixer.start();
    mixer.stop();
    expect(ctxMock.close).toHaveBeenCalled();
  });

  it('stop() clears all entries', async () => {
    await mixer.start();
    mixer.addFileElement({} as HTMLAudioElement);
    mixer.addFileElement({} as HTMLAudioElement);
    mixer.stop();
    expect(mixer.entries).toHaveLength(0);
  });

  // --- sourceLevel: read-only per-source tap ---

  async function startWithTappedFile() {
    await mixer.start();
    const srcGain = makeGainNode();
    const tap = makeAnalyserNode();
    ctxMock.createGain.mockReturnValueOnce(srcGain);
    ctxMock.createAnalyser.mockReturnValueOnce(tap);
    tap.getFloatTimeDomainData.mockImplementation((buf: Float32Array) => buf.fill(0.2));
    const id = mixer.addFileElement({} as HTMLAudioElement);
    return { id, srcGain, tap };
  }

  it('sourceLevel returns 0 for an unknown id', async () => {
    await mixer.start();
    expect(mixer.sourceLevel('nope')).toBe(0);
  });

  it("sourceLevel reads the source's post-gain signal through a tap that goes nowhere", async () => {
    const { id, srcGain, tap } = await startWithTappedFile();
    expect(mixer.sourceLevel(id)).toBeCloseTo(0.5);
    expect(srcGain.connect).toHaveBeenCalledWith(tap);
    expect(tap.connect).not.toHaveBeenCalled();
  });

  it('sourceLevel creates the tap once', async () => {
    const { id } = await startWithTappedFile();
    mixer.sourceLevel(id);
    mixer.sourceLevel(id);
    expect(ctxMock.createAnalyser).toHaveBeenCalledTimes(2);
  });

  it('removeSource disconnects the tap and the level drops to 0', async () => {
    const { id, tap } = await startWithTappedFile();
    mixer.sourceLevel(id);
    mixer.removeSource(id);
    expect(tap.disconnect).toHaveBeenCalled();
    expect(mixer.sourceLevel(id)).toBe(0);
  });

  it('sourceLevel returns 0 after stop()', async () => {
    const { id } = await startWithTappedFile();
    mixer.stop();
    expect(mixer.sourceLevel(id)).toBe(0);
  });
});

// ---- setGain must supersede a pending ramp (2026-12-11) ----
// Real Chrome (158, measured with OfflineAudioContext): `param.value = v` is setValueAtTime(v, now),
// which does NOT remove a linearRampToValueAtTime already scheduled by rampGain, so the ramp carries
// on from v to its original target at its original end time. abortCrossfade relied on setGain to
// cancel a fade, so the new track played, then faded to silence when the old fade would have ended.
// This stand-in keeps that behaviour: a ramp survives `.value =` and is removed only by
// cancelScheduledValues, which is what the plain recording mock above cannot show.

type GainEvent = { kind: 'set' | 'ramp'; t: number; v: number };

function makeTimelineParam(ctx: { currentTime: number }, initial = 1) {
  let events: GainEvent[] = [];
  const param = {
    get value() { return param.valueAt(ctx.currentTime); },
    set value(v: number) { events.push({ kind: 'set', t: ctx.currentTime, v }); },
    cancelScheduledValues: (t: number) => { events = events.filter((e) => e.t < t); },
    setValueAtTime: (v: number, t: number) => { events.push({ kind: 'set', t, v }); },
    linearRampToValueAtTime: (v: number, t: number) => { events.push({ kind: 'ramp', t, v }); },
    valueAt(t: number): number {
      const sorted = [...events].sort((a, b) => a.t - b.t);
      const prev = [...sorted].reverse().find((e) => e.t <= t);
      const next = sorted.find((e) => e.t > t);
      const from = prev ?? { t: 0, v: initial };
      if (next?.kind === 'ramp') return from.v + ((next.v - from.v) * (t - from.t)) / (next.t - from.t);
      return from.v;
    },
  };
  return param;
}

describe('HostMixer.setGain supersedes a pending ramp', () => {
  function build() {
    const ctx = makeAudioContextMock();
    const params: ReturnType<typeof makeTimelineParam>[] = [];
    let first = true;
    ctx.createGain.mockImplementation(() => {
      if (first) { first = false; return ctx._gainNode; } // master
      const param = makeTimelineParam(ctx);
      params.push(param);
      return { ...makeNode(), gain: param };
    });
    const mixer = new HostMixer(() => ctx as unknown as AudioContext);
    return { ctx, mixer, params };
  }

  it('an outgoing deck put back to full stays at full after the old fade-out would have ended', async () => {
    const { ctx, mixer, params } = build();
    await mixer.start();
    const out = mixer.addFileElement({} as HTMLAudioElement);
    mixer.rampGain(out, 0, 12); // crossfade starts at t=0
    ctx.currentTime = 4;
    mixer.setGain(out, 1); // the host presses play on another track: abortCrossfade
    expect(params[0].valueAt(4)).toBe(1);
    expect(params[0].valueAt(12)).toBe(1); // 0 before the fix: the track went silent
    expect(params[0].valueAt(20)).toBe(1);
  });

  it('an incoming deck put back to 0 stays at 0, so the next crossfade fades it in', async () => {
    const { ctx, mixer, params } = build();
    await mixer.start();
    const alt = mixer.addFileElement({} as HTMLAudioElement);
    mixer.setGain(alt, 0);
    mixer.rampGain(alt, 1, 12);
    ctx.currentTime = 4;
    mixer.setGain(alt, 0);
    expect(params[0].valueAt(12)).toBe(0); // 1 before the fix: the next fade started at full volume
    expect(params[0].valueAt(20)).toBe(0);
  });

  it('cancels from the current time, not from zero', async () => {
    const { mixer, params } = build();
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    const spy = vi.spyOn(params[0], 'cancelScheduledValues');
    mixer.setGain(id, 0.5);
    expect(spy).toHaveBeenCalledWith(0);
  });

  it('still sets the value when the param has no cancelScheduledValues', async () => {
    const ctxMock = makeAudioContextMock();
    const mixer = new HostMixer(() => ctxMock as unknown as AudioContext);
    await mixer.start();
    const id = mixer.addFileElement({} as HTMLAudioElement);
    const calls = ctxMock.createGain.mock.results;
    const gain = calls[calls.length - 1].value as ReturnType<typeof makeGainNode>;
    delete (gain.gain as { cancelScheduledValues?: unknown }).cancelScheduledValues;
    expect(() => mixer.setGain(id, 0.4)).not.toThrow();
    expect(gain.gain.value).toBe(0.4);
  });
});
