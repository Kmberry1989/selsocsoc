import fs from 'node:fs';
import { layoutIssues, mergeLayout } from '../assets/world/layout-contract.mjs';

const read = (name) => JSON.parse(fs.readFileSync(new URL('../assets/world/' + name, import.meta.url), 'utf8'));
const defaults = read('default-layout.json');
const override = read('layout.json');
const issues = [...layoutIssues(defaults).map((issue) => 'default-layout.json: ' + issue),
  ...layoutIssues(override).map((issue) => 'layout.json: ' + issue)];
if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  const merged = mergeLayout(defaults, override);
  console.log(`World layout: ${merged.defaults.length} defaults, ${merged.overridden.size} recognized overrides, ${merged.ignoredIds.length} unknown IDs.`);
  if (merged.ignoredIds.length) console.warn('Ignored IDs:', merged.ignoredIds.join(', '));
}
