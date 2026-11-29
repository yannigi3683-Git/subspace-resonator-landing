# Host Quick Guide PDF

`Voicemeeter-Broadcast-Guide.pdf` is the printable host operation manual (8 pages):

1. A. Wire Voicemeeter + B. Go-Live flow
2. C. Preflight checklist
3. D. Spotify desktop-app routing
4. E. Deep-buffer restreamer routine + DJ-from-any-device notes
5. F. Leaving the PC while on air: lock is safe, switch-user goes silent, logout/sleep ends the show
6. G. The SCHEDULE tab: adding/editing shows, what guests see (STARTING SOON 10 min, then DELAYED), the title pre-fill, and why preview tests hit the real station
7. H. SCHEDULE RUNNER: FILES, NEON SHOWS and PLAYBACK (PLAY ONCE / REPEAT + END AT), ARM, show night, DJing by hand, the phone status line
8. I. SCHEDULE RUNNER problems and what to do + J. checklists for the studio PC and the backup phone, and testing only on a preview far from real shows

## Rebuild

`build_guide.py` generates the whole PDF (reportlab, A4). Edit the text/steps in that script,
then:

```
pip install reportlab
python build_guide.py          # writes Voicemeeter-Broadcast-Guide.pdf next to the script
```

The working copy lives on the desktop; copy the rebuilt file there after editing. Keep this
README, `build_guide.py`, and the PDF in sync when the broadcast flow changes.
