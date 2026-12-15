from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.lib.colors import HexColor

PAGE_W, PAGE_H = A4

INK = HexColor("#151922")
MUTED = HexColor("#5B6472")
LINE = HexColor("#C7CDD6")
BOX_BG = HexColor("#F2F5F8")
BOX_BG_ALT = HexColor("#EAF3EE")
ACCENT = HexColor("#1F6F54")
ACCENT2 = HexColor("#B24A2C")
WHITE = HexColor("#FFFFFF")

FONT = "Helvetica"
FONT_B = "Helvetica-Bold"

TOTAL_PAGES = 8

def wrap(c, text, font, size, max_w):
    c.setFont(font, size)
    words = text.split(" ")
    lines, cur = [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if stringWidth(trial, font, size) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines

def box(c, x, y, w, h, title, body, fill=BOX_BG, title_color=INK, num=None, num_color=ACCENT):
    c.setFillColor(fill)
    c.setStrokeColor(LINE)
    c.roundRect(x, y, w, h, 4*mm, fill=1, stroke=1)
    pad = 4*mm
    tx = x + pad
    ty = y + h - pad - 3*mm

    if num is not None:
        r = 4.2*mm
        cx, cy = x + pad + r, y + h - pad - r + 0.5*mm
        c.setFillColor(num_color)
        c.circle(cx, cy, r, fill=1, stroke=0)
        c.setFillColor(WHITE)
        c.setFont(FONT_B, 9)
        c.drawCentredString(cx, cy - 3.1, str(num))
        tx = cx + r + 3*mm

    c.setFillColor(title_color)
    c.setFont(FONT_B, 10.5)
    c.drawString(tx, ty, title)

    c.setFillColor(MUTED)
    lines = wrap(c, body, FONT, 8.6, w - (tx - x) - pad)
    ly = ty - 5.2*mm
    for ln in lines:
        c.setFont(FONT, 8.6)
        c.drawString(tx, ly, ln)
        ly -= 3.9*mm

def arrow_down(c, x, y_top, y_bottom, color=ACCENT):
    c.setStrokeColor(color)
    c.setLineWidth(1.4)
    c.line(x, y_top, x, y_bottom + 3*mm)
    c.setFillColor(color)
    p = c.beginPath()
    p.moveTo(x - 1.6*mm, y_bottom + 3*mm)
    p.lineTo(x + 1.6*mm, y_bottom + 3*mm)
    p.lineTo(x, y_bottom)
    p.close()
    c.drawPath(p, fill=1, stroke=0)

def section_header(c, x, y, label, color=ACCENT):
    c.setFillColor(color)
    c.setFont(FONT_B, 12.5)
    c.drawString(x, y, label)
    c.setStrokeColor(color)
    c.setLineWidth(1.2)
    c.line(x, y - 2.2*mm, PAGE_W - 18*mm, y - 2.2*mm)

def header_bar(c, subtitle):
    c.setFillColor(INK)
    c.rect(0, PAGE_H - 24*mm, PAGE_W, 24*mm, fill=1, stroke=0)
    c.setFillColor(WHITE)
    c.setFont(FONT_B, 16)
    c.drawString(18*mm, PAGE_H - 12.5*mm, "SUBSPACE RESONATOR RADIO")
    c.setFillColor(HexColor("#9FD9BE"))
    c.setFont(FONT_B, 10.5)
    c.drawString(18*mm, PAGE_H - 18.5*mm, subtitle)

def footer(c, page_n):
    c.setFillColor(MUTED)
    c.setFont(FONT, 7.5)
    c.drawString(18*mm, 10*mm, "Open this before every broadcast  •  subspaceresonator.com/radio")
    c.drawRightString(PAGE_W - 18*mm, 10*mm, f"Page {page_n} / {TOTAL_PAGES}")

def callout(c, x, y_top, w, title, body, min_h=20*mm):
    body_lines = wrap(c, body, FONT, 8.8, w - 10*mm)
    h = max(min_h, 13*mm + len(body_lines)*4*mm)
    c.setFillColor(BOX_BG_ALT)
    c.roundRect(x, y_top - h, w, h, 4*mm, fill=1, stroke=0)
    c.setFillColor(ACCENT2)
    c.setFont(FONT_B, 10)
    c.drawString(x + 5*mm, y_top - 8*mm, title)
    c.setFillColor(MUTED)
    c.setFont(FONT, 8.8)
    for i, ln in enumerate(body_lines):
        c.drawString(x + 5*mm, y_top - 13*mm - i*4*mm, ln)
    return h

c = canvas.Canvas("Voicemeeter-Broadcast-Guide.pdf", pagesize=A4)
bx, bw = 18*mm, PAGE_W - 36*mm

# ---------------- PAGE 1 ----------------
header_bar(c, "Host Quick Guide  –  Voicemeeter Wiring + Go Live Flow")

y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "A.  Wire Voicemeeter Before You Play")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm, "One-time setup. Quick check every time before you open the console.")

