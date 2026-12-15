import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ScheduleRunnerBar from './ScheduleRunnerBar';
import type { ScheduleRunnerApi, RunnerView } from '../hooks/useScheduleRunner';
import type { Show } from '../scheduleRules';

const MIN = 60_000;
const T = Date.UTC(2026, 11, 5, 20, 0); // 22:00 Israel
const iso = (ms: number) => new Date(ms).toISOString();
const SHOW: Show = { id: 's1', title: 'Psy Night Vol. 7', starts_at: iso(T), aired_at: null };

function runner(over: Partial<RunnerView> = {}): ScheduleRunnerApi {
  return {
    phase: 'off', armed: false, next: SHOW, nextFiles: { count: 4, totalMs: 118 * MIN }, failure: null,
    lastCheckAt: null, last: null, otherConsole: null, notice: null, busy: false, onAir: null,
    arm: vi.fn(async () => {}), disarm: vi.fn(async () => {}), queueFinished: vi.fn(),
    ...over,
  };
}
function setup(over: Partial<RunnerView> = {}, props: { now?: number; onPhone?: boolean } = {}) {
  const r = runner(over);
  const onRepeat = vi.fn(async () => true);
  const utils = render(
    <ScheduleRunnerBar runner={r} getNow={() => props.now ?? T - 5 * 60 * MIN} zone="Asia/Jerusalem"
      onPhone={props.onPhone ?? false} onRepeat={onRepeat} />,
  );
  return { r, onRepeat, ...utils };
}

