# SunNir MVP — User-Test Observation Template

One entry per user session. Copy the block below for each session and fill it in.

> **Privacy note.** Do **not** record exact GPS coordinates. Use the neighbourhood or suburb label only (e.g. "Auckland CBD", "Ponsonby"). If the user names a very specific address, generalise it before recording.

---

## Fields (reference)

| Field | Notes |
|-------|-------|
| Test ID | Sequential, e.g. `UT-001`. |
| Date / time | Local time in `YYYY-MM-DD HH:MM NZST` (or the user's local tz — annotate). |
| Device / browser | e.g. `iPhone 14 / Safari 17`, `Pixel 7 / Chrome 120`, `MacBook / Chrome 120`. |
| Approximate user area | Suburb or neighbourhood label. **Not** exact GPS. |
| Radius selected | One of `2`, `5`, `10`, `20` km. |
| Category selected | One of `Any`, `Beaches`, `Parks`, `Walks`, `Viewpoints`, `Cafés`, `Shops`, `Hidden Gems`. |
| Backend state | One of `sunny_results`, `no_sunny_results`, `weather_unavailable`, `no_candidates`. |
| Candidate count | The `summary.candidateCount` from the response, or the total visible cards. |
| Top recommendation | The name of the first card shown (or "n/a" if none). |
| Did the user understand the recommendation? | `yes` / `partially` / `no` + 1-line why. |
| Did the user like the recommendation? | `yes` / `neutral` / `no` + 1-line why. |
| Did the user click **View on Google Maps**? | `yes` / `no`. |
| Main issue category | Exactly one of: `database_coverage`, `database_quality`, `place_lifecycle`, `ranking`, `weather`, `sunny_criteria`, `metadata`, `ui`, `geolocation`, `performance`, `none`. |
| Notes | Free text. Include verbatim user quotes if useful. Reference specific place `id`s if helpful (they are visible in the request/response, not in the UI). |

---

## Entry — copy this block per session

```
Test ID:                    UT-XXX
Date / time:                YYYY-MM-DD HH:MM NZST
Device / browser:
Approximate user area:      (suburb/neighbourhood — NOT exact GPS)

Radius selected:            _ km
Category selected:
Backend state:              (sunny_results | no_sunny_results | weather_unavailable | no_candidates)
Candidate count:
Top recommendation:

Did the user understand the recommendation?   (yes | partially | no)   —
Did the user like the recommendation?         (yes | neutral | no)     —
Did the user click "View on Google Maps"?     (yes | no)

Main issue category:        (database_coverage | database_quality | place_lifecycle |
                             ranking | weather | sunny_criteria | metadata | ui |
                             geolocation | performance | none)

Notes:
    -
```

---

## Guidance for classifying `Main issue category`

Pick a single primary category. If multiple apply, choose the one you would investigate first, and mention the others in **Notes**.

| Category | Use when… |
|----------|-----------|
| `database_coverage` | Reasonable areas / categories return `no_candidates` repeatedly. |
| `database_quality` | The curated content (short description, tags) is confusing, misleading, or thin. |
| `place_lifecycle` | A closed / renamed / nonexistent place is being returned. Consider removing at the source-JSON level. |
| `ranking` | The order of returned places feels wrong — worse places rank higher than obvious best matches. |
| `weather` | The weather line or numeric details contradict reality on-site. |
| `sunny_criteria` | Weather is technically correct but the sunny/not-sunny classification feels off (e.g. a mostly-clear day shows `no_sunny_results`). |
| `metadata` | Tags / category labels feel wrong or unhelpful, but rankings are otherwise fine. |
| `ui` | Layout, spacing, copy, colour, contrast, or interaction breaks (esp. on mobile). |
| `geolocation` | Location prompt, permission, retry, or accuracy issues on the device. |
| `performance` | Perceived slowness on first render or during filter changes. |
| `none` | No issue observed. |

---

## Rollup guidance (do NOT change product on one observation)

After collecting ≥5 sessions, look for **repeated** issue categories:

- ≥ 2 sessions of `database_coverage` in the same suburb → open a **coverage** ticket. Do **not** relax the ranking or add fake places.
- ≥ 2 sessions of `ranking` where the same real-world "best" place is ranked below a weaker one → open a **ranking investigation** ticket. Check server logs for `sunScore`, `distanceScore`, `normalizedCurationScore` for that request; do not adjust the 55 / 30 / 15 weights without a written proposal.
- ≥ 1 session of `place_lifecycle` on a specific `id` → correct the source JSONs (`data/sunnir_geocoded_mvp36_v0_4.json`, `scripts/sunnir_curated_metadata_mvp36_v0_4.json`) and regenerate with `node scripts/build_auckland_places_v0_4.mjs`. Follow the pattern used for `fern-coffee`.
- ≥ 2 sessions of `weather` or `sunny_criteria` → check OpenWeather quota + `getSunnyCriteriaFromEnv()` thresholds. Do not create curated-specific sunny thresholds.
- `ui` observations affecting mobile users → prioritise; MVP is mobile-first.
- `geolocation` observations tied to iOS Safari or Android Chrome → verify against Phase 6 §8 behaviour first before code changes.

---

## Do not collect

- Exact GPS coordinates (latitude / longitude).
- User full names, email addresses, or Clerk user IDs.
- Screenshots that include the browser address bar with query strings or geolocation data.
- Session tokens, cookies, or headers.

Aggregate observations only. Individual sensitive data must not enter this document or any linked ticket.
