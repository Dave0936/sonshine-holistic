// Sonshine's starting content and demo data for its D1 database (was supabase/migrations/…_seed.sql).
// Team and service copy comes from sonshinehollistic.co.uk; ALL prices, capacities, dates and schedules
// (apart from the published sound healing / reiki prices) are DEMONSTRATION values pending studio confirmation.
// A new client copies this file and changes every value. The shape is `ClientSeed` in app/worker/seed.ts.

import type { ClientSeed } from '../../app/worker/seed';

const U = 'https://images.unsplash.com/';
const Q = '?auto=format&fit=crop&w=900&q=75';

const seed: ClientSeed = {
  settings: { cancel_hours: 6, offer_hours: 2, reminders: true, kids_category: 'Kids & Teens', business_name: 'Sonshine Hollistic' },
  instructors: {
    cols: ['id', 'name', 'role', 'ini', 'bio', 'sort'],
    rows: [
    ['son', 'Son', 'Co-Founder & Yoga Instructor', 'SA', 'Passionate about bringing yoga to everyone, Son specialises in accessible and inclusive yoga practices.', 1],
    ['ruth', 'Ruth', 'Co-Founder & Yoga Instructor', 'RH', 'Ruth brings years of experience and a nurturing approach to every class she teaches.', 2],
    ['jacqui', 'Jacqui', 'Yoga Instructor', 'J', 'Jacqui specialises in pregnancy yoga, providing safe and nurturing classes for expectant mothers throughout their journey.', 3],
    ['magda', 'Magda', 'Yoga Instructor', 'M', 'Magda focuses on Pilates, helping students build core strength, improve posture, and enhance overall body awareness.', 4],
    ['katie', 'Katie', 'Yoga Instructor', 'K', 'Katie runs Chair Yoga Workshops specifically designed for those dealing with chronic pain and stiffness, making yoga accessible to everyone.', 5],
    ['mel', 'Mel', 'Yoga Instructor', 'M', 'Mel focuses on Core Strength yoga, combining traditional poses with targeted exercises to build a strong and stable foundation.', 6],
    ['kelly', 'Kelly', 'Yoga Instructor', 'K', 'Kelly teaches Kundalini yoga, guiding students through transformative practices that awaken inner energy and consciousness.', 7],
    ['morven', 'Morven', 'Yoga Instructor', 'M', 'Morven is a newly qualified teacher who is passionate about helping students build core strength while having fun and moving to the beat.', 8],
    ['caroline', 'Caroline', 'Yoga Instructor', 'C', 'Caroline is a newly qualified teacher who leads soulful flow classes designed to help you feel nurtured and energised on your yoga journey.', 9],
    ['lyndsay', 'Lyndsay', 'Yoga Instructor', 'L', 'Lyndsay is an experienced hatha and vinyasa flow yoga teacher, passionate about yoga being available to everyone.', 10],
    ],
  },
  classes: {
    cols: ['id', 'name', 'cat', 'ins', 'dur', 'level', 'price', 'pass', 'format', 'img', 'descr', 'access'],
    rows: [
    ['gentle', 'Gentle Yoga', 'Gentle', 'ruth', 60, 'Beginner friendly', 900, true, 'In studio', 'assets/studio-mats.png', 'Slow, mindful movement and longer holds to ease stiffness and quieten a busy mind. A lovely place to start if you are new to yoga.', 'Blocks and bolsters provided. Options are offered for every posture.'],
    ['vin', 'Vinyasa Flow', 'Vinyasa & Flow', 'lyndsay', 60, 'All levels', 900, true, 'Hybrid', 'assets/hero-classes.jpg', 'Breath-led flowing sequences that build heat, strength and focus, finishing with a long relaxation.', ''],
    ['pil', 'Pilates', 'Pilates', 'magda', 60, 'All levels', 900, true, 'In studio', 'assets/studio-mats.png', 'Mat Pilates to build core strength, improve posture and enhance overall body awareness.', ''],
    ['chair', 'Chair Yoga', 'Chair Yoga', 'katie', 60, 'Beginner friendly', 900, true, 'In studio', 'assets/studio-buddha.png', 'Yoga supported by a chair, designed for those dealing with chronic pain and stiffness — making yoga accessible to everyone.', 'Seated and standing options; no need to get down onto the floor.'],
    ['core', 'Core Strength Yoga', 'Core Strength', 'mel', 60, 'Some experience helpful', 900, true, 'In studio', 'assets/hero-classes.jpg', 'Traditional poses combined with targeted exercises to build a strong and stable foundation.', ''],
    ['kund', 'Kundalini Yoga', 'Kundalini', 'kelly', 60, 'All levels', 900, true, 'In studio', U + 'photo-1447452001602-7090c7ab2db3' + Q, 'Breath, movement, mantra and meditation in transformative practices that awaken inner energy and consciousness.', ''],
    ['hatha', 'Hatha Yoga', 'Hatha', 'son', 60, 'All levels', 900, true, 'In studio', 'assets/hero-home.jpg', 'Classic postures held with attention to alignment and breath. Calm, grounding and suitable for everyone.', ''],
    ['live', 'Live-Stream Hatha', 'Hatha', 'son', 60, 'All levels', 900, true, 'Online', 'assets/studio-mats.png', 'Join Son from your own living room. Your joining link appears in your booking once it is confirmed.', 'You will need a mat and a little floor space.'],
    ['preg', 'Pregnancy Yoga', 'Pregnancy', 'jacqui', 60, 'All stages', 1000, false, 'In studio', 'assets/studio-buddha.png', 'Safe and nurturing classes for expectant mothers throughout their pregnancy journey.', ''],
    ['shred', 'Yoga Shred', 'Yoga Shred', 'morven', 60, 'Some experience helpful', 900, true, 'In studio', 'assets/hero-classes.jpg', 'A high-energy, music-led class mixing yoga with strength work. Fun, sweaty and moving to the beat.', ''],
    ['soul', 'Soulful Flow', 'Vinyasa & Flow', 'caroline', 60, 'All levels', 900, true, 'In studio', 'assets/hero-home.jpg', 'A soulful, gently paced flow designed to help you feel nurtured and energised.', ''],
    ['sleepy', 'Sleepy Yoga & Sound Bath', 'Sleepy Yoga', 'ruth', 75, 'All levels', 900, true, 'In studio', U + 'photo-1593810451410-8fbb422cc15e' + Q, 'Slow, restorative yoga to wind down your weekend, finishing with a mini sound bath for deep relaxation.', ''],
    ['kids', 'Kids Yoga (5–8)', 'Kids & Teens', 'son', 45, 'Ages 5–8', 600, false, 'In studio', 'assets/kids-bigger.png', 'Playful yoga with stories, games and breathing to help little ones build confidence, focus and calm.', ''],
    ['teen', 'Teen Yoga', 'Kids & Teens', 'son', 60, 'Ages 12–16', 600, false, 'In studio', 'assets/kids-teen.png', 'Strength, flexibility and simple tools for managing stress, in a relaxed and supportive group.', ''],
    ],
  },
  products: {
    cols: ['id', 'name', 'descr', 'price', 'credits', 'weeks', 'scope', 'on_sale', 'sort'],
    rows: [
    ['p5', '5 Class Pass', 'Five classes to use across our adult timetable.', 4000, 5, 8, 'adult', true, 1],
    ['p10', '10 Class Pass', 'Best value for a regular practice.', 7500, 10, 12, 'adult', true, 2],
    ['pkids', 'Kids Term Pass', 'Six kids or teen classes for your little yogi.', 3000, 6, 10, 'kids', true, 3],
    ],
  },
  services: {
    cols: ['id', 'name', 'practitioner', 'img', 'duration', 'price_label', 'location', 'descr', 'prep', 'caution', 'sort'],
    rows: [
    ['s121', 'Mind·Body·Soul 121', 'Ruth', U + 'photo-1593810451410-8fbb422cc15e' + Q, '60 or 90 minutes', '£60 for 60 minutes · £80 for 90 minutes', 'Barden House, Livingston',
     'A one-to-one session with Ruth including meditation, breathwork, yoga and a sound bath, with the option of a short reiki treatment during your relaxation. All personalised to your individual needs — perfect when your body, mind and soul need a little nourishment, or as a gift for someone else.',
     'Ruth will reach out beforehand so you can explain what you would like to get from the session.',
     'Sound healing might not be suitable if you are in the early stages of pregnancy. Anyone with serious mental health issues, sound-induced epilepsy or a pacemaker should consult a doctor before attending.', 1],
    ['sreiki', 'Reiki Treatment', 'Ruth & Sonja', U + 'photo-1599659593072-10de2e109486' + Q, '60 minutes', '£40 per session', 'The Snug, Livingston — details sent when you book',
     'Reiki is a system of natural healing developed in Japan at the end of the 19th century by Mikao Usui. A gentle, relaxing hands-on treatment where healing vibrations are channelled through the practitioner’s hands — suitable for people of all ages.',
     'The Snug is at Sonja’s home; we will send the details once your appointment is confirmed.', '', 2],
    ['sprivate', 'Private One-to-One Yoga', 'Son', 'assets/studio-buddha.png', 'To suit you', 'Price on request', 'Barden House or online',
     'A personalised session built around your body, goals and experience — ideal if you are new to yoga or want to deepen your practice.',
     'Tell us a little about what you are looking for and Son will be in touch.', '', 3],
    ],
  },
  // Days from today; dates without an offset are "on enquiry".
  events: [
    { id: 'e-bath', name: 'Full Moon Sound Bath', sub: null, img: U + 'photo-1593810451410-8fbb422cc15e' + Q, in: 9, start_time: '19:30', finish_time: '21:00',
      host: 'Ruth', venue: 'Barden House, Livingston', price: 2000, early: 1500, earlyIn: 3, cap: 20, deadlineIn: 8, kind: 'book',
      descr: 'An evening of deep relaxation as crystal and Tibetan singing bowls, gongs and chimes wash over you.', info: 'Mats, bolsters and blankets provided. Arrive 10 minutes early to settle in.' },
    { id: 'e-morning', name: 'Yoga & Sound Healing Morning', sub: null, img: 'assets/studio-mats.png', in: 16, start_time: '10:00', finish_time: '12:30',
      host: 'Son & Ruth', venue: 'Barden House, Livingston', price: 3500, early: null, earlyIn: null, cap: 16, deadlineIn: 15, kind: 'book',
      descr: 'A gentle flow with Son followed by a restorative sound bath with Ruth.', info: '' },
    { id: 'e-ytt', name: 'EMPOWER Core Strength Vinyasa & Sacred Cycles', sub: '230 Hour Foundation Teacher Training', img: U + 'photo-1544367567-0f2fcb009e0b' + Q,
      in: null, start_time: null, finish_time: null, host: 'Anya Hawkes, Core Revolution Yoga', venue: 'Barden House + Zoom', price: null, early: null, earlyIn: null, cap: null, deadlineIn: null, kind: 'enquire',
      descr: 'A revolutionary teacher training combining the science of Biomechanics with the ancient wisdom of Yoga and Sacred Cycles — a blend of Zoom sessions and in-studio weekends, culminating in a studio graduation.', info: 'Dates and pricing on enquiry.' },
  ],

  // The standard week: [day of week (0 = Sunday), start, class, capacity].
  week: [
    [1, '09:30', 'gentle', 14], [1, '18:00', 'vin', 14], [1, '19:15', 'pil', 14],
    [2, '10:00', 'chair', 14], [2, '18:30', 'core', 14], [2, '19:45', 'kund', 14],
    [3, '09:30', 'hatha', 14], [3, '16:45', 'kids', 12], [3, '18:00', 'preg', 8], [3, '19:15', 'shred', 14],
    [4, '10:00', 'pil', 14], [4, '18:00', 'soul', 14], [4, '19:30', 'live', 30],
    [5, '09:30', 'vin', 14], [5, '18:00', 'gentle', 14],
    [6, '09:00', 'hatha', 14], [6, '10:30', 'teen', 12],
    [0, '10:00', 'core', 14], [0, '19:00', 'sleepy', 14],
  ],

  demo: {
    // [email, first, last, role, joined days ago]
    staff: [['son@demo.test', 'Son', 'Anderson', 'owner', 400], ['ruth@demo.test', 'Ruth', 'Hollis', 'admin', 400]],
    customer: ['emma@demo.test', 'Emma', 'Wallace', 40],
    others: [['Fiona', 'MacLeod', 2], ['Gemma', 'Reid', 5], ['Karen', 'Stewart', 12], ['Lewis', 'Grant', 20], ['Aileen', 'Murray', 35],
      ['Hannah', 'Baird', 60], ['Ross', 'Duncan', 90], ['Claire', 'Paterson', 120], ['Megan', 'Hughes', 150]],
    // Emma's story uses these classes and passes.
    emma: { pass: 'p5', pastPassClass: 'vin', nextPassClasses: ['soul', 'pil', 'gentle', 'vin', 'hatha'], cardClass: 'sleepy', refundedClass: 'hatha', waitlistClass: 'preg' },
    bigPass: 'p10',
    eventWithBookings: 'e-bath',
    requests: [['sreiki', 4, 'Evening', 'First time trying reiki — any evening works for me.', 5], ['s121', 7, 'Morning', 'Would love the 90 minute session as a birthday treat.', 24]],
  },
};

export default seed;
