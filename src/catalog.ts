import { decodeCatalog, type Catalog } from './catalog-format';
import retired from './hvsc-retired.json';

/** Paths that older snapshots had, so that their share links still resolve to a name. */
export const retiredPaths: string[] = retired;

// The HVSC catalog (about 1.3 MB) is fetched as text after the device has been drawn, instead of being part of the main bundle.
let loading: Promise<Catalog> | null = null;
export const loadCatalog = (): Promise<Catalog> => {
  if (!loading) {
    loading = fetch(new URL('./hvsc-catalog.txt', import.meta.url)).then(async r => {
      if (!r.ok) throw new Error(`The tune catalog could not be fetched: ${r.status}`);
      return decodeCatalog(await r.text());
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
};
