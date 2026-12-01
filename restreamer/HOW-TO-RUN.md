# Running the Subspace Radio restreamer (deep-buffer HLS)

This little program gives listeners the smooth, deep-buffer stream that survives weak signal and a
phone screen-lock. It runs on **your PC** while you DJ. When it is off, the radio still works exactly
as before (plain WebRTC) — the site is unchanged until this is running.

## Every show (the routine)

1. **Double-click `start-restreamer.bat`.** A black window opens and stays open. Leave it open.
2. **Go Live** in the host console, exactly as always.
3. Watch the **DEEP BUFFER** badge next to ON AIR in the console. It goes amber `STARTING`, then
   green `ON` about 30 seconds after Go Live. Green is the deep-buffer stream turning on.
   - The black window prints `streamUrl published: ...` at the same moment, if you are at that PC.
     The badge says the same thing from any device, which is the point.
4. **Now send the guest link.** Guests get instant sound and then upgrade to the deep buffer on their
   own.
   - A guest who was already waiting in the link before step 3 upgrades automatically too now.
5. When the show is over: **End Broadcast**, then **close the black window**.

### What the DEEP BUFFER badge means

| Badge | Meaning | What to do |
|---|---|---|
| grey `OFF` | No restreamer stream is advertised. Listeners are on plain WebRTC. | Normal if you chose not to run it. Otherwise the PC is off, asleep, or the window was never opened. |
| amber `STARTING` | The stream exists but nothing proves it is still being written yet. | Wait. Normally ~30s after Go Live. |
| green `ON` | Listeners are getting the deep buffer. | **Send the guest link.** |
| amber `STALLED` | The stream stopped being produced. The restreamer PC died, slept, or was closed. | Nothing to do live — listeners fall back to plain WebRTC by themselves. Check the PC after. |

The badge does not just check that an address exists. It re-reads the stream index every 10 seconds
and checks it is still moving, so a PC that loses power cannot leave a green light over a dead
stream. Frozen for 15 seconds reads as `STALLED`.

## DJ from your phone or another computer

The restreamer PC and the DJ device are separate. Go Live from any device with internet (phone
browser, second laptop) exactly as normal. The restreamer finds your show through Cloudflare and
Supabase by its session id, not by which device you are on. The only rule: this PC must be powered
on and running the black window during the whole show. If it sleeps or shuts off, listeners drop
back to plain WebRTC.

**There is no remote start.** The window has to be opened on that PC by hand. Remote desktop is not
a good workaround on a shared PC: Windows only lets one person be on the screen at a time, so
connecting to your own user bumps whoever else is using the machine to the lock screen.

## Two machines: main PC and backup laptop

There are two computers set up to run the restreamer.

| Machine | Folder | Windows user |
|---|---|---|
| Main PC | `C:\Users\yanni\Documents\Subspace Resonator landing page\restreamer` | `yanni` |
| Backup laptop | `C:\restreamer` | `yannig` |

**Only one may run at a time.** Two copies running at once silently corrupt the stream — both write to the same place and overwrite each other's files, with nothing on screen to tell you. Before starting the backup laptop, make sure the black window on the main PC is closed, and the other way around.

### Keeping the backup laptop up to date

The backup laptop's `C:\restreamer\src` folder must match the main PC. When a restreamer fix ships, copy the new `src` folder across before the next show on that machine.

**How to update:**

1. On the main PC, copy this folder to a USB stick:
   ```
   C:\Users\yanni\Documents\Subspace Resonator landing page\restreamer\src
   ```
   It must be the `src` **inside `restreamer`**. The project folder has a second `src` one level up,
   which is the website, not the restreamer. Copying that one fills the laptop with website files
   (`lib`, `radio`, `test-setup.ts`) and `npm test` fails with "Cannot find package 'vitest'".
2. On the backup laptop, move the old folder **out of `C:\restreamer`** so you keep a backup:
   - Open `C:\restreamer` in File Explorer
   - Drag the `src` folder to the Desktop, then rename it there to `src-backup-YYYYMMDD`
   - Do **not** leave the backup inside `C:\restreamer`. `npm test` runs the tests of every folder
     in there, so an old copy gets tested too: every test shows up twice and the old one can fail.
3. Paste the new `src` folder from the USB stick into `C:\restreamer`.
4. Open PowerShell (press Start, type `PowerShell`, press Enter) and run these two commands. The first one moves into the right folder, the second runs the tests:
   ```
   cd C:\restreamer
   npm test
   ```
   Look at the last lines. `fail` must be `0`, and `tests` must be the same number the main PC
   shows when you run `npm test` in its `restreamer` folder (59 on 2026-12-01). A smaller number
   means an older copy was pasted; a bigger one means something extra is inside `C:\restreamer`.
