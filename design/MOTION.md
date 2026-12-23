# Lexaro motion measurements

Measured at 1440 × 900 in Chrome on the [live reference](https://lexaro.framer.website/). Web Animations effects provide timings and keyframes. Pointer samples use rendered bounding rectangles. Media and font loads were disabled on timing runs to separate animation from network delay.

| Interaction | Measured | Limits |
| --- | --- | --- |
| Primary CTA | Fill stays #191919. The two label tops move from 10 and 40px to −20 and 10px. After hover, first-label top was 9.6, 7.3, 3, −3.1, −9.8, −13.5, −17.6, −19.7 and −20px at 0, 40, 85, 136, 185, 228, 269, 318 and 372ms. | Roughly 350ms ease-in-out by observation. Exact authored curve unavailable. |
| Navigation | Geist letters are individual block spans. Top entry uses a 970ms opacity and transform animation. | Individual letter hover timing unavailable. |
| Hero | Headline spans fade from opacity .001 and blur(10px) over 2800ms with 1200ms initial delay and 50ms stagger. The sampled linear() curve starts at 0, reaching .0148 at .3584% progress. Supporting groups fade from .001 with 20 or 40px upward travel over 1480ms. Delays include 100, 2600, 2700 and 2800ms. | Supporting keyframes have linear interpolation between samples. Exact spring parameters unavailable. |
| Scroll into second feature group | 600ms opacity and blur(6px), 700ms opacity and blur(8px), plus 320 and 360ms fades. All use cubic-bezier(.22,1,.36,1). A separate 900ms fade uses ease-out. | Exact scroll thresholds unavailable. |
| Other motion | No standalone FAQ or project list found on this home page. | No reliable marquee speed, page-transition easing or custom cursor timing measured. |

Measured timing tokens and sampled CTA approximation

```css
--reveal-ease: cubic-bezier(.22, 1, .36, 1);
--reveal-duration: 600ms;
--hero-stagger: 50ms;
--hero-duration: 2800ms;
/* Approximation from bounding rectangles */
--roll-duration: 350ms;
--roll-ease: ease-in-out;
```
