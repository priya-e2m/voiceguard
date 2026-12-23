# Authentication theme notes

The authentication screens reuse the landing hero's paper canvas, framed edges, hatched bands, logo mark and display typography. The dashboard uses the same tokens.

- Canvas and background: `--paper`; card `--surface`; panel `--panel`.
- Borders: `--line`, `--edge`, `--keyline`; text `--ink`, `--muted`, `--quiet`.
- Primary action: ink fill and paper text, 46px minimum height, existing rolling label on hover.
- Accent: ink; semantic feedback uses the existing `--code`, `--ai`, and `--accepted` colors.
- Typeface: `--font` (Geist Variable) for text, `--action` (Space Grotesk Variable) for actions. Display weight 400, logo 650, labels 500.
- Labels: uppercase, 11px, .055em tracking. Square corners and flat surfaces with no shadow.
- Spacing follows 8, 10, 12, 16, 18, 32, 36, 40, 48, 60, 80 and 87px.
- Motion uses `--reveal`, the existing rolling button treatment and reduced-motion rules.
- Dark values reuse the dashboard palette. The reference dashboard and workspace images are historical captures because the current app requires authentication. Landing captures are from the current running app.

## Verification and adjustments

Captured login, signup and recovery at 1440, 1024 and 390px in both themes under `design/references/auth/`.

- The dashboard and hero use square edges and flat surfaces. The initial auth card inherited a rounded legacy treatment, so the shared form styling now uses the existing edge and surface tokens.
- The initial header inherited a tinted dashboard background in both themes. The auth header now uses the canvas.
- The mobile brand panel stretched vertically. The compact header now keeps its natural height.
- Dark inputs inherited the legacy blue fill. They now use the dashboard surface token.
- Labels, focus rings, action height, typography and motion follow the existing theme. The password meter uses existing semantic colors.
- The layout uses a split at 1024px and stacks below it. The dashboard and workspace reference captures are historical.