bh = 17*mm
y1 = y - 15*mm
box(c, bx, y1 - bh, bw, bh, "Rekordbox output device",
    "Preferences > Audio > set output device to “Voicemeeter Input” (same name on Standard, Banana, and Potato).",
    num=1)

arrow_down(c, PAGE_W/2, y1 - bh, y1 - bh - 9*mm)

y2 = y1 - bh - 9*mm
box(c, bx, y2 - bh, bw, bh, "Voicemeeter mixer",
    "That strip's fader is up (not muted) and routed to bus B1.",
    fill=BOX_BG_ALT, num=2, num_color=ACCENT2)

arrow_down(c, PAGE_W/2, y2 - bh, y2 - bh - 9*mm)

y3 = y2 - bh - 9*mm
box(c, bx, y3 - bh, bw, bh, "Browser AUDIO INPUT dropdown",
    "On the host console, pick “Voicemeeter Output (VB-Audio Voicemeeter VAIO)”, this is what listeners will hear.",
    num=3)

# ---------------- Section B ----------------
y = y3 - bh - 16*mm
section_header(c, 18*mm, y, "B.  Go-Live Flow")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm, "Follow top to bottom on the host console at /radio.html#admin.")

steps = [
    "Open /radio.html#admin and log in as host.",
    "Click ENABLE AUDIO ACCESS (first time only).",
    "Pick Voicemeeter Output in the AUDIO INPUT dropdown.",
    "Play a test track in Rekordbox, confirm the INPUT LEVEL meter moves.",
    "Adjust GAIN if the meter is too quiet or clipping red.",
    "Type in the BROADCAST TITLE.",
    "Leave LISTENER BUFFER on default unless you've had cuts before.",
    "Click GO LIVE and wait for CONNECTING...",
    "Confirm ON AIR badge + OUTPUT LEVEL meter + listener count.",
    "When finished, click END BROADCAST.",
]

col_w = (bw - 10*mm) / 2
row_h = 20*mm
top = y - 14*mm
for i, s in enumerate(steps):
    col = i // 5
    row = i % 5
    sx = bx + col * (col_w + 10*mm)
    sy = top - row * (row_h + 4*mm)
    box(c, sx, sy - row_h, col_w, row_h, f"Step {i+1}", s, num=i+1,
        fill=BOX_BG_ALT if i == 7 else BOX_BG,
        num_color=ACCENT2 if i == 7 else ACCENT)
    if row < 4:
        arrow_down(c, sx + col_w/2, sy - row_h, sy - row_h - 4*mm, color=LINE)

footer(c, 1)
c.showPage()

# ---------------- PAGE 2 ----------------
header_bar(c, "Preflight Checklist")
y = PAGE_H - 34*mm
section_header(c, 18*mm, y, "C.  Tick Every Box Before You Announce")

checklist = [
    "Rekordbox output device = Voicemeeter Input",
    "Voicemeeter fader for that strip is up, routed to B1",
    "Browser AUDIO INPUT dropdown = Voicemeeter Output",
    "Test track playing, INPUT LEVEL meter moves in host console",
    "Broadcast title typed in",
    "DJ device and restreamer PC on power, Windows sleep set to Never",
    "Internet stable, no VPN, no other big uploads running",
    "Clicked GO LIVE, ON AIR badge confirmed before announcing",
]

