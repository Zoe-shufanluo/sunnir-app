# SunNir MVP — QA Checklist

Developer-facing checklist for real-user MVP testing.

- **Baseline dataset**: 35 active places, 34 recommendable, `mibo-coffee` non-recommendable, `fern-coffee` absent.
- **Main endpoint**: `POST /api/recommend/curated`. Legacy `/api/recommend` still exists but is not called by the UI.
- **Ranking (server-side, immutable in Phase 8A)**: `finalScore = 0.55 * sunScore + 0.30 * distanceScore + 0.15 * normalizedCurationScore`.
- **How to run locally**: `npm run dev` → open `http://localhost:3000/`. Sign in with a test Clerk account.
- **Do NOT** file scoring or ranking changes based on a single observation. Route observations through the feedback map in section 8 first.

---

## A. Device / browser

Test on each row at least once before signing off a QA session.

| Row | Device / OS | Browser | Notes |
|-----|-------------|---------|-------|
| A1 | Desktop (Windows/macOS) | Chrome (latest) | Baseline |
| A2 | iPhone (iOS 17+) | Safari | Watch for geolocation prompt behaviour + card overflow |
| A3 | Android (recent) | Chrome | Confirm pill wrap + Sun Score badge stays visible |

For each row, walk through sections B–H below.

---

## B. Geolocation

| # | Check | Expected |
|---|-------|----------|
| B1 | Fresh visit, permission **granted** | Header shows `Located: {lat}, {lng}`; Find Sun button becomes enabled. |
| B2 | Permission **denied** | Amber banner "Location permission is required…" with **Retry location** button; Find Sun stays disabled; the API is **never** called. |
| B3 | Click **Retry location** after granting | Location updates without a full page reload; existing radius/category selections are preserved. |
| B4 | Airplane mode / GPS off | English error message, no fabricated Auckland coordinates ever sent to the API. |
| B5 | iOS Safari first-time prompt | System prompt appears; on grant, the app requests recommendations only once (not on every prompt tick). |

---

## C. Radius filters

For each option, verify the pill highlights and the next request uses the selected radius (visible in DevTools → Network → `curated` → request payload):

- [ ] 2 km
- [ ] 5 km (default)
- [ ] 10 km
- [ ] 20 km

Additionally:

- [ ] Changing radius while a request is in flight aborts the previous request (no stale results appear when the new one resolves).
- [ ] Radius pills wrap onto two rows on iPhone SE-class viewports (≤ 375 px).

---

## D. Category filters

Verify each label maps to the right API value (visible in the request payload) and that the pill row wraps on narrow phones.

| UI label | API value |
|----------|-----------|
| Any | `any` |
| Beaches | `beach` |
| Parks | `park` |
| Walks | `walk` |
| Viewpoints | `viewpoint` |
| Cafés | `cafe` |
| Shops | `shop` |
| Hidden Gems | `hidden_gem` |

- [ ] Selecting a category auto-refetches after the first search (no need to press Find Sun again).
- [ ] Filter changes while loading do not paint the old list under the new one.

---

## E. Backend states

Real weather cannot be forced. Do not manipulate scoring. Record whichever state is actually returned.

| State | Copy / behaviour to verify |
|-------|----------------------------|
| `sunny_results` | Header "Sunny spots for you". Up to **3** primary cards. If `primary < 3` and any fallback exists, a separate "Other nearby options" section with up to **2** fallback cards. No fallback is labelled as sunny. |
| `no_sunny_results` | Amber banner "No sunny spots found nearby right now." Section "Best nearby alternatives" with up to **3** fallback cards. Fallback is never called sunny. |
| `weather_unavailable` | Blue-grey banner "Weather data is temporarily unavailable for these places." **Retry** button visible. **No** Sun Score badges rendered. Wording never mentions "not sunny". |
| `no_candidates` | Amber banner "No matching places found within {radius} km." If a wider supported radius exists, an orange "Try {N} km instead" button. Clicking it updates the radius pill AND triggers a new request. When `radius = 20 km`, the neutral copy "Try another place type." appears instead. |

---

## F. Recommendation card content

For each rendered card, check all present:

- [ ] Name (wraps on narrow phones; Sun Score badge stays on-screen)
- [ ] Category label + distance + suburb (e.g. "Parks · 2.0 km · Parnell")
- [ ] Weather line — either "Clear · 22°C" (or similar) or italic "Weather unavailable"
- [ ] Sun Score badge (only when server sent a numeric `sunScore`; never a fake value)
- [ ] Short description (when available)
- [ ] 2–3 humanised tags (e.g. "Getting sun", "Scenic")
- [ ] **View on Google Maps** button — opens `googleMapsUrl` in a new tab (`target="_blank"` + `rel="noopener noreferrer"`)

