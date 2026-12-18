// The client chosen at build time (CLIENT=<id>, default sonshine). See clients/README.md.
import client from '@client/client';
import { makeTerms } from './terms';

export const C = client;
export const T = makeTerms(client.sector, client.terms);

/** Fills {cancelHours}-style placeholders in config copy. */
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));

/** "WhatsApp Son or Ruth", or "contact the studio" when there are no WhatsApp contacts. */
export const contactPhrase = () => {
  const w = C.features.whatsapp ? C.contact.whatsapp.map(x => x.label) : [];
  return w.length ? 'WhatsApp ' + (w.length > 1 ? w.slice(0, -1).join(', ') + ' or ' + w[w.length - 1] : w[0]) : 'contact the ' + T.venue;
};
export const waUrl = (n: string) => 'https://wa.me/' + n;
export const MAP_URL = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(C.venue.address);
export const MAILTO = 'mailto:' + C.contact.email;
