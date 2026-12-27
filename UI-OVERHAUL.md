# Scrobbl — UI/UX & Navigation Overhaul

> Goal: Evolve `scrobbl` from a personal side-project into a calm, dependable, self-hostable media tracking & scrobbling app—sharing the clean structural DNA of [`annu`](https://github.com/abhigyantrips/annu) while tailored to `scrobbl`'s daily logging, live presence, and background integrations.

---

## Guiding Principles

1. **Self-host first, zero personal fingerprints**: No hardcoded domains (`abhi.now`), hardcoded timezones (`Asia/Kolkata`), or personal-bio home headers. Every screen should make sense on any fresh Docker install.
2. **One shell across desktop and mobile**: Adopt `annu`'s left sidebar + topbar shell so desktop and mobile share the same mental model, nav hierarchy, and footer utilities.
3. **Calm operational confidence**: Quiet when healthy, clear when attention is needed (sync failures, reconnect prompts, unconfigured metadata providers, instance summary).
4. **Consistent craft across every screen**: Match the polish of `DiaryLedger` across Music, Library, Item Detail, Settings, and modals—no raw browser date inputs, plain `"Loading…"` flashes, or dead lists.

---

## Phase 1: App Shell & Navigation (`annu` Adoption + Scrobbl Additions)

### Baseline adopted from `annu`
- Persistent left `<Sidebar collapsible="icon">` on desktop (`222px`, `190px` under `1150px`), collapsing to a left-side sheet drawer on mobile (`<768px`).
- Same surface tokens (`--sidebar`, `--sidebar-accent`), `40px` icon + label nav items, `3px` left active accent bar (`aria-current="page"`), and icon-mode tooltips.
- Slim sticky `.topbar` (`70px` desktop, compact mobile) inside `.main-area`:
  - **Mobile left**: `SidebarTrigger` + brand mark.
  - **Desktop left**: `SidebarTrigger` (collapse/expand to icon rail).
  - **Right**: global utilities (`ThemeToggle` + primary actions).
- `Settings` and `Sign Out` moved into `SidebarFooter` across both desktop and mobile (removing Sign Out from Settings' "Danger Zone").

### Additions on top of `annu` for `scrobbl`
1. **Topbar global actions**: Primary `+ Log` button (with `n` hint on desktop) and a compact `Search` (`⌘K`) trigger in the topbar right cluster. Remove duplicate page-level `"Log entry"` buttons (e.g. Diary header) and replace the floating mobile FAB with a compact `+ Log` button in the mobile topbar so nothing overlaps page content.
2. **Persistent `Now Playing` in `SidebarFooter`**: Promote the existing sidebar `NowPlayingStrip` to the unified `AppSidebar` so live music and Steam presence stay visible on *every* screen (and collapse cleanly to a pulsing status icon + tooltip in icon-rail mode). Remove the Overview-only desktop `NowPlayingStrip`.
3. **Quiet sync/provider health indicator**: Show a small status dot/badge on `Settings` in `SidebarFooter` (with tooltip) *only* when a game sync has an error / needs reconnect, or when metadata providers are unconfigured—zero clutter when everything is healthy.
4. **Composed `Sign Out` footer button**: Keep `Sign Out` as a neutral muted sidebar item (subtle warning/destructive hover) rather than a permanent yellow banner, keeping the confirmation dialog.
5. **Stateful navigation & smart back links**: Sync `range` (Overview, Music) and filter state (Diary) to URL search params so browser Back and reloads preserve context. Replace hardcoded `"Back to Diary"` on `/item/$id` with history-aware back navigation / breadcrumbs.

### Tasks — Phase 1
- [x] Replace `NavHeader` + `MobileSidebar` with a unified `AppSidebar` + `AppTopbar` shell matching `annu`'s desktop/mobile layout.
- [x] Wire desktop icon-rail collapse (`SidebarTrigger` in topbar + icon-mode CSS & tooltips).
- [x] Move primary `+ Log` button into the unified topbar (desktop + compact mobile) and remove duplicate Diary header button and mobile floating FAB.
- [x] Promote `NowPlayingStrip` into `AppSidebar` footer (with compact collapsed state) and remove the Overview-only strip.
- [x] Add subtle attention dot/tooltip on `Settings` nav item when sync errors, reconnects, or missing provider keys exist.
- [x] Restyle `Sign Out` in `SidebarFooter` to neutral default + subtle destructive hover, and remove the "Danger Zone" card from Settings.
- [x] Persist `range` (Overview, Music) and Diary filters (`kind`, `tag`, `q`, `from`, `to`) in URL search params.
- [x] Make `/item/$id` back navigation context-aware (return to previous view / Library / Diary instead of hardcoded `"Back to Diary"`).

---

## Phase 2: Brand, De-Personalizing & Quick Polish Wins

Eliminate every "personal side-project" tell and half-baked detail across existing screens.

### Tasks — Phase 2
- [x] Remove hardcoded personal references from Settings (`abhi.now`, `consume.abhi.now`, `Asia/Kolkata` fallback/placeholder). Default timezone suggestion to browser timezone and generalize API/token placeholders and snippet titles.
- [x] Respect user/browser locale instead of hardcoding `en-GB` everywhere.
- [x] Standardize app name casing to **`Scrobbl`** across `<title>`, manifest, login, dialogs, and copy.
- [x] Tighten visual/typographic identity: keep the cursive `Scrobbl.` logo as the brand mark, and align page headings (`h1`) to crisp `Inter` so the logo stands out cleanly without competing serif headers.
- [x] Replace Overview's personal-bio `<h1>{displayName}</h1>` header with a proper workspace heading (`Overview` + active window summary).
- [x] Fix Edit Metadata modal showing `"Page count"` for Movies and Games (only show `Page count` for Books, and `Runtime` only where applicable).
- [x] Remove the external-link arrow (`↗`) from the Login button.
- [x] Tighten secondary typography scale (`text-xs` for badges and metadata chips so primary titles and metrics pop).
- [ ] *(Deferred by choice)* Keep the desert empty state icon for now; revisit contextual empty states later if desired.

---

## Phase 3: Settings Overhaul & Operational Confidence

Break the 1,100-line single-scroll Settings page into a structured two-column Settings layout (left sub-nav on desktop, tabs/select on mobile) and improve admin feedback.

### Proposed Settings Sections
1. **General** — Display name, ListenBrainz username, bio/tagline, timezone, date/time format preference.
2. **Integrations & Sync** — Steam, Epic Games (move 2-step auth code flow into a guided modal), and Metadata Providers (TMDB, IGDB, AniList, Open Library) with clear setup hints for missing env vars.
3. **API & Scrobbling** — Scoped tokens + generic self-hoster setup snippets (ListenBrainz, Read API, Feeds).
4. **Visibility & Rules** — Fold `"Hide ignored items"` toggle and the `/settings/ignored` manager into one coherent section (no stray orphan sub-route).
5. **Data & System** — Spotify Extended Streaming History import, Full JSON backup export, and an **Instance Info** card (version, tracked item/log/scrobble counts, background scheduler status).

### Tasks — Phase 3
- [x] Split Settings into the 5 sectioned views with horizontal top tabs (`?tab=integrations|api|visibility|data|general`).
- [x] Fold `/settings/ignored` into **Visibility** (with automatic redirect from `/settings/ignored` to `/settings?tab=visibility`).
- [x] Move Epic Games connection instructions & code paste flow into a clean guided 2-step modal.
- [x] Rewrite raw sync feedback (`baselined`, `coalesced`) into plain-English summaries (e.g. `"Synced · 2 new sessions, +1h 15m"`).
- [x] Add actionable setup hints on Metadata Provider cards when keys are missing.
- [x] Add an **Instance Status** summary card in **Data & System** (app version, DB counts, scheduler status).

---

## Phase 4: Per-Media Library Views, Overview & Diary Refinements

Give every media type its own explorable library + journaled notes view, let users toggle which libraries appear in the sidebar, and remove dashboard redundancy.

### Tasks — Phase 4
- [x] Add per-media **Library** views (`/library/movies`, `/library/tv`, `/library/anime`, `/library/games`, `/library/books`) backed by `GET /api/v1/library/:kind`, designed as a clean poster-first visual history (ordered by recency, compact caption with title/year + key metric, search/sort/tag filter, optional list view), with journaled notes clearly highlighted inside each title's Item Detail history.
- [x] Add a **"Libraries"** section in `AppSidebar` and a **"Sidebar Libraries"** toggle card in **Settings → Visibility** so self-hosters can hide media types they don't track.
- [x] Make Overview KPI strip cells interactive drill-downs into each media library (`/library/*` and `/music`).
- [x] Replace Overview's redundant `Recently Watched & Read` poster card with a **Quick Continue** card (recently active titles with one-click `+ Log`).
- [x] Compress Diary's filter card into a compact toolbar with a **Tags** popover (instead of dumping all tags inline) and removable active tag chips.
- [x] Replace hover-only Edit/Delete + shifting inline confirmation in Diary and Item History with a crisp `⋯` row action menu + shadcn delete confirmation dialog.
- [x] Make tags clickable on Item Detail history rows (linking into filtered Diary).

---

## Phase 5: Music Parity, Command Palette & Interaction Polish

Bring every remaining interaction up to the same standard.

### Tasks — Phase 5
- [x] Align Music's `Recent Listens` day list with `DiaryLedger`'s compact visual rhythm.
- [x] Add search/filtering to Music and make Top Artists / Top Albums / Top Tracks clickable to filter listens (plus consistent rank numbers & subtle proportion bars across all three cards).
- [ ] Separate `⌘K` from `n`: keep `n` for direct Quick Log, and build a lightweight `⌘K` Command / Jump Palette (search Library titles, navigate views, trigger Quick Log or manual sync).
- [x] Replace Quick Log's raw `<input type="date">` with the custom Calendar popover component.
- [x] Support `0.5` rating steps in the Quick Log UI (or align validation and UI cleanly).
- [x] Replace plain `"Loading…"` strings across routes with layout-matched Skeleton states.
- [ ] Add a global toast notification stack for saves, syncs, imports, token actions, and errors instead of static inline `<p>` feedback.
