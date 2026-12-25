// The format of hvsc-catalog.txt. The app reads it with decodeCatalog; scripts/merge-catalog.mjs also writes it.
// First the tunes: a line that ends in "/" is a folder, and the lines after it are the tunes in it, without ".sid".
// Then an empty line, and one line for each tune, in the same order, with the lengths of its songs ("0:56 1:17").

export type Catalog = {
  paths: string[];
  /** The lengths of a tune's songs. None for a tune that is not in the catalog or whose lengths are not known. */
  lengths: (path: string) => string[];
};

export function encodeCatalog(paths: string[], lengths: (path: string) => string[]): string {
  const tunes: string[] = [];
  let folder = '';
  for (const path of paths) {
    const cut = path.lastIndexOf('/') + 1;
    if (!/^[^\n]+\/[^/\n]+\.sid$/.test(path)) throw new Error(`Not a path of the form FOLDER/Name.sid: ${path}`);
    if (path.slice(0, cut) !== folder) tunes.push(folder = path.slice(0, cut));
    tunes.push(path.slice(cut, -'.sid'.length));
  }
  return tunes.join('\n') + '\n\n' + paths.map(p => lengths(p).join(' ')).join('\n') + '\n';
}

export function decodeCatalog(text: string): Catalog {
  const gap = text.indexOf('\n\n');
  if (gap < 0) throw new Error('The tune catalog is not complete');
  const paths: string[] = [];
  let folder = '';
  for (const line of text.slice(0, gap).split('\n')) {
    if (line.endsWith('/')) folder = line; else paths.push(folder + line + '.sid');
  }
  const lengthLines = text.slice(gap + 2).split('\n');
  if (lengthLines.length <= paths.length) throw new Error('The tune catalog is not complete'); // each line, the last one too, ends in a newline
  // Made at the first question, which comes when a tune is loaded.
  let places: Map<string, number> | null = null;
  return {
    paths,
    lengths: path => {
      places ??= new Map(paths.map((p, i) => [p, i]));
      return lengthLines[places.get(path) ?? -1]?.split(' ').filter(Boolean) ?? [];
    },
  };
}
