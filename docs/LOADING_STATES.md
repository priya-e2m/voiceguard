# Loading states and layout stability

## What changed

- Added one fixed 3px progress bar at the app root. It waits 150 ms before appearing, supports overlapping requests, shows a slow-request message after 5 seconds, and ends with a 30 second safety timeout. Completed and failed requests are announced accessibly; errors color the bar red. Reduced-motion users get a static-width, opacity-only indicator.
- Connected the bar to API/auth calls, TanStack Query, route changes, long review and rewrite actions, and ingestion status.
- Removed in-flow “Updating…” labels and skeleton shimmer. Existing content now stays in place while background refreshes run, and skeletons render immediately for initially loading screens.
- Reserved space for save status and small metric labels, removed entrance animations that changed layout, and made settings notifications fixed overlays.
- Added font preloads for the two local variable fonts to reduce the fallback-font interval.
- Added a build-time guard for the global progress bar and flat skeleton styles.

## Layout shift measurements

The repository does not have a browser automation dependency installed. Playwright installation was rejected by the command approval gate, so these route-level CLS measurements have not been collected. The table is intentionally left unmeasured rather than reporting estimates as results.

| Route / view | CLS before | CLS after | Status |
| --- | ---: | ---: | --- |
| Home / landing | Not measured | Not measured | Browser measurement unavailable |
| Client list | Not measured | Not measured | Browser measurement unavailable |
| Client workspace | Not measured | Not measured | Browser measurement unavailable |
| Draft review / rewrite | Not measured | Not measured | Browser measurement unavailable |
| Review history / detail | Not measured | Not measured | Browser measurement unavailable |
| Settings | Not measured | Not measured | Browser measurement unavailable |
| Login / recovery | Not measured | Not measured | Browser measurement unavailable |

Unit tests cover progress-bar timing, overlapping requests, error state, slow-request feedback, and timeout behavior. The build guard checks the fixed progress-bar and non-shimmer skeleton CSS. These checks do not replace real-browser CLS measurements.

## Remaining measurement work

Run each route in a real browser with a fresh navigation and collect `PerformanceObserver` layout-shift entries, excluding shifts with `hadRecentInput`. Compare cold-load and in-app navigation values, including narrow and wide viewports and reduced-motion mode. Skeletons whose final row count depends on server data can still differ in height from the loaded content; those views need route-specific browser measurements and, if needed, fixed minimum heights.
