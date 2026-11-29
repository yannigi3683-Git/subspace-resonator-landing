import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RunnerStatusLine } from './RunnerStatusLine';

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 5, 18, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const token = (aal: string) => `${b64({ alg: 'x' })}.${b64({ aal })}.s`;

function makeSupabase(aal: string, row: Record<string, unknown> | null) {
  const tables: string[] = [];
  const supabase = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: token(aal) } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: (t: string) => {
      tables.push(t);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: t === 'runner_status' ? row : { title: 'Psy Night Vol. 7', starts_at: iso(NOW + 2 * 60 * MIN) },
              error: null,
            }),
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;
  return { supabase, tables };
}

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const ROW = { armed: true, device_label: 'Windows PC', heartbeat_at: iso(NOW - MIN), state: 'armed', lease_id: 'L', next_show_id: 's1', message: null };

afterEach(() => vi.useRealTimers());

describe('RunnerStatusLine', () => {
  it('shows listeners nothing, and never reads the runner row for them', async () => {
    const { supabase, tables } = makeSupabase('aal1', ROW);
    const { container } = render(<RunnerStatusLine supabase={supabase} getNow={() => NOW} />);
    await act(flush);
    expect(container.textContent).toBe('');
    expect(tables).toEqual([]);
  });

  it('shows the host the line, with the next show by name', async () => {
    const { supabase } = makeSupabase('aal2', ROW);
    render(<RunnerStatusLine supabase={supabase} getNow={() => NOW} />);
    await act(flush);
    expect(screen.getByRole('status')).toHaveTextContent('SCHEDULE RUNNER · armed on Windows PC · next Psy Night Vol. 7 22:00 · seen 1 min ago');
  });

  it('turns amber for a silent device', async () => {
    const { supabase } = makeSupabase('aal2', { ...ROW, heartbeat_at: iso(NOW - 2 * 60 * MIN) });
    render(<RunnerStatusLine supabase={supabase} getNow={() => NOW} />);
    await act(flush);
    expect(screen.getByRole('status').className).toContain('text-amber-400');
  });

  it('re-reads every minute, with no live channel', async () => {
    vi.useFakeTimers();
    const { supabase, tables } = makeSupabase('aal2', ROW);
    render(<RunnerStatusLine supabase={supabase} getNow={() => NOW} />);
    await act(flush);
    const first = tables.filter((t) => t === 'runner_status').length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(tables.filter((t) => t === 'runner_status').length).toBe(first + 1);
    expect((supabase as unknown as { channel?: unknown }).channel).toBeUndefined();
  });

  it('shows nothing when the row cannot be read (database change not applied yet)', async () => {
    const { supabase } = makeSupabase('aal2', null);
    const { container } = render(<RunnerStatusLine supabase={supabase} getNow={() => NOW} />);
    await act(flush);
    expect(container.textContent).toBe('');
  });
});