5. Then run this (still from `C:\restreamer`):
   ```
   node --env-file=.env src/index.mjs
   ```
   Wait for `restreamer watching station (sink: r2)`, then press Ctrl+C. That confirms the keys and connectivity are still working.
   It does **not** prove the deep buffer works: ffmpeg is only started at GO LIVE, so a wrong
   ffmpeg setting still passes this step.
6. Do a short private GO LIVE with **only** the laptop's restreamer running (close the main PC's
   window first). Within about 30 seconds the laptop's window must show `streamUrl published`
   with no crash. Then END BROADCAST. This is the only step that proves the laptop is ready.

**Never copy `.env` from the main PC to the laptop.** On the laptop the line must stay exactly
`FFMPEG_PATH=` (empty), so ffmpeg is found by itself. The main PC's file points at
`C:/Users/yanni/...`, a folder that does not exist on the laptop (its Windows user is `yannig`).
With that line, every GO LIVE crashes the restreamer every few seconds with
`spawn ... ffmpeg.exe ENOENT`, and listeners get no deep buffer. If you see that error, empty the
line, save, and restart the restreamer window (it only reads `.env` when it starts).

> **Current state (2026-12-01):** the backup laptop is up to date with master `fc3b21a`, including
> the fix that retries a start with no audio (`src/playable.mjs`). `npm test`: 59 tests, 0 failed,
> same as the main PC. Boot check passed. Its `.env` ffmpeg line had been changed to the main PC's
> path and crashed every GO LIVE; emptied again, and a private GO LIVE then passed
> (`streamUrl published` 9 seconds in, no crash). The laptop runs ffmpeg 9.0.1, the main PC 8.x.
> Old backups now live on the laptop's Desktop, not inside `C:\restreamer`. Listener side reported
> fine by the owner the same day (deep buffer heard on a phone). Not yet used in a public show.

### One important limit when broadcasting from the backup laptop

If you go live from the backup laptop (browser + built-in file deck), **do not run Claude Code or any other heavy program on it at the same time.** The browser publisher and the restreamer both need steady CPU and network; a heavy parallel process starves the WebRTC connection and listeners get silence, with ON AIR still showing green and nothing warning you. Confirmed on three test sessions in September 2026.

---

## Moving it to another computer

Nothing in this program is tied to one machine. It uses no sound card and no local recording, so any
Windows PC that stays awake with internet can run it.

**First, check you actually need to.** If you only want to DJ from a different computer, you do not
have to move anything. Open the console on the new computer, Go Live, and leave the black window
running on this PC exactly as it is (see the section above). Move the program only when you want to
stop depending on this PC at all.

### The one thing people get wrong

Copying the folder is most of the job, but not all of it. Two programs the restreamer needs live
**outside** the folder, so they do not travel with it:

- **Node.js**, which runs the code.
- **ffmpeg**, which converts the audio.

Without both installed, double-clicking `start-restreamer.bat` on the new computer just flashes a
window and dies.

### Steps

1. On the new computer, click Start, type `PowerShell`, press Enter. A blue window opens.
2. Type this and press Enter. Click Yes if Windows asks permission.
   ```
   winget install OpenJS.NodeJS.LTS
   ```
3. Type this and press Enter.
   ```
   winget install Gyan.FFmpeg
   ```
4. **Close the blue window and open a fresh one.** Windows only notices newly installed programs in
   a new window. Skipping this makes the next step look like the install failed when it worked fine.
5. Type this and press Enter:
   ```
   where.exe ffmpeg
   ```
   It prints a line ending in `ffmpeg.exe`. Write that line down, step 8 needs it.
6. Copy this whole `restreamer` folder to a USB stick, then paste it on the new computer somewhere
   simple like `C:\restreamer`. Avoid Documents or OneDrive: folder-syncing software fights with the
   temporary files the restreamer creates.
7. There is **no install step**. The folder already contains everything else it needs (none of it is
   Windows-specific or machine-specific), so you do not need to run `npm install`.
8. Open `.env` in the copied folder (right-click, Open with, Notepad). Find the line starting
   `FFMPEG_PATH=` and delete everything after the `=`, so the line reads exactly:
   ```
   FFMPEG_PATH=
   ```
   Leaving it empty tells the restreamer to find ffmpeg by itself, which is what you want on a new
   machine. (Pasting the path from step 5 also works, but an empty line cannot go stale if you ever
   reinstall ffmpeg.) **Change nothing else in that file.** Every other value is a web address or a
   key and is already correct. Save and close.
9. Check the audio machinery. In the blue window:
   ```
   cd C:\restreamer
   npm run selfcheck
   ```
   It makes a test tone, runs it through the real converter, then fetches it back and checks it plays.
   It needs no broadcast and no internet. You want the last line to say `SELF-CHECK GREEN`.
