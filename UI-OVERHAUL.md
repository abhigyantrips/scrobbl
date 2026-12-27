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
- [ ] Remove hardcoded personal references from Settings (`abhi.now`, `consume.abhi.now`, `Asia/Kolkata` fallback/placeholder). Default timezone suggestion to browser timezone and generalize API/token placeholders and snippet titles.
- [ ] Respect user/browser locale (or configurable date/time format) instead of hardcoding `en-GB` everywhere.
- [ ] Standardize app name casing to **`Scrobbl`** across `<title>`, manifest, login, dialogs, and copy.
- [ ] Tighten visual/typographic identity: replace cursive handwritten wordmark with a clean geometric/grotesk mark (or cohesive wordmark), and reduce competing font personalities (align `h1` + UI + mono cleanly).
- [ ] Replace Overview's personal-bio `<h1>{displayName}</h1>` header with a proper workspace heading (`Overview` + active window summary).
- [ ] Fix Edit Metadata modal showing `"Page count"` for Movies and Games (only show `Page count` for Books, and `Runtime` only where applicable).
- [ ] Swap the Login button's external-link arrow (`↗`) for a standard forward arrow (`→`) or clean label.
- [ ] Replace the oversized 72px `DesertIcon` empty state with compact, contextual empty states (appropriate icon per section, tighter padding inside small cards).
- [ ] Tighten secondary typography scale (`text-xs` for badges, timestamps, and metadata captions so primary titles and metrics pop).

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
- [ ] Split Settings into the 5 sectioned views with sub-navigation (`/settings`, `/settings/integrations`, `/settings/api`, `/settings/visibility`, `/settings/data` or tab-backed routes).
- [ ] Fold `/settings/ignored` into **Visibility & Rules** (keep redirect from old route if needed).
- [ ] Move Epic Games connection instructions & code paste flow into a clean guided 2-step modal.
- [ ] Rewrite raw sync feedback (`baselined`, `coalesced`) into plain-English summaries (e.g. `"Synced · 2 new sessions (+1h 15m)"`).
- [ ] Add actionable setup hints on Metadata Provider cards when keys are missing.
- [ ] Add an **Instance Info** summary card in **Data & System** (app version, DB counts, scheduler status).

---

## Phase 4: Library View, Overview & Diary Refinements

Give tracked titles a proper home and remove dashboard redundancy.

### Tasks — Phase 4
- [ ] Add top-level **Library** view (`/library`) to browse, search, filter (by kind, source, ignored), and sort (last logged, total time, rating, title) all tracked items—including synced Steam/Epic games with zero recent sessions.
- [ ] Make Overview KPI strip cells interactive drill-downs (clicking Movies/TV/Anime/Games/Books opens filtered Diary/Library; clicking Music opens Music).
- [ ] Replace Overview's redundant `Recently Watched & Read` poster card with an **In Progress / Recently Active** card (with quick `+1` / log triggers) or a media-type breakdown.
- [ ] Compress Diary's filter card into a single toolbar row (kind filter, search, date range, and a **Tags** popover/combobox instead of dumping all tags inline; show active filters as removable chips).
- [ ] Replace hover-only Edit/Delete + shifting inline confirmation in Diary and Item History with a crisp `⋯` row action menu + clean delete confirmation.
- [ ] Make tags clickable on Item Detail history rows (linking into filtered Diary).

---

## Phase 5: Music Parity, Command Palette & Interaction Polish

Bring every remaining interaction up to the same standard.

### Tasks — Phase 5
- [ ] Align Music's `Recent Listens` day list with `DiaryLedger`'s compact visual rhythm.
- [ ] Add search/filtering to Music and make Top Artists / Top Albums / Top Tracks clickable to filter listens (plus consistent rank numbers & subtle proportion bars across all three cards).
- [ ] Separate `⌘K` from `n`: keep `n` for direct Quick Log, and build a lightweight `⌘K` Command / Jump Palette (search Library titles, navigate views, trigger Quick Log or manual sync).
- [ ] Replace Quick Log's raw `<input type="date">` with the custom Calendar popover component.
- [ ] Support `0.5` rating steps in the Quick Log UI (or align validation and UI cleanly).
- [ ] Replace plain `"Loading…"` strings across routes with layout-matched Skeleton states.
- [ ] Add a global toast notification stack for saves, syncs, imports, token actions, and errors instead of static inline `<p>` feedback.
