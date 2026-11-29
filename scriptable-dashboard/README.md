# Personal Dashboard

Personal iPhone dashboard for Scriptable. Paste the complete `main.js` into the device script for direct use. Calendar and weather refresh on widget runs. Install source updates by replacing the script with the new complete version.

## Architecture
- `loader.js` — tiny one-time Scriptable loader.
- `main.js` — remotely updated dashboard implementation.
- Personal settings stay in the local Scriptable loader via `globalThis.ORE_DASH_CONFIG`.
- The public repository must not contain secrets, private API keys, or personal financial data.

The loader fetches `main.js` on each Scriptable run and caches the last successfully executed version. If GitHub or network loading fails, it falls back to that last-good cache.

Remote main:
`https://raw.githubusercontent.com/48wr9f4wgp-lab/personal-dashboard/main/scriptable-dashboard/main.js`

## Current release

- Dashboard: `1.90-github`
- Loader: `1.7`
- Target layouts: Medium (calendar first) and Large (weather overview)
- Preserve local `ORE_DASH_CONFIG` when updating the loader. Do not copy personal settings into this repository.

### v1.90

If a run crosses midnight, reload the new day's Calendar ranges once. Reuse the location and weather requests, recompute the forecast from the dated daily values, and exclude yesterday’s cached forecast. Check the weather age again at display time. Request the next refresh by the earliest event boundary, midnight, forecast expiry or configured interval. The actual Home Screen refresh time is decided by iOS.

### v1.89

An older weather response with missing daily values or an unsuccessful cache write now defers to a newer valid forecast for the same location. Repeated identical forecasts skip the cache write while preserving live status. A correction at the same provider timestamp is still saved. Deadline titles retain years and date ranges, and explicit phrases such as 締切日なし and 期限の設定なし stay in the ordinary agenda.

### v1.88

Forecast and city lookup start together after a live fix. A missing city name permits reuse of an eligible forecast from the same rounded GPS cell, including v1.87 entries. Known conflicting city names and GPS/fallback changes remain distinct. The default refresh request is five minutes, with earlier event and deadline boundaries preserved. iOS schedules the actual update. Deadline classification handles common Japanese spellings and ignores explicit no-deadline phrases.

### v1.87

The same main.js can be pasted directly into Scriptable. Direct execution has no code-source warning and fetches no code from GitHub. A home widget allows a live location fix up to six seconds in direct mode, with one retry after transient rejection or invalid coordinates. The city lookup has a separate time allowance. Without an explicitly configured backup location, a failed fix leaves weather unavailable. Deadlines are read only through the displayed date range or an earlier configured search limit.

### v1.86 and Loader 1.7

Upcoming deadlines take priority over elapsed deadlines. Large shows creation time alongside warnings. Each available forecast temperature is shown independently. Loader 1.7 preserves the prior cached release during migration and recognizes completed runs after cleanup failure.

### v1.85 and Loader 1.6

- Dashboard updates arrive on the next successful fetch by the installed loader. Loader 1.6 is a separate one-time device update. Preserve the entire local configuration above the loader.
- Both sizes retain their agenda-first information and existing row limits. The Large agenda shows its display time when its status line is free. Today's and future Calendar failures are distinguished in Large. Events are validated and deduplicated per calendar occurrence before the visible rows are selected. Course dates and explicitly unknown deadline times survive formatting.
- Partially missing forecasts keep the other valid days. Current and daily Celsius units are checked when supplied. Weather times use the provider offset, and overnight rain labels use the appropriate date. Local cache reads and writes both require a complete six-day bundle. Independent scoped model files prevent a delayed older model from overwriting a newer file. The previous single-file cache remains readable under the same location, freshness and integrity checks.
- Loader 1.6 reserves recovery time, rejects late results and keeps two release-numbered render-confirmed generations. Use a higher version for a forward rollback. Existing cache files remain recovery candidates. If the last widget run left an interruption marker for the same size, the next run after its 15s budget can finish with a dated status before starting a request. The following run resumes normal data acquisition.
- Timer registration failure skips the unbounded operation. A suspended timer and request in the first interrupted run still depend on another iOS invocation. Simulated recovery does not guarantee OS scheduling or initial timeline commitment.

## Release history

