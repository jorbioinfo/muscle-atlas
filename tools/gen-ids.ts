// Writes docs/ids.md from data/ (npm run docs:ids).
import fs from 'node:fs';
import type { Group, Muscle } from '../src/data/types.ts';
import { renderIdsMarkdown } from './ids-doc.ts';

const muscles = JSON.parse(fs.readFileSync('data/muscles.json', 'utf8')) as Muscle[];
const groups = JSON.parse(fs.readFileSync('data/groups.json', 'utf8')) as Group[];
fs.writeFileSync('docs/ids.md', renderIdsMarkdown(muscles, groups));
console.log(`docs/ids.md: ${muscles.length} ids, ${groups.length} groups`);
