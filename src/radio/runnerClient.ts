// The browser side of SCHEDULE RUNNER that is not the state machine: a clock that keeps time in a
// hidden page, the database lease and heartbeat, and two checks (sign-in level, audio allowed).
// Every function returns a value instead of throwing: they run beside the live GoLivePanel.

import type { SupabaseClient } from '@supabase/supabase-js';

// Timers in a hidden or minimised page are held back to once a minute; a dedicated worker's are
// not (spec 8, S5). The worker only posts ticks; every decision stays on the page.
export function startTicker(onTick: () => void, everyMs = 1000): () => void {
  if (typeof Worker !== 'undefined' && typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${everyMs});`], { type: 'text/javascript' }));
      const worker = new Worker(url);
      worker.onmessage = () => onTick();
      return () => {
        worker.terminate();
        URL.revokeObjectURL?.(url);
      };
    } catch {
      // Fall through to a page timer.
    }
  }
  const id = setInterval(onTick, everyMs);
  return () => clearInterval(id);
}

export function deviceLabel(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (/Android/i.test(ua)) return 'Android phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'This device';
}

export function tokenAal(token: string): string {
  try {
    const part = token.split('.')[1];
    if (!part) return 'aal1';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json?.aal === 'string' ? json.aal : 'aal1';
  } catch {
    return 'aal1';
  }
}

// Browsers start sound only after a person has clicked the page. Called inside the ARM click, this
// proves the page may play audio later with nobody there; called at preflight, it proves it still
// may. A test context is made, resumed, and closed again.
export async function unlockAudio(timeoutMs = 3000): Promise<boolean> {
  const Ctx = typeof window !== 'undefined'
    ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    : undefined;
  if (!Ctx) return false;
  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctx();
    const running = await Promise.race([
      ctx.resume().then(() => (ctx as AudioContext).state === 'running'),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
    ]);
    return running;
  } catch {
    return false;
  } finally {
    ctx?.close().catch(() => {});
  }
}

type Result = { ok: boolean; error: string | null };
const failed = (e: unknown): Result => ({ ok: false, error: (e as { message?: string })?.message ?? 'Request failed' });

async function call(supabase: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<Result> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { ok: false, error: error.message };
    return { ok: data === true, error: null };
  } catch (e) {
    return failed(e);
  }
}

export const claimLease = (supabase: SupabaseClient, lease: string, label: string) =>
  call(supabase, 'runner_claim', { _lease_id: lease, _label: label });

export const beatLease = (
  supabase: SupabaseClient,
  lease: string,
  b: { state: string; next: string | null; broadcast: string | null; message: string | null },
) => call(supabase, 'runner_beat', { _lease_id: lease, _state: b.state, _next: b.next, _broadcast: b.broadcast, _message: b.message });

export const releaseLease = (supabase: SupabaseClient, lease: string) =>
  call(supabase, 'runner_release', { _lease_id: lease });

export interface RunnerStatusRow {
  armed: boolean;
  device_label: string | null;
  heartbeat_at: string | null;
  state: string;
  lease_id: string | null;
  next_show_id?: string | null;
  message?: string | null;
}

export async function readRunnerStatus(supabase: SupabaseClient): Promise<RunnerStatusRow | null> {
  try {
    const { data, error } = await supabase
      .from('runner_status')
      .select('armed, device_label, heartbeat_at, state, lease_id, next_show_id, message')
      .eq('id', true)
      .maybeSingle();
    if (error || !data) return null;
    return data as RunnerStatusRow;
  } catch {
    return null;
  }
}