### v1.84: isolate stalled data reads and harden Loader startup
- Calendar queries have independent await bounds (3s widget / 5s preview), preserving successful weather and other Calendar sections. The position pipeline has an outer 4.3s/6.3s bound, with widget GPS/geocoding capped at 2.5s/1.5s. Weather has an outer 5.5s/9.7s bound and retains the previous-data fallback; a losing request cannot retry or write after its guard expires. If Timer cannot be installed, skip the unbounded operation and disclose missing data. These are JS wait bounds, not native cancellation or guaranteed OS time limits.
- Loader v1.5 sets a small initial safety widget before storage or network work, then stages a single candidate and checks its render receipt before final publication. Download and candidate execution have separate bounds and share a 15s widget / 22s preview budget. Manual preview presentation occurs after preparation, outside the acquisition budget. Late candidate publication is ignored. Legacy cached code can be staged; a prior version may not contain the new internal guards.
- Storage initialization/read failures do not prevent network rendering. Code cache uses verified temporary writes and move, with a separate previous slot if an earlier valid-format cache exists. No claim of native atomicity or survival of OS termination. No private settings, location permissions or Calendar records are changed.
- Existing Loader v1.4 can run main v1.84 unchanged; full startup protection requires replacing ONLY the device-local loader body with repository Loader v1.5, preserving ORE_DASH_CONFIG. Do not delete the local cache or reinstall Scriptable. New and old native preview/widget contexts require device checks. A safety widget is best effort; iOS may kill the extension before committing a timeline.
- Normal layout, display counts, deadline and event semantics, weather provider, and weather cache policy remain unchanged. The new startup-resilience suite uses synthetic hangs, storage faults and receipt failures; it cannot reproduce OS resource termination or actual native Timer behavior.

### v1.83: bounded weather recovery without fabricated freshness
- Weather requests use a 4-second native idle timeout plus a 4.5-second await bound when Timer is available. Retry at most once after 250ms for transient failures. A still-running request that hits the wall bound does not overlap with a retry. Timer-unavailable runs retain the native timeout; this is not an iOS execution-time guarantee.
- HTTP 429 and non-transient 4xx responses are not retried immediately. Retry-After on a retryable HTTP response also suppresses the immediate retry. Safe diagnostics separate HTTP/status, rate limit, network, timeout, invalid JSON, provider error, invalid data and invalid/stale time; raw provider bodies, URLs and precise coordinates are not logged by the new [weather-fetch] line.
- Only valid current weather with a complete six-day bundle seeds local last-good data. Storage is in FileManager.local().documentsDirectory()/ore-dashboard-weather/last-good-v1.json, separate from the Loader code cache and private settings. A verified temporary file is moved into place; write/move/read failures cannot break the live weather path. No iCloud or additional remote service is used.
- Cache is an outage fallback, never an excuse to skip a live request. Source/model age AND saved age must be at most 90 minutes, provider-local dates must still match, and the requested rounded 0.01-degree coordinate cell, place name, and current/fallback mode must all match. Different locations, a changed fallback mode, midnight rollover, corrupt/unknown schema, future save time and stale payloads fail closed. The new code cannot recover historical weather until one successful new-version run has seeded the file.
- Reused weather visibly says '天気 前回 HH:mm推定' and '前回降水'. Cache reads never rewrite source time or savedAt. Compact Medium preserves code/data warnings; if they occupy the usual timestamp area, its forecast area shows the previous-data timestamp instead of an unlabeled cached forecast.
- Fresh network recovery removes the previous-data labels. A usable live partial payload is shown as partial, not mixed with a different old bundle, and does not overwrite a complete cache.
- Calendar/expiry semantics, GPS behavior, row widths/heights, schedule/deadline counts, icon mappings, private configuration and Loader bytes are unchanged. Only weather handling and cached-weather labels/colors change. Offline tests do not establish native iPhone fitting, automatic widget refresh, storage sharing across native contexts or the cause of the reported outage.

### v1.82: location clarity and standalone unknown-time dates
- Large forecast headings allocate explicit zero-padding columns to the city, fallback marker and rain probability. City text receives at least 80pt in the supported forecast widths; the optional '週間天気' caption yields before those fields. Full city text remains stored; unusually long names may still use native ellipsis.
- When fallback coordinates are used, the top header also says '代替地点の天気'. The forecast retains its independent '〈代替地点〉' marker. Valid GPS with unresolved geocoding is not relabeled fallback.
- A separate '[location]' diagnostic logs only source, GPS stage and geocoding stage outcomes. It does not include city, coordinates, settings or native error strings, and does not claim every rejection is a permission denial. Existing weather diagnostic logging is unchanged.
- Explicit time-unannounced entries display their absolute date even after a same-day event. Their time remains '未定' and their original status remains in the title. Known-time day grouping remains unchanged in both sizes.
- Preserve data requests, timeouts, counts, deadlines, 44pt clock columns, Medium renderer, Large height allocation and Loader. No private Calendar records or device settings are touched.
- Offline acceptance adds 107 cases across widths, modes, failures, stage logging and same-day groups. Native iPhone glyph fitting and the actual cause of a particular fallback still require device evidence.

