# Subspace Resonator — Landing Page

Artist landing page for **Subspace Resonator** (Goa / Psychedelic Trance producer).
Production URL: https://subspaceresonator.com/
GitHub: https://github.com/yannigi3683-Git/subspace-resonator-landing

---

## Git & Branch Safety (read first)

`master` auto-deploys to production, so branch hygiene is not optional here.

1. CHECK BRANCH FIRST. Before the first edit of any task, run `git rev-parse --abbrev-ref HEAD`. If the change is unrelated to that branch's purpose, STOP and do not edit yet.
2. ONE FEATURE = ONE BRANCH off master. For any new or unrelated change, run `git switch master && git pull --ff-only && git switch -c feat/<slug>` BEFORE touching code. Never commit unrelated work onto an active feature branch (for example, the "quick access links" work must never land on `feat/radio-room`).
3. CONFIRM WHERE A COMMIT LANDED. After committing, run `git branch --contains HEAD` and `git log --oneline -1`. Work that lives only on one branch is not safe until it is merged to master or backed up elsewhere. When a change "is not showing," suspect branch/git state before re-debugging code.
4. BEFORE rewinding history (stash, rebase, reset --hard, branch rewind), run `git log --oneline master..HEAD` and rescue any commit unique to that branch first. A rewind silently drops commits from the working tree.
5. PowerShell 5.1 gotcha: NEVER gate on `if ($?)` after `... 2>&1 | Out-Null` on a native command (git, npm). They write normal status to stderr, which flips `$?` to false and silently skips the block. Gate on `$LASTEXITCODE -eq 0`, or mute one stream with `2>$null`. Never pipe native stderr into the pipeline just to silence it.

6. NEVER LEAVE WORK ONLY ON A DISK. A session that edits files on the owner's PC commits and pushes them (its own branch) before it ends, or says plainly that it did not. On 2026-12-01 a 58-line guide section sat uncommitted on the main PC for two days, invisible to every other session, and blocked the next update.

**Two rules from the 2026-11-30 deep-buffer incident:**
- **A diagnosis written into a guide or CLAUDE.md must cite its evidence, and must fit ALL of it.** The ffmpeg firewall step blamed a firewall for a failure that a retry fixed 10 minutes later with nothing changed; a firewall is deterministic, so that one fact ruled it out, and the code (`rtpCount` counts before ffmpeg, ffmpeg listens on `127.0.0.1`) ruled it out twice. If the evidence does not single out a cause, write "cause unknown" and what to try, never a confident "required" step. Before telling the owner a cause, check the claim against the code path it names.
- **Never assume how a machine gets its code.** Ask, or find out (folder screenshot, `.git` present or not), before giving update steps. The answer is recorded: main PC = git checkout, backup laptop = hand-copied `C:\restreamer` updated by USB. Any restreamer fix is "shipped" only when BOTH machines have it; say so in the hand-off.

Each feature is a first-class isolated unit: its own branch plus its own spec/plan/qa docs under `docs/superpowers/`. Do not interleave two features' code, commits, or docs.

---

## Tech Stack

