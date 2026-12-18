// Sector wording. Screens use T.session instead of writing "class", so a groomer can say "appointment".
const cap = (s: string) => s.replace(/(^|\s)\S/g, m => m.toUpperCase());

/** Base words, all lower case. Capitalised forms are derived. */
export interface Terms {
  session: string; sessions: string;     // what customers book: class / appointment / lesson
  provider: string; providers: string;   // who leads it: instructor / groomer / teacher
  bundle: string; bundles: string;       // prepaid credits: pass / package
  bundleFull: string;                    // "class pass" / "grooming package"
  venue: string;                         // studio / salon / school
  event: string; events: string;         // workshop / masterclass
  timetable: string;                     // timetable / availability
  customer: string; customers: string;   // customer / client
}

export const SECTORS = {
  yoga: { session: 'class', sessions: 'classes', provider: 'instructor', providers: 'instructors', bundle: 'pass', bundles: 'passes', bundleFull: 'class pass',
    venue: 'studio', event: 'workshop', events: 'workshops', timetable: 'timetable', customer: 'customer', customers: 'customers' },
  pilates: { session: 'class', sessions: 'classes', provider: 'instructor', providers: 'instructors', bundle: 'pass', bundles: 'passes', bundleFull: 'class pass',
    venue: 'studio', event: 'workshop', events: 'workshops', timetable: 'timetable', customer: 'client', customers: 'clients' },
  dance: { session: 'lesson', sessions: 'lessons', provider: 'teacher', providers: 'teachers', bundle: 'pass', bundles: 'passes', bundleFull: 'lesson pass',
    venue: 'school', event: 'workshop', events: 'workshops', timetable: 'timetable', customer: 'student', customers: 'students' },
  // Appointment-led sectors: the wording is ready, but booking still runs on the class timetable until one-to-one booking is built.
  salon: { session: 'appointment', sessions: 'appointments', provider: 'stylist', providers: 'stylists', bundle: 'package', bundles: 'packages', bundleFull: 'package',
    venue: 'salon', event: 'masterclass', events: 'masterclasses', timetable: 'availability', customer: 'client', customers: 'clients' },
  grooming: { session: 'appointment', sessions: 'appointments', provider: 'groomer', providers: 'groomers', bundle: 'package', bundles: 'packages', bundleFull: 'grooming package',
    venue: 'salon', event: 'event', events: 'events', timetable: 'availability', customer: 'client', customers: 'clients' },
  therapy: { session: 'session', sessions: 'sessions', provider: 'therapist', providers: 'therapists', bundle: 'package', bundles: 'packages', bundleFull: 'session package',
    venue: 'clinic', event: 'workshop', events: 'workshops', timetable: 'availability', customer: 'client', customers: 'clients' }
} satisfies Record<string, Terms>;

export type Sector = keyof typeof SECTORS;

export function makeTerms(sector: Sector, overrides: Partial<Terms> = {}) {
  const t = { ...SECTORS[sector], ...overrides };
  return {
    ...t,
    Session: cap(t.session), Sessions: cap(t.sessions), Provider: cap(t.provider), Providers: cap(t.providers),
    Bundle: cap(t.bundle), Bundles: cap(t.bundles), BundleFull: cap(t.bundleFull), Venue: cap(t.venue),
    Event: cap(t.event), Events: cap(t.events), Timetable: cap(t.timetable), Customer: cap(t.customer), Customers: cap(t.customers),
    /** Name of the staff side of the app, e.g. "Studio Management". */
    management: cap(t.venue) + ' Management'
  };
}
export type T = ReturnType<typeof makeTerms>;