### v1.81: repair the display audit findings
- Explicit unannounced start-time markers display `未定`, never an invented `00:00` or ongoing state. A true midnight event remains timed. Today's placeholder remains visible for that day; Calendar records are never edited.
- Ongoing timed events display `開催中` with the recorded end clock and `まで`. Original start dates and a later end date remain visible when relevant; the title no longer begins with a misleading bare `終了`.
- Explicit internal deadline markers receive `内部目標` and a target countdown, while application deadlines receive `申込締切`. Neither label claims completion or changes the stored time.
- Large moves the weather city into the weather card and labels fallback coordinates with a separately protected `〈代替地点〉` marker. Weather errors show it in the weather pane. Actual coordinates, local configuration and Medium's compact location layout are unchanged.
- Large uses fixed-height one/two-line labels and redistributes remaining space to long agenda titles and row spacing, with a visible gap between deadlines and schedules. Narrow layouts retain complete 44pt clock columns. The selected design caps are 311/338/354/382pt by screen-width tier; these are not native frame measurements.
- Up to six schedules, two deadlines and six forecast days remain. In a dense narrow layout, not every long title can receive two lines: native ellipsis is still the bounded fallback. Large date size, red/blue forecast temperatures, Medium dimensions and Loader 1.4 are preserved.
- Offline display cases use synthetic events and locations. They check explicit/ambiguous time markers, internal/external deadlines, location disclosure, Light/Dark and four widths. No user screenshots, Calendar contents or private settings are committed. Real iPhone glyph fitting and iOS refresh timing still require device confirmation.

### v1.80: preserve the target session in Medium deadlines
- Only the Medium deadline title formatter changes; the Medium/Large renderers, row widths/heights, deadline times, data selection, Loader and device configuration are unchanged.
- For the explicit template '<course>: 受講申込期限 (<dated session>回)', display '<dated session>回 申込〆 <course>'. The original course name and date text are retained. The session/action precedes the course so a very long name cannot push the session off the row.
- Leading condition/status tags remain first. Timed deadlines retain their existing time column and elapsed deadlines retain the leading 【締切経過】 warning. All-day entries never gain a guessed clock time.
- Ambiguous dates, multiple sessions, extra conditions/suffixes and other deadline types stay on the original unabridged path. No general replacement or character-count truncation is applied.
- Existing 425-case regression suite is unchanged. A separate 59-case focused suite checks exact formatters, preservation/fallback cases and hash-guards the two renderers and Loader.
- Native iPhone fitting is still required for the new text. Small screens/very long names can still use native ellipsis after the session and action; no zero-truncation claim is made.

### v1.79: semantic audit repairs
- Timed deadlines retain the Calendar entry's start time and explicit all-day flag. The exact time is shown, with a distinct elapsed state. All-day entries never gain an invented time; no submission/completion state is inferred.
- Same-day deadline/start/end transitions crossed while requests are outstanding are evaluated at render time, while the existing midnight day snapshot is retained.
- Ongoing timed entries show their end time with an explicit end label. Overnight entries retain the original start date, and multi-day all-day entries show their stored date span. An explicit timed flag is not reclassified as all-day merely because duration is 24 hours.
- Both widget sizes preserve postponed/status/class/year information and unknown suffixes before native title ellipsis.
- GPS and reverse geocoding have separate 4,000ms/2,000ms await bounds using Scriptable Timer. Independent Calendar reads start first. Late location responses do not mutate the completed view; the native request itself is not cancellable here.
- Valid coordinates with unavailable geocoding display '現在地・地名不明', never an unrelated fallback city's name. Invalid fallback coordinates do not trigger a weather request.
- Medium shows the weather model timestamp rather than implying render age is weather age. In compact mode (<=320pt), the model timestamp takes priority over today's daily rain probability; the regular Medium retains both.
- Medium uses the same semantic weather colors as Large. Unknown current day/night uses a neutral icon and disclosure; daily forecasts remain daily summaries.
- Request the next refresh at an approaching timed deadline or schedule boundary, without promising iOS will honor that time.
- Preserve two-card Large layout, 44pt time columns, 6 schedules/2 deadlines/6 forecasts, Medium geometry, Loader v1.4 and local configuration.
- Local offline suite: 425 cases pass; the same acceptance suite rejects the old v1.78 behavior in 78 conditions. These are conditions, not separate bug counts. Native text fitting and Timer behavior still require iPhone verification.