item_h = 14*mm
cy = y - 13*mm
for i, item in enumerate(checklist):
    box_size = 6.5*mm
    c.setStrokeColor(ACCENT)
    c.setLineWidth(1.4)
    c.setFillColor(WHITE)
    c.roundRect(18*mm, cy - item_h + (item_h-box_size)/2, box_size, box_size, 1.2*mm, fill=1, stroke=1)
    c.setFillColor(INK)
    c.setFont(FONT, 11)
    lines = wrap(c, item, FONT, 11, PAGE_W - 18*mm - 30*mm - 18*mm)
    ly = cy - item_h/2 + (len(lines)-1)*2.6*mm
    for ln in lines:
        c.drawString(30*mm, ly, ln)
        ly -= 5.2*mm
    if i < len(checklist) - 1:
        c.setStrokeColor(LINE)
        c.setLineWidth(0.6)
        c.line(18*mm, cy - item_h, PAGE_W - 18*mm, cy - item_h)
    cy -= item_h

note_y = cy - 6*mm
callout(c, bx, note_y, bw, "If it cuts out mid-broadcast:",
        "On plain WebRTC (restreamer off), a listener's phone screen-lock or sleep stops their audio. "
        "That is a known platform limit, not a bug. Run the deep-buffer restreamer (section E) and "
        "listeners ride through screen-lock and weak signal. Either way keep the DJ device and the "
        "restreamer PC awake and on power for the whole set.",
        min_h=26*mm)

footer(c, 2)
c.showPage()

# ---------------- PAGE 3 : Spotify ----------------
header_bar(c, "Host Quick Guide  –  Spotify Desktop App Setup")
y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "D.  Stream Spotify Desktop App to Voicemeeter")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm,
    "Own tracks, non-commercial community radio use. Windows 11 only (per-app output routing). One-time setup, then reuse.")

d_steps = [
    ("Windows Volume Mixer, per-app output",
     "Settings > System > Sound > Volume mixer > find Spotify > Output device dropdown > set to “Voicemeeter "
     "Input (VB-Audio Voicemeeter VAIO)”. Only Spotify moves to Voicemeeter, headphones and everything else "
     "stay on your normal output device."),
    ("Voicemeeter mixer",
     "Strip receiving Spotify: fader up, not muted, routed to bus B1. Optional: also route to A1 to monitor "
     "locally through headphones while broadcasting."),
    ("Host console AUDIO INPUT dropdown",
     "On the host console at /radio.html#admin, pick “Voicemeeter Output (VB-Audio Voicemeeter VAIO)”, "
     "same device as the Rekordbox flow. This is what listeners will hear."),
    ("Test before going live",
     "Play a track in Spotify, confirm the INPUT LEVEL meter moves in the host console. Open /radio in a second "
     "browser/tab as a listener and confirm you hear it before clicking GO LIVE for real."),
]
dh = 21*mm
dy = y - 14*mm
for i, (t, b) in enumerate(d_steps):
    box(c, bx, dy - dh, bw, dh, t, b, num=i+1,
        fill=BOX_BG_ALT if i == 3 else BOX_BG,
        num_color=ACCENT2 if i == 3 else ACCENT)
    if i < len(d_steps) - 1:
        arrow_down(c, PAGE_W/2, dy - dh, dy - dh - 6*mm)
    dy = dy - dh - 6*mm

callout(c, bx, dy - 4*mm, bw, "Windows 10 note",
        "Per-app output device picker is Windows 11 only. On Windows 10, set the system default playback device "
        "to Voicemeeter Input instead, headphones/system sounds will also route through Voicemeeter until you "
        "switch it back.", min_h=22*mm)

footer(c, 3)
c.showPage()

# ---------------- PAGE 4 : Deep-buffer restreamer ----------------
header_bar(c, "Host Quick Guide  –  Deep-Buffer Restreamer")
y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "E.  Deep-Buffer Restreamer (recommended)")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm,
    "Gives listeners a smooth stream that survives weak signal and a phone screen-lock. Off = plain WebRTC, site unchanged.")