**Must not appear** on any card: `finalScore`, `distanceScore`, `normalizedCurationScore`, `recommendationTier`, `priority`, `weatherReason`, raw OpenWeather IDs, provider names in body copy, place internal IDs. (The API DTO no longer ships these — a leak would indicate a regression.)

---

## G. Feedback / fallback

- [ ] From `no_candidates`, the "Try {N} km instead" button appears and, on click, updates the radius pill AND fires a new POST. It does not auto-widen.
- [ ] From `weather_unavailable`, the **Retry** button re-issues the same query.
- [ ] From an error banner (network/server error), **Try again** re-issues the same query.
- [ ] Changing radius or category during a loading state produces a single fresh result (no duplicate cards; no stale list flashing before the new one).
- [ ] Sign-in guard: if not signed in, clicking Find Sun redirects to `/sign-in` and returns to `/` after auth without duplicating a request.

---

## H. Security

- [ ] Client bundle contains **no** `OPENWEATHER_API_KEY`, `GOOGLE_MAPS_API_KEY`, `CLERK_SECRET_KEY`, or any `NEXT_PUBLIC_GOOGLE_*_API_KEY`. Grep the deployed `_next/static/**/*.js` for `AIzaSy` and provider key names — expect zero matches.
- [ ] Bad-request responses (`400`) show a user-safe message; server internals do not leak.
- [ ] `500 CONFIG_ERROR` (simulate by unsetting `OPENWEATHER_API_KEY` on a preview) shows a generic "temporarily unavailable" message. The words `OPENWEATHER` / `API_KEY` never appear client-side.
- [ ] Rate limiting: rapidly re-fire the search (change filter × ~15 in <60 s). Eventually a request returns `429 RATE_LIMITED`; the client shows "Too many requests. Please wait a moment and try again." `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` appear on the response. Waiting past the window unblocks the next request.
- [ ] Google Places API (New) is **not** called from any browser request; the network tab should contain only calls to `/api/recommend/curated` and (server-side) OpenWeather.

---

## Manual QA scenarios

Run each from Auckland CBD (`-36.8485, 174.7633`) unless otherwise noted. Record the **actual** state returned; do not require any specific state. Real weather varies.

| ID | Radius | Category | Notes | State returned | Candidate count | Top result id | Pass / issues |
|----|--------|----------|-------|-----------------|-----------------|---------------|---------------|
| S-A | 5 km | Any | Baseline mixed query | | | | |
| S-B | 5 km | Park | Category filter reaches getCuratedCandidates | | | | |
| S-C | 2 km | Beach | Expected `no_candidates` at MVP data density; verify "Try 5 km instead" button | | | | |
| S-D | 2 km | Hidden Gem | Verify sparse-category presentation | | | | |
| S-E | 20 km | Shop | Deliberately sparse category at max radius; verify the neutral "Try another place type." fallback if empty | | | | |

If a scenario returns `no_candidates`, follow the button UX (section G) and record the state of the subsequent widened request as well.

---

## Feedback routing

Do not change the product from a single observation. Group observations first, then route:

| Symptom | First investigation |
|---------|---------------------|
| `no_candidates` frequently (esp. in inhabited suburbs) | **database coverage** — is the curated set missing places in this suburb / category? |
| Places appear but the order feels wrong or "worse" places rank higher | **ranking** — inspect finalScore inputs (sunScore, distanceScore, normalizedCurationScore) in server logs |
| Right places surfaced but users don't know which to pick | **metadata / card UX** — is the short description present? Are tags meaningful? Is Sun Score clear? |
| Weather description or Sun Score contradicts reality | **weather provider / sunny criteria** — check OpenWeather response; consider whether the shared `getSunnyCriteriaFromEnv()` thresholds need tuning |
| A place is closed, renamed, or nonexistent | **dataset lifecycle** — remove or update at the source-JSON level, then regenerate (`node scripts/build_auckland_places_v0_4.mjs`). See future lifecycle TODO in the generated header. |
| Slow first render on a phone | **performance** — server logs will show `curated.request.completed` timings; check `weatherTookMs` |
| Cannot find location / repeated denial | **geolocation** — reproduce on the same device/browser before changing code |

If none of the above fits, use `none` and add a note.

---

## Sign-off criteria

Before promoting the build:

- [ ] All rows in sections A–H completed on all three device rows.
- [ ] All five scenarios run at least once; observed state recorded.
- [ ] `node scripts/validate_phase5_api.mjs`, `node scripts/validate_phase6_ui.mjs`, `node scripts/validate_phase7_release.mjs`, `node scripts/validate_fern_coffee_removal.mjs`, and `npm run build` all pass locally.
- [ ] No client-side secret leakage observed.
- [ ] Feedback observations logged in `docs/MVP_USER_TEST_TEMPLATE.md` (one entry per user).