describe('ScheduleRunnerBar', () => {
  it('OFF: says so, names the next show with files, and ARM arms', () => {
    const { r } = setup();
    expect(screen.getByText('SCHEDULE RUNNER OFF')).toBeInTheDocument();
    expect(screen.getByText(/Next with files: Psy Night Vol\. 7 at 22:00 Israel/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ARM' }));
    expect(r.arm).toHaveBeenCalled();
  });

  it('OFF warns in amber when a show with files starts within 3 hours, red within 15 min', () => {
    const { unmount } = setup({}, { now: T - 2 * 60 * MIN });
    expect(screen.getByRole('alert')).toHaveTextContent('Psy Night Vol. 7, 22:00 Israel. Not armed: it will not start.');
    expect(screen.getByRole('alert').className).toContain('text-[#FFC877]');
    expect(screen.queryByText(/Next with files/)).toBeNull();
    unmount();
    setup({}, { now: T - 10 * MIN });
    expect(screen.getByRole('alert').className).toContain('text-[#FF8A84]');
  });

  it('no reminder when another console is armed for it', () => {
    setup({ otherConsole: { label: 'Android phone', seenAt: null } }, { now: T - 2 * 60 * MIN });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says plainly what OFF and ARMED mean for scheduled shows', () => {
    const { unmount } = setup({});
    expect(screen.getByText('Scheduled shows will NOT start by themselves.')).toBeInTheDocument();
    unmount();
    setup({ armed: true, phase: 'armed' });
    expect(screen.getByText('Scheduled shows start and end by themselves.')).toBeInTheDocument();
  });

  it('armed with nothing to play is amber, not green', () => {
    setup({ armed: true, phase: 'armed', next: null, nextFiles: null });
    expect(screen.getByText(/Nothing to play/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'SCHEDULE RUNNER' }).className).toContain('border-[#FF9F1C]');
  });

  it('says when no upcoming show has files here', () => {
    setup({ next: null, nextFiles: null });
    expect(screen.getByText(/No upcoming show has files on this device/)).toBeInTheDocument();
  });

  it('shows ARMING while the click is being handled', () => {
    setup({ busy: true });
    expect(screen.getByRole('button', { name: 'ARMING...' })).toBeDisabled();
  });

  it('ARMED: the next show and when the checks last ran, and DISARM', () => {
    const { r } = setup({ phase: 'preflight', armed: true, lastCheckAt: T - 9 * MIN }, { now: T - 8 * MIN });
    expect(screen.getByText('SCHEDULE RUNNER ARMED')).toBeInTheDocument();
    expect(screen.getByText('Next: Psy Night Vol. 7 at 22:00 Israel')).toBeInTheDocument();
    expect(screen.getByText('Checks OK 1 min ago')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'DISARM' }));
    expect(r.disarm).toHaveBeenCalled();
  });

  it('on air it says when the show ends, and warns when the deck is silent or the end failed', () => {
    setup({ phase: 'on_air', armed: true, onAir: { repeating: true, endsAt: T + 10 * MIN, deckPlaying: false, endNote: 'The end request failed. Trying again.' } }, { now: T + 5 * MIN });
    expect(screen.getByText('Repeating until 22:10 Israel (END AT).')).toBeInTheDocument();
    expect(screen.getByText('The deck is not playing right now.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The end request failed. Trying again.');
  });

  it('a play-once show says it plays once', () => {
    setup({ phase: 'on_air', armed: true, onAir: { repeating: false, endsAt: T + 4 * MIN, deckPlaying: true, endNote: null } }, { now: T + MIN });
    expect(screen.getByText('Plays once, ends about 22:04 Israel.')).toBeInTheDocument();
    expect(screen.queryByText('The deck is not playing right now.')).toBeNull();
  });

  it('ON AIR while it runs a show', () => {
    setup({ phase: 'on_air', armed: true }, { now: T + 5 * MIN });
    expect(screen.getByText('SCHEDULE RUNNER ON AIR')).toBeInTheDocument();
    expect(screen.getByText('Now: Psy Night Vol. 7, started 22:00 Israel')).toBeInTheDocument();
    expect(screen.getByText('DISARM keeps the show on air. You end it.')).toBeInTheDocument();
  });

  it('a failed start is red, with the reason', () => {
    setup({ phase: 'starting', armed: true, failure: 'Station already live' }, { now: T });
    expect(screen.getByRole('alert')).toHaveTextContent('START FAILED: Station already live');
    expect(screen.getByText('SCHEDULE RUNNER FAILED')).toBeInTheDocument();
  });

  it('says what happened to the last show', () => {
    setup({ armed: true, phase: 'armed', last: { title: 'Goa Classics', outcome: 'ended', at: T - 60 * MIN } });
    expect(screen.getByText('Last: Goa Classics ended 21:00, chat log saved')).toBeInTheDocument();
  });

  it('names a missed show', () => {
    setup({ armed: true, phase: 'armed', last: { title: 'Goa Classics', outcome: 'missed', at: T - 60 * MIN } });
    expect(screen.getByText('MISSED: Goa Classics (did not start by 21:00)')).toBeInTheDocument();
  });

  it('names the console that holds the lease', () => {
    setup({ otherConsole: { label: 'Android phone', seenAt: iso(T - 5 * 60 * MIN - 40_000) } });
    expect(screen.getByText('Armed on another console (Android phone), seen 40 s ago')).toBeInTheDocument();
  });

  it('shows a notice', () => {
    setup({ armed: true, phase: 'armed', notice: 'Audio is blocked on this device. Click ARM again, or the show may start silent.' });
    expect(screen.getByText(/Audio is blocked on this device/)).toBeInTheDocument();
  });

  it('sets the next show\'s REPEAT right here, while arming', () => {
    const { onRepeat } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'REPEAT' }));
    expect(onRepeat).toHaveBeenCalledWith('s1', iso(T + 2 * 60 * MIN));
  });

  it('on a phone ARM is blocked and the bar says where scheduled shows run', () => {
    const { r } = setup({}, { onPhone: true });
    const arm = screen.getByRole('button', { name: 'ARM' });
    expect(arm).toBeDisabled();
    fireEvent.click(arm);
    expect(r.arm).not.toHaveBeenCalled();
    expect(screen.getByText(/Scheduled shows only start from the PC\. On a phone, press GO.LIVE below to broadcast by hand\./)).toBeInTheDocument();
    expect(arm).toHaveAttribute('aria-describedby', 'runner-phone-note');
    expect(screen.queryByText(/will NOT start by themselves/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('on a PC ARM works and there is no phone message', () => {
    const { r } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'ARM' }));
    expect(r.arm).toHaveBeenCalled();
    expect(screen.queryByText(/only start from the PC/)).toBeNull();
  });

  it('every button is a 44 px target and the copy has no em dash', () => {
    const { container } = setup({ armed: true, phase: 'armed' });
    for (const b of container.querySelectorAll('button')) expect(b.className).toMatch(/min-h-\[44px\]/);
    expect(container.textContent).not.toContain('—');
  });
});