10. **Check the program actually starts.** This is a different test and you need both. In the same
    window:
    ```
    node --env-file=.env src/index.mjs
    ```
    Wait for a line like `restreamer watching station (sink: r2)`, then press **Ctrl+C** to stop it.
    That line means `.env` loaded, your keys work, and it is connected and waiting. It is safe to run
    while you are off air: it only watches and does nothing.
    - `Missing required env` means `.env` did not copy properly.
    - If it hangs with no line at all, the problem is your internet or the keys, not ffmpeg.
11. Set the new computer to never sleep while plugged in: Settings, System, Power, Screen and sleep,
    "When plugged in, put my device to sleep after" = Never.
12. **Close the black window on this PC.** See the warning below.

> **Why step 10 exists, and do not skip it.** The selfcheck in step 9 deliberately ignores `.env` and
> finds ffmpeg on its own, because its job is to prove a brand-new machine works *before* `.env` has
> been touched. The real restreamer does the opposite: it reads `.env`, and whatever `FFMPEG_PATH`
> says there wins. So `SELF-CHECK GREEN` can sit right next to a restreamer that cannot start, if
> `.env` still points at the old computer's ffmpeg. When that happens nothing errors on your screen.
> You Go Live, everything looks normal, and the DEEP BUFFER badge simply never turns green.

After that, every show is the same routine as always: double-click `start-restreamer.bat` on the new
computer, Go Live from wherever you DJ, wait for the DEEP BUFFER badge to go green, send the link.

### Only ever run ONE copy

Do not leave the black window open on two computers at once. Two copies both send audio to the same
place and overwrite each other's files, so your listeners get broken sound. Nothing on screen warns
you, on either machine. There is no protection against this built in, so it is on you to remember.

One black window, on one computer, always. This is the same rule as the Task Scheduler note at the
bottom of this file, and it applies across two PCs in exactly the same way.

### Keep the keys safe

`.env` holds the master keys to the database and the file storage. Copying the folder copies that
file too, which is the point, but it means:

- Move it by hand on a USB stick. Never by email, never pasted into a chat, never committed to git.
- **Delete the copy from the USB stick** once the new computer has it. A forgotten stick in a drawer
  is a spare set of your production keys.
- Only put it on a computer you control, not one an untrusted person uses.
- If that computer is ever lost, sold, or given away, change the Supabase secret key and the R2
  access key.

## Sharing the PC with someone else

The restreamer touches **no audio device** — it downloads the show from Cloudflare and uploads it
again. So when you DJ from another machine, it does not care who is using the desk PC.

| They do | Effect on your stream |
|---|---|
| Switch user / fast user switching | **Safe.** Your session keeps running in the background. |
| Lock the screen (Win+L) | **Safe.** |
| Sign your user out | Kills it. Windows ends every program in your session. |
| Shut down or restart | Kills it. Windows warns *"Someone else is still using this PC"* — clicking through kills it. |
| Let it sleep or hibernate | Kills it. |

This is different from broadcasting *from* that PC. When Voicemeeter on the desk PC feeds the show,
switching users silently mutes it, because Windows hands the sound card to whoever is now on screen.
That trap does not apply when you DJ from another machine.

So the working routine on a shared PC: **start it, switch user, leave.** In every "kills it" case
above your listeners are not left in silence — they fall back to plain WebRTC on their own, and the
badge shows `STALLED`.

## Good to know

- **You can use the PC normally** while the window is open. It sips a little CPU, nothing more.
- **If it crashes**, the window restarts it by itself in 3 seconds. Just leave it open. Until the
  replay bug below is fixed, a mid-show crash can make listeners hear old audio; if they report the
  set jumping back in time, END BROADCAST + GO LIVE clears it.
- **Set Windows Sleep to Never** (while plugged in) so the PC doesn't nap mid-show:
  Settings → System → Power → Screen and sleep → "When plugged in, put my device to sleep after" =
  Never.
- **If your PC dies mid-show**, listeners drop back to plain WebRTC on their own (they keep hearing
  audio, just without the deep buffer) — they are never left in silence.
- **Closing the window does NOT clear the stream.** It kills the program without telling anyone, so
  listeners on the deep buffer wait about 10-25 seconds for it to go stale, then drop back to plain
  WebRTC by themselves. (Pressing Ctrl+C in the window does clear it, but listeners already on the
  deep buffer can then go silent until they tap. That is a known bug, being fixed separately.)
- **Restarting mid-show is safe now (fixed 2026-11-15).** If the window closes by accident, or the
  program crashes and restarts itself, just double-click `start-restreamer.bat` again (or let it
  restart). It picks up where it left off (`resuming existing playlist after streamN` in the log), and
  listeners hear a short pause, not old music. Before this fix a restart replayed audio from up to 20
  minutes earlier. Still the best habit: open the window before GO LIVE and leave it alone until after
  END BROADCAST, because every restart costs listeners a pause of 10-40 seconds.