e_steps = [
    ("Before Go Live: start the restreamer",
     "Double-click start-restreamer.bat. A black window opens and stays open. Leave it open the whole show."),
    ("Go Live as normal",
     "Run the Voicemeeter + Go-Live flow on pages 1-2 exactly as always."),
    ("Wait for the deep buffer to turn on",
     "Watch the DEEP BUFFER badge beside ON AIR in the console: amber STARTING, then green ON, about 30 "
     "seconds after Go Live. Green reads the same from any device, so you do not need to be at that PC."),
    ("Now send the guest link",
     "Guests get instant sound and then upgrade to the deep buffer on their own. Anyone already waiting upgrades too."),
    ("End of show",
     "Click END BROADCAST, then close the black window. Everyone falls back to plain WebRTC, no site change."),
]
eh = 17*mm
ey = y - 14*mm
for i, (t, b) in enumerate(e_steps):
    box(c, bx, ey - eh, bw, eh, t, b, num=i+1,
        fill=BOX_BG_ALT if i == 4 else BOX_BG,
        num_color=ACCENT2 if i == 4 else ACCENT)
    if i < len(e_steps) - 1:
        arrow_down(c, PAGE_W/2, ey - eh, ey - eh - 5*mm, color=LINE)
    ey = ey - eh - 5*mm

h1 = callout(c, bx, ey - 4*mm, bw, "DJ from your phone or another computer",
        "The restreamer PC and the DJ device are separate. Go Live from any device with internet (phone browser, "
        "second laptop). The restreamer finds your show by its Cloudflare session id, not by which device you are on. "
        "Only rule: one PC must run the black window the whole show. Someone else switching Windows users on that PC "
        "is safe, it uses no sound card; signing you out or shutting down is not.", min_h=26*mm)

callout(c, bx, ey - 4*mm - h1 - 5*mm, bw, "What the DEEP BUFFER badge means",
        "Grey OFF = no deep-buffer stream, listeners on plain WebRTC. Amber STARTING = coming up, wait. "
        "Green ON = listeners have the deep buffer, send the guest link. Amber STALLED = the restreamer PC died or "
        "slept; listeners fall back to plain WebRTC on their own, never silence. Set Windows sleep to Never while "
        "plugged in. The badge re-checks the stream every 10s, so green never lies.",
        min_h=28*mm)

footer(c, 4)
c.showPage()

# ---------------- PAGE 5 : Leaving the PC while on air ----------------
header_bar(c, "Host Quick Guide  -  Leaving The PC While On Air")
y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "F.  What You May And May Not Do Mid-Show")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm,
    "Tested on the live site. The proof is always a listener device, never the host meters.")

f_steps = [
    ("Lock the screen (Windows key + L).  SAFE",
     "Proven on air: a listener on mobile data kept hearing the music for over 7 minutes with the host PC "
     "locked. Your Windows session stays alive and audio keeps flowing. This is the only safe way to walk "
     "away from the PC.", True),
    ("Switch to another Windows user.  SILENT SHOW",
     "Windows hands the sound card to whoever logs in next. Voicemeeter goes quiet, but the console still "
     "reads ON AIR and no warning appears anywhere. Listeners get silence and you will not know. Do not do it.",
     False),
    ("Log out of Windows.  SHOW OVER",
     "Logging out closes everything in your session: the browser, Voicemeeter and the restreamer window. "
     "Listeners immediately get a connection error. Nothing can survive this, there is no setting that helps.",
     False),
    ("Let the PC sleep or hibernate.  SHOW OVER",
     "Same result as logging out. Set Windows sleep to Never while plugged in before the show starts.", False),
]
fh = 21*mm
fy = y - 14*mm
for i, (t, b, safe) in enumerate(f_steps):
    box(c, bx, fy - fh, bw, fh, t, b, num=i+1,
        fill=BOX_BG_ALT if safe else BOX_BG,
        num_color=ACCENT if safe else ACCENT2)
    fy = fy - fh - 5*mm

h1 = callout(c, bx, fy - 2*mm, bw, "Never refresh the host tab",
        "Reloading or closing the broadcast tab ends the show instantly, the same as clicking END BROADCAST. "
        "If something looks wrong on screen, leave the tab alone and check a listener device first.",
        min_h=22*mm)

