// Status chip labels and colours. Business details, contacts and categories are in the client config (src/config).
export type Tone = { label: string; bg: string; fg: string };
const STATUS: Record<string, Tone> = {
  confirmed: { label: 'Confirmed', bg: 'var(--surface-blush-strong)', fg: 'var(--brand-ink)' }, waitlisted: { label: 'Waitlisted', bg: 'var(--surface-sunken)', fg: 'var(--text-body)' },
  offered: { label: 'Place offered', bg: 'var(--brand)', fg: '#FFFFFF' }, attended: { label: 'Attended ✓', bg: '#DCFCE7', fg: '#166534' },
  noshow: { label: 'No-show', bg: 'var(--surface-sunken)', fg: 'var(--text-muted)' }, cancelled: { label: 'Cancelled', bg: 'var(--surface-sunken)', fg: 'var(--text-subtle)' },
  pending: { label: 'Pending — not confirmed', bg: '#FEF9C3', fg: '#854D0E' }, accepted: { label: 'Accepted', bg: '#DCFCE7', fg: '#166534' },
  declined: { label: 'Declined', bg: 'var(--surface-sunken)', fg: 'var(--text-subtle)' }, completed: { label: 'Completed', bg: 'var(--surface-sunken)', fg: 'var(--text-body)' },
  succeeded: { label: 'Paid', bg: '#DCFCE7', fg: '#166534' }, failed: { label: 'Failed', bg: '#FEE2E2', fg: '#991B1B' }, refunded: { label: 'Refunded', bg: 'var(--surface-sunken)', fg: 'var(--text-body)' }
};
export const st = (k: string): Tone => STATUS[k] || { label: k, bg: 'var(--surface-sunken)', fg: 'var(--text-body)' };
