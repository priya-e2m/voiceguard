# VoiceGuard design system

The current reference is [Lexaro](https://lexaro.framer.website/). The original Ekon captures are historical only. Chrome full-page captures in references/lexaro use widths 1440, 1024 and 390 with height 900 CSS px. Blog is the closest listing page to the requested works page. Captures include transient animation states. No reference images or logos are used in the product.

## Measured tokens

```css
:root {
  --paper:#fcfcfc;
  --ink:#191919;
  --muted:#636363;
  --quiet:#737373;
  --surface:#fff;
  --panel:#f4f4f4;
  --subtle:#ededed;
  --line:#efefef;
  --edge:#ddd;
  --keyline:#ccc;
  --font:Geist,sans-serif;
  --action:'Space Grotesk',sans-serif;
  --measure:1224px;
  --gutter:30px;
  --stripe:40px;
  --heading:48px;
  --hero:64px;
}
```

Measured accent and primary fill are ink, with white text. The secondary fill is paper. Additional measured greys are #f2f2f2 and #ebebeb. The brand strip overlay runs left to right from paper at 3.77% to transparent white at 34.62%, transparent through 65.38%, then paper at 95.43%. No separate modal overlay was measurable. Flat sections and actions have 0 radius and no shadow. Fine perimeter lines use #efefef, the secondary action uses #ddd with dark registration corners, and the label uses #ccc. Exact pseudo-element stroke widths were not confirmed.

## Measured geometry

| Element | 1440 | 1024 | 390 |
|---|---|---|---|
| Main frame width | 1224 | 964 | 350 |
| Navigation height | 70 | 70 | 51 |
| Hero content top padding | 87 | 64 | 48 |
| Hero frame height | 845 | 682 | 642 |
| Heading to body | 18 | 18 | 18 |
| Body to actions | 36 | 36 | 36 |
| Hero action gap | 16 | 16 | 12 |
| Hero title block to artwork | 16 | 54 | 46 |

Measured spacing scale in px includes 8, 10, 12, 16, 18, 32, 36, 40, 48, 50, 60, 62, 80 and 87. Desktop inner widths are 1160 for navigation, 1140 for the comparison, 822 for the hero heading and 521 for supporting copy. Buttons use 10px 32px padding and 46px height. Desktop hero actions measure 152 and 183px. Mobile uses full-width stacked actions and a menu toggle. The small label has 8px 16px padding. Diagonally hatched bands measure 40px tall.

## Measured layout and adaptations

The home sequence is a framed navigation bar, label and headline above a perspective product view, fading logo strip, two-column comparison with four features, three alternating product panels, six operations in a three-column grid, three workflow cards, integration diagram, three pricing columns, CTA and oversized footer identity. The narrow layout stacks content. Exact breakpoints were not measured.

VoiceGuard keeps its requested content order and uses this frame, type and diagram language. The manifesto, statistic labels, client previews, numbered accordion, testimonials, FAQ, clock and bottom marquee are adaptations with no exact Lexaro equivalent. Uppercase labels are retained where requested. Semantic highlighting is specific to the editor.

## Type and motion

See [measured type scale and licenses](TYPE.md) and [measured interaction timings and limits](MOTION.md). Measured hero entrance uses 10px blur and a 2800ms spring with 50ms staggering. Supporting blocks travel 20 or 40px over 1480ms. The button label travels 30px while its ink fill remains unchanged. VoiceGuard shortens entrance delays for usability. Reduced motion shows final states immediately.