callout(c, bx, fy - 2*mm - h1 - 5*mm, bw, "If you logged out by mistake",
        "1. Log back into Windows.  2. Start Voicemeeter first, then the browser.  3. Open the host console and "
        "click DOWNLOAD CHAT LOG to save the chat.  4. Click END BROADCAST to clear the stuck session.  "
        "5. Go Live again as normal. Listeners rejoin from the guest link.", min_h=26*mm)

footer(c, 5)
c.showPage()

# ---------------- PAGE 6 : Scheduling shows ----------------
header_bar(c, "Host Quick Guide  -  Scheduling Shows")
y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "G.  The SCHEDULE Tab")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm,
    "The schedule announces shows. Only an ARMED console starts and ends them by itself (pages 7-8).")

g_steps = [
    ("Add a show",
     "Host console, SCHEDULE tab. Type a title and pick the start in your own time. Before you press "
     "ADD TO SCHEDULE, read the line below the time: it shows the start in Israel time and UTC. If your "
     "device is not on Israel time (DJing abroad), an amber note appears: check the Israel line."),
    ("Edit or delete",
     "The pencil opens a show in place. The bin asks first: DELETE removes it, KEEP backs out. A red message "
     "means the change was NOT saved, usually because your sign-in expired: reload the console (only when "
     "off air) and sign in again."),
    ("What guests see",
     "Off air, anyone opening /radio sees a countdown to the next show, in their own time zone, before "
     "picking a name. If you are not live at the start time they see STARTING SOON for 10 minutes, then "
     "DELAYED (\"The signal is late.\") until 30 minutes, then the next show. Nothing scheduled shows TBA."),
    ("Show day",
     "Up to 6 hours before a show, BROADCAST TITLE is already filled in from the schedule (\"From schedule\"). "
     "Type over it or clear it and it stays as you left it. When you go live the show is marked as aired, "
     "so guests never see a show that already happened as late."),
]
gh = 25*mm
gy = y - 14*mm
for i, (t, b) in enumerate(g_steps):
    box(c, bx, gy - gh, bw, gh, t, b, num=i+1)
    gy = gy - gh - 5*mm

callout(c, bx, gy - 2*mm, bw, "Testing on a preview link uses the REAL station",
        "Vercel preview links share the live database. A show added there appears on the real /radio, and "
        "GO LIVE there is a real broadcast that pulls every waiting guest to the entry screen. Title test "
        "shows TEST and delete them straight after; test broadcasts only far from announced shows, titled TEST.",
        min_h=26*mm)

footer(c, 6)
c.showPage()

# ---------------- PAGE 7 : SCHEDULE RUNNER ----------------
header_bar(c, "Host Quick Guide  -  SCHEDULE RUNNER: Shows That Run Themselves")
y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "H.  Give A Show Its Files, Then ARM")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm,
    "Do this on the device that will play the show: the studio PC, or your phone as a backup.")

h_steps = [
    ("FILES",
     "SCHEDULE tab, open the show's FILES row, ADD FILES (or drop them in). Each file is copied into this "
     "browser's storage on this device; nothing is uploaded. Set each track's NEON NAME, drag or use the "
     "arrows to order them, X removes one. Files added on one device are not on another."),
    ("NEON SHOWS and PLAYBACK",
     "NEON SHOWS: TRACK NAMES (each track's neon name) or SHOW TITLE. PLAYBACK: PLAY ONCE ends the show 30 s "
     "after the last file. REPEAT loops the files until END AT, then ends the show, even mid-track. You can "
     "move END AT during the show, from the phone too."),
    ("ARM",
     "The bar at the top of every console tab. Press ARM (a real click: it is what allows sound later with "
     "nobody there). It shows the next show and \"Checks OK\". The next show's PLAY ONCE / REPEAT is on the "
     "bar too. Only one console can be armed. A reload or restart turns it OFF: sign in, ARM again."),
    ("Show night",
     "T - 10 min: checks (sign-in, files, network, sound, station off air).  T - 45 s: GO LIVE by itself, "
     "no microphone, empty deck.  T: the files play.  End: 30 s after the last file (or at END AT), END "
     "BROADCAST by itself and the chat log downloads. Next show at least 15 s later."),
    ("You can still DJ",
     "Manual GO LIVE and END work as always. If you are live when a show is due, it does not start "
     "(START FAILED: already live). DISARM during a show keeps the show on air: you end it."),
]
hh = 24*mm
hy = y - 13*mm
for i, (t, b) in enumerate(h_steps):
    box(c, bx, hy - hh, bw, hh, t, b, num=i+1)
    hy = hy - hh - 4*mm

