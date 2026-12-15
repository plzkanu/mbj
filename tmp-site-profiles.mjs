import { loadEnv } from './web/env.mjs';

loadEnv();
if (process.env.SUPABASE_SSL_VERIFY === '0') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const { refreshSiteProfiles } = await import('./web/site-store.mjs');
const sites = await refreshSiteProfiles();
const summary = sites.map(site => ({
  host: site.host,
  brand: site.brand || '',
  fields: Object.fromEntries(Object.entries(site.fields || {}).map(([key, spec]) => [key, {
    tag: spec.tag || '',
    class: spec.class || '',
    id: spec.id || '',
    label: spec.label || ''
  }]))
}));
console.log(JSON.stringify({ count: summary.length, sites: summary }, null, 2));