### Large v1.78: device-evidence layout repair
- Keep the v1.77 header, two backgrounds and 6 schedules / 2 deadlines / 6 forecast days.
- Time columns are 44pt with 10pt monospaced HH:mm and explicit zero padding. Dates retain 38pt. Titles, not times, may use native ellipsis.
- Deadline text has an explicit trailing spacer to align with the leading content edge. Two-line titles are retained.
- With zero/one deadline, row height is 23/21pt, with 4pt section spacing and 6pt card gaps. Two-deadline geometry retains the prior 354pt design maximum.
- Structural tests catch the v1.77 time-column and missing-leading-alignment regressions. They do not simulate native iOS truncation.
- iPhone screenshot confirmation is required; do not mark native clipping fixed from Node/CI tests alone.

### Large v1.77: two-card overview
- Natural month/day headline and full weekday, with the city and model timestamp retained.
- Weather name and icon stay prominent; temperature is supporting information beneath.
- One agenda card contains up to two deadlines first, then six schedule entries. A second card holds six forecast days.
- Deadline dates are absolute (with weekday); the right side shows today/tomorrow/countdown once, never two identical relative labels.
- Schedule weight follows timing, not sport. Known K-1 WGP abbreviations retain year, class and status. Large no longer cuts titles at 28 characters before native layout.
- Weekly temperatures use 10pt type. Long deadline titles still allow two lines.
- The 354pt maximum content budget is a design estimate, not proof of native iOS text fit. Test two long deadlines, six schedules and Light/Dark on iPhone before visual sign-off.
- Medium, data fetching/validation, Calendar selection, loader and local configuration are unchanged.

### Reliability changes

- Medium calendar and weather failures stay visible alongside the code-source warning. A calendar warning takes one existing row, keeping the 141pt/155pt layout budget.
- Missing daily rain probability is labeled unknown instead of showing a placeholder percentage.
- The configured anniversary appears on its actual day; matching all-day Calendar entries are not repeated.
- Calendar queries use one day snapshot if loading crosses midnight, and request an immediate refresh afterward. iOS decides the actual refresh time.
- Deadline cleanup only removes complete matching date tokens.
- Loader 1.4 requires a render-completion receipt before saving a newly downloaded version. Empty or incomplete downloads cannot replace the last-good cache. Cache read or storage failures have a visible recovery path.

## Updating safely

1. Merge a tested dashboard change through a pull request. Verify the main-branch workflow and the public raw file.
2. For Loader 1.6, retain the device's existing personal configuration and replace the loader body once. Main 1.85 can run with the installed Loader 1.5 while this is pending.
3. Run the original script online. On the home widget, check that the schedule display timestamp changes across native refreshes. Test an offline run after an online run has supplied eligible cache data; the weather model time should stay unchanged when the same bundle is reused.
4. Review the official upstream release before updating a pinned GitHub action commit.

Changing this repository's `main.js` on the main branch changes the code fetched by installed loaders on their next run. A branch or local candidate alone does not update the iPhone.

## Verification

Run from the repository root:

```sh
node scriptable-dashboard/tests/regression.cjs
node scriptable-dashboard/tests/medium-deadline-title.cjs
node scriptable-dashboard/tests/display-audit.cjs
node scriptable-dashboard/tests/location-disclosure.cjs
node scriptable-dashboard/tests/weather-recovery.cjs
node scriptable-dashboard/tests/startup-resilience.cjs
node scriptable-dashboard/tests/reliability.cjs
```

The tests use synthetic weather, location, Calendar and filesystem data, without contacting services or reading personal records. They cover both layouts, light/dark source warnings, calendar/date boundaries, loader recovery and render-completion checks. A JSON result is written to `scriptable-dashboard/tests/test-results.json` and is not committed.

These are offline Scriptable API mocks. They do not establish native iOS text clipping, permission behavior, real weather accuracy, or widget refresh timing. No dependency install is needed.

API references: [CalendarEvent](https://docs.scriptable.app/calendarevent/), [ListWidget](https://docs.scriptable.app/listwidget/)
