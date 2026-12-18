// The shape every client config (clients/<id>/client.ts) must match.
// Brand look and sector wording live in the build; business content the owner edits lives in the database.
import type { Sector, Terms } from './terms';

export type ImageKey = 'hero' | 'heroClasses' | 'mats' | 'exterior' | 'buddha' | 'kids' | 'teen' | 'logo' | 'bowl';
export type TileTarget = 'services' | 'team' | 'studio' | 'events' | 'timetable' | { category: string };

export interface ClientConfig {
  /** Folder name under clients/, also used for storage keys and download file names. */
  id: string;
  /** Full business name, e.g. "Sonshine Hollistic". */
  name: string;
  /** Home-screen name for the installed app (keep it under about 12 characters). */
  shortName: string;
  /** Header shown above the two phones on a computer. */
  appTitle: string;
  /** Picks the wording dictionary in terms.ts. */
  sector: Sector;
  /** Words that differ from the sector dictionary. */
  terms?: Partial<Terms>;

  locale: string;
  currency: string;
  currencySymbol: string;
  timeZone: string;

  venue: {
    /** Short venue name used in sentences, e.g. "Barden House". */
    name: string;
    /** Venue and town, used as a location and as the venue page heading. */
    label: string;
    address: string;
  };
  contact: { email: string; whatsapp: { label: string; number: string }[] };
  web: { domain: string };
  /** Browser and app-store metadata. */
  meta: { title: string; description: string; manifestDescription: string; themeColor: string; background: string };

  /** Categories used for the timetable filter and the class editor. */
  categories: string[];
  /** Category that kids passes cover, or null for no kids passes. The database setting wins once it exists. */
  kidsCategory: string | null;

  /** Images that ship with the app ('assets/…' paths are in clients/<id>/public). */
  images: Record<ImageKey, string>;
  /** Photos the owner can pick for a class. */
  photos: [string, string][];
  homeTiles: { label: string; image: ImageKey; to: TileTarget }[];

  features: {
    events: boolean; services: boolean; team: boolean; kidsPasses: boolean; whatsapp: boolean;
    // Planned modules, not built yet. Keep them false (or leave them out) until they exist:
    /** Take a deposit when booking (salons, clinics, garages). */
    deposits?: boolean;
    /** Ask questions before a booking, e.g. "Breed and weight?" for a groomer. */
    intakeQuestions?: boolean;
    /** Two-way sync with Google or Apple Calendar for sole traders. */
    calendarSync?: boolean;
    /** One-to-one appointment slots as the main way to book (groomers, salons, therapists). */
    appointments?: boolean;
  };

  /** Defaults for new items created in Studio Management. */
  defaults: { classPrice: string; level: string; providerRole: string };

  /** Wording specific to this business. Use {cancelHours} and {offerHours} where the policy numbers go. */
  copy: {
    tagline: string;
    intro: string;
    registerLead: string;
    guestHero: string;
    nothingBookedLead: string;
    bookedLead: string;
    eventsLead: string;
    eventsNav: string;
    servicesTitle: string;
    servicesNav: string;
    servicesLead: string;
    teamLead: string;
    venueLead: string;
    venuePhotoAlt: string;
    joinLead: string;
    adultScope: string;
    kidsScope: string;
    adultPassesInclude: string;
    kidsPassInclude: string;
    adultPassNames: string;
    kidsPassNames: string;
    policy: [string, string][];
    policyNote: string;
  };

  /** Only for demo builds: text that points people at the demo logins. */
  demo?: { banner: string; ownerHint: string };
}

export const defineClient = (c: ClientConfig) => c;
