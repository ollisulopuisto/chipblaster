// Merge a new HVSC path list into the bundled catalog without breaking old share links.
// Usage: node scripts/merge-catalog.mjs path/to/new-paths.json [folder of the catalog, src by default]
// Paths that vanished from the new list move to hvsc-retired.json, so their share IDs still resolve to a name.
// Tunes that stay keep their lengths; a new tune has none, and the app then takes three minutes.
import fs from 'node:fs';
import path from 'node:path';
import { decodeCatalog, encodeCatalog } from '../src/catalog-format.ts';
const [, , newFile, folder = 'src'] = process.argv;
if (!newFile) { console.error('usage: node scripts/merge-catalog.mjs new-paths.json [folder]'); process.exit(1); }
const catalogFile = path.join(folder, 'hvsc-catalog.txt'), retiredFile = path.join(folder, 'hvsc-retired.json');
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const old = decodeCatalog(fs.readFileSync(catalogFile, 'utf8'));
const retired = read(retiredFile);
const next = read(newFile);
const nextSet = new Set(next);
const kept = new Set(retired.filter(p => !nextSet.has(p)));
for (const p of old.paths) if (!nextSet.has(p)) kept.add(p);
const text = encodeCatalog(next, old.lengths);
fs.writeFileSync(catalogFile, text);
fs.writeFileSync(retiredFile, JSON.stringify([...kept].sort()));
console.log(`${next.length} current, ${kept.size} retired (${kept.size >= retired.length ? '+' : ''}${kept.size - retired.length} newly retired)`);