- **If your internet drops mid-show**, the window logs `ffmpeg exited 0 - will restart on next poll`
  and then goes quiet. That is normal. Sound stops within a second, but the console waits about 25
  seconds before it accepts the connection is really gone. Once your internet is back the console
  reconnects **by itself** and the restreamer picks the show back up. Nothing to press.
  - Your listeners keep their name, their avatar and the whole chat through all of it. The
    broadcast is never restarted, only its connection.
  - Only if the console shows a red **"Connection lost"** after your internet is back does it need
    you: press GO LIVE. That is still safe, and listeners still keep everything.
- **Everything the window prints is also saved to a file**, so you can look up what happened after
  the fact instead of trying to catch it live. Open the `restreamer` folder, then the `logs` folder,
  and open today's file (for example `2026-08-21.log`). One file per day, and it keeps adding to the
  same file if you start and stop the program several times.
  - This is what answers "the sound glitched sometime this afternoon, what was that?". Search the
    file for `GO LIVE` (the show, or your connection, started), `streamUrl published` (deep buffer
    is live), `ffmpeg exited` (the feed stopped and is being restarted) or `action error`.
  - `cf connectionState connecting` with no `connected` after it, then
    `action error start ffmpeg exited before the stream came up (rtp packets 0)`, means the program
    could not reach Cloudflare on that try. It tries again by itself a few seconds later, so you do
    nothing. Only if every retry shows the same thing, check that Windows Firewall allows **Node.js**
    (Private and Public) and that this network does not block UDP. A firewall rule for ffmpeg does
    not affect this: ffmpeg only receives audio from Node inside the same PC (2026-11-30, backup
    laptop: the first try got 0 packets, the retry 10 minutes later connected in 1 second with
    nothing changed).
  - Nothing private is in there. No chat, no listener names, no keys. Safe to send on if someone is
    helping you.
  - The files are small, a few kilobytes per show. Delete old ones any time you like, nothing
    depends on them.

- **`temp dir left behind (harmless)`** in the log is exactly what it says. Windows would not let the
  restreamer delete its scratch folder yet. The next start cleans it up. Ignore it.

## What's in `.env` (already set, never share it)

R2 storage keys, the Supabase service key, and the broker URL. It is gitignored on purpose — it holds
secrets. Do not paste it anywhere.

---

## Storage looks after itself

Each broadcast uploads its audio to Cloudflare R2, and until 2026-09-10 nothing ever deleted it.
It had built up to 7.15 GB, about 71% of the free 10 GB, going back to July. That was cleared, and
the program now deletes anything older than **7 days** every time it starts. You do not have to do
anything.

Two things worth knowing. It only tidies up when it starts, so if you never launch it, nothing is
deleted. And if the tidy-up ever fails it just says so in the window and carries on, because
housekeeping must never stop a show from going on air.

To check how full the bucket is, open the Cloudflare dashboard, R2, bucket `radio-hls`.

## Optional: run it without a window

**Not set up. Follow this only if you want it.** Today the restreamer needs you to be logged in and
to double-click the batch file. Windows can instead run it as a background task, which:

- needs **no login** — it runs even when the PC sits at the lock screen,
- **survives** someone else taking the PC as their own user,
- **survives** you signing out,
- still dies on shutdown, sleep, or hibernate.

The trade-off: **there is no window at all**, so the DEEP BUFFER badge becomes your only signal.

### Steps

1. Open **Task Scheduler** (press Start, type `Task Scheduler`).
2. **Create Task…** (not "Create Basic Task"). Name it `Subspace Radio Restreamer`.
3. On the **General** tab, choose **"Run whether user is logged on or not"**. It will ask for your
   Windows password when you save.
4. On the **Triggers** tab: **New… → Begin the task: At startup**.
5. On the **Actions** tab: **New…**
   - **Program/script:** the full path to `node.exe`. Find it by opening a Command Prompt and running
     `where node`.
   - **Add arguments:** `--env-file=.env src/index.mjs`
   - **Start in:** the full path to this `restreamer` folder. This one is required — without it Node
     cannot find `.env` or `src/index.mjs`.
6. On the **Conditions** tab, untick **"Start the task only if the computer is on AC power"** if this
   is a laptop you want it to run on regardless.
7. Save, then reboot to confirm it comes up on its own.

`FFMPEG_PATH` in `.env` is already a full path, so ffmpeg is found without relying on your PATH.

To check it is running: Task Manager → Details → look for `node.exe`. To stop it: Task Scheduler →
right-click the task → End, or Disable so it stops starting again.

**Do not run this task and the batch file at the same time.** Two restreamers would fight over the
same network port and overwrite each other's audio files, which breaks the stream for listeners with
nothing on screen explaining why. Pick one.
