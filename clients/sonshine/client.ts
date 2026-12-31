// Sonshine Hollistic: the first client, and the reference for every new one.
import { defineClient } from '../../app/src/config/schema';

const U = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=75`;

export default defineClient({
  id: 'sonshine',
  name: 'Sonshine Hollistic',
  shortName: 'Sonshine',
  appTitle: 'Sonshine Hollistic App',
  sector: 'yoga',

  locale: 'en-GB',
  currency: 'GBP',
  currencySymbol: '£',
  timeZone: 'Europe/London',

  venue: { name: 'Barden House', label: 'Barden House, Livingston', address: 'Barden House, 5 Hamilton Square, Livingston, West Lothian, EH54 9JZ' },
  contact: {
    email: 'sonshinehollistic@gmail.com',
    whatsapp: [{ label: 'Son', number: '447747729300' }, { label: 'Ruth', number: '447957134792' }]
  },
  web: { domain: 'sonshinehollistic.co.uk' },
  meta: {
    title: 'Sonshine Hollistic',
    description: 'Book classes, manage passes and explore workshops at Sonshine Hollistic, Barden House, Livingston.',
    manifestDescription: 'Book yoga classes, passes and workshops at Sonshine Hollistic, Livingston.',
    themeColor: '#FFFFFF',
    background: '#FFFFFF'
  },

  categories: ['Vinyasa & Flow', 'Hatha', 'Gentle', 'Pilates', 'Chair Yoga', 'Core Strength', 'Kundalini', 'Pregnancy', 'Yoga Shred', 'Sleepy Yoga', 'Kids & Teens'],
  kidsCategory: 'Kids & Teens',

  images: {
    hero: 'assets/hero-home.jpg', heroClasses: 'assets/hero-classes.jpg', mats: 'assets/studio-mats.png', exterior: 'assets/studio-exterior.png',
    buddha: 'assets/studio-buddha.png', kids: 'assets/kids-bigger.png', teen: 'assets/kids-teen.png', logo: 'assets/logo.webp',
    bowl: U('photo-1593810451410-8fbb422cc15e')
  },
  photos: [
    ['assets/studio-mats.png', 'Studio with mats'], ['assets/hero-home.jpg', 'Class in the studio'], ['assets/hero-classes.jpg', 'Class in progress'],
    ['assets/studio-buddha.png', 'Studio Buddha'], ['assets/studio-exterior.png', 'Barden House'], ['assets/kids-bigger.png', 'Kids yoga'],
    ['assets/kids-teen.png', 'Teen yoga'], [U('photo-1593810451410-8fbb422cc15e'), 'Singing bowls'], [U('photo-1447452001602-7090c7ab2db3'), 'Misty landscape']
  ],
  homeTiles: [
    { label: 'Sound Healing & Reiki', image: 'bowl', to: 'services' },
    { label: 'Meet the Team', image: 'heroClasses', to: 'team' },
    { label: 'Kids & Teens', image: 'kids', to: { category: 'Kids & Teens' } },
    { label: 'Our Studio', image: 'exterior', to: 'studio' }
  ],

  features: { events: true, services: true, team: true, kidsPasses: true, whatsapp: true },
  defaults: { classPrice: '9.00', level: 'All levels', providerRole: 'Yoga Instructor' },

  copy: {
    tagline: 'Livingston’s Premier Boutique Yoga Studio',
    intro: 'Book classes, manage your passes and explore sound healing, reiki and workshops at Barden House.',
    registerLead: 'Whether you’re a seasoned yogi or stepping onto the mat for the first time.',
    guestHero: 'Find your class, book in seconds',
    nothingBookedLead: 'Whether you want to chill out or work out, we have a class for you.',
    bookedLead: 'We can’t wait to see you on the mat.',
    eventsLead: 'Sound baths, special workshops and teacher training at Barden House.',
    eventsNav: 'Workshops & Events',
    servicesTitle: 'Specialist Services',
    servicesNav: 'Sound Healing, Reiki & 1:1',
    servicesLead: 'One-to-one treatments to nourish body, mind and soul. Send a request and we’ll be in touch to arrange a time.',
    teamLead: 'Our welcoming team of instructors, here to support you every step of the way.',
    venueLead: 'Our serene studio sanctuary in the heart of West Lothian — a welcoming space to breathe, move and connect.',
    venuePhotoAlt: 'The studio at Barden House',
    joinLead: 'Create an account to book classes, buy passes and request appointments.',
    adultScope: 'All adult classes marked “or pass”',
    kidsScope: 'Kids & Teen classes',
    adultPassesInclude: 'Included in adult class passes',
    kidsPassInclude: 'Included in the Kids Term Pass',
    adultPassNames: 'Adult 5 and 10 Class Passes',
    kidsPassNames: 'Kids & Teens classes use the Kids Term Pass',
    policy: [
      ['Cancelling a Class', 'Cancel at least {cancelHours} hours before your class starts and your pass credit is returned or your card payment refunded. Later cancellations and no-shows aren’t refunded — exceptions are at management’s discretion, so do get in touch if something has come up.'],
      ['Waitlists', 'When a full class has a cancellation, the first person on the waitlist is offered the place and has {offerHours} hours to claim it before it passes to the next person.'],
      ['Class Passes', 'Passes are valid from the date of purchase for the period shown and can’t be extended. Pregnancy yoga, workshops and events are paid separately.'],
      ['If We Cancel', 'If the studio has to cancel a class, everyone booked is notified and their credit or payment is returned in full.']
    ],
    policyNote: 'Policy wording is a draft for the studio to confirm.'
  },

  demo: {
    banner: 'Demo data — prices, dates and capacities are demonstration values. Payments are test mode only. Sign in as emma@demo.test — your code shows on screen, no email is sent',
    ownerHint: 'Demo: open the studio as Son (owner) or Ruth (admin). Live studios sign in with Cloudflare Access.'
  }
});