- **React 19** + **TypeScript 6** + **Vite 8** (Rolldown-based; MPA build with two entries: `index.html` landing + `radio.html` radio)
- **Tailwind CSS v3** (not v4)
- **Supabase** (`@supabase/supabase-js`, client in `src/lib/supabase.ts`, null-safe when env vars absent) — used by the Radio feature; project `lgcmbmlapksmdbkhkyyv`
- **Framer Motion** — animations and hover effects
- **react-helmet-async** — dynamic `<head>` tags (SEO, Open Graph)
- **lucide-react** — icons (never use emoji as icons)
- **Fonts:** Space Grotesk (headings), Inter (body), JetBrains Mono (mono/labels)
- **Test runner:** Vitest — all tests must pass before publishing; the count only grows, except when a feature is intentionally removed (2026-07-31 baseline: 60 files, 488 tests — the `api/importExtensions.test.ts` import guard on top of the 2026-07-30 deep-buffer status badge; GIFs were dropped earlier after Tenor's API shutdown, taking their 6 tests with them; 2026-09-10: 65 files, 558 tests; 2026-09-24: 67 files, 565 tests — `supabase/grants.test.ts` on top of work that had already moved the count to 66/559 without updating this line; 2026-10-11: 67 files, 576 tests — the host file-deck desync fix; 2026-10-12: 67 files, 579 tests — the host deck scrub bar; 2026-11-24: 68 files, 588 tests — the hybrid stage look (CHEER tests moved from ChatInput to LiveRoom), on `feat/hybrid-stage-look`; measured on `master` after that merge on 2026-11-25: 67 files, 587; 2026-11-25: 68 files, 601 — the `rls-probe` rebuild, `scripts/rlsProbeChecks.test.mjs`, on `fix/rls-probe`; 2026-11-26: 68 files, 604 — the probe crashed on its first live run because a refused read comes back as `data: null`, now covered; 2026-11-26: 72 files, 720 — the radio schedule, on `feat/radio-schedule`; 2026-11-28: 73 files, 728 — the Acid Melt stage, on `feat/stage-acid-melt`; 2026-11-29: 73 files, 732 — its design-critic fixes and the desktop opacity, same branch; 2026-11-29: 75 files, 744 — the Stage MilkDrop rotation, `StageViz` + `stageVizRotation`, on `feat/stage-milkdrop-viz`; the phone precision/resolution fix, on `fix/acid-melt-phone`, added 2 tests (75 files, 746 on master); 2026-12-08: 77 files, 772 — host console H2 Phase 1, on `feat/host-console-h2`; 2026-12-08: 77 files, 773 — H2 Phase 2, the look, same branch; 2026-12-09: 77 files, 774 — row name selects, number plays, same branch; 2026-12-09: 77 files, 776 — SHUFFLE keeps the playing track and everything before it in place, same branch; 2026-12-09: 77 files, 786 — H2 fits every screen (phone action line, bar controls) and its final-review fixes, same branch; 2026-12-10: 77 files, 790 — the phone deck window, same branch; 2026-12-11: 77 files, 812 — `setGain` clears a pending ramp (D13), 4 tests in `hostMixer.test.ts`; 2026-12-12: 77 files, 829 — FADE 0 gapless, on `feat/fade-zero-gapless`; 2026-12-11: 77 files, 814 measured after merging master (+2 from `fix/acid-melt-phone`); 2026-12-10: 77 files, 808 — live input meter, track name follows the file player, PreviewMeter leak; the info card follows the air (D12), on `feat/live-input-meter`; 2026-12-14: 85 files, 1032 — SCHEDULE RUNNER merged up with master (H2 console, live input meter, FADE 0, stage work) and its bar restyled to the H2 look by design-critic (one 46 px row on laptops, plain "will NOT start by themselves" wording), on `feat/radio-schedule-runner`). The restreamer has its own `node --test` suite (`cd restreamer && npm test`): 49 tests as of 2026-11-15 (on `fix/restreamer-resume-numbering`; master has 44); 53 as of 2026-11-26 (on `fix/restreamer-publish-after-playlist`); 59 as of 2026-12-01 (`src/playable.test.mjs`, on `ccr-1c55914b-eq7v58`).

---

## Commands

```
npm run dev       # dev server at localhost:5173
npm run build     # tsc -b && vite build  (TypeScript + bundle)
npm run test      # vitest (watch mode; use `npx vitest run` for single pass)
npm run preview   # preview production build
```

Always run `npm run build` and `npm test` before pushing. Both must exit clean.

**There is no linter, and that is deliberate (decided 2026-07-31).** `package.json` used to declare `"lint": "eslint ."`, but eslint was never installed and no config was ever committed, so the command failed on every branch from day one. An audit of all 296 commits found that a stock ESLint config would have caught **none** of this repo's real bugs, and that `react-hooks/exhaustive-deps` would have argued *for* the shape that caused `b64604f` (the crossfade interval killed by its own effect cleanup — `phase` was correctly in the dep array, and that was the bug). `tsconfig.*.json` already enforces `strict`, `noUnusedLocals`, `noUnusedParameters` and `noFallthroughCasesInSwitch`, so the type checker covers the overlap. The one mechanically-detectable defect in the history — a missing `.js` on an `api/` relative import, which shipped three times (`974ced0`, `082971f`, `be01237`) — is now guarded by `api/importExtensions.test.ts` in the normal test run. Do not re-add the lint script without new evidence.

---

## Deployment

Hosted on **Vercel**. Production URL: https://subspaceresonator.com/

- **Auto-deploy is connected** (as of 2026-06-12): GitHub repo `yannigi3683-Git/subspace-resonator-landing` is linked in Vercel. Pushing to **`master`** auto-builds and deploys to production. Production branch is `master` (Vercel Settings -> Environments -> Production -> Branch Tracking).
- **Manual deploy** (if ever needed): `npx vercel --prod` from the project root (CLI is linked via `.vercel/project.json`, authed as `yannigi3683-git`). Do not use `--prebuilt` (ships stale local `.vercel/output`).
- **Cache headers live in `vercel.json`, and the two rules are not interchangeable.** `/assets/(.*)`
  is `public, max-age=31536000, immutable` because Vite stamps a content hash into those filenames,
  so a changed file is always a changed name. Everything else keeps `max-age=0, must-revalidate` via
  the catch-all block, which is what lets a new `index.html` be picked up instantly. Never widen the
  immutable rule past `/assets/` — an immutable `index.html` would pin visitors to a stale build with
  no way to push them off it. Verify after a deploy:
  `curl -sI https://subspaceresonator.com/assets/<new-hash>.js | grep -i cache-control`
- **Verify a deploy shipped:** `curl -s "https://subspaceresonator.com/?cb=$(date +%s)" | grep -c "og:"` — a healthy production HTML has ~12 `og:` tags. Zero means a stale/old build is being served.
- **Verify the API shipped too** (the HTML check above passes while the radio is stone dead): `npm run check:api` (add a URL argument to check a preview: `npm run check:api -- <preview-url>/api/rtc-session`). Prints `API ALIVE` on 401, which is the healthy answer for a tokenless request; `API BROKEN` on anything else, meaning the function is not booting and host + listeners are both down. Source: `scripts/check-api.mjs`. Read the reason with `npx vercel logs <deployment-url>` while re-running the check in another window; the log only tails live traffic.
- **Roll back a broken production deploy:** `npx vercel rollback <last-good-deployment-url> --yes` (find it with `npx vercel ls`). Takes ~30s and beats debugging a live outage. Used 2026-07-26 when `08f36fe` shipped an API that 500ed on every request.
- **A rollback PINS the domain — you must promote to release again.** After a rollback, later merges to `master` still build and still show as `Production` in `vercel ls`, but `subspaceresonator.com` stays aliased to the rolled-back deployment. Three merges looked "shipped" for an hour on 2026-07-26 while the browser kept getting the old bundle. Finish every rollback with: `npx vercel promote <newest-deployment-url> --yes`. Confirm the alias actually moved (`npx vercel inspect <url>` must list `subspaceresonator.com` under Aliases) and that the served bundle hash changed: `curl -s https://subspaceresonator.com/radio.html | grep -o '/assets/radio-[A-Za-z0-9_-]*\.js'`.
- **History / caution:** before 2026-06-12, this project was deployed only via the Vercel CLI and pushes did NOT deploy. Production silently served a stale build for ~5 commits (OG tags, GA4, WebP all appeared "broken" but were simply never shipped). If a change is not showing live, suspect the deploy before re-editing code. See the `debugging-stale-deployments` skill.
- The Vercel MCP/automation is signed into a different Vercel account (returns 404/403 for this project); use the CLI as the owner, not the MCP, to deploy.

---

## Page Structure

`src/App.tsx` assembles sections in this order:

```
<SiteHeader />       fixed nav, scroll-spy active state
<HeroSection />      hero with logo + visualizer
<MusicPlayer />      SoundCloud iframe player (see below)
<LabelPedigree />    label logos: Goa Records, Timewarp, Geomagnetic, Spiral Trax
<SignalLog />        discography ledger (// MUSIC ARCHIVE) — 6 releases, monospace grid
<BioSection />       artist bio (3 blocks: Signal, Reactivation, Mission)
<BookingSection />   contact / booking CTAs
<GallerySection />   photo archive, rAF auto-scroll + lightbox
<SocialMatrix />     all platform links
<Footer />
<AccessibilityMenu />  floating accessibility controls
```

---

## Component Map

| File | Responsibility |
|------|---------------|
| `src/App.tsx` | Root layout + all Helmet SEO tags + both JSON-LD blocks |
| `src/components/SiteHeader.tsx` | Fixed header, IntersectionObserver scroll-spy nav |
| `src/components/HeroSection.tsx` | Hero with HeroVisualizer |
| `src/components/HeroVisualizer.tsx` | Canvas-based visualizer |
| `src/components/MusicPlayer/MusicPlayer.tsx` | Full music player (desktop rack + mobile bar) |
| `src/components/MusicPlayer/SpectrumAnalyzer.tsx` | Spectrum bars (desktop only) |
| `src/components/MusicPlayer/FloodlightSet.tsx` | VU-meter floodlights (desktop only) |
| `src/components/MusicPlayer/Knob.tsx` | Volume knob (role=slider, keyboard/wheel/drag) |
| `src/components/LabelPedigree.tsx` | Label logo grid |
| `src/components/SignalLog.tsx` | Discography ledger (// MUSIC ARCHIVE) — date-led monospace grid, `id="archive"`. Quick access links: each release row is a whole-row link to its Bandcamp/Spotify page (ArrowUpRight hover affordance, focus ring, `release_click` GA4 event). Rows without a url stay non-interactive. |
| `src/lib/analytics.ts` | `trackEvent()` wrapper for GA4 — no-ops safely without gtag (tests, ad blockers) |
| `src/components/BioSection.tsx` | Bio (watermark bg) |
| `src/components/BookingSection.tsx` | Booking image + 3 CTAs |
| `src/components/GallerySection.tsx` | Gallery, lightbox |
| `src/components/SocialMatrix.tsx` | Social links grid |
| `src/components/Footer.tsx` | Footer — rendered inline in App.tsx; this file exists but is not imported (dead code) |
| `src/components/AccessibilityMenu.tsx` | A11y floating panel |
| `src/radio/components/HybridDanceFloor.tsx` | Radio Stage panel (the only look, rendered by `LiveRoom`). The original `PsyViz` in the centre of the floor, alternating with two MilkDrop-style scenes (`StageViz.tsx`, see the Hybrid notes), Acid Melt shader background + rising motes, no now-playing bar (the track or a custom show title shows in neon under the DJ via `NowPlaying neon`, one line, marquee when too long; the default `Subspace Radio Live` title reads `LIVE DJ` there, since the title row already names the station), `SUBSPACE RESONATOR LIVE RADIO` title row, PA stacks at every upright width, `ABOARD NN` count, names until the floor is packed. The CHEER button lives in `LiveRoom` beside the volume (phone row and desktop pill), not in `ChatInput`. Reuses helpers from `DanceFloor.tsx`, which stays for them and as a one-line revert. |

Each component has a matching `.test.tsx` file in the same folder.

---

## Site Content Admin (`src/components/admin/`)

The landing page is no longer hardcoded. Text, socials, discography, gigs, booking details
and the gallery are read from Supabase at startup by `src/lib/siteContent.ts` (`hydrate()` is
called at module top level, line ~340, so **every visitor issues a `site_content` select before
first paint**) and edited in-browser through `AdminPanel.tsx`.

- **Storage:** one row, `site_content` table, `id = 'singleton'`, whole config as a JSON `data`
  column. Gallery images live in the Supabase Storage bucket `gallery`.
- **Opening it:** Ctrl+Shift+A anywhere on the landing page, then e-mail/password sign-in;
  authorisation is `supabase.rpc('has_role', ...)`, the same RPC the radio console uses.
- **The panel ships in the entry chunk to every visitor.** It is statically imported at
  `App.tsx:15` and rendered unconditionally at `App.tsx:118`. The Ctrl+Shift+A gate and the
  sign-in form are cosmetic: the table names, field names and form markup are readable by
  anyone who opens the bundle. **All real protection is RLS on `site_content` and on the
  `gallery` bucket.** Audit those the way the radio tables are audited (see the `pg_policies`
  query in the Subspace Radio section) — anon must have read and nothing else, and a single
  PERMISSIVE policy with a bare `true` cancels every strict policy beside it.
- **A client-side write needs a GRANT as well as an RLS policy, and the grant is the silent
  one.** Supabase stopped auto-granting Data API access to newly created `public` tables on
  2026-10-30; existing tables kept what they had, so the live project is unaffected and nothing
  about that date breaks a running site. But both `supabase/schema.sql` and
  `supabase/radio-schema.sql` are fresh-project scripts, and a table created without grants is
  unreachable from the browser while its policy still reads perfectly correct. Both files now
  carry explicit grants (`schema.sql` had none at all; `radio-schema.sql` was missing `insert` on
  `chat_messages`, which would have shipped a read-only chat on any new project). Guarded by
  `supabase/grants.test.ts`, which scans `src/` for `.from('x').insert/.upsert/.update/.delete` and fails
  if a matching grant is absent. It does **not** check `.rpc()` execute grants: a new function needs its
  `grant execute` checked by hand (and by `scripts/rls-probe.mjs`). It lives under `supabase/` because it reads files with `node:fs`
  and `tsconfig.app.json` carries no Node types; `tsconfig.node.json` now includes that folder.
- Route-splitting the panel out of the entry chunk is a worthwhile bundle win but is **defence
  in depth, not a substitute for RLS**. It needs the Ctrl+Shift+A listener lifted out of
  `AdminPanel` first, since the component currently owns its own trigger.
- The panel's 22 inputs have no `htmlFor`/`id` association, no `autoComplete` and no
  `aria-invalid`/`role="alert"` error wiring. **Deliberately not fixed** (2026-08-28): it is
  private and password-locked, and the IS 5568 accessibility audit scope is the public page,
  which still has zero forms. Do not "fix" this as drive-by work.

## Music Player Details

Two SoundCloud iframes — tracks iframe (always mounted) and playlist iframe (lazy-mounted on first PLAYLISTS tab click via `playlistMounted` state).

**Track filter** — these tracks are deliberately excluded from the track list by regex in `initWidget()`:
- `/return to goa/i`
- `/old school night/i`
- `/al\s*titosh|sukkot\s*2024/i`

**Playlists defined:** (first entry is the default tab; `SC_PLAYLIST_URL` derives from `DEFAULT_PLAYLIST_KEY`)
- The Continuum album playlist (default)
- 1998-2025 playlist
- DJ SETS playlist
- GEOMAGNETIC label playlist

Mobile bar buttons: all `w-11 h-11` (44px, meets touch-target minimum). Desktop uses `min-w-[34-48px]` range.

---

## Artist Identity

- **Artist name:** Subspace Resonator
- **Real name:** Yanni
- **Genre:** Goa Trance, Psychedelic Trance
- **Active since:** 1998 (Israeli underground scene)
- **Booking email:** subspaceresonator@gmail.com
- **Production email / contact:** yannigi3683@gmail.com

**Voice rules for copy:**
- No em dashes (—) in any user-visible text. Use periods, commas, or hyphens. Em dashes read as AI-generated.
- Copy is terse, technical, underground — not mainstream-friendly or algorithm-chasing.

---

## Confirmed Discography

All structured data must match this list exactly. Do not add unreleased tracks.

**Solo releases:**
| Title | Type | Label | Date |
|-------|------|-------|------|
| The Subspace Theory | EP (4 tracks) | Goa Records | 2025-12-26 |
| Galaxy 604 | Single | Goa Records | 2025 |
| Nightmare In Heaven | Single | Timewarp Records | 2025-10-31 |

**Compilation appearances:**
| Compilation | Label | Track | Date |
|-------------|-------|-------|------|
| The Call Of Goa, Vol. 5 | Timewarp Records | Subspace Disturbance | 2026 |
| Psychedelic Goa Trance 2026 100 Aliens | Fresh Frequencies | Galaxy 604 | 2026-01-09 |
| Psy Trance 2026 Space DJ | Fresh Frequencies | Galaxy 604 | 2026 |

**Unreleased (debut album in production) — DO NOT add to structured data:**
- Defying Gravity
- Quantum Mechanics
- Interstellar Future

---

## Social URLs (exact — verify before editing)

| Platform | URL |
|----------|-----|
| SoundCloud | https://soundcloud.com/subspaceresonance |
| Bandcamp | https://yannig.bandcamp.com/ |
| Spotify | https://open.spotify.com/artist/0UQWUdUuQ3NhMCACj4UXlk |
| Beatport | https://www.beatport.com/artist/subspace-resonator/1354950 |
| YouTube | https://www.youtube.com/@SubspaceResonator |
| Facebook | https://www.facebook.com/profile.php?id=61559198105695 |
| Instagram | https://www.instagram.com/subspace_resonator |
| TikTok | https://www.tiktok.com/@subspace.resonato (note: no trailing 'r') |
| Discogs | https://www.discogs.com/artist/15101171-Subspace-Resonator |
| Linktree | https://linktr.ee/yanni_subspace_resonator |
| Live Events | https://soundcloudevents.velvetcake.live/ |

---

## SEO

### Meta tags (in App.tsx Helmet)
All standard OG, Twitter Card, og:locale, og:site_name, og:image:alt, og:image:secure_url, og:image:secure_url, robots:index,follow.

### JSON-LD — Block 1: MusicGroup
Entity IRI (critical — used for cross-block linking): `https://subspaceresonator.com/#artist`

All `byArtist` fields in the releases block use `{ "@id": "https://subspaceresonator.com/#artist" }` to link back to this entity. Do not inline the artist name in byArtist — always use the `@id` reference.

### JSON-LD — Block 2: Releases @graph
Six MusicAlbum entries in a single `@graph` array. schema.org has no `EPAlbum` type — The Subspace Theory EP uses `StudioAlbum` (closest available). Compilation appearances use `byArtist` on the `track` (MusicRecording), not on the album.

### Known JSON-LD limitations (intentional)
- **Galaxy 604** has no `url` field — the Spotify track URL was removed because it's a track URL, not a release URL. A Spotify album URL was not available. Restore when confirmed.
- **`logo` field removed** from MusicGroup — og-image.jpg is 1824x1216 landscape. Google Knowledge Panel requires near-square. Do not add back until a square logo asset exists.

### Static fallback (index.html)
`index.html` has a static title, description, and apple-touch-icon for non-JS crawlers (Twitterbot, LinkedIn, Slack). The `apple-touch-icon` points to `/apple-touch-icon.png` (180x180 opaque square PNG, generated from favicon.svg).

### After each deploy
1. **Only if the deploy changed what a visitor sees** on a page listed in `public/sitemap.xml`, set that page's `lastmod` to today. `lastmod` means "when this page's content last changed", NOT "when the site was last deployed" — a deploy that only touches the restreamer, host-console internals, docs, tests or tooling changes nothing a crawler cares about, so leave `lastmod` alone. An untrue `lastmod` is worse than an old one: crawlers discount the signal from sites that bump it every deploy, which costs you the signal on the day the page really does change. (`/` sitting at an old date is correct, not stale, until the landing page itself changes.)
2. Steps 3-4 only apply when step 1 actually fired. A radio-only or docs-only deploy is finished here.
3. Submit sitemap to Google Search Console: https://search.google.com/search-console
4. Run Google Rich Results Test on the live URL.

---

## Assets

| File | Notes |
|------|-------|
| `public/og-image.jpg` | 1824x1216, ~241KB, used for OG meta tags (crawlers only). `og-radio.jpg` is currently a byte-identical copy. Keep both under 250KB: several link scrapers cap the bytes they fetch and render no preview above their limit. The `og:image:width`/`height` tags in `index.html`, `radio.html` and `App.tsx` must match the real pixels. |
| `public/apple-touch-icon.png` | 180x180 opaque square PNG, #0E0E10 bg, SR monogram — generated from favicon.svg via sharp |
| `public/favicon.svg` | SVG favicon |
| `public/robots.txt` | Allow all, sitemap pointer |
| `public/sitemap.xml` | Lists `/`, `/privacy`, `/accessibility`. **`/radio` is deliberately absent and `radio.html` is `noindex, follow`** — the station is invite-only, so it must stay reachable by link but out of search. Never use a robots.txt `Disallow` for this: that would also stop crawlers reading the noindex. |
| `src/assets/bio-watermark.webp` | Watermark overlay in BioSection + nav logo (converted from JPG) |
| `src/assets/live-alpha.webp` | Live performance photo in BookingSection + full-page bg (converted from JPG) |
| `src/assets/art-subspace-theory.webp` | EP artwork, used as MusicPlayer art fallback (converted from JPG) |
| `src/assets/label-*.png` | Official label logos (Goa Records, Timewarp, Geomagnetic, Spiral Trax) |
| `src/assets/gallery-01..23.webp` | Gallery photos (23 images, converted from JPG to WebP) |

---

## Coding Conventions

- **Keep docs in sync.** Any change to behavior, flow, config, or assets must update the relevant `.md` (CLAUDE.md, README, HOW-TO-RUN, guide docs) in the same task. A change is not done until its docs match.
- **No comments** unless the WHY is non-obvious. Never comment WHAT the code does.
- **No abstractions beyond task scope.** Fix the bug, don't refactor the file.
- **Tailwind for layout/spacing/color.** Inline styles only for dynamic values (e.g., computed positions, CSS variables via `hsl(var(--primary))`).
- **Framer Motion** for meaningful transitions. No decorative-only animation. `transform`/`opacity` only — never animate `width`, `height`, `box-shadow` directly (use `filter: drop-shadow()` instead).
- **touch-action: manipulation** is already set globally on buttons, anchors, sliders in `index.css`.
- **Minimum touch target:** 44px (`w-11 h-11` or `min-h-[44px]`). Never go below this on interactive elements.
- **Text floor:** 10px minimum in all UI. Never use `text-[7px]` or `text-[8px]` in production UI.
- **`section-border`** is the project's standard bordered box class (defined in index.css).
- **`glass-header`** is the fixed nav backdrop class.
- TypeScript strict mode. No `any` unless wrapping a third-party API (SoundCloud SC widget).

---

## Analytics

GA4 is wired up via `src/lib/analytics.ts`. The `trackEvent(action, params)` function wraps `window.gtag()` and no-ops safely when gtag is absent (Vitest, ad blockers).

Conversion events tracked:
- `booking_click` — `{ method: "email" | "phone" | "whatsapp" }` (BookingSection.tsx)
- `social_click` — `{ platform: string }` (SocialMatrix.tsx)
- `music_play` — `{ source: "tracks" | "playlist" }` (MusicPlayer.tsx)
- `release_click` — `{ title: string }` (SignalLog.tsx)

To verify events live: GA4 → Realtime → DebugView, then interact on the site. Aggregated data lands in 24-48h.

**Cookie consent (Google Consent Mode v2):** GA loads on every page but starts `denied` (cookieless) — `index.html` calls `gtag('consent','default',{... analytics_storage:'denied', wait_for_update:500})` before `config`, and upgrades to `granted` on load if `localStorage['cookie-consent-v1'] === 'granted'`. The non-blocking `CookieConsent.tsx` banner (rendered in `App.tsx`) writes that key via `src/lib/consent.ts` and calls `gtag('consent','update',{analytics_storage:'granted'})` on Accept. Decline stays cookieless. No `_ga*` cookie is set until Accept. `radio.html` still loads GA unconditionally (out of the landing-only compliance scope).

---

## Legal / Compliance (Israeli law — landing page)

Landing page audited against IS 5568 AA (accessibility), spam law (amendment 40), and privacy law (amendment 13). Scope was **landing page only, English only**; `/radio` is deliberately out of scope (invite-only during a live broadcast).

- **Two legal pages**, rendered from the main `index.html` entry via a pathname branch in `src/main.tsx` (no router lib): `/accessibility` → `src/pages/AccessibilityStatement.tsx`, `/privacy` → `src/pages/PrivacyPolicy.tsx`. Routing: `radioRewrite` plugin in `vite.config.ts` (dev/preview) + `vercel.json` rewrites (prod) send both paths to `/index.html`. Linked from the footer (`App.tsx`) and, for the statement, from the accessibility widget (`AccessibilityMenu.tsx`).
- **Accessibility statement** names a coordinator (Yanni + `subspaceresonator@gmail.com` + phone), declares WCAG 2.1 AA / IS 5568, and describes the on-site widget. Update its `LAST_REVIEWED` date when the site's accessibility materially changes.
- **Privacy policy** discloses GA4 + Consent Mode; states the landing page collects no data via forms (booking is outbound `mailto:`/`tel:`/WhatsApp links only). Update `LAST_UPDATED` if data collection ever changes.
- **Spam law = N/A** — the site sends no marketing email/SMS and has no newsletter/signup. If a mailing list or contact form is ever added, revisit: separate unticked marketing-consent checkbox, consent logging, unsubscribe, sender ID, "advertisement" marking, and a privacy-consent checkbox before submit.
- The two MusicPlayer seek bars are `role="slider"` + `tabIndex=0` + arrow/Home/End keys (`handleProgressKey`), not click-only.

---

## Subspace Radio (`/radio`, `radio.html`)

Live browser radio in `src/radio/`. Host broadcasts from `radio.html#admin` (AdminConsole/GoLivePanel); listeners open `/radio` (LiveRoom). Transport = **Cloudflare Realtime SFU** (publisher → SFU → subscribers), signaling via `api/rtc-session.ts`; presence/chat/control via **Supabase** Realtime + RLS (project `lgcmbmlapksmdbkhkyyv`).

**`api/` import rule (an outage came from breaking it):** every relative import inside `api/` must carry the `.js` extension (`from './chatTranscript.js'`), even though the source is TypeScript. `package.json` is `"type": "module"` and Vercel's Node runtime does not bundle sibling files, so an extensionless specifier passes `tsc` and Vitest but makes the deployed function die on boot with `ERR_MODULE_NOT_FOUND` — every phase 500s, host and listeners alike. `api/*.test.ts` is in `.vercelignore` so tests are never deployed as public functions.

**Audio transport (FROZEN — do not change without a real device test):**
- Both `publisher.ts` and `subscriber.ts` use `new RTCPeerConnection({ iceTransportPolicy: 'all' })` with **no app STUN/TURN** (`loadIceServers` is NOT called). Cloudflare is ICE-lite and carries candidates in the SDP; adding app ICE servers caused 1-5s renomination cuts. `iceServers.ts` stays as a documented future opt-in relay path — unused, don't delete.
- Listener **jitter buffer** starts at **3000ms** (`subscriber.ts` `bufferMs = 3000`, `useListenerAudio.ts` `useRef(3000)`), capped `Math.min(bufferMs, 4000)`. Host can broadcast a different buffer live (`room:control`/`buffer`); host slider default `hostPrefs.ts bufferSec = 5`. 2000ms underran → cuts; 3000ms is the proven floor.
- Listener does NOT reactively reconnect on a transient blip ("Sunday leave-alone"). A real connect-phase ERROR shows TAP/RETRY; after a phone lock the resume tap rebuilds the connection (`wasBackgrounded` → `retryKey`).

**Broadcast identity = `startedAt`, NOT `cfSessionId` (fixed 2026-07-26):** a host network drop drives the reconnect FSM to call `publisher.connect()` again, which re-POSTs `publish-offer` and mints a **new `cfSessionId` mid-show**. That is the same broadcast, so `broadcastStartedAt()` in `api/rtc-session.ts` carries the existing `startedAt` forward and only stamps a new one on a go-live from off-air. Anything that must survive a host reconnect keys on `startedAt`: listener re-entry (`RadioApp.tsx`), `useChat.ts`, `useReactions.ts`. Anything genuinely tied to the SFU connection still keys on `cfSessionId`: `useListenerAudio.ts` (a new CF session really is a new track to pull) and the restreamer's `decideAction`. Before this fix, one blip re-stamped `startedAt`, which hid the whole broadcast's chat behind RLS `chat_visible()` and kicked every listener back to the entry gate — it read as "the broadcast stopped and chat was erased". Nothing was ever deleted.
- `publisher.connect()` calls `this.disconnect()` first. Without it every reconnect leaked the old PC (handler still attached) plus another 3s stats interval, and the leaked loops split the byte counters into a false "degraded".
- **The retry budget is ~31s, and an outage that outlives it needs the network's help to recover (fixed 2026-07-31).** `MAX_RETRIES = 6` over exponential backoff is roughly 31s of wall clock, but while the network is down each attempt fails the *instant* it is made, so the budget burns out long before the WiFi comes back. The FSM then parks in `lost`, which is terminal (only `CONNECT` leaves it). Restoring the network used to do nothing: the console sat on "Connection lost. Check your network and press GO LIVE to try again" and the host had to notice. `GoLivePanel` now listens for the browser `online` event and dispatches `CONNECT` when `shouldResumeOnOnline(fsmStatus, hasLiveStream)` (in `connectionFsm.ts`) allows it — `lost` only, and only while the mixer stream still exists, so a fatal setup error (mic blocked, not-admin) never auto-retries. The resume re-publishes into a station row still marked `live`, so `broadcastStartedAt()` preserves `startedAt` and listeners keep their chat. Verified live 2026-07-31 via the manual equivalent.

**Now-playing:** track name folds into the stage banner (`DanceFloor.tsx` → `NowPlaying.tsx`), peeks 30s/min (`nowPlaying.ts peekVisibleAt`, `PEEK_SHOW_MS`; also 30s after a track change), and **marquees** long titles (`.radio-np-marquee` in `radio.css`, overflow-measured). The Stage's neon box uses the same marquee on one line (no wrapping), with the duration capped at 28s so the whole name passes inside the 30s window. While it scrolls, the box edges fade over 10px and the text carries 10px padding each side (travelling 20px further), so no letter is ever cut in half at a pause. **The marquee re-measures on resize (ResizeObserver on the box and the text), and subtracts the text's own padding:** the stage box starts phone-narrow and widens once the floor is measured, and the original one-shot reading made the desktop sign slide ~210px past the end of the name. PA speakers sit just under the full-width banner (`PaStack`, `top-[88px]`). **The host sends the file track name only while the file deck plays** (`publishNowPlaying` gates on `filePlayingRef`, `feat/live-input-meter`, 2026-12-10): a paused deck sends `name: ''`, so a host who pauses the file and plays the Voicemeeter input shows the show title / LIVE DJ instead of a stale track, within one 4s heartbeat (owner: no faster publish needed).
- **Latent feature — DO NOT delete:** host cover-art extraction (`artwork.ts`, `extractArtwork`) + the now-playing display-mode selector (`npMode` in `GoLivePanel.tsx`) are kept for future re-enable; the listener just ignores the broadcast `art`/`mode` fields. Old floating `NowPlayingCard.tsx` recoverable from git (`87d8fcc~1`).

**Chat:** mid-broadcast joiners load the whole broadcast's history — floored at `station.live_session.startedAt` (written server-side on Go-Live in `api/rtc-session.ts`, and preserved across a host reconnect — see broadcast identity above), see `chatReloadFloor` in `chatRules.ts`. Chat body has `dir="auto"` for Hebrew RTL. Messages insert straight into Supabase `chat_messages` and stream back via Realtime `postgres_changes`; body renders as escaped React text (never HTML).

**Chat platform features (`feat/chat-upgrades`, 2026-07-18):**
- **Emoji picker** — desktop Smile-button popover, curated grid in `emojiSet.ts` (`EMOJI`), inserts at the textarea caret. Plain Unicode, no dependency, no schema.
- **Reply** — tap the Reply affordance on a message; composer shows a "Replying to X" chip; the sent message renders a quoted stub. Denormalized columns `reply_to_id`/`reply_to_name`/`reply_to_body` (no join, survives the 100-msg window). Snippet built by `buildReplySnippet` in `chatRules.ts`.
- **Reactions** — `chat_reactions` table (unique per message/uid/emoji, `on delete cascade` from `chat_messages`), gated by `reaction_allowed()` (ban + live, no slow-mode). `useReactions.ts` subscribes to its own `postgres_changes` (INSERT + DELETE); `aggregateReactions` in `chatRules.ts` tallies per message. Quick set `REACTIONS` in `emojiSet.ts`.
- **GIFs — DEFERRED (not shipped).** Google shut down the **Tenor API on 2026-06-30** (new signups closed 2026-01-13), so the Tenor build was removed. The `gif_url` column stays in `chat_messages` as a **latent** field (see `types.ts`, still has a Tenor-host CHECK in `radio-schema.sql`) so a provider can be re-wired without a migration; nothing writes or renders it today. To re-enable, pick a provider (**Klipy** is the near-drop-in ex-Tenor replacement: `GET https://api.klipy.com/api/v1/{KEY}/gifs/search?q=&per_page=&rating=g`, key in the path, safe-content via `rating=g`; Giphy is the alt but needs production approval), then re-add a server proxy under `api/`, a `GifPicker`, a client `isAllowedGifUrl` locked to that provider's image CDN, and update the DB CHECK host to match. Keep the same bandwidth caps (tiny formats, small limit, lazy images, ~300ms debounce) so GIF fetches never compete with the audio stream.
- **Audio untouched:** none of the above touches the FROZEN audio path (`publisher.ts`/`subscriber.ts`/`useListenerAudio.ts`/`iceServers.ts`/jitter buffer). Chat/reactions ride Supabase; audio rides the Cloudflare SFU.

**Chat retention + owner download:** END BROADCAST no longer wipes `chat_messages`. The rows stay in Supabase and are reclaimed by the existing 48h TTL cron (`radio-schema.sql` section 11). Privacy is enforced by RLS: the `chat_read` policy uses `chat_visible(created_at)` so listeners can only read the CURRENT live session's messages (admin reads all; off air, non-admins read nothing) — past broadcasts are never visible to guests, in UI or via raw query. On END BROADCAST the server returns this broadcast's chat (nickname + message only, no `uid`/`device_id`) as a plain-text transcript (`api/chatTranscript.ts`, `buildChatTranscript`); `GoLivePanel.handleEnd` auto-downloads it to the host device (`downloadTextFile`, `subspace-radio-chat-YYYYMMDD-HHMM.txt`). No archive table.

The transcript is built **unconditionally**, so a chat-less broadcast still saves a file saying `Messages: 0`; a missing file used to be indistinguishable from a broken feature (2026-07-26). The chat read's error is logged and written into the header as a `WARNING:` line, so "nobody typed" and "the read failed" never look alike. Belt and braces: **DOWNLOAD CHAT LOG** in the host console (`handleDownloadChatLog`, `data-testid="download-chat-btn"`) reads `chat_messages` straight from the browser through the admin's own session, so the log is recoverable after the fact even if the END BROADCAST request or the server-side read fails. It reuses the same `buildChatTranscript`, imported across the boundary from `api/chatTranscript`, so both files are byte-identical.

**Moderation — IN THE GUEST ROOM, not the console (`feat/radio-moderation`, 2026-07-26):** built after a listener flooded the chat with hate speech on 2026-07-25. The host sits in `/radio` during a broadcast, so the controls live there and are invisible to listeners.
- **Host blends in.** `chat_allowed()` used to require `_is_host = has_role(...)` — an exact match, which silently rejected *every* message the host sent while signed in as admin (`useChat` always sends `is_host: false`). Now it is an implication: `(not _is_host or has_role(...))`. Non-admins still can never claim the HOST badge. **This is a schema change; re-run `supabase/radio-schema.sql`.**
- **Becoming moderator:** `useModeration.ts` gates the UI on the session JWT's `aal === 'aal2'` (listeners are anonymous `aal1`; only the TOTP host reaches `aal2`) — a UI hint only, the server re-authorizes every call. Same browser as the console → controls appear automatically. Phone → the padlock in the chat header opens `HostLoginSheet.tsx`, which wraps `AdminGate` as-is (one host sign-in implementation, not two) and elevates the session in place. The uid changes but `deviceId` does not, so `dedupeByDevice` already collapses the stale presence entry.
- **Controls:** per-message shield → DELETE / KICK / BAN (`Chat.tsx` `moderation` prop); KICK / BAN per listener in `PresenceList.tsx` (for someone who never typed); SLOW (0/3/10/30s) + LOCK CHAT strip in `LiveRoom.tsx`. Ban takes two taps. All props are optional — absent for listeners, so the controls are in nobody else's DOM.
- **The host roster must stay bounded (`max-h-[30vh] overflow-y-auto shrink-0` on the `PresenceList` root).** In host mode the roster switches from wrapped chips to one 44px KICK/BAN row per listener, so it grows with the crowd. Unbounded, it ate the whole sidebar and collapsed `Chat` — which is `flex-1 overflow-y-auto`, so its CSS automatic minimum size is 0 — to zero height. Found live 2026-08-01 at 15 listeners: the host could not see chat on phone or desktop while every listener could, because listeners never get the tall branch. Any new host-only panel in that column needs its own height cap for the same reason.
- **The host roster is uncapped and sorted; the listener chip roster is not.** `slice(0, 20)` + `+N more` predates moderation and is fine for decorative chips, but for the host an unreachable listener is an unmoderatable one, and at 50-100 in the room the abuser is as likely to be #63 as #3. The host branch renders every entry and the 30vh scroll container carries the height. Both branches sort by `deviceId` (the comparator `DanceFloor.tsx` already used for the crowd): presence sync order reshuffles on every join/leave, so an unsorted roster can move a row between the host reading a name and their thumb landing on BAN.
- **The crowd ROAMS a region; there is no grid (`feat/crowd-roam`, 2026-08-02).** It used to be a grid of fixed cells inside the bottom ~25% strip, each avatar drifting only the slack inside its own cell (about 2px at density). That read as a formation, and nobody could stand near the PA stacks because there was no floor under them. Now `crowdRegion()` is the whole usable floor (below the banner/DJ, above the controls gutter, full width), `vizCircle()` is an exclusion circle the crowd walks *around*, and `roamPath()` gives each listener a deterministic looping tour seeded from their uid, rejection-sampled clear of the visualizer. `radio-roam` in `radio.css` walks the waypoints via `--r1x..--r4y`, so 200 roamers still cost no JS per frame. **Every fixed prop on the floor is an obstacle, not just the visualizer:** `obstacleRects()` mirrors the two PA stacks (`top-[88px]`, `left/right-[0.5%]`, width stepping with the breakpoint, svg aspect 200x260, hidden below 400px), and both point tests and segment tests run against the circle AND the rects. **The animation interpolates in a STRAIGHT LINE between waypoints, so clearing an obstacle at each waypoint is not enough** - two waypoints on opposite sides walked the avatar straight through the artwork. `roamPath` requires every leg (including the closing leg home) to clear every obstacle, with a repair pass that collapses an offending waypoint onto its predecessor so a tour can always be made safe. The test samples along each leg rather than only at its ends, and collects breaches instead of asserting per sample - ~500k `expect()` calls times the test out. A tile's position comes from waypoint 0, NOT a grid cell: with a grid anchor the crowd snapped back into formation every time the loop came round. `crowdCapacity` and `crowdTileSize` derive from region area minus the visualizer, so density and label visibility still fall off as the room fills.
- **The crowd is a steering SIMULATION (`crowdMotion.ts` + `useCrowdMotion.ts`), and this is the one place the radio room runs JS per frame.** Three models were tried: a grid of fixed cells (read as a formation), CSS roam paths (walked through each other and through props), and private territories (no crossings, but caged everyone in their own patch). Only a simulation gives free movement AND avoidance, because avoidance requires knowing where the others are. Kept cheap deliberately: a spatial hash so neighbour lookups are O(n) not O(n^2), a 30fps tick, positions written straight to `style.transform` so **React never re-renders on movement**, and the loop stops entirely when the crowd is empty, the tab is hidden, or `prefers-reduced-motion` is set (agents are still placed, just never animated).
- **A join or a leave must NOT re-seed the crowd, and the rng must be warmed (`fix/crowd-spread`, 2026-08-02).** Reported as "even up to 50 listeners, then heavily clustered on one side". Two causes, neither of them density. (1) `useCrowdMotion` keyed its re-seed on `uids.join('|')`, so **one person arriving teleported all 200 back to their starting layout**; above ~50 the churn beats the simulation and the room never gets to spread out. It now carries agents in a `Map<uid, Agent>`: newcomers are seeded, leavers dropped, everyone else keeps their position, and only a geometry change (a resize) reseeds everybody. (2) `seedAgents` and `pickTarget` both read the **first** output of a freshly seeded xorshift32, and that value barely moves between nearby seeds (5381/5382/5383 all give 0.3387) - it becomes `x`, so uids whose hashes land close together all seeded at the same horizontal position. `rng()` now discards `RNG_WARMUP = 4` outputs first. Measured as variance-to-mean over a 4x4 grid against a uniform-random baseline on the same floor: 200 desktop went 18.71 -> 5.15 against an ideal of 6.42. Both fixes are guarded by tests that were confirmed to fail without them. **`?crowdtest=N` mints sequential uids, so it is the worst case for (2) and the best case for (1)** - it never churns; judge churn behaviour with a real second browser. Also note `resolveObstacles` now pushes out by `EPS` rather than landing exactly on the clearance, since a boundary placement is at the mercy of rounding in the same `hypot` that checks it.
- **The simulation's CPU cost is not the thing to worry about.** Measured on the real `stepAgents`: 0.027 ms/tick at 50 avatars, 0.076 at 100, **0.167 at 200** - half a percent of one core at the 30fps tick. `CROWD_HARD_CAP = 200` is a legibility limit, not a performance one, and lowering it buys nothing. The cost that could plausibly touch audio is the ~200 `style.transform` writes and composited layers per tick, which is browser-side, unmeasurable from Node, and paid regardless of how the crowd is distributed. Do not re-litigate the cap without a device measurement showing glitching that tracks crowd size.
- **Separation is soft, obstacles are hard.** Neighbours push apart within `SEPARATION_RADII` and may brush and slightly overlap - that was the explicit ask, "just don't go through each other". Props are different: a proportional push **fails**, because it fades to nothing at the boundary and balances against the wander pulling inward, so avatars settle just inside the clearance. The push is constant while inside, and `resolveObstacles()` then runs after integration as a hard positional constraint, because forces can always be overpowered by a tight pocket of neighbours. An escape direction is only used if there is floor beyond it: the PA stacks run off the side of the region, so "shortest way out" could otherwise be a direction where the region clamp puts the avatar straight back inside the prop.
- **The floor is bounded by three fixed obstacles, and all three must be honoured.** The visualizer (`VIZ_*` constants mirror its JSX wrapper: `top-[52%]`, `64vmin` capped at 460px), the stage block above (`STAGE_BOTTOM_PX`, the banner plus the DJ on the riser, in px because both are fixed-height), and the volume pill below (`CONTROLS_GUTTER_PX`). Honouring only one of them puts avatars inside another: lifting the band to clear the pill once pushed the top row into the artwork on both phone and desktop. **If the visualizer's wrapper moves or resizes, `VIZ_*` must move with it.**
- **The volume control is a row of its own on phones, not an overlay.** As `absolute bottom-4 left-4` it covered the dancers, and once the crowd roams the whole floor there is no spare corner to give. Desktop keeps the floating pill; below `md` it renders as a flex row under the floor in `LiveRoom.tsx`.
- **Crowd motion + the happy glow (`feat/crowd-dance-glow`, 2026-08-02).** The crowd already bobbed (`radio-bob`, per-avatar `animationDelay`/`animationDuration` seeded from `hashUid`); what was added is **lateral wander** and a **cheer** reaction. Wander (`.radio-wander` in `radio.css`, driven by `--wx`/`--wy`) sweeps only the jitter slack `gridSlot` already reserved, at `WANDER_AMPLITUDE = 0.8` of it, so drifting can never close a gap the layout has not proved. It needs its own wrapper div because the slot element owns `translate(-50%,-50%)` and the inner element owns the bob, and one element cannot carry two transforms. **The overlap test is extended to the worst case** (both neighbours swung at each other); loosen the amplitude, never that test. A **cheer** rides the presence payload as `cheerAt` (no table, no migration, no RLS — a mood should die with the session; accepted cost is no history and no survival across a reconnect), is **rate limited to one per device per 3s inside `usePresence`** because `track()` rebroadcasts to every subscriber, and lights the avatar with the previously-dead `radio-dance` (0.9s) plus `.radio-cheer` for `CHEER_MS`. `isCheering()` rejects a future timestamp, since presence carries the sender's clock and a skewed device would otherwise stay lit forever. The trigger is a 44px CHEER button on the stage beside the volume (`CheerButton` in `LiveRoom.tsx`; it moved out of `ChatInput` on 2026-11-24 so a listener watching the crowd can cheer without opening chat), **not** the avatar: at crowd scale a tile is near the 16px floor, far under the touch-target minimum. All the new classes join the existing `prefers-reduced-motion` disable list. **The bob is deliberately NOT bounded the same way, and the asymmetry is intentional** (decided 2026-08-02 after measuring): `radio-bob` sweeps a fixed 9px each way at any density, while the tightest vertical gap at capacity is 7.8-16.6px, so packed avatars pass through each other. At that density there are **no name labels** (measured: 0 of 200), and label collision is the reason the no-overlap rule exists at all; overlapping glowing dots read as a crowded room. Wander itself stays strictly bounded, so it shrinks to ~2px on a full phone floor - that is the bound working, not a bug. See the measured table in the spec before changing either.
- **Hybrid stage look (`feat/hybrid-stage-look`, 2026-11-24) replaces `DanceFloor` as the Stage panel.** Most crowd notes above still apply (steering sim, `useCrowdMotion`, cheer, orbit), but the geometry differs. **Names show while they fit, then drop (owner decision, reversed from names-always after a real-phone test showed only ~25 avatars):** while `hasLabel`, the sim's `radius` covers the label (`labelW * 0.31`, 46-84px, so names may brush); past about 41 listeners on a 412x790 phone (about 22 on an iPhone with Safari's bars: owner chose to leave that) names drop and the avatar shrinks to 14px, so a phone holds 100+ (cap 200). Overflow shows as `+N in the crowd` beside `ABOARD`. **All stage geometry is computed once and applied inline** (`hybridViz`, `paWidthPx`, `hybridObstacleRects`), so the pixels and the crowd's obstacles cannot drift apart: never set the visualizer or speaker size with Tailwind classes again. Phone speakers scale with width (120px at 412, 75 at 320) so the neon box always has a ~170px gap; 230px on tablet/laptop stages, 290px from a 1300px-wide stage. On tablets and desktops the floating volume + CHEER pill is a crowd obstacle (`PILL_RECT`). **Sideways phones** (floor under 520px tall and wider than tall, `isCompact`): speakers hidden, title and ON AIR share one line, DJ 48px, visualizer fills the height under the stage; and any screen under 501px tall moves volume + CHEER into a row under the floor via the arbitrary variant `[@media(max-height:500px)]:`. **Never add a custom `screens` entry (raw or max-width) to `tailwind.config.ts`:** Tailwind then silently stops generating every `max-*` variant, which hid the chat Reply/React buttons on phones (`max-md:opacity-80`) on the 2026-11-24 preview. Use an arbitrary media variant instead. The visualizer is the original `PsyViz`, and the owner rejected a smaller recoloured one: do not shrink or restyle it without asking (it only shrinks to fit under the stage on short floors). **Acid Melt background (`feat/stage-acid-melt`, 2026-11-28):** `AcidMeltBackground.tsx` is a WebGL1 shader (the Subspace Audio "Acid melt" scene, Blacklight palette) between `radio-stars` and `radio-aurora`: 24fps, plus a dark vignette. **Drawn at half size on phones (under 768px wide), quarter size above, and the fragment shader requests `highp` where available (`fix/acid-melt-phone`, 2026-11-29):** phone GPUs honour `mediump` as real half precision, which collapsed the noise hash to ~0 (9 distinct values in a 16x16 grid instead of 229) and left a flat dark smear on the owner's phone, while desktop GPUs silently run `mediump` at full precision and looked fine. Any new shader on the stage needs the same `GL_FRAGMENT_PRECISION_HIGH` guard. A quarter of a 412px phone (~100px) was also too coarse. **Opacity 0.5 on phones (sideways too, under 501px tall), 0.2 from 768px wide and 501px tall** (owner, real desktop, 2026-11-29: the spec's 0.5 drowned the stage on a desktop GPU while the phone looked right). If a real tablet looks flat, the middle step is 0.3 for 768-1023px; not built unless asked. **Time only, like PsyViz: no AudioContext, nothing reads the stream, no beat link** (the MilkDrop jitter, `3e67c56`). Its only guards are reduced motion (renders nothing), no WebGL / failed link (renders the canvas but draws nothing, so nebula and stars show) and rAF cancel on unmount; a speed tuner, on/off or hidden-tab code get added only if a real phone shows heat or audio cuts. The 14 rising `MOTES` (exported from `DanceFloor.tsx`) are back on the Stage at `z-[1]`, under the visualizer (`z-[2]`): the spec's `z-[3]` put white dots across the artwork, caught by the design-critic, and the crowd `speed` is 40 there (`DanceFloor` keeps 26). Spec: `docs/superpowers/specs/2026-11-28-stage-acid-melt-background-design.md`. **MilkDrop rotation in the centre circle (`feat/stage-milkdrop-viz`, 2026-11-29):** `StageViz.tsx` replaces the bare `<PsyViz />` inside the unchanged `psyviz` wrapper. Cycle (owner): PsyViz 60s, **Cosmic eye** 60s, PsyViz 60s, **Endless zoom** 60s, 4s crossfades, schedule in the pure `stageVizRotation.ts` (`rotationAt`, `msUntilNextScene`), clock per listener from mount. Scenes are WebGL1 ports of Subspace Audio `app/shaders.js` with the `uPrev` feedback trail (two RGBA8 ping-pong framebuffers), Blacklight palette. **Time only, like PsyViz and Acid Melt: every audio uniform is a constant, no AudioContext, `butterchurn` stays unused.** Cosmic eye read as frozen on the owner's phone (its motion came from the music), so it now spins (iris, galaxy), breathes, flows outward through the trail and streams sparks with each ray on its own phase, never in unison (a unison burst would be a fake beat); Fractal temple was mocked up and dropped (noise at this size, heaviest GPU cost). The scene canvas is 72% of the circle box, so after the mask its visible edge lands on the PsyViz drawing and the centre never swells or shrinks at a change (60% left both scenes visibly smaller, owner 2026-11-29; Cosmic eye is also drawn at `EYE_SCALE .75`), mask `closest-side` 62%->96%, opacity 0.9 phones / 0.85 from 768x501, resolution 0.75 x min(dpr,2), 24fps. One WebGL context for the component's life; its rAF runs only while a scene is visible, a `setTimeout` waits for the next one; opacities are written to the DOM, so React never re-renders per frame. PsyViz keeps drawing underneath and only fades. Reduced motion: PsyViz only, no canvas. No WebGL or a failed compile: no timer, PsyViz at full opacity. Not yet tested on a real phone (two shaders at once with Acid Melt: heat, `/radio?debug` cuts). Spec: `docs/superpowers/specs/2026-11-29-stage-milkdrop-viz-design.md`. **Every visual change goes through the `design-critic` agent (`.claude/agents/design-critic.md`) on all device sizes before the owner sees it.** Spec: `docs/superpowers/specs/2026-11-24-hybrid-stage-look-design.md`.
- **Seeing a packed dance floor without a real crowd: `/radio?crowdtest=200`.** Pads the floor with locally-rendered stand-ins (`readCrowdTestParam` / `padCrowd` in `DanceFloor.tsx`, clamped at 500). Nothing is tracked or sent, so it costs no anonymous sign-ins and no other viewer sees them - unlike `radio-fake-crowd.mjs`, which mints real Supabase users and puts them in the project-wide `room:main`. Use the param for layout/density, the script for anything that must exercise the real presence path. Follows the existing `?debug` flag convention.
- **"You" is a single mote orbiting your avatar (`.radio-orbit`).** A ring read as a bulky square, because the svg's artwork is inset from its box so no band ever hugged the glyph; a floor spotlight was then lost in a packed room. A moving point is findable at any density and costs one element. The cheer separately uses `brightness()`/`saturate()` on top of the halo - a bigger blur alone did not look brighter than the neighbours.
- **Testing host UI with a real crowd:** `node --env-file=.env scripts/radio-fake-crowd.mjs <count>` joins N fake listeners to presence (anon sign-in → `room:main` → `track()`), holds them until Ctrl+C, then untracks. Distinct from `radio-loadtest.mjs`, which measures the sign-in ceiling and never joins presence, so it puts nobody in the roster. **`room:main` is one channel for the whole Supabase project** — not per broadcast, not per deployment — so fakes appear in the production room to any real listener. Run it only on an empty room, and delete the throwaway anon users afterwards. A second arg offsets the `Test NN` names (`... 60 60` adds Test 61-120 beside a running `... 60`) so a crowd can be grown from a second window without re-spending the sign-ins already paid to the per-IP cap. `--chat=200` posts 200 numbered messages up front (round-robin across the fakes, since `chat_allowed()` enforces slow mode per uid) before settling into ambient chatter; the panel keeps the newest 100 (`MAX_MESSAGES` in `useChat.ts`). `--chat` makes the fakes talk: real `chat_messages` rows, so they need the station LIVE and unlocked (off air `chat_allowed()` refuses them with `23514`), they keep the 48h TTL, and **they land in the END BROADCAST transcript** — never use it on a broadcast whose log matters.
- **Server:** one `phase: 'moderate'` branch in `api/rtc-session.ts` (`delete_message`/`kick`/`ban`/`unban`/`set_chat`), gated by the existing `checkAdminAal2`, writing with the service-role client for the same reason END BROADCAST does. Payload validation is pure + tested in `api/moderationRules.ts`; self-kick/self-ban refused. A ban writes a `kicks` row too, so ejection is immediate.
- **A ban cuts audio:** `subscribe-pull` now calls `findBan(uid, deviceId)` and returns `403 banned` before touching Cloudflare, so clearing storage and re-authenticating anonymously still cannot pull the stream. `subscriber.ts` sends `deviceId` (from `getOrCreateIdentity()`) in the pull body — the **only** touch to the frozen audio path: one JSON field, no RTC/ICE/jitter-buffer change.
- **Live delete:** `useChat` subscribes to `DELETE` on `chat_messages` (payload carries only the PK) so a deleted message leaves every screen within a second. `LiveRoom` now honours `isBanned` (previously returned by `usePresence` and ignored), unmounting the room and its audio.
- **Honest limit:** a ban keys on `uid` + `deviceId`; clearing browser storage mints a new identity. IP blocking was deliberately rejected (shared carrier/campus IPs catch innocents). No auto word-filter — if wanted later it goes inside `chat_allowed()`, no UI change.
- **Console MODERATION tab is still a placeholder** — deliberate. The same hook and props drop into it as a follow-up.
- **A kick must UNMOUNT the room, not swap its screen.** `LiveRoom` used to render REMOVED FROM ROOM / SIGNAL BLOCKED from an early return, which left every hook above it running: `usePresence` kept tracking (so the kicked listener never left the host's room list) and `useListenerTransport` kept playing. A kick looked like it did nothing. Removal is now escalated to `ListenerApp` via `onRemoved`, which unmounts `LiveRoom` and renders the screen itself. Tests assert the escalation, not the screen — asserting the screen is what hid this for a month.

**Schedule (`feat/radio-schedule`, 2026-11-25).** The console's SCHEDULE tab announces shows. On its own it never starts or ends one; only an ARMED console does (SCHEDULE RUNNER, Release 2, notes below). Spec: `docs/superpowers/specs/2026-11-25-radio-schedule-design.md`.
- **Data:** `scheduled_shows` (`title`, `starts_at`, `aired_at`). Guests read through `upcoming_shows(_limit)` (security invoker, server clock decides what is upcoming, limit clamped to 10, hides aired shows and anything over 30 min past its start). The **host reads the table directly** (`useSchedule.ts`) so the clamp never hides a show from the host or the clash check. Writes need the `insert, update, delete` grants on `scheduled_shows` plus RLS `shows_write` (admin + aal2). `shows_read` is `using (true)` **on purpose** (the schedule is public, and the security-invoker `upcoming_shows` needs it), so it is the one bare-`true` policy that is not a hole; it also means the 10-row clamp is tidiness, not protection. `rls-probe.mjs` checks that guests can call `upcoming_shows`, since `grants.test.ts` cannot see `.rpc()` grants.
- **Zero rows is not success.** RLS refuses an update/delete as 200 with zero rows, so every write in `useSchedule` asks for the changed rows back and reports "Not saved/Not deleted" on none. Do not "simplify" that `.select('id')` away.
- **Crash isolation:** `SchedulePanel` sits in a local error boundary in `AdminConsole`; a render crash shows "Schedule failed to load." and leaves `GoLivePanel` (and END BROADCAST) mounted. `useSchedule` and every `scheduleRules.ts` function are total (never throw) because they run beside `GoLivePanel`, outside that boundary.
- **Aired:** when the console's status becomes `live`, `AdminConsole` marks the show starting within `[now - 30 min, now + 60 min]` as aired, once per broadcast (a reconnect passes through `error`, not `idle`, so it does not re-mark). Guests then never see STARTING SOON for a show that already happened.
- **Title pre-fill (D4):** `AdminConsole` passes `suggestedTitle = { title, when }` (earliest show in `[now - 30 min, now + 6 h]`) to `GoLivePanel`, which fills BROADCAST TITLE only while `status === 'idle'` with the station row known to be `off`, and only until the host edits the field (clearing it for LIVE DJ counts). END BROADCAST resets that. It never writes `titleRef`, so a reconnect cannot re-title a running show. In the default PEEK now-playing mode the neon line then shows this title most of the time; in ALWAYS mode the track name wins. The `GoLivePanel.tsx` diff for this was fenced to +20/-2 lines, all pre-fill.
- **Guests (D1):** off air, a visitor without a room session gets `StandbyScreen` instead of `EntryGate`, with **no anonymous sign-in**; the gate appears when the station goes live. LOADING for up to 3 s while the station row loads, then the gate (old behaviour). Standby: countdown with days on the server clock, STANDING BY with a cyan STARTING SOON card for 10 min after a start that never went live, then an amber DELAYED card ("The signal is late.") until 30 min (Release 2, Task 8), LATER (two), TBA only for an empty schedule, no card when the read failed, re-read every 60 s and on return.
- **Times:** typed times are read against an explicit zone (`wallTimeToMs`), so the saved instant never depends on where code runs; the host sees device zone + Israel + UTC before saving, with a note when the device is not on Israel time.
- **SCHEDULE RUNNER schema (Release 2, built on `feat/radio-schedule-runner`, not yet applied live).** `scheduled_shows.neon_mode`; singleton `runner_status` (lease, heartbeat, state, `broadcast_started_at` = `live_session.startedAt`) readable only by the host with 2FA and **with no write grant**: it changes only through `runner_claim` / `runner_beat` / `runner_release` (security definer, gated by `runner_caller_ok()`). `runner_watchdog()` runs every minute from pg_cron and ends a show only when the runner was on air, silent 5 min, and the station still holds the runner's own `startedAt`. New functions are executable by PUBLIC by default in Postgres, so each is revoked first; keep that pattern for any new function. `rls-probe.mjs` attacks all of it (`rpcRefused`). Owner delta: `docs/superpowers/plans/2026-11-27-radio-schedule-runner-delta.sql`.
- **SCHEDULE RUNNER FILES editor (Release 2, task 4, on the branch).** Each upcoming show in the SCHEDULE tab gets a FILES row (`ShowFilesRow.tsx`) backed by `showFiles.ts` (OPFS + IndexedDB on the PC that will play it; nothing uploaded). `SchedulePanel` without its `files` prop is the Release 1 panel exactly. `useSchedule` asks for `neon_mode` and falls back to the old columns when the column is missing, so the code is safe to ship before the database change. Never offer a show's copies for clean-up while it is in the host's show list: an on-air show is aired, so "past", and its files are playing. **The phone is a manual live backup only, not a SCHEDULE RUNNER device (owner, 2026-12-15, reversing the 2026-11-28 "phone too").** Scheduled shows run from the PC; the phone broadcasts only by hand through GO LIVE. The test plan no longer covers a phone as the runner (V-A9 dropped). ARM is blocked on touch-first devices (`touchFirst()` in `AdminConsole` feeds `onPhone`): the button is disabled and the bar says "Scheduled shows only start from the PC. On a phone, press GO LIVE below to broadcast by hand." (owner, 2026-12-15).
- **SCHEDULE RUNNER server condition (Release 2, task 1b, on the branch).** `publish-offer` and `end-broadcast` take an optional `expect` (`'off'`, or a broadcast's `startedAt`); a miss is `409 station_busy`. Without it the station write is byte-for-byte the old one, locked by a test on `writeStation`. Manual GO LIVE and END never send it; only SCHEDULE RUNNER will.
- **SCHEDULE RUNNER handle on `GoLivePanel` (Release 2, task 5, on the branch).** `GoLiveHandle` (`goLiveAuto`, `loadAndPlay`, `setExpect`, `reconnect`, `endAuto`, `refreshToken`) plus `onQueueFinished`. Manual GO LIVE and END are `startBroadcast`/`endBroadcast` called with the old arguments, and never send `expect`. **`publisher.ts` gained one optional `expect` argument and a 409 branch** (the only touch to the frozen path; body unchanged without it, locked by a test). A runner show goes out with **no input device** and the deck loaded only at the start time; a file that will not play is skipped only while the runner owns the deck.
- **SCHEDULE RUNNER REPEAT (owner, 2026-11-28, on the branch).** `scheduled_shows.repeat_until`: null plays the files once; a time loops them and ends the show then (mid-track if need be), with no hard END beyond it. Set per show in FILES (PLAYBACK + END AT) and, from Task 6, on the ARM bar. The runner re-reads END AT every tick, so a change from the phone mid-show is followed. Never force REPEAT off for a runner show again: the show's own setting decides.
- **SCHEDULE RUNNER bar and driver (Release 2, task 6, on the branch).** `useScheduleRunner` (in `AdminConsole`) ticks once a second from a Worker (`runnerClient.startTicker`: a hidden page's own timers are held back to once a minute), steps `scheduleRunner.ts` and acts only through `GoLiveHandle`. `ScheduleRunnerBar` sits on every tab in its own `ScheduleBoundary`; ARM must stay a click (it unlocks audio for later) and claims the per-tab lease; a reload disarms. **DISARM during a show leaves the show on air** (the host ends it); the bar says so. Preflight does not check the restreamer (nothing reports its heartbeat). The hook opens no Realtime channel: it uses `rpc` and plain selects, so the one-channel rules for the console are unchanged.
- **SCHEDULE RUNNER line on the host's phone (Release 2, task 7, on the branch).** `RunnerStatusLine` at the top of `LiveRoom` and `StandbyScreen`, shown and read only for a 2FA host session (`useHostAal`, shared with `useModeration`): one `runner_status` select a minute, **no channel**, so it costs no listener slot. The standby screen now carries the host padlock too. The console writes the line's red text into `runner_status.message` on each heartbeat (`beatMessage`).
- **Testing on a Vercel preview hits the real station.** Previews use the production Supabase project: a show added there appears on the real `/radio`, and GO LIVE there is a real broadcast that moves every waiting guest to the gate. Title test shows `TEST`, delete them straight after, and run test broadcasts only far from announced shows.

**Host file deck (the built-in player in `GoLivePanel.tsx`).** The queue shows each track's
length and the set total (`FILE DECK (N) · TOTAL h:mm:ss`), read per file by `probeDuration`
(`src/radio/rtc/trackDuration.ts`) with a detached `preload="metadata"` element - metadata only,
nothing is decoded or uploaded, and the object URL stays owned by `LocalDeck`. An unreadable
file shows `--:--` (as does one that never loads: `probeDuration` gives up after
`PROBE_TIMEOUT_MS`) and the total is prefixed `~` while any length is still missing. **The
probe effect keys on the queue and tracks started ids in a ref, never on the durations map** -
keyed on the map, every resolved probe restarts the ones still in flight, so a 50-file folder
costs ~1275 metadata loads on the broadcasting host instead of 50. **REPEAT
lives in the deck header row beside SHUFFLE, not in the transport strip**, because the transport
strip only renders while `status === 'live'` and the host arranges the set before GO LIVE - a
repeat toggle nobody can reach until they are already on air reads as a missing feature. The strip
renders for the **whole** broadcast, not only while the queue has tracks: gating it on
`queue.length > 0` meant REMOVE ALL deleted the only PAUSE button from the page, leaving the host
with no way to stop the deck short of ending the show. The jump buttons step **30s**, not 10s,
because a long set needs coarse moves.

**Host console H2, Phase 1 (`feat/host-console-h2`, 2026-12-08).** Deck features from the approved
H2 design (the full H2 look is Phase 2). Rows show an estimated start (`~21:45`, `PLAYED`, `--:--`,
`+1` after midnight) and a NEXT button (`LocalDeck.cueNext`, the latest pick plays first); CLEAR
PLAYED removes everything above the current track (`LocalDeck.clearPlayed`, no confirm, owner);
a SET line gives tracks left, time to go and the end time; files and folders can be dropped on the
deck (`dropFiles.ts`, row drags carry no `Files` type and are ignored); the now-playing line shows
artist / album / year from the same `music-metadata` parse as the art (`extractTrackMeta`).
**A crossfade LOCKS edits that would cancel it** (SHUFFLE, CLEAR PLAYED, REMOVE ALL, row REMOVE,
drag, NEXT), shown as `CROSSFADING · EDITS LOCKED`: a cancelled fade snaps the outgoing track back
to full level with no ramp. Transport (PREV/NEXT/seek/jump/PLAY) still cancels on purpose. ADD stays
open during a fade, except with REPEAT on, where an append can change `deck.next`. Times are
estimates from `setTimes.ts`: each transition overlaps by `min(fade, outgoing length)` with AUTO-MIX
on, an unknown length makes the rest unknown, REPEAT has no end. dBFS meters from the mock are out
(owner). Spec `docs/superpowers/specs/2026-12-08-host-console-h2-design.md`, QA in `qa/`.
**Phase 2, the H2 look, same branch (owner, 2026-12-08):** walnut desk, three columns (CH 1 input
+ CH 2 + vertical fader bay / Program dial + deck + track info card / Processor tuning), sticky
broadcast bar (lamp, readout or title, one primary button). **END BROADCAST now asks first**
(`end-confirm-btn`, KEEP BROADCASTING backs out). EXPAND is deck focus: the side columns fold away.
The deep-buffer status and DOWNLOAD CHAT LOG portal into the `AdminConsole` header (`headerSlots`).
Controls are 28-32 px on a mouse and 44 px under `pointer:coarse`. Faders are rotated range inputs
(`input.fader` in `index.css`, sized with container units); the dial seek is `input.dialseek`.
**Fit every screen, same branch (2026-12-09, spec D10):** header grid from 1024 px; under 820 px
tall the dial ruler, captions, cover art and drop-zone icon fold away (`[@media(max-height:820px)]:hidden`,
written out literally at each site); below 768 px rows are the name plus `~time · length`. **On
touch, rows carry no play / NEXT / remove buttons**: a tapped name opens PLAY NOW / PLAY NEXT /
REMOVE (`row-actions`), and the track on air never offers PLAY NOW or REMOVE, because on a
one-scroll phone page those were one stray thumb away from cutting or silencing the show. While
live on a phone the bottom bar carries play/pause, skip and FILE -/+ (10 % steps through
`handleTrackGainChange`, never a slider, which jumps on a tap); the fader bay hides on phones only
while live. Touch-only behaviour is chosen in CSS (`pointer:coarse`), never with `maxTouchPoints`
(true on touch laptops) or `matchMedia` (absent in jsdom). Layout is checked by
`docs/superpowers/qa/2026-12-09-h2-fit-measure.cjs` against a local harness, not by unit tests.
**Phone deck window (spec D11, 2026-12-10):** below 768 px the collapsed FILE DECK shows only the
playing track and the next six (`PHONE_DECK_ROWS`), with `N played above` / `N more below` lines
that expand the deck (bordered buttons with a chevron, because plain text read as a caption); EXPAND shows every row. Rows are hidden with `max-md:hidden`, never with a
scroll box inside the page.
**The info card follows the air (spec D12, 2026-12-11):** a SELECTED pick is cleared when the on-air track changes to a different track (NEXT, PREV, jump, PLAY NOW, a song ending, the end of a crossfade, or the first track starting at GO LIVE), so the card goes back to ON AIR. Done as a render-phase state adjustment (`seenTrackId` in `GoLivePanel.tsx`), never an effect, so no frame shows a stale SELECTED. It ignores a change to empty (REMOVE ALL, END) and an unchanged id (REPEAT of one track). Touches no audio.

**Live input meter (`feat/live-input-meter`, 2026-12-10, spec `2026-12-09-live-input-meter-design.md`):**
on air with the input connected, CH 1 shows INPUT LEVEL (`LiveInputMeter`, post-gain, so it shows
what goes to air) and DISCONNECT INPUT removes it. It reads `HostMixer.sourceLevel(id)`, a dead-end
`AnalyserNode` off the source's gain node that connects to nothing, so it cannot change the mix and
opens no second capture or AudioContext. The pre-show `PreviewMeter` used to return its cleanup from
inside its async body, where nothing called it, so every device change and every GO LIVE left a
capture and an AudioContext open (Chrome caps AudioContexts); the effect's own cleanup now releases
both, also when `new AudioContext()` throws.

**The scrub bar under WHAT'S GOING OUT commits its seek on RELEASE, not during the drag, and
that is a broadcast decision rather than a UI nicety.** It is a native `<input type="range">`
(so drag, touch, arrows, Home/End and the slider role are the platform's, not ours), but a
controlled range fires `change` on every pixel of a drag, and writing `el.currentTime` on each
one would send every intermediate position out to listeners as a burst of jumps. The `scrub`
state in `GoLivePanel.tsx` holds the pending value: while it is non-null it also **overrides
the displayed position**, so the 4Hz `timeupdate` cannot yank the thumb out from under the
host's finger, and `commitScrub` (on pointerup / keyup / blur - blur catches a pointer released
off the element) performs the one real seek. It routes through `seekToSeconds`, which carries
the same `abortCrossfade()` guard as every other transport control, so scrubbing mid-fade
cancels the fade instead of seeking the deck whose gain is ramping to zero.

**THE DECK'S ONE INVARIANT: what an `<audio>` element has LOADED is a source of truth the queue
model cannot see, and it must never be trusted from `el.src` (`fix/host-deck-desync`, 2026-10-11).**
Revoking a blob URL does **not** unload a resource the element already fetched, so
`LocalDeck.remove`/`clear` dropped a track while the element happily played on. On 2026-10-10 that
put a removed track on the air mid-broadcast, and `handleDeckPlayPause`'s only guard being `!el.src`
meant PLAY **resumed the deleted track** after the host had emptied the queue and re-added the file
he wanted; nothing but END BROADCAST + GO LIVE could clear it, because only that path mints a new
element. The rules now:
- `el.src` is written in exactly one place, `loadInto()`, which records the track id in a
  `loadedTrackIds` WeakMap. Every play path asks `holdsTrack(el, deck.current?.id)` instead of
  looking at `src` - `handleDeckPlayPause`, the visibility resume, and `finalizeCrossfade` (which
  refuses to promote the incoming deck unless `fadingInIdRef` is still `deck.next`).
- **Any queue edit during a fade aborts it.** `abortCrossfade()` cancels the timer, pauses + mutes
  the incoming deck, restores the outgoing gain and clears the latch; it is a **no-op when no fade
  is running**, so an ordinary queue edit never touches audio. It is wired into remove, REMOVE ALL,
  shuffle, drag-reorder, jump **and NEXT / PREV / seek** - those three used to `return` early for
  the whole 12s fade, which is most of the "my controls do nothing" report. It returns whether the
  outgoing track had already ended so the caller can finish the move instead of parking on a
  finished track in silence.
- **`HostMixer.setGain` must clear pending automation (spec D13, 2026-12-11).** `AudioParam.value = v` is
  `setValueAtTime`, which leaves a scheduled `linearRamp` in place, so the ramp resumes and still lands on its
  old target. `abortCrossfade` leans on `setGain` to put both decks back, so before this fix a play/next/seek
  mid-fade left the new track muted once the old fade would have ended (output 0, progress moving, FILE fader
  still 100%; moving the fader cured it) and the paused deck's gain climbed to full. `setGain` now calls
  `cancelScheduledValues(currentTime)` first. Any new instant set on a ramped param needs the same. The
  timeline-modelling tests are in `hostMixer.test.ts`; the plain mock cannot see this class of bug.
- **FADE 0 is a gapless hand-over for premixed compilations (`feat/fade-zero-gapless`, 2026-12-11, spec
  `2026-12-11-fade-zero-gapless-design.md`).** The fader runs 0-30 s (`clampCrossfadeSec` min 0). At 0 with AUTO-MIX
  on, `shouldStartCrossfade` fires 2 s before the end (`GAPLESS_PRELOAD_SEC`); `startCrossfade` loads the next track
  on the second deck silent (no ramp) and a timer calls `handoffGapless` 15 ms (`GAPLESS_LEAD_MS`) before the end,
  which sets the FILE gain, plays, and lets `finalizeCrossfade` swap 50 ms later (`GAPLESS_SETTLE_MS`). It reuses
  the crossfade latch, so the edit lock and `abortCrossfade` cover the 2 s window. **If the second deck is not ready
  (`readyState < 3`) it gives up, sets `gaplessGaveUpRef` (so `timeupdate` does not reload every 250 ms) and the
  track's own `ended` does today's hard cut, never dead air.** Measured in real Chrome: hard cut leaves 6-29 ms of
  silence, gapless 0 ms with ~6-17 ms of overlap and rare 100-250 ms overlaps (3 in 86 runs, cause unknown). The
  15 ms lead is tuned on one PC; tune it after a listen on the host machine. The 2 s window needs no extra memory
  or connections; nothing outside the host console changes.
- **AUTO-MIX defaults ON and the fade defaults to 12s**, so the window for all of this is wide and
  two tracks really are audible at once for 12 seconds. That is the feature, not the bug.
- The FILE fader reaches **both** decks off-fade, and mid-fade it **re-targets the incoming deck**
  over 0.3s rather than setting both: setting the outgoing un-muted it and sent both tracks out
  loud, and leaving the incoming alone let a stale gain get swapped in as a step change.
- **No deck element may exist outside the mixer.** One created at mount used to stay
  `audioElRef.current` for any show that went live with an empty queue, and with no
  `MediaElementSource` it played to the **OS default output** - Voicemeeter on the host rig, i.e.
  back into the broadcast through the device source, with FILE GAIN dead and no crossfade.
  `ensureFileElement()` now builds it lazily on first play, always attached.
- **GO LIVE is idempotent**: it disconnects the old publisher and calls `teardownMixer()` first.
  The `lost` state does **not** tear down (`connectionFsm` emits only `CANCEL_RETRY`), so GO LIVE
  from the error banner built a second mixer beside the first - and `HostMixer`'s source-id counter
  restarts at 1, so a surviving `altIdRef` of `"2"` would ramp a **different source** in the new
  mixer, plausibly the device input. Teardown also silences every element the panel ever created
  (`deckElsRef`), so an orphan from a path not yet found cannot outlive the broadcast.
- Do **not** add `DISCONNECT_RTC` to the FSM's `lost` state: `shouldResumeOnOnline` deliberately
  depends on `streamRef`/`publisherRef` surviving it.
Full diagnosis, the five approaches and the red-team rounds:
`docs/superpowers/specs/2026-10-11-host-deck-desync-design.md`.

**Reading the restreamer log: `GO LIVE <id>` is the HOST's `cfSessionId` (from the station row),
`subscribe-pull OK <id>` is the restreamer's OWN subscriber session.** Confusing the two reads a
host reconnect into every log where the restreamer merely restarted its own pull, which is exactly
what happened on the first pass of the 2026-10-10 investigation. The host id changing is the only
proof of a re-publish; the pull id changes on every `negotiatePull` and means nothing about the host.

**RLS: audit the LIVE database, never the schema file (2026-07-26/27).** PERMISSIVE policies are OR'd, so one policy with a `true` qual/with_check silently cancels every strict policy on that table, and a policy added by hand in the dashboard is invisible to this repo — re-running `radio-schema.sql` adds and replaces, it never removes. Four such policies were found by audit: `chat_insert_own` (with_check `true`, cancelled every ban/slow/lock), `chat_read_all` (qual `true`, exposed every past broadcast's chat), `station_admin_write` (for all, `has_role(admin)` only, cancelled the `is_admin_aal2()` requirement on station_write) and a duplicate `station_public_read`. All four are now dropped explicitly in `radio-schema.sql` so applying the schema RESTORES enforcement. `reactions_read` was separately tightened from `using (true)` to the visibility of its parent message — bodies were protected by `chat_visible()`, but reaction rows (`message_id`/`uid`/`device_id`/`emoji`) from past broadcasts were not. Audit before trusting any restriction:
```sql
select tablename, policyname, cmd, permissive, qual, with_check
from pg_policies
where tablename in ('chat_messages','chat_reactions','bans','kicks','station')
order by tablename, policyname;
```
Anything PERMISSIVE with a bare `true` is a hole. **`scripts/rls-probe.mjs` could never fail before 2026-11-25:** it authenticated with the publishable key as a Bearer token, which Supabase always rejects with 401, and counted any non-OK response as PASS. It now attacks through supabase-js with no session and with an anonymous listener session, confirms every outcome with the service key (a refused update or delete is 200 with zero rows, not an error), undoes any write that got through, refuses to run while the station is live, and `--selftest` repeats the writes as the service role so every check must FAIL. The check logic is in `scripts/rlsProbeChecks.mjs`, tested offline. Its chat check proves only the off-air lock; bans and slow mode still need the live test below. **A policy is only half of the gate:** the matching table-level GRANT is the other half, and its absence is silent rather than loud. See the grants note in the Site Content Admin section. Reading the policy proves it is written; only a denied attempt (ban a test device mid-broadcast, confirm the send fails) proves it is enforced.

**Known constraint (unfixable in-browser), and what solves it:** listener audio (a WebRTC MediaStream) **stops on phone screen-lock / background**. Wake Lock + MediaSession cannot keep it alive. **Confirmed on Android Chrome too, 2026-09-10** - this is not iOS-only, so do not treat WebRTC as a background-safe transport on any phone. HLS is: once a listener is on the deep buffer, playback survives a locked screen, which is the whole reason the restreamer exists. The resume tap reconnects on reopen as the in-browser mitigation. The actual fix is **built and in routine use**: the deep-buffer HLS restreamer (`restreamer/`, see below). It only applies while that program is running on a PC; with it off, the constraint above is exactly as stated.

**Deep-buffer restreamer (`restreamer/`) — the host's view of it.** A standalone Node service that pulls the show off the SFU as an anonymous listener, transcodes to HLS, uploads to R2, and writes `station.live_session.streamUrl`. It touches no audio device and no local capture, so **it does not care which device the host DJs from** — `decideAction` (`restreamer/src/station.mjs`) polls the `station` row every 3s and starts/stops itself when the server flips `mode`. GO LIVE *is* its trigger; there is nothing to press. Its one manual step is a double-click of `start-restreamer.bat` on one Windows PC. Operating instructions: `restreamer/HOW-TO-RUN.md`.

**It reclaims its own storage after every END BROADCAST (`fix/restreamer-startup-guard`, 2026-09-10;
moved off boot by `fix/restreamer-sweep-after-end`, 2026-09-25).** Nothing else ever deleted HLS
objects, so the `radio-hls` R2 bucket reached **98,460 objects / 7.15 GB, 71% of the 10 GB free
tier**, across 126 dead `<cfSessionId>/` prefixes going back to 2026-07-04. It was purged by hand
that day (88,344 objects / 6.13 GB, down to 0.85 GB) and `sweepOldObjects` (`src/sink/r2sweep.mjs`)
now deletes anything past `HLS_RETENTION_DAYS = 7`. **It used to run awaited on boot, and that
delayed the deep buffer:** a show's own files are always under 7 days old at its own boot, so the
NEXT boot deletes them, and after a gap between shows that took ~80-90s (8,902 objects on
2026-09-13, 9,752 on 2026-09-25) before `watchStation` even started. A host who pressed GO LIVE
first waited ~3 minutes for the deep buffer. It now fires on the `stop` action (END), **not
awaited**, so `busy` is not held and an immediate re-GO LIVE is picked up at once; not on
`restart` (a mid-show host reconnect). Every run logs a `r2 sweep:` line, including "nothing
older than 7 days". **The retention window is the only thing protecting a live show** if a GO LIVE
lands mid-sweep: the new prefix survives because it is minutes old, not because anything checks
whether it is live. Known ceiling: a show whose END the restreamer never sees (window closed
mid-show) is swept at the following show's END instead. The sweep never throws; a failure is
logged and storage just keeps growing. A dashboard lifecycle rule is the tidier answer and is
**blocked on token scope**, see Known Future Tasks.

**It drops same-timestamp RTP packets (`fix/restreamer-drop-probe-packets`, 2026-11-12).** Since
Chrome 157 (auto-updated that morning) the host sends a burst of 3-4 small packets (50-74 bytes)
every 5.0s that carry the SAME RTP timestamp as the frame before, with valid consecutive sequence
numbers. Measured by pulling the live track and logging raw RTP; the host's webrtc-internals showed
the matching `headerBytesSent` spike every 5s. `makeRestamper` in `cfPull.mjs` used to treat
`delta === 0` as one 20ms frame, which spliced ~80ms of junk into the HLS every 5 seconds: a
~30ms dip every 5.04s, heard as a "bump" by every deep-buffer listener, on any PC, any source.
It now returns `null` and the packet is not forwarded. The delta is **signed** (`| 0`), so a packet
whose timestamp is not ahead of the last forwarded one (a burst packet arriving late, or a late real
frame) is dropped too, instead of reading as a ~2^32 jump that fell back to 960 and rewound `prevTs`.
The drop only covers up to **1s back**: further back is a sender clock reset and resyncs as one 20ms
frame, because dropping it would make every packet "older" until the clock caught up, silencing the
deep buffer for as long as the jump. Never observed (zero backward jumps in the 2026-11-13 tap); it is
insurance for long shows.
Every 100th drop is logged (`dropped same-or-older-timestamp rtp packets: N`), so a future Chrome
change shows up in `logs/` as drops stopping, or as bumps with no drops.
**Verified on a 16.5 min private broadcast 2026-11-13:** zero 5s cadence in the HLS (energy dips AND
packet timestamps), drift <0.2%. The glitches that remained were all **host Wi-Fi upload loss before
Cloudflare** (a 2.24s gap, a ~100ms cluster, 18 single 20ms losses): an independent raw-RTP tap saw
identical gaps and the host dump's `remote-inbound` `packetsLost` jumped by 111 at the same second.
No buffer downstream can repair that; the cure is the host's connection. Note the HLS carries such
loss as PTS gaps (no concealment), so an energy-dip scan of decoded PCM cannot see it: check
`ffprobe -show_entries packet=pts_time` on the concatenated `.ts`.

**A mid-show restart no longer replays old audio (`fix/restreamer-resume-numbering`, 2026-11-15).**
Live-tested with a screen-locked phone on the deep buffer: three restarts (window closed and reopened,
two process kills picked up by the `.bat` auto-restart). Every one logged `resuming existing playlist
after streamN`, all 77 segments in R2 were uploaded once and in order (no name rewritten), and the
locked phone recovered by itself each time: one bump for the ~13-22s gaps, a longer pause for a ~40s
gap where the restreamer's FIRST Cloudflare pull never connected and hit the 20s `no HLS segments`
timeout (old pull code, retried fine). A restart is now a short pause, not a jump back. `startFor` now
calls `seedPlaylist` (`hls.mjs`) before ffmpeg starts: it fetches the prefix's live `stream.m3u8`
from R2 into the new work dir, and the existing `append_list` flag makes ffmpeg continue the
numbering (`stream211.ts` onward) behind an `#EXT-X-DISCONTINUITY`, so no name is ever reused and
`streamUrl` does not change, which keeps the listener code untouched. A 404 (new show) or any fetch
failure starts fresh and logs it. Verified offline with real ffmpeg (run 2 wrote stream6-9 after
stream5, zero names reused). ffmpeg prints one `failed to delete old segment` warning per seeded
entry on that restart: harmless, those files live in R2, not the new work dir. **Scope limit:** an
ffmpeg-only death still goes through the `ffmpeg exit` handler, which CLEARS `streamUrl` and so hits
the listener-side silence described below; closing/reopening the window or a whole-process crash
(the `.bat` auto-restart) does not clear it. Original bug note follows, kept for the history.

**(FIXED 2026-11-15, above) Mid-show restart replayed old audio (found 2026-11-12).** The R2 prefix is the host
`cfSessionId`, so a restart in the same show reuses it, ffmpeg renumbers from `stream0.ts`, and
`.ts` objects are `immutable` for a year: phones that already fetched those names replay OLD audio
(listeners jumped ~20 min back in the set). `start-restreamer.bat` auto-restarts a crashed process
after 3s, so a crash triggers it too. Only END BROADCAST + GO LIVE (new `cfSessionId`, new prefix)
clears it. The obvious fix, a per-run prefix, is NOT safe on its own: an independent review found
that a `streamUrl` change with an unchanged `cfSessionId` leaves deep-buffer listeners **silent**
(`useListenerTransport.ts` resets the phase to `webrtc` but WebRTC is still paused at volume 0, and
the crossfade waits for `webrtc.playing`, which never comes). The same silence already happens today when
`streamUrl` is cleared (Ctrl+C, ffmpeg exit). Both are one follow-up branch: per-run prefix +
listener recovery on URL change/clear, tested on a Vercel preview with a screen-locked phone.
**Closing the restreamer window does NOT clear `streamUrl`** (only Ctrl+C does, `index.mjs` SIGINT);
listeners drop back to WebRTC through the 10s stall fallback instead. Verified live: 32s through the new code had
zero holes while the HLS from the old code had one every 5.04s. **WebRTC listeners do not need a fix (measured 2026-11-13):**
they get the same packets straight from the SFU, but a 15.5 min restreamer-OFF test on a phone heard
no 5s cadence; the browser's jitter buffer discards same-timestamp duplicates. The only bumps heard
tracked the phone's own `LOST` count on mobile data (22 -> 38) while the raw-RTP tap upstream lost
0 of 46,961 packets. So the sender-side fix (stop Chrome emitting them, FROZEN publisher path) is not needed.

**It publishes `streamUrl` only once the playlist is really in R2 (`fix/restreamer-publish-after-playlist`, 2026-11-26).** It used to write `streamUrl` the moment ffmpeg OPENED its first `.ts`, but ffmpeg only writes `stream.m3u8` when that 4s segment closes, and the uploader puts the playlist last, so for ~4-6s the advertised URL was a 404. Every listener already in the room fetches the manifest the instant `streamUrl` lands, and hls.js 1.6 never retries a 4xx manifest (`retryForHttpStatus`); our `startLoad()` recovery does not reload a manifest either, so such a listener could sit without a deep buffer until `streamUrl` next changed. Found by code reading on 2026-11-26 after the owner saw the deep buffer arrive slowly at a show start; **not yet confirmed on a device**, so check a show start with `/radio?debug` (expect `HLS (deep buffer)` without a refresh). Now `startR2Sink` exposes `live`, resolved by the first playlist upload that lists a segment this run uploaded (`listsUploadedSegment`), and `startFor` waits on it (`waitUntilPlayable`, budget 20s + one segment + 2s). A playlist **seeded** from R2 on a mid-show restart lists only older segments, so it does not count, otherwise a restart whose pull never connects would publish a playlist that never advances. Cost: `streamUrl published` lands ~4-6s later than before, which is when it is actually true.

**A failed start retries instead of publishing a dead stream (`ccr-1c55914b-eq7v58`, 2026-12-01).** On 2026-11-30 (backup PC) the restreamer's Cloudflare pull stayed on `cf connectionState connecting` and received 0 RTP packets. ffmpeg gives up on a silent SDP input after ~20s, **exits with code 0**, and on the way out writes an empty `stream0.ts` plus a playlist listing it (reproduced offline with real ffmpeg). That playlist passed the `sink.live` check, `streamUrl` went out pointing at nothing (`rtp packets so far 0`), and because ffmpeg had exited before `ff.on('exit')` was attached, nothing ever retried: the deep buffer stayed dead until a manual Ctrl+C. Now `waitUntilPlayable` (`src/playable.mjs`) throws the moment ffmpeg has exited and never counts a playlist as ready while `rtpCount()` is 0, so the attempt is torn down by `bringUp` and the next 3s poll starts a fresh one (log: `action error start ffmpeg exited before the stream came up`). The exit handler also checks `hasExited(ff)` once on attach, covering an exit during the `streamUrl` write. Why the pull did not connect is unknown: the retry 10 minutes later on the same PC and network connected instantly. If `connecting` with 0 packets repeats on every retry, suspect that PC's firewall/UDP, not this code. **A Windows Firewall rule for ffmpeg is irrelevant to this** (three independent reviews, 2026-12-01): `rtpCount` counts packets werift received from Cloudflare before anything is forwarded (`cfPull.mjs`), and ffmpeg only receives over `127.0.0.1`, which the firewall does not filter; a guide step adding one was removed from `HOW-TO-RUN.md`. **Two machines:** main PC runs the restreamer from the git checkout; the backup laptop runs a hand-copied `C:\restreamer` updated by copying `src` over USB (`HOW-TO-RUN.md`, "Two machines"), so a restreamer fix reaches the laptop only when someone copies it.

**It keeps a log file now (`feat/restreamer-logfile`, 2026-08-21).** Every `log()` line is teed to `restreamer/logs/YYYY-MM-DD.log` by `restreamer/src/log.mjs`, one file per day, appended across restarts. The console window is invisible to a host who is not at that PC (the normal case, since GO LIVE is triggered from wherever they are DJing) and it dies with the process, so an unattended event used to leave no record at all: reconstructing a single host reconnect on 2026-08-21 took an R2 bucket listing plus a `Get-Process` start time. Grep for `GO LIVE`, `streamUrl published`, `ffmpeg exited`, `action error`. A log dir that cannot be written is abandoned permanently instead of retried, because a full disk must never take a live broadcast down, and a per-line retry would bury the console exactly when the host needs to read it. `logs/` is gitignored; the files hold no chat, no listener names and no keys, so they are safe to hand to someone helping.

**It is machine-portable, and the folder is the whole program minus two installers.** Verified 2026-08-16: zero native dependencies in `node_modules` (no `.node`, no `binding.gyp`), so the 36MB folder copies to another Windows PC as-is with **no `npm install`**. What does NOT travel with it is Node and ffmpeg themselves (`winget install OpenJS.NodeJS.LTS` + `winget install Gyan.FFmpeg`, matching the 24.x / 8.x this runs on), and `FFMPEG_PATH` in `.env` is the single line that must be re-pointed. `npm run selfcheck` resolves ffmpeg from PATH rather than a hardcoded host path, so it is usable before `.env` is edited. **It is necessary but NOT sufficient as the go/no-go:** it deliberately ignores `.env`, while the real service runs `node --env-file=.env`, where a stale `FFMPEG_PATH` beats PATH. So GREEN can sit beside a restreamer that cannot boot, and the only symptom is a DEEP BUFFER badge that never leaves OFF. Booting `node --env-file=.env src/index.mjs` until it logs `restreamer watching station` is the second, separate check. Host walkthrough: "Moving it to another computer" in `HOW-TO-RUN.md`. **Two copies running at once corrupts the stream silently** (both write the same R2 prefix and both write `streamUrl`, with nothing on either screen warning you) and there is still no single-instance guard, so moving it means closing the old window, not leaving it as a spare.

**LISTENER-SIDE RECOVERY: the deep buffer used to be lost for the whole broadcast (fixed 2026-09-10, PR #39).** When the LISTENER's own connection dropped (airplane mode, wifi gone, walking out of range) audio came back but the deep buffer did not, so they were pinned to WebRTC and lost audio the moment their screen locked. Only a page reload recovered it. Two independent bugs, both now fixed and both device-verified on production:
- **`attachHls` registered NO error handler.** hls.js exhausts its own retries, emits a FATAL error and stops. Nothing was listening, so the instance stayed dead, and its effect only rebuilds when `streamUrl` changes - which never comes, because the HOST never dropped. Now wired to the library's documented recovery (`startLoad()` for a fatal network error, `recoverMediaError()` for a fatal decode error), registered **before `loadSource`** so a failure during the first load is not missed, and throttled to one attempt per 3s so a genuinely dead stream is not retried in a tight loop by every listener at once. The policy is a pure function (`recoveryAction`) so it is testable without hls.js or a network.
- **The crossfade onto HLS fired ONCE PER SESSION.** `crossfadeRef.current.started` was set on the first fade and never cleared, so a listener who fell back to WebRTC could never return even with a healthy buffer sitting ready. **The evidence was a before/after pair on a real phone:** `WEBRTC -> HLS  HLS-BUF 9.9s` before a refresh, `HLS (deep buffer)  HLS-BUF 8.2s` after. The buffer was already there; the refresh fetched nothing and only reset that flag. It is now cleared when the fade **completes**, with re-entry blocked by a `phase === 'hls'` guard instead. That flag exists to stop the fade restarting itself mid-fade, NOT to make the handover once-per-session.
- **A DEEP BUFFER LOST / RELOAD prompt was built and then REMOVED (PR #44, 2026-09-10). Do not rebuild it.** Its record across all device testing was **two firings, both wrong, zero correct**: once while `HLS-BUF` was at 18.8s and climbing, and once during a normal HOST reconnect, warning the listener audio would stop while recovery was underway. **Tuning the threshold cannot fix it**: the server republished `streamUrl` 12s after that reconnect, well inside the 30s window, but the LISTENER then has to notice the new address, rebuild the player, refill a buffer and cross over, and that chain ran far longer. Measuring the server half and assuming the phone half is the exact mistake that produced three wrong explanations the same day. It is also unnecessary: since the hls.js retry and the crossfade re-arm, the deep buffer recovered by itself in every measured run. If a genuine strand ever appears, a refresh recovers it and `/radio?debug` identifies it.

**HOST-DROP RECOVERY: verified end to end 2026-09-10, with a real listener on a phone.** Host wifi cut for 40s+ mid-broadcast:

| | Result |
|---|---|
| Console after the ~31s retry budget | "Connection lost", the documented terminal `lost` state |
| GO LIVE pressed from `lost` | resumed the SAME broadcast, no new one |
| `startedAt` | **unchanged** through the outage AND the GO LIVE |
| Deep buffer back | **10s** after the new session appeared |
| Listener audio | returned; `?debug` showed `PLAY / accepted` |
| Listener transport | back to `HLS (deep buffer)` |
| **Chat** | **intact** |

So a 40-second host outage costs listeners a short silence and nothing else. Two further reconnects were measured the same day: `streamUrl` republished **12s** and **10s** after the new session. **The browser `online` auto-resume was NOT observed firing** on this test - GO LIVE was pressed quickly, so it may not have had a chance. Unverified either way; do not claim it is broken.

**The hard-won rule from that fix: never infer whether a listener can hear audio.** Four attempts were built and thrown away, each keyed on a different proxy, and every one lied. `playing` is `phase === 'hls' ? hlsPlaying : webrtc.playing`, so it reports **false while WebRTC is plainly audible** whenever the phase is stuck on `hls`; an overlay keyed on it announced CONNECTION LOST while `HLS-BUF` was at 18.8s and climbing. `hlsReady` stays true after it has stopped being true. `wasBackgrounded` is set by a **visibilitychange** and so never fires when the network dies with the page in the foreground, which is why `resume()` used to fall through to `play()` on a dead element and the tap looked completely ignored. Ask a question the app knows for certain (which transport is active, has the buffer been healthy) or let the library report its own failure. Do not ask what the user hears.

**`/radio?debug` is the listener-side diagnostic, and it is what actually settled all of this.** A hidden pill shows `TRANSPORT:` (`WEBRTC`, `WEBRTC -> HLS`, `CROSSFADING...`, or green `HLS (deep buffer)`), `HLS-BUF` seconds, plus WebRTC stats. Screenshots of that pill are better evidence than any reasoning from source: `HLS-BUF 0.0s` on `WEBRTC -> HLS` is a dead hls.js, and a healthy `HLS-BUF` sitting on `WEBRTC -> HLS` is the crossfade refusing to re-arm. Ask for it before theorising.

**The `TAP / REBUILDS / PLAYING / ERR` line on that pill is PERMANENT - do not remove it as "temporary instrumentation".** It was added 2026-09-10 to investigate a tap that sometimes did nothing after a listener's own network dropped, and the commit that introduced it called it temporary. Yanni decided to keep it: the underlying cause was never reproduced with instrumentation attached, so if it recurs this line answers in one glance what previously cost an afternoon and three wrong explanations. It is inert - the whole pill is gated behind `showDebug`, true only when the URL carries `?debug`, so no listener has ever seen it.

**Headless browsers cannot test this.** A Playwright run joins the room fine but has no audio device, so WebRTC and hls.js never really play and the deep buffer never forms - the exact thing that must be broken and watched recover. Automated end-to-end verification of listener audio is not available; use a real phone and the debug pill.

**DEEP BUFFER badge (host console).** `live_session.streamUrl` is now read by the host too, not just listeners: `useDeepBufferStatus.ts` + the pure reducer `src/radio/hls/deepBufferProbe.ts` drive an OFF / STARTING / ON / STALLED badge beside ON AIR in `GoLivePanel.tsx`. It exists because the restreamer's console window is invisible when the host broadcasts from another device — GO LIVE remotely used to mean hoping. **It probes liveness, it does not trust the URL:** a restreamer PC that loses power never clears `streamUrl`, so a URL-only badge would show green over silence. It re-fetches the `.m3u8` every 10s and checks the body changed; frozen 15s reads `STALLED` (same signal `shouldFallback` in `useListenerTransport.ts` uses to drop listeners back to WebRTC). Read-only: no server code, no schema, no new permissions, inert off air and when no `streamUrl` is advertised. Verified live 2026-07-30 (green, then STALLED on killing the restreamer mid-broadcast).

**THE CONSOLE STATE-FREEZE BUG (2026-08-21 to 2026-08-23, `fix/console-presence-freeze`).** Read this whole block before touching presence or `useStation`. The notes are in the order the thing was actually understood, and later ones supersede earlier ones.

**What it is.** Every screen showing room state builds it from ONE snapshot taken at mount plus a stream of deltas, and **only a fresh `presence_state` (or a fresh row read) prunes**. A subscription that is never rebuilt therefore has no way back to truth: miss one delta and the error is permanent. **The observable is an over-count that never self-corrects, and whether the number still MOVES depends on how dead the channel is** - a lossy channel LEAKS, a fully dead one FREEZES, and one rebuild cures both because both reduce to "no second snapshot ever arrives". **Never use "but the number is still moving" to rule this out.** Likely trigger: `room:main` is `private: true`, so Realtime re-authorizes it against the JWT, and the admin token expires at 1h while the console tab lives for hours; the old `.subscribe()` had no status callback, so the drop was silent. **This does not contradict the 2026-08-16 investigation** (presence self-heals across an outage, 5/5 runs): that disproof covered healing *after a reconnect* and is still correct, and the never-reconnects case was simply never tested. **One dead Realtime feed produced BOTH symptoms below; if you see one, check the other.**

- **Symptom 1, the listener count (2026-08-21, again 2026-08-22).** 2026-08-21, all three numbers at one instant: server truth 3, guest room 3, host console **7+**, and it sat stuck. 2026-08-22 mid public broadcast it MOVED the whole time (20 -> 22 -> 21 -> 24 -> 22) while server truth held at 14-15, so diffs were arriving and only leaves were being lost. `AdminConsole` had subscribed to `room:main` once with deps `[supabase]` and held that channel all show.
- **Symptom 2, a stuck DEEP BUFFER `STALLED` badge (2026-08-21).** The badge read STALLED while the deep buffer was provably healthy (media sequence 604 -> 607 -> 610 in real time, `Access-Control-Allow-Origin: *`, `Cache-Control: max-age=1`). `useStation` read the row once at mount and then depended entirely on a `postgres_changes` subscription that is never rebuilt. The host reconnected at 11:52, the server wrote a new `cfSessionId` + `streamUrl`, the console never received that UPDATE, and `useDeepBufferStatus` went on probing the PREVIOUS session's playlist. **R2 still serves it, frozen** (`Last-Modified: 11:52:06`, byte-identical 20s apart) because nothing deletes old prefixes, so "body unchanged for 15s" is satisfied forever. Deducible without a browser: the new URL is live and CORS-open, so a console holding it could not read STALLED. **Note the probe's own failure mode:** `nextProbeState` treats a failed fetch as "no change", so **repeated fetch failures also read STALLED**. A stuck badge means "the URL I am watching is not moving", never "the restreamer is dead".
- **Drift is PER TAB and grows with tab age, which is why the console is always the worst offender.** Each tab holds its own channel, misses its own leaves, and never recounts, so two tabs on the same machine disagree with each other and with the server by different amounts. The console tab is always the oldest: opened first to go live, then never reloadable. 2026-08-21 console 7 vs guest 3 vs server 3; 2026-08-22 console 21 vs guest ~21 vs server 12, by which point both tabs were hours old. **This SUPERSEDES the earlier guess** that the guest room stays correct because renames rebuild its channel: tab age explains every observation without it.
- **The one-second diagnostic: REFRESH THE GUEST PAGE.** Observed 2026-08-22, a reload makes the number correct immediately, because a new page means a new channel means a fresh `presence_state`. So "does a refresh fix it?" separates this bug from a genuine miscount faster than any probe, and it changes the number only *sometimes*, since a young tab that has not yet missed a leave is already right. **Never do this on `radio.html#admin` while on air:** that tab owns the publisher and a reload ends the broadcast. A synthetic reproduction **failed** and is worth not repeating: hard-killing three fakes' sockets without an untrack did NOT make a long-lived observer leak, because the server does emit a leave on socket death. **The trigger is still unidentified; the fix is a convergence guarantee that holds whatever it turns out to be.**
- **A refresh only fixes the tab you refresh, and the host cannot use it.** Reloading `/radio` leaves the console exactly as wrong as before. Until the observer shipped, the host had NO in-console workaround. The two safe mid-show readings are a freshly refreshed `/radio` tab (the host is already in it to moderate) and `scripts/radio-presence-probe.mjs`. **Do not open a second `radio.html#admin` tab to read the count:** it would be correct, but it renders GO LIVE and END BROADCAST against an already-live station row, and one stray tap ends the show.
- **Verifying a count claim: two independent fresh observers at one instant.** Run 2026-08-22 when both UIs disagreed with the probe: both fresh sockets returned 12 with byte-identical rosters, which is what rules out "the probe is the broken one". Cross-checking chat is the second test: 7 of 8 people who had spoken in the previous 25 minutes were in the probe's roster, and the one missing had been quiet 17 minutes. **Honest limit of all of it:** presence measures "has a live Supabase connection", not "is hearing audio", and the two genuinely diverge because audio rides Cloudflare and never touches Supabase.
- **What shipped: rebuild the console's roster channel, re-read the station row.** `usePresenceObserver` rejoins `room:main` every 60s, re-auths from `authToken()` first, and logs any non-`SUBSCRIBED` status. `useStation` re-reads its row every 60s while the tab is visible and again on `visibilitychange` - a plain indexed single-row select, not a channel rebuild, so no teardown and no socket effects, and it protects listeners as well as the console (it is also how they learn mode, title, slow-mode and lock). **The observer runs on its OWN Supabase client**, from the shared `makeSupabase()` factory in `src/radio/supabaseClient.ts` (extracted from `RadioApp.tsx`, same BOM-sanitising `cleanFetch`), with `persistSession:false`, `autoRefreshToken:false` and its **own `storageKey`** - the host tab's main client also carries `room:control` and `room:nowplaying` which **do** reach listeners, so a separate socket makes "a rebuild cannot disturb them" true by construction, and two GoTrue clients sharing the default key would both refresh the same session and could knock the host out of the console. **Rebuild order is remove-then-create:** `supabase-js` `channel(topic)` returns the *existing* channel for a matching topic, so building the replacement first just hands back the stale one. Nothing clears `listenerCount` on teardown either, since the badge animates on `key={listenerCount}` and a flash of 0 would fire that animation every minute.
- **VERIFIED ON A REAL LONG BROADCAST (2026-09-11).** The check the console fix was still owed. A broadcast 12h27m old, on the original console tab (never reloaded, the exact condition that produced the bug), read against `radio-presence-probe.mjs` at the same instant: console **4**, server **4**; then a listener left and both fell to **3**. The falling half is the part that matters - the old failure was **missed leaves**, a number that only ever climbed, so a leave tracked after 12.5 hours is what proves the 60s rejoin is pruning. Also clean through that run: `startedAt` and `cfSessionId` both unchanged since go-live (zero host reconnects), deep buffer live at segment 11,200, `API ALIVE`.

- **What deliberately did NOT ship: the same fix for guests (decided 2026-08-23).** It was built, tested, and **removed**. Rejoining a channel that `track()`s costs either a room-wide leave+join storm every cycle or a **second Realtime client per listener**, and Supabase Free allows **200 concurrent clients total**, so two per listener would have halved the room from ~200 people to ~100 to fix a cosmetic number. Capacity wins. A listener can refresh to recount; the **host cannot**, which is why `AdminConsole` alone pays for an observer, costing exactly one extra client for the whole broadcast. `usePresence` therefore keeps reading its own channel and imports `dedupeByDevice` from `usePresenceObserver`. **Two tests lock this in:** `usePresence` must open **exactly one** channel, and `AdminConsole` must never open one on the shared prop client. Revisit only on Pro, or with a design costing no extra client.
- **Presence never touches audio.** `src/radio/rtc/*` contains zero Supabase imports (the only match is an error *string* in `publisher.ts`); audio is the Cloudflare SFU plus HTTP signalling. That is what makes presence work safe to change without a device test.
- **`scripts/radio-presence-probe.mjs` is the referee.** Subscribes to `room:main` and never calls `track()`, so it is invisible and safe to run during a live show; costs one anon sign-in per run. It prints server truth to compare against both UIs **at the same instant** — a churning room makes two glances a minute apart disagree honestly. **Its presence handlers are load-bearing even though they are empty:** supabase-js only enables presence on a channel with presence bindings, so without them `presenceState()` silently returns `{}` and the probe reports an empty room no matter who is in it.

**Realtime limits, read off the dashboard 2026-08-23 (Free plan).** `Max concurrent clients` **200**, `Max events per second` 100, `Max presence events per second` **20**, max payload 256KB. The last three are **Pro-locked**, so treat them as constants to design around, not knobs. Two consequences that are easy to miss: every listener holds one client, so **anything that adds a second client per listener halves how many people fit in the room**; and CHEER sends a presence event rate-limited to one per device per 3s, so roughly **60 people cheering flat out saturates the 20/s presence budget**. These sit alongside the anon sign-in cap below, which is a different quota entirely - a change can leave sign-ins untouched and still halve the room.

**Rule for proposing ANY radio change: lead with its effect on (1) broadcast quality and stability and (2) crowd size on the free plan.** Not as a caveat, not when asked. This exists because the guest-side count fix above was built and nearly shipped without anyone noticing it halved the listener ceiling; it was caught only because Yanni asked "will it reduce my capacity?". That should never be the owner's job to ask. If a change trades away either one, do not offer it as the default, and say plainly what is being traded.

**Listener capacity (the real ceiling):** NOT Cloudflare (bandwidth-only free tier, fine for hundreds) and NOT any code cap (none exists). The wall is **Supabase free-tier auth**: each listener does an anonymous sign-in, capped at **30/hour by default**. **Raised and confirmed 2026-07-30: 300 requests/h, and it is per hour PER IP ADDRESS, not per project** (Supabase Dashboard → Authentication → Rate Limits). Per-IP is the part that matters: separate devices on separate networks each get their own 300, while a whole room on one venue wifi shares a single bucket. Token refreshes sit at 150/5min per IP (1800/h), so they are not a second bottleneck. **Captcha is OFF** (Authentication → Attack Protection, confirmed 2026-07-30): the app still renders `TurnstileWidget` in `EntryGate.tsx` and `AdminGate.tsx` and still passes a token, but Supabase verifies nothing, so it is decorative. Harmless — `EntryGate` treats captcha as best-effort and never blocks entry on it — but anonymous sign-ups are bot-mintable up to the same 300/h per IP. This was the "test user vs real user" capacity question. `api/rtc-session.ts` caches token verification 60s (fewer getUser calls) and returns a `reason` (`rate_limited` vs `invalid_token`) so a rejection is provable in logs; EntryGate shows a calm "Room is busy" message on a rate-limit. Load-test with `scripts/radio-loadtest.mjs <url> <count>`. Full owner guide: `docs/RADIO-CAPACITY.md`. Beyond ~150, use the HLS restream. (Vercel keeps runtime logs only briefly — instrument before the broadcast, not after.)

**Stable tags:** `radio-stable-2026-06-25` (current prod), `guest-audio-stable-v1` / `radio-guest-stable-2026-06-23` (the audio-cut-fix reference). Roll back to a tag if prod regresses.

**Host operation manual:** printable 8-page host guide (Voicemeeter wiring, Go-Live flow, preflight, Spotify routing, deep-buffer restreamer + DJ-from-any-device, leaving the PC while on air, the SCHEDULE tab, and SCHEDULE RUNNER on pages 7-8: files, PLAYBACK/REPEAT, ARM, problems, PC and phone checklists). Source of truth is `restreamer/guide/build_guide.py` (reportlab); `python build_guide.py` re-renders `Voicemeeter-Broadcast-Guide.pdf`. Working copy also lives on the desktop. Update the script whenever the broadcast flow changes. See `restreamer/guide/README.md`.

**Windows session rules while on air (page 5 of the guide, tested 2026-07-26 on production):** `Win+L` lock is **safe** (proven: a listener on mobile data kept audio for 7+ minutes with the host PC locked). **Logging out kills the show** - Windows terminates the whole session, so Chrome, Voicemeeter and the restreamer all die and listeners get a connection error; the station row stays LIVE because no END BROADCAST fired, so recovery is DOWNLOAD CHAT LOG, END BROADCAST, then GO LIVE fresh. **Switching Windows users** hands the audio endpoints to the new console session: the connection and restreamer stay up but Voicemeeter capture goes silent, and nothing warns you because Opus still encodes silence above the `bps < 20_000` degraded threshold in `publisher.ts`. Untested with the built-in host player, whose file path (`hostMixer.ts`: `<audio>` → `createMediaElementSource` → `createMediaStreamDestination`) never touches a Windows capture device.

---

## Known Future Tasks (not yet built)

- **Galaxy 604 Spotify album URL** — find the album-level URL (not track URL) and add back to the Galaxy 604 MusicAlbum JSON-LD entry.
- **Debut album JSON-LD** — add structured data once the album is released.
- **Restreamer remote start** — starting it is a physical double-click on one Windows PC. There is no way to start it while away, and no single-instance guard if two copies are ever launched. The documented (not set up) workaround is a Task Scheduler background task, see the appendix in `restreamer/HOW-TO-RUN.md`.
- **Host input (Voicemeeter) alongside the file deck: deferred by decision, 2026-12-09.** The owner remembers the Voicemeeter input "switching off" after the file deck had played for some minutes. Code check (master and `feat/host-console-h2` identical here): nothing removes the input on a timer; only DISCONNECT INPUT, END BROADCAST and a fresh GO LIVE do. Unproven candidate: Windows/Voicemeeter drops the capture device (e.g. an audio engine restart), Chrome ends the track, and nothing listens for that, so the button still reads DISCONNECT INPUT over silence. Also: the INPUT LEVEL meter hides on air and the device picker is locked on air. Owner chose to test the current behaviour first and handle it in its own session; candidate fixes are an INPUT LOST alarm with reconnect, an on-air input meter, and switching the input mid-show. Ask first: did the button still say DISCONNECT INPUT, and did DISCONNECT then CONNECT bring it back? **Update 2026-12-11: owner tested with the on-air INPUT LEVEL bar and it "seems ok"; one test, not proof, nothing built. Watch item.**
- **R2 bucket lifecycle rule (optional now)** — the accumulation is handled: `sweepOldObjects` runs after every END BROADCAST (see the restreamer section). A dashboard lifecycle rule would still be tidier, because it runs whether or not the restreamer ever starts, but it needs a Cloudflare **Admin Read & Write** token: the object-scoped token in `.env` is refused with `AccessDenied` on `PutBucketLifecycleConfiguration` (confirmed 2026-09-10). If one is ever set, delete `src/sink/r2sweep.mjs` and `sweepR2` in `src/index.mjs`.

---

## Docs

- `docs/superpowers/specs/` — design specs from brainstorming sessions
- `docs/superpowers/plans/` — implementation plans

Key specs on record:
- `2026-06-04-seo-optimization-design.md` — full SEO sweep spec (implemented)
- `2026-06-04-uxaudit-fixes-design.md` — 13-finding UX audit (implemented)
- `2026-06-13-quick-access-links-design.md` — clickable Music Archive release rows (implemented)
- `2026-07-18-guest-chat-upgrades-design.md` — radio chat emoji picker, reply, reactions, GIFs (implemented on `feat/chat-upgrades`)
- `2026-08-02-crowd-dance-glow-design.md` — dance-floor wander + the happy glow reaction (implemented on `feat/crowd-dance-glow`)
- `2026-08-02-crowd-roam-design.md` — replacing the crowd grid with a roaming region (implemented on `feat/crowd-roam`)
- `2026-10-11-host-deck-desync-design.md` — host file deck played a removed track and ignored every control; root cause, the five candidate fixes and the red-team rounds (implemented on `fix/host-deck-desync`)
- `2026-11-28-stage-acid-melt-background-design.md` — Acid Melt shader behind the Stage, motes back, crowd speed 40, one-line scrolling neon sign, 30s/min now-playing (implemented on `feat/stage-acid-melt`)
- `2026-11-29-stage-milkdrop-viz-design.md` — PsyViz alternating with Cosmic eye and Endless zoom (time-only feedback shaders) in the Stage circle; mockups in `docs/superpowers/mockups/2026-11-29-milkdrop-viz/` (implemented on `feat/stage-milkdrop-viz`)
- `2026-11-25-radio-schedule-design.md` — SCHEDULE tab, guest countdown before the gate, title pre-fill; decisions D1-D4 and 12 red-team cycles (Release 1, implemented on `feat/radio-schedule`). Release 2, SCHEDULE RUNNER (automatic start/end), is **built on `feat/radio-schedule-runner`, not merged**, pending the owner's database change and validations V-A1 to V-A9: `2026-11-25-radio-schedule-runner-design.md` + `plans/2026-11-25-radio-schedule-runner.md`; owner manual `mockups/2026-11-27-schedule-runner-manual/`. The original combined plan (`plans/2026-11-24-host-schedule-plan.md`, superseded) and the approved mockups (`docs/superpowers/mockups/2026-11-24-schedule/`, and the clickable host + listener journeys in `docs/superpowers/mockups/2026-11-25-schedule-journeys/index.html`) are kept for the record.

Owner manuals / recaps:
- `docs/RADIO-CAPACITY.md` — how many listeners the radio holds + how to raise it (Supabase anon sign-in cap). The answer to the "how many can I host" question.
- `docs/superpowers/recaps/2026-07-19-radio-capacity-recap.md` — capacity diagnosis + fix (shipped to prod, PR #7). Root cause = Supabase free-tier anon sign-in rate limit, NOT Cloudflare, NOT a code cap.
