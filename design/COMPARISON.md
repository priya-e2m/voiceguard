# VoiceGuard visual comparison

Compare [Lexaro](references/lexaro/) and [VoiceGuard](references/voiceguard/) at 1440, 1024 and 390 CSS px. Each capture uses a 900px viewport height. The blog files pair the reference listing with the public client overview. The reference navigation retracts on scroll and can be absent from full-page captures. The app screenshots use local demo data.

## What changed after comparison

- The homepage now uses two lines at desktop and tablet and a balanced three-line title at 390px. The mobile action buttons span the frame. The product view uses a wider crop on small screens.
- The client overview now switches to two columns at tablet width. The error page number grows to fill most of the phone frame.
- Navigation moves above app content at tablet and phone widths. The editor and suggestion panels stack on phones. The earlier overflow on the dashboard, editor and workspace no longer appeared in the width checks.
- The small review label now uses a higher-contrast neutral treatment. The review state shows the actual pending count and the sample correction changes only the matched word.

## Remaining differences

| Area | VoiceGuard adaptation |
|---|---|
| Header | Original vector mark, four product links and app action. The header stays in document flow. Its top inset and logo width differ. |
| Home hero | The requested uppercase name, registered symbol and tagline replace a sentence headline. The label, line lengths and action widths follow VoiceGuard copy. The tilted preview is an original HTML illustration with different UI, angle, shadow and crop. It links to a working demo. |
| Below the hero | Live local time and demo metadata replace the moving logo strip. The manifesto, four stats and dated preview rows replace comparison graphics. The reference has a longer series of standalone illustrated sections, a workflow diagram, integrations and prices. VoiceGuard uses expandable diagrams, testimonials and FAQ instead, so page heights differ. |
| Client overview | Three client cards with original geometric SVGs replace nine photographic articles. Two columns at tablet width leave the last card on its own row. |
| About | Abstract line studies, product principles and a sample rule replace photos, team and business details. Section heights reflect the shorter copy. |
| Contact | The form opens a local email draft with an example address. Field names, FAQ and contact details differ. There is no submission service. |
| 404 | The error number uses Space Grotesk, with different glyph metrics and a shorter explanation. |
| Footer | App CTA, three link groups and a scrolling VoiceGuard wordmark replace the single static identity and inline links. Social links share the page. |
| Motion | Entrance delays are shorter. The label roll approximates the sampled movement. Accordion, row hover and marquee timings are original. Reduced motion skips animated transitions. |
| App | There is no reference app. Dense tables, semantic highlights, dark mode and interactive controls use the measured palette with additional accessible state colours. |

## Verification

The production build and both test suites passed. Chrome checks covered all five public routes, dashboard, history, GlowNest guide and drafts, a saved draft, sample review, acceptance and rewrite modal at all three widths. The review showed two pending issues, then one accepted and one pending. Automated axe colour-contrast checks sampled the default desktop theme on home, client overview, about, contact, review results, dashboard, GlowNest and history. These checks do not establish full WCAG compliance or live model quality.