callout(c, bx, hy - 1*mm, bw, "Check it from your phone",
        "Open /radio, tap the padlock (top right off air, chat header on air) and sign in as host. One line "
        "at the top: green = armed and alive, amber = no heartbeat for 3 min (PC off or asleep), red = START "
        "FAILED or MISSED, grey = off. Listeners never see it.", min_h=24*mm)

footer(c, 7)
c.showPage()

# ---------------- PAGE 8 : When something goes wrong ----------------
header_bar(c, "Host Quick Guide  -  SCHEDULE RUNNER: Problems And Checklists")
y = PAGE_H - 32*mm
section_header(c, 18*mm, y, "I.  When Something Goes Wrong")
c.setFillColor(MUTED)
c.setFont(FONT, 8.8)
c.drawString(18*mm, y - 7*mm,
    "A start is retried every 30 s until 30 min after its time, then marked MISSED. Guests see DELAYED meanwhile.")

i_steps = [
    ("Phone line amber / PC asleep, off, tab closed or reloaded",
     "Guests see STARTING SOON, DELAYED, then the next show. Fix: wake the PC, sign in, press ARM.", False),
    ("START FAILED: Sign-in expired",
     "Reload the console (only when off air), sign in with your code, press ARM.", False),
    ("START FAILED: Files missing or damaged",
     "Add the named files again in the show's FILES row.", False),
    ("Internet drops (before or during a show)",
     "Nothing to do. It retries and reconnects to the same show; listeners keep their chat.", True),
    ("Power cut or tab crash during a show",
     "Nothing to do. A watchdog ends the show within 5 minutes. DOWNLOAD CHAT LOG works for 48 h.", True),
]
ih = 15*mm
iy = y - 13*mm
for i, (t, b, ok) in enumerate(i_steps):
    box(c, bx, iy - ih, bw, ih, t, b, num=i+1, fill=BOX_BG_ALT if ok else BOX_BG, num_color=ACCENT if ok else ACCENT2)
    iy = iy - ih - 3*mm

y2 = iy - 4*mm
section_header(c, 18*mm, y2, "J.  Before You Leave It Armed")
col_w = (bw - 6*mm) / 2
box(c, bx, y2 - 9*mm - 42*mm, col_w, 42*mm, "Studio PC",
    "Chrome open on the console, window visible, screen unlocked and display on (until your tests say "
    "locking is safe).  Windows Sleep: Never.  Windows Update active hours cover your shows.  Chrome Memory "
    "Saver: add the site to \"Always keep these sites active\".  Chrome: allow automatic downloads for the "
    "site (chat logs).  Restreamer window running.  Never log out of Windows.")
box(c, bx + col_w + 6*mm, y2 - 9*mm - 42*mm, col_w, 42*mm, "Phone (backup)",
    "The show's files added on this phone.  Chrome open on the console, in front, from ARM to the show's "
    "end; the screen stays on by itself.  Enough battery for the whole show; a charger is best for long "
    "shows.  Locked screen or Chrome in the background: not tested yet, avoid until your phone test.",
    fill=BOX_BG_ALT)

callout(c, bx, y2 - 9*mm - 42*mm - 5*mm, bw, "Test only on a preview link, far from real shows",
        "Preview links use the real station: an armed test console can really go live. Title test shows TEST, "
        "keep 6 hours clear of real shows, and DISARM and delete the TEST shows when done.", min_h=22*mm)

footer(c, 8)
c.showPage()
c.save()
print("done")
