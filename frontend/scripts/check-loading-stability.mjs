import { readFileSync } from 'node:fs';

const workspace = readFileSync(new URL('../src/workspace.css', import.meta.url), 'utf8');
const skeleton = readFileSync(new URL('../src/components/ui/skeleton.css', import.meta.url), 'utf8');
const requiredProgressRules = [
  /\.vg-top-progress\s*\{[^}]*position:\s*fixed/s,
  /\.vg-top-progress\s*\{[^}]*height:\s*3px/s,
  /\.vg-top-progress\s*\{[^}]*transform-origin:\s*left/s,
  /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
];

if (requiredProgressRules.some((rule) => !rule.test(workspace))) {
  throw new Error('The global progress bar must be fixed, 3px tall, transform based, and reduced-motion aware.');
}
if (/animation\s*:|@keyframes/i.test(skeleton)) {
  throw new Error('Skeletons must remain static.');
}
if (workspace.includes('.workspace-updating')) {
  throw new Error('Remove in-flow workspace loading rows.');
}

process.stdout.write('Loading stability checks passed.\n');
