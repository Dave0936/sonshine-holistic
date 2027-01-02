// Management app for owners and administrators.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Avatar, Button, SmallButton } from '../ds';
import { Model, HOLDS, chip } from '../lib/model';
import { useStudio, type StudioClient, type StudioMe } from '../lib/studio';
import { st } from '../lib/content';
import { C, T } from '../config';
import { IMG, img, addDays, download, fmtD, fmtDL, fmtT, fmtTs, fmtTsT, money, greetWord, hhmm, iso, ms, todayIso } from '../lib/format';
import type { Session } from '../lib/types';
import { AddToHomeScreen } from '../install';
import { Back, BackHeader, Chip, DayStrip, Err, ICONS, NavRow, Phone, Pill, Scroll, Sheet, Spinner, LoadError, Stepper, TabBar, Toast, Toggle } from '../ui';

type Nav = { screen: string; p: Record<string, string> };
type SheetName = null | 'confirm' | 'booking' | 'adjust';
type Confirm = { title: string; body: string; label: string; run: () => void };

const TABS = ['dash', 'sessions', 'bookings', 'customers', 'more'];
// Photos a class can use come from the client config.
const PHOTOS = C.photos;
const EMPTY_CLASS = { id: '', name: '', cat: C.categories[0], ins: '', dur: 60, level: C.defaults.level, price: C.defaults.classPrice, pass: true, format: 'In studio', img: PHOTOS[0][0], descr: '', access: '', err: '', busy: false };
const EMPTY_INS = { id: '', name: '', role: C.defaults.providerRole, bio: '', err: '', busy: false };

const TITLES: Record<string, string> = { session: 'Session', newSession: 'Add Sessions', customer: T.Customer, requests: 'Appointment Requests', events: `Events & ${T.Events}`, products: `${T.Bundles} & Pricing`, payments: 'Payments', reports: 'Reports', instructors: T.Providers, classes: T.Sessions, classEdit: T.Session, insEdit: T.Provider, settings: `${T.Venue} Settings`, audit: 'Audit Log' };

// wide: full width on a computer, with a sidebar in place of the tab bar and wider layouts.
export default function OwnerApp({ sb, mobile, wide = false, onSwitch }: { sb: StudioClient; mobile: boolean; wide?: boolean; onSwitch?: () => void }) {
  const { user, db, error, rpc, reload } = useStudio(sb, 'owner');
  const [nav, setNav] = useState<Nav>({ screen: 'dash', p: {} });
  const [stack, setStack] = useState<Nav[]>([]);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [cf, setCf] = useState<Confirm | null>(null);
  const [sel, setSel] = useState('');
  const [toastText, setToastText] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const scrollRef = useRef<HTMLDivElement>(null);

  const [login, setLogin] = useState({ err: '', busy: '' });
  const [sm, setSm] = useState<StudioMe | null>(null);
  const [day, setDay] = useState(todayIso());
  const [bq, setBq] = useState(''); const [bStatus, setBStatus] = useState('all');
  const [cq, setCq] = useState(''); const [pq, setPq] = useState('');
  const [manual, setManual] = useState('');
  const [nw, setNw] = useState({ cls: 'vin', date: todayIso(), start: '18:00', cap: 14, repeat: 1 });
  const [adj, setAdj] = useState({ delta: 1, reason: '', err: '' });
  const [notes, setNotes] = useState<string | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [period, setPeriod] = useState(30);
  const [cf2, setCf2] = useState(EMPTY_CLASS);
  const [inf, setInf] = useState(EMPTY_INS);
  const [clo, setClo] = useState({ from: todayIso(), to: todayIso(), reason: '' });
  const [cov, setCov] = useState({ from: todayIso(), to: todayIso(), who: '' });

  // Screens keep their phone padding; at full width the page around them pads instead.
  const pad = (p: string) => (wide ? 0 : p);
  const toast = (m: string) => { clearTimeout(toastTimer.current); setToastText(m); toastTimer.current = setTimeout(() => setToastText(''), 3200); };
  const go = (screen: string, p: Record<string, string> = {}) => { setStack(s => [...s, nav]); setNav({ screen, p }); setSheet(null); setNotes(null); };
  const tab = (t: string) => { setStack([]); setNav({ screen: t, p: {} }); setSheet(null); };
  const back = () => { const prev = stack[stack.length - 1]; setSheet(null); if (prev) { setStack(stack.slice(0, -1)); setNav(prev); } else setNav({ screen: 'dash', p: {} }); };
  const confirm = (title: string, body: string, label: string, run: () => void) => { setCf({ title, body, label, run }); setSheet('confirm'); };
  // Staff actions: show the server's message, or a default success toast.
  const act = async (fn: string, args: Record<string, unknown>, ok?: string) => { const r = await rpc(fn, args); if (r.err) toast(r.err); else if (ok) toast(ok); return r; };

  useEffect(() => { scrollRef.current?.scrollTo(0, 0); }, [nav]);
  // How staff sign in here (Cloudflare Access, demo logins, or not set up), and who is signed in.
  useEffect(() => { sb.studioMe().then(setSm, () => setLogin(l => ({ ...l, err: 'Couldn’t reach the studio — check your connection and try again.' }))); }, [sb, user]);

  const e = useMemo(() => (db ? new Model(db) : null), [db]);
  const me = e && user ? e.user(user.id) : undefined;
  const staff = !!me && me.active && (me.role === 'owner' || me.role === 'admin');

  if (user === undefined || (user && !db)) {
    return <Phone mobile={mobile} wide={wide} dark label={T.management}>{error ? <LoadError text={error} onRetry={reload} /> : <Spinner />}</Phone>;
  }

  // ---------------------------------------------------------------- login
  if (!user || !staff || !e) {
    const demoSignIn = async (email: string) => {
      setLogin({ err: '', busy: email });
      const r = await sb.demoStudioSignIn(email).catch(() => ({ err: 'Couldn’t reach the studio — try again.' }));
      if (r.err) return setLogin({ err: r.err, busy: '' });
      setLogin({ err: '', busy: '' }); setStack([]); setNav({ screen: 'dash', p: {} });
    };
    return (
      <Phone mobile={mobile} wide={wide} dark label={T.management}>
        <Scroll>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16, padding: '28px 24px', background: '#fff' }}>
            <img src={IMG.logo} alt={C.name} style={{ width: 140, alignSelf: 'center' }} />
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 4 }}><h1 className="t-h1s">{T.management}</h1><span className="t-small">For owners and administrators only</span></div>
            {!sm && <Spinner />}
            {sm?.signIn === 'access' && <>
              {sm.refusedEmail && <div className="note">{sm.refusedEmail} doesn’t have {T.venue} access. Customer accounts can’t open the management area. <button className="t-link" style={{ padding: 0 }} onClick={() => sb.signOut('access')}>Sign out</button></div>}
              <span className="t-small" style={{ textAlign: 'center' }}>We’ll email a one-time code to your {T.venue} address.</span>
              <Button onClick={() => sb.accessSignIn()}>Sign In with Your Email</Button>
            </>}
            {sm?.signIn === 'demo' && <>
              <span className="t-small" style={{ textAlign: 'center' }}>Demo: choose who to sign in as.</span>
              {(sm.demoStaff ?? []).map(p => <Button key={p.email} variant="outline" fullWidth disabled={!!login.busy} onClick={() => demoSignIn(p.email)}>
                {login.busy === p.email ? 'Signing in…' : `${p.first} ${p.last} (${p.role})`}</Button>)}
            </>}
            {sm?.signIn === 'none' && <div className="note">Sign-in for {T.management} isn’t set up yet. It needs Cloudflare Access, as described in the app’s README.</div>}
            <Err text={login.err} />
            {onSwitch && <button onClick={onSwitch} className="t-link" style={{ padding: 8 }}>Back to the {T.Customer} App</button>}
            <AddToHomeScreen mobile={mobile} />
            {C.demo && sm?.signIn === 'demo' && <span style={{ font: '400 12px/18px var(--font-body)', color: 'var(--text-subtle)', textAlign: 'center' }}>{C.demo.ownerHint}</span>}
          </div>
        </Scroll>
      </Phone>
    );
  }

  const D = db!, now = Date.now(), scr = nav.screen, P = nav.p, kidsCat = e.kidsCat();
  const isTab = TABS.includes(scr);
  const today = todayIso();
  const meLabel = { name: `${me!.first} ${me!.last}`, role: me!.role === 'owner' ? 'Owner' : 'Administrator', ini: (me!.first[0] + me!.last[0]).toUpperCase() };

  const ov = (s: Session) => {
    const v = e.sv(s, null), w = e.waiting(s.id).length;
    return { ...v, open: () => go('session', { sid: s.id }), occ: `${v.taken}/${s.cap}`, barBg: v.taken >= s.cap ? 'var(--brand-ink)' : 'var(--brand)', wait: w ? `${w} waiting` : '',
      statusLabel: v.cancelled ? 'Cancelled' : v.past ? 'Finished' : v.full ? 'Full' : `${v.left} left` };
  };
  const SessionCard = ({ s }: { s: Session }) => { const v = ov(s); return (
    <div onClick={v.open} role="button" tabIndex={0} className="card-sm" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer', opacity: v.opacity }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}><span style={{ font: '600 15px/20px var(--font-display)', color: 'var(--text-heading)' }}>{v.time} · {v.name}</span><span style={{ font: '700 14px/20px var(--font-body)', color: 'var(--text-strong)', flex: 'none' }}>{v.occ}</span></div>
      <div className="bar"><div style={{ width: v.pct, background: v.barBg }} /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', font: '400 12px/16px var(--font-body)', color: 'var(--text-muted)' }}><span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{v.insName} · {v.format}</span><span style={{ flex: 'none', paddingLeft: 8 }}>{v.statusLabel} {v.wait}</span></div>
    </div>); };
  const pend = D.requests.filter(r => r.status === 'pending');
  const openClass = (id?: string) => {
    const c = id ? D.classes.find(x => x.id === id) : undefined;
    setCf2(c ? { ...EMPTY_CLASS, id: c.id, name: c.name, cat: c.cat, ins: c.ins, dur: c.dur, level: c.level, price: (c.price / 100).toFixed(2), pass: c.pass, format: c.format, img: c.img, descr: c.descr, access: c.access }
      : { ...EMPTY_CLASS, ins: D.instructors.find(i => i.active)?.id || '' });
    go('classEdit');
  };
  const openIns = (id?: string) => {
    const i = id ? D.instructors.find(x => x.id === id) : undefined;
    setInf(i ? { ...EMPTY_INS, id: i.id, name: i.name, role: i.role, bio: i.bio } : EMPTY_INS);
    go('insEdit');
  };

  // ---------------------------------------------------------------- screens
  // Sessions between two dates that are still to come, and how many people hold places on them.
  const affected = (from: string, to: string, ins?: string) => {
    const list = D.sessions.filter(s => s.date >= from && s.date <= to && s.status !== 'cancelled' && e.start(s) > now && (!ins || s.ins === ins));
    const people = new Set(D.bookings.filter(b => ['confirmed', 'offered', 'waitlisted'].includes(b.status) && list.some(s => s.id === b.session_id)).map(b => b.user_id)).size;
    return { n: list.length, people, label: `${list.length} ${list.length === 1 ? T.session : T.sessions}` };
  };
  const dateIn = (v: string, set: (d: string) => void, label: string, min = today) => <label className="field" style={{ flex: 1, minWidth: 0 }}>{label}
    <input className="input" type="date" min={min} value={v} onChange={ev => ev.target.value && set(ev.target.value)} style={{ fontSize: 15, padding: '0 12px' }} /></label>;
  const range = (a: string, b: string) => (a === b ? fmtD(a) : `${fmtD(a)} to ${fmtD(b)}`);

  const closedCard = () => {
    const to = clo.to < clo.from ? clo.from : clo.to, hit = affected(clo.from, to);
    const add = () => confirm(`Close the ${T.venue} ${range(clo.from, to)}?`,
      hit.n ? `${hit.label} on those days will be cancelled. ${hit.people} ${hit.people === 1 ? T.customer : T.customers} will be emailed, with any credit or payment returned. This can’t be undone.` : `There are no ${T.sessions} on those days yet. New ones can’t be added while it’s closed.`,
      hit.n ? `Close & Cancel ${hit.n}` : `Close the ${T.Venue}`,
      async () => { const r = await act('add_closure', { p_start: clo.from, p_end: to, p_reason: clo.reason }); if (!r.err) { toast(Number(r.cancelled) ? `${T.Venue} closed. ${r.cancelled} ${Number(r.cancelled) === 1 ? T.session : T.sessions} cancelled and ${T.customers} emailed.` : `${T.Venue} closed ${range(clo.from, to)}.`); setClo({ from: today, to: today, reason: '' }); } });
    const upcoming = (D.closures ?? []).filter(x => x.end_date >= today);
    return (
      <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span className="col"><span style={{ font: '600 16px/22px var(--font-display)', color: 'var(--text-strong)' }}>Closed Dates</span><span style={{ font: '400 12px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Holidays and days the {T.venue} is shut. {T.Customers} see them on the {T.timetable}.</span></span>
        {upcoming.map(x => <div key={x.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--border-default)' }}>
          <span className="col" style={{ minWidth: 0 }}><span className="t-strong14">{range(x.start_date, x.end_date)}</span>{x.reason && <span className="t-muted12">{x.reason}</span>}</span>
          <SmallButton tone="outline" onClick={() => confirm('Open these days again?', `${T.Sessions} that were cancelled stay cancelled. You can add new ones from the ${T.timetable}.`, 'Reopen', () => act('remove_closure', { p_id: x.id }, `${T.Venue} open again ${range(x.start_date, x.end_date)}.`))}>Reopen</SmallButton>
        </div>)}
        <div style={{ display: 'flex', gap: 10 }}>{dateIn(clo.from, d => setClo({ ...clo, from: d, to: clo.to < d ? d : clo.to }), 'First day')}{dateIn(to, d => setClo({ ...clo, to: d }), 'Last day', clo.from)}</div>
        <label className="field">Reason (shown to {T.customers})<input className="input" value={clo.reason} maxLength={80} onChange={ev => setClo({ ...clo, reason: ev.target.value })} placeholder="e.g. Christmas break" style={{ fontSize: 15, padding: '0 12px' }} /></label>
        <span className="t-muted12">{hit.n ? `${hit.label} on those days, with ${hit.people} ${hit.people === 1 ? T.customer : T.customers} booked.` : `No ${T.sessions} on those days.`}</span>
        <Button variant="outline" fullWidth onClick={add}>Close the {T.Venue} on These Days</Button>
      </div>
    );
  };

  const coverCard = (ins: { id: string; name: string }) => {
    const to = cov.to < cov.from ? cov.from : cov.to, hit = affected(cov.from, to, ins.id);
    const first = ins.name.split(' ')[0], who = D.instructors.find(i => i.id === cov.who);
    const others = D.instructors.filter(i => i.active && i.id !== ins.id);
    const go2 = () => confirm(who ? `Hand ${first}’s ${T.sessions} to ${who.name}?` : `Cancel ${first}’s ${T.sessions}?`,
      who ? `${hit.label} ${range(cov.from, to)} move to ${who.name}. Everyone booked is emailed. Any ${T.session} ${who.name} can’t take because they already teach then stays with ${first}.`
        : `${hit.label} ${range(cov.from, to)} will be cancelled. ${hit.people} ${hit.people === 1 ? T.customer : T.customers} will be emailed, with any credit or payment returned. This can’t be undone.`,
      who ? 'Hand Over' : `Cancel ${hit.n}`,
      async () => { const r = await act('cover_instructor', { p_from: ins.id, p_to: who?.id ?? null, p_start: cov.from, p_end: to }); if (!r.err) { toast(String(r.msg)); setCov({ from: today, to: today, who: '' }); } });
    return (
      <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span className="col"><span style={{ font: '600 16px/22px var(--font-display)', color: 'var(--text-strong)' }}>Time Off & Cover</span><span style={{ font: '400 12px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Hand {first}’s {T.sessions} to someone else while they’re away, or cancel them.</span></span>
        <div style={{ display: 'flex', gap: 10 }}>{dateIn(cov.from, d => setCov({ ...cov, from: d, to: cov.to < d ? d : cov.to }), 'First day')}{dateIn(to, d => setCov({ ...cov, to: d }), 'Last day', cov.from)}</div>
        <label className="field">Who covers<select className="input" value={cov.who} onChange={ev => setCov({ ...cov, who: ev.target.value })}>
          <option value="">No one: cancel the {T.sessions}</option>
          {others.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select></label>
        <span className="t-muted12">{hit.n ? `${first} teaches ${hit.label} then, with ${hit.people} ${hit.people === 1 ? T.customer : T.customers} booked.` : `${first} has no ${T.sessions} on those days.`}</span>
        <Button variant="outline" fullWidth disabled={!hit.n} onClick={go2}>{who ? `Hand to ${who.name}` : `Cancel ${first}’s ${T.Sessions}`}</Button>
      </div>
    );
  };

  const screens: Record<string, () => ReactNode> = {
    dash: () => {
      const todayS = D.sessions.filter(s => s.date === today).sort((a, b) => e.start(a) - e.start(b));
      const todayB = D.bookings.filter(b => todayS.some(s => s.id === b.session_id) && HOLDS.includes(b.status));
      const failed7 = D.payments.filter(p => p.status === 'failed' && ms(p.at) > now - 7 * 864e5);
      const stats = [
        ['Booked today', String(todayB.length), `${todayS.filter(s => s.status !== 'cancelled').length} ${T.sessions}`],
        ['Places left today', String(todayS.filter(s => s.status !== 'cancelled' && e.start(s) > now).reduce((a, s) => a + Math.max(0, s.cap - e.taken(s.id)), 0)), `in upcoming ${T.sessions}`],
        ['Pending requests', String(pend.length), 'appointments to review'],
        ['Payment issues', String(failed7.length), 'failed in last 7 days']];
      const soon = D.sessions.filter(s => s.status !== 'cancelled' && e.start(s) > now && e.start(s) < now + 7 * 864e5 && e.taken(s.id) / s.cap >= 0.8).sort((a, b) => e.start(a) - e.start(b));
      const attention: [string, string, () => void][] = [
        ...soon.slice(0, 3).map(s => [`${e.cls(s.cls).name}, ${fmtD(s.date)} ${fmtT(hhmm(s.start_time))} is ${e.taken(s.id) >= s.cap ? 'full' : 'nearly full'} (${e.taken(s.id)}/${s.cap})${e.waiting(s.id).length ? ' · ' + e.waiting(s.id).length + ' waiting' : ''}`, 'View', () => go('session', { sid: s.id })] as [string, string, () => void]),
        ...(pend.length ? [[`${pend.length} appointment request${pend.length > 1 ? 's' : ''} awaiting a reply`, 'Review', () => go('requests')] as [string, string, () => void]] : []),
        ...(failed7.length ? [[`${failed7.length} failed card payment${failed7.length > 1 ? 's' : ''} this week`, 'Payments', () => go('payments')] as [string, string, () => void]] : []),
        ...(D.deleteRequests.length ? [[`${D.deleteRequests.length} account deletion request${D.deleteRequests.length > 1 ? 's' : ''}`, 'Audit', () => go('audit')] as [string, string, () => void]] : [])];
      const recent = D.bookings.filter(b => ms(b.created) <= now && e.sess(b.session_id)).sort((a, b) => ms(b.created) - ms(a.created)).slice(0, 5);
      const newCust = D.profiles.filter(u => u.role === 'customer').sort((a, b) => ms(b.joined) - ms(a.joined)).slice(0, 3);
      return (
        <div style={{ padding: pad('20px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="col" style={{ gap: 2 }}><span style={{ font: '500 13px/20px var(--font-body)', color: 'var(--text-subtle)' }}>{fmtDL(today)}</span><h1 className="t-h1s">{greetWord()}, {me!.first}</h1></div>
          <div className="stats">
            {stats.map(([l, v, s]) => <div key={l} className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ font: '500 12px/16px var(--font-body)', color: 'var(--text-muted)' }}>{l}</span><span style={{ font: '700 30px/36px var(--font-display)', color: 'var(--brand)' }}>{v}</span><span style={{ font: '400 11px/14px var(--font-body)', color: 'var(--text-subtle)' }}>{s}</span>
            </div>)}
          </div>
          <div className="split wide-left"><div>
          {attention.length > 0 && <div className="col" style={{ gap: 8 }}><h2 className="t-h2o">Needs Attention</h2>
            {attention.map(([t, l, a], i) => <div key={i} className="card-sm" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--brand)', flex: 'none' }} /><span style={{ flex: 1, font: '400 13px/18px var(--font-body)', color: 'var(--text-strong)' }}>{t}</span><SmallButton tone="outline" onClick={a}>{l}</SmallButton>
            </div>)}
          </div>}
          <div className="col" style={{ gap: 8 }}><h2 className="t-h2o">Today’s {T.Sessions}</h2>
            {todayS.map(s => <SessionCard key={s.id} s={s} />)}
            {todayS.length === 0 && <span className="t-small">No {T.sessions} scheduled today.</span>}
          </div>
          </div><div>
          <div className="col" style={{ gap: 8 }}><h2 className="t-h2o">Recent Bookings</h2>
            <div className="card-md col">
              {recent.map(b => { const s = e.sess(b.session_id)!, x = st(b.status); return <button key={b.id} className="listbtn" onClick={() => { setSel(b.id); setSheet('booking'); }} style={{ padding: '12px 14px' }}>
                <span className="col" style={{ minWidth: 0 }}><span className="t-strong14">{e.userName(b.user_id)}</span><span className="t-muted12">{e.cls(s.cls).name} · {fmtD(s.date)}</span></span><Pill tone={x} style={{ alignSelf: 'center' }}>{x.label}</Pill>
              </button>; })}
            </div>
          </div>
          <div className="col" style={{ gap: 8 }}><h2 className="t-h2o">New Customers</h2>
            {newCust.map(u => <div key={u.id} onClick={() => go('customer', { uid: u.id })} role="button" tabIndex={0} className="card-sm" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }}>
              <span className="t-strong14">{u.first} {u.last}</span><span style={{ font: '400 12px/20px var(--font-body)', color: 'var(--text-muted)' }}>Joined {fmtTs(u.joined)}</span>
            </div>)}
          </div>
          </div></div>
        </div>
      );
    },

    sessions: () => {
      const dayS = D.sessions.filter(s => s.date === day).sort((a, b) => e.start(a) - e.start(b));
      if (wide) {
        // The week (Monday first) holding the chosen day, one column a day.
        const d0 = new Date(day + 'T12:00:00'), mon = addDays(d0, -((d0.getDay() + 6) % 7));
        const week = Array.from({ length: 7 }, (_, i) => iso(addDays(mon, i)));
        const shift = (n: number) => setDay(iso(addDays(d0, n)));
        return (
          <div className="col" style={{ gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <SmallButton tone="outline" onClick={() => shift(-7)}>‹ Previous</SmallButton>
              <SmallButton tone="outline" onClick={() => setDay(today)}>This Week</SmallButton>
              <SmallButton tone="outline" onClick={() => shift(7)}>Next ›</SmallButton>
              <span style={{ font: '600 16px/22px var(--font-display)', color: 'var(--text-strong)', marginLeft: 6 }}>{fmtD(week[0])} – {fmtD(week[6])}</span>
              <span style={{ flex: 1 }} />
              <SmallButton tone="brand" onClick={() => { setNw({ ...nw, date: day < today ? today : day }); go('newSession'); }}>+ Add Session</SmallButton>
            </div>
            <div className="week">
              {week.map(ds => {
                const list = D.sessions.filter(s => s.date === ds).sort((a, b) => e.start(a) - e.start(b)), closed = e.closedOn(ds), d = new Date(ds + 'T12:00:00');
                return (
                  <div key={ds} className="week-day" style={ds === today ? { boxShadow: 'inset 0 0 0 2px var(--brand)' } : undefined}>
                    <div className="wk-head" aria-label={fmtDL(ds)}>
                      <span style={{ font: '600 12px/16px var(--font-body)', textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--text-muted)' }}>{fmtD(ds).split(' ')[0]}</span>
                      <span style={{ font: '700 20px/24px var(--font-display)', color: ds === today ? 'var(--brand)' : 'var(--text-strong)' }}>{d.getDate()}</span>
                    </div>
                    {closed && <span className="tag" style={{ background: '#FEF9C3', color: '#713F12', alignSelf: 'flex-start' }}>Closed{closed.reason ? `: ${closed.reason}` : ''}</span>}
                    {list.map(s => { const v = ov(s); return (
                      <button key={s.id} className="wk-card" onClick={v.open} style={{ opacity: v.opacity }}>
                        <span style={{ font: '600 12px/16px var(--font-body)', color: 'var(--brand)' }}>{v.time}</span>
                        <span style={{ font: '600 13px/17px var(--font-display)', color: 'var(--text-heading)' }}>{v.name}</span>
                        <div className="bar" style={{ height: 4 }}><div style={{ width: v.pct, background: v.barBg }} /></div>
                        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 4, font: '400 11px/14px var(--font-body)', color: 'var(--text-muted)' }}><span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.insName.split(' ')[0]}</span><span style={{ flex: 'none', fontWeight: 600, color: 'var(--text-strong)' }}>{v.cancelled ? 'Cancelled' : v.occ}</span></span>
                      </button>); })}
                    {list.length === 0 && !closed && <span className="t-meta" style={{ padding: '4px 2px' }}>Nothing on</span>}
                  </div>);
              })}
            </div>
          </div>
        );
      }
      return (
        <div style={{ display: 'flex', flexDirection: 'column', paddingBottom: 28 }}>
          <div style={{ background: '#fff', padding: '14px 0 12px', display: 'flex', flexDirection: 'column', gap: 12, boxShadow: '0 1px 2px rgba(0,0,0,.05)' }}>
            <div style={{ padding: '0 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h1 className="t-h1o">{T.Timetable}</h1><SmallButton tone="brand" onClick={() => { setNw({ ...nw, date: day }); go('newSession'); }}>+ Add Session</SmallButton></div>
            <DayStrip days={e.days(day, null, setDay)} pad={16} dots={false} />
          </div>
          <div style={{ margin: '16px 16px 0', background: 'var(--brand)', borderRadius: '8px 8px 0 0', padding: '10px 16px', font: '700 16px/24px var(--font-display)', color: '#fff' }}>{fmtDL(day).toUpperCase()}</div>
          <div style={{ margin: '0 16px', background: 'var(--surface-cream)', borderRadius: '0 0 12px 12px', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {dayS.map(s => <SessionCard key={s.id} s={s} />)}
            {dayS.length === 0 && <span className="t-small" style={{ textAlign: 'center', padding: 20 }}>No sessions on this day.</span>}
          </div>
        </div>
      );
    },

    session: () => {
      const s = e.sess(P.sid); if (!s) return <Missing />;
      const v = ov(s), c = e.cls(s.cls), link = D.links[s.id];
      const roster = D.bookings.filter(b => b.session_id === s.id && ['confirmed', 'attended', 'noshow', 'offered'].includes(b.status));
      const waitlist = e.waiting(s.id);
      const custOpts = D.profiles.filter(u => u.role === 'customer' && u.active && !e.myB(u.id, s.id));
      const capCard = (
          <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span style={{ font: '500 14px/20px var(--font-body)', color: 'var(--text-strong)' }}>Capacity · {v.occ} booked</span>
              <Stepper label="capacity" value={s.cap} onDec={() => act('set_capacity', { p_session: s.id, p_cap: s.cap - 1 })} onInc={() => act('set_capacity', { p_session: s.id, p_cap: s.cap + 1 })} /></div>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, font: '500 14px/20px var(--font-body)', color: 'var(--text-strong)' }}>{T.Provider}
              <select value={s.ins} onChange={ev => act('set_session_instructor', { p_session: s.id, p_ins: ev.target.value }, `${T.Provider} updated — booked ${T.customers} notified.`)} style={{ height: 40, border: '1px solid var(--border-input)', borderRadius: 8, padding: '0 10px', font: '400 14px/20px var(--font-body)', background: '#fff' }}>
                {D.instructors.filter(i => i.active || i.id === s.ins).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select></label>
            <Toggle on={s.waitlist} label="Waitlist open" onClick={() => act('set_session_waitlist', { p_session: s.id, p_open: !s.waitlist })} />
            {link && <span style={{ font: '400 12px/16px var(--font-body)', color: 'var(--text-muted)', wordBreak: 'break-all' }}>Online link: {link}</span>}
          </div>
      );
      const register = (<>
          <div className="col" style={{ gap: 8 }}><h2 className="t-h2s">Register</h2>
            {roster.map(b => { const u = e.user(b.user_id), x = st(b.status), a = chip(b.status === 'attended'), n = chip(b.status === 'noshow'); return (
              <div key={b.id} className="card-sm" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div className="col" style={{ minWidth: 0 }}><span className="t-strong14">{u ? `${u.first} ${u.last}` : 'Customer'}</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-muted)' }}>{e.payLabel(b)}</span></div><Pill tone={x}>{x.label}</Pill></div>
                {b.status !== 'offered' && <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => act('set_attendance', { p_booking: b.id, p_status: 'attended' })} style={{ flex: 1, height: 36, borderRadius: 8, border: `1px solid ${a.bd}`, background: a.bg, color: a.fg, font: '600 12px/16px var(--font-body)', cursor: 'pointer' }}>Attended</button>
                  <button onClick={() => act('set_attendance', { p_booking: b.id, p_status: 'noshow' })} style={{ flex: 1, height: 36, borderRadius: 8, border: `1px solid ${n.bd}`, background: n.bg, color: n.fg, font: '600 12px/16px var(--font-body)', cursor: 'pointer' }}>No-show</button>
                  <button onClick={() => confirm(`Cancel ${u?.first || 'this customer'}’s booking?`, 'As a staff override, their credit or payment will be returned regardless of the notice period. This is recorded in the audit log.', 'Cancel & Restore', () => act('cancel_booking', { p_booking: b.id, p_override: true }, 'Booking cancelled — customer notified.'))} style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid var(--border-default)', background: '#fff', color: 'var(--text-body)', font: '600 12px/16px var(--font-body)', cursor: 'pointer' }}>Cancel</button>
                </div>}
              </div>); })}
            {roster.length === 0 && <span className="t-small">No one booked yet.</span>}
          </div>
          {waitlist.length > 0 && <div className="col" style={{ gap: 6 }}><h2 className="t-h2s">Waitlist</h2>
            {waitlist.map((b, i) => <div key={b.id} style={{ background: '#fff', borderRadius: 10, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', font: '400 13px/18px var(--font-body)', color: 'var(--text-strong)' }}><span>{i + 1}. {e.userName(b.user_id)}</span><span style={{ color: 'var(--text-subtle)', fontSize: 11 }}>Joined {fmtTsT(b.created)}</span></div>)}
          </div>}
      </>);
      const manage = (<>
          {s.status !== 'cancelled' && <>
            <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className="t-strong14">Add customer manually</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <select value={manual} onChange={ev => setManual(ev.target.value)} aria-label="Customer" style={{ flex: 1, minWidth: 0, height: 40, border: '1px solid var(--border-input)', borderRadius: 8, padding: '0 10px', font: '400 14px/20px var(--font-body)', background: '#fff' }}>
                  <option value="">Choose a customer…</option>
                  {custOpts.map(u => <option key={u.id} value={u.id}>{u.first} {u.last}</option>)}
                </select>
                <SmallButton tone="brand" onClick={async () => { if (!manual) return toast('Choose a customer first.'); const r = await act('manual_book', { p_session: s.id, p_user: manual }, 'Customer added and notified.'); if (!r.err) setManual(''); }}>Add</SmallButton>
              </div>
            </div>
            <Button variant="outline" fullWidth onClick={() => confirm('Cancel this session?', `All ${v.taken} booked customers will be notified and have their credit or payment returned. This can’t be undone.`, 'Cancel Session', () => act('cancel_session', { p_session: s.id }, 'Session cancelled — customers notified.'))}>Cancel This Session</Button>
          </>}
      </>);
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="col" style={{ gap: 4 }}><h1 className="t-h1o">{c.name}</h1><span style={{ font: '500 14px/20px var(--font-body)', color: 'var(--text-body)' }}>{fmtDL(s.date)} · {v.time} – {v.endTime}</span><span style={{ font: '400 13px/18px var(--font-body)', color: 'var(--text-muted)' }}>{v.format} · {v.statusLabel}</span></div>
          {wide ? <div className="split wide-left"><div>{register}</div><div>{capCard}{manage}</div></div> : <>{capCard}{register}{manage}</>}
        </div>
      );
    },

    newSession: () => {
      const t = new Date(); t.setHours(0, 0, 0, 0);
      const c = e.cls(nw.cls);
      const create = async () => {
        if (!nw.start || !nw.cap || nw.cap < 1) return toast('Please add a start time and capacity.');
        const r = await rpc('create_sessions', { p_cls: nw.cls, p_date: nw.date, p_start: nw.start, p_cap: nw.cap, p_repeat: nw.repeat });
        if (r.err) return toast(r.err);
        setDay(nw.date); back(); const n = Number(r.count) || 1, sk = Number(r.skipped) || 0; toast(`${n} session${n > 1 ? 's' : ''} added to the ${T.timetable}.${sk ? ` ${sk} skipped: the ${T.venue} is closed then.` : ''}`);
      };
      return (
        <div className="narrow" style={{ padding: pad('20px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="field">{T.Session}<select className="input" value={nw.cls} onChange={ev => setNw({ ...nw, cls: ev.target.value })}>{D.classes.filter(x => x.active || x.id === nw.cls).map(x => <option key={x.id} value={x.id}>{x.name} — {e.ins(x.ins).name}</option>)}</select></label>
          <label className="field">Date<select className="input" value={nw.date} onChange={ev => setNw({ ...nw, date: ev.target.value })}>{Array.from({ length: 56 }, (_, i) => iso(addDays(t, i))).map(ds => <option key={ds} value={ds}>{fmtDL(ds)}</option>)}</select></label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field">Start time<input className="input" type="time" value={nw.start} onChange={ev => setNw({ ...nw, start: ev.target.value })} style={{ fontSize: 15, padding: '0 12px' }} /></label>
            <label className="field">Capacity<input className="input" type="number" min={1} value={nw.cap} onChange={ev => setNw({ ...nw, cap: Number(ev.target.value) })} style={{ fontSize: 15, padding: '0 12px' }} /></label>
          </div>
          <label className="field">Repeat<select className="input" value={nw.repeat} onChange={ev => setNw({ ...nw, repeat: Number(ev.target.value) })}>{[1, 4, 8, 12].map(n => <option key={n} value={n}>{n === 1 ? 'Just once' : `Weekly for ${n} weeks`}</option>)}</select></label>
          <div className="blush" style={{ padding: '12px 14px', font: '500 13px/20px var(--font-body)', color: 'var(--brand-ink)' }}>{c?.name} · {fmtD(nw.date)} at {fmtT(nw.start || '00:00')} · {nw.cap} places{nw.repeat > 1 ? ` · repeats weekly ×${nw.repeat}` : ''}</div>
          {e.closedOn(nw.date) && <div className="note">The {T.venue} is closed on {fmtD(nw.date)}{e.closedOn(nw.date)!.reason ? ` (${e.closedOn(nw.date)!.reason})` : ''}, so that date will be skipped.</div>}
          <Button onClick={create}>Add to {T.Timetable}</Button>
        </div>
      );
    },

    bookings: () => {
      const ql = bq.trim().toLowerCase();
      const bl = D.bookings.filter(b => {
        const s = e.sess(b.session_id); if (!s) return false; const u = e.user(b.user_id);
        if (bStatus !== 'all' && !(b.status === bStatus || (bStatus === 'waitlisted' && b.status === 'offered'))) return false;
        if (ql && !(`${u?.first} ${u?.last} ${u?.email} ${e.cls(s.cls).name} ${e.ins(s.ins).name}`.toLowerCase().includes(ql))) return false;
        return Math.abs(e.start(s) - now) < 14 * 864e5;
      }).sort((a, b) => Math.abs(e.start(e.sess(a.session_id)!) - now) - Math.abs(e.start(e.sess(b.session_id)!) - now)).slice(0, 60);
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!wide && <h1 className="t-h1o">Bookings</h1>}
          <input type="search" aria-label="Search bookings" placeholder={`Search name, email, ${T.session} or ${T.provider}`} value={bq} onChange={ev => setBq(ev.target.value)} className="input sm" style={wide ? { maxWidth: 420 } : undefined} />
          <div className="hscroll" style={wide ? undefined : { margin: '0 -16px', padding: '0 16px' }}>{[['all', 'All'], ['confirmed', 'Confirmed'], ['waitlisted', 'Waitlist'], ['cancelled', 'Cancelled'], ['attended', 'Attended']].map(([k, l]) => <Chip key={k} on={bStatus === k} label={l} onClick={() => setBStatus(k)} style={{ padding: '0 12px' }} />)}</div>
          <span className="t-meta">Showing bookings within two weeks of today</span>
          {wide ? <table className="tbl"><thead><tr><th>{T.Customer}</th><th>{T.Session}</th><th>Date</th><th>{T.Provider}</th><th>Paid with</th><th>Status</th></tr></thead><tbody>
            {bl.map(b => { const s = e.sess(b.session_id)!, x = st(b.status), u = e.user(b.user_id), open = () => { setSel(b.id); setSheet('booking'); }; return <tr key={b.id} role="button" tabIndex={0} onClick={open} onKeyDown={ev => ev.key === 'Enter' && open()}>
              <td><span className="col"><span className="t-strong14">{e.userName(b.user_id)}</span><span className="t-muted12">{u?.email}</span></span></td><td>{e.cls(s.cls).name}</td><td style={{ whiteSpace: 'nowrap' }}>{fmtD(s.date)} · {fmtT(hhmm(s.start_time))}</td><td>{e.ins(s.ins).name}</td><td className="t-muted12">{e.payLabel(b) || '—'}</td><td><Pill tone={x}>{x.label}</Pill></td>
            </tr>; })}
            {bl.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center' }}>No bookings match.</td></tr>}
          </tbody></table> :
          <div className="card-md col">
            {bl.map(b => { const s = e.sess(b.session_id)!, x = st(b.status); return <button key={b.id} className="listbtn" style={{ padding: '12px 14px' }} onClick={() => { setSel(b.id); setSheet('booking'); }}>
              <span className="col" style={{ minWidth: 0 }}><span className="t-strong14">{e.userName(b.user_id)}</span><span className="t-muted12">{e.cls(s.cls).name} · {fmtD(s.date)} · {fmtT(hhmm(s.start_time))}</span></span><Pill tone={x} style={{ alignSelf: 'center' }}>{x.label}</Pill>
            </button>; })}
            {bl.length === 0 && <span className="t-small" style={{ textAlign: 'center', padding: 20 }}>No bookings match.</span>}
          </div>}
        </div>
      );
    },

    customers: () => {
      const ql = cq.trim().toLowerCase();
      const list = D.profiles.filter(u => u.role === 'customer' && (!ql || `${u.first} ${u.last} ${u.email}`.toLowerCase().includes(ql))).sort((a, b) => a.first.localeCompare(b.first));
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!wide && <h1 className="t-h1o">{T.Customers}</h1>}
          <input type="search" aria-label="Search customers" placeholder="Search by name or email" value={cq} onChange={ev => setCq(ev.target.value)} className="input sm" style={wide ? { maxWidth: 420 } : undefined} />
          {wide ? <table className="tbl"><thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Attended</th><th>Next {T.session}</th><th style={{ textAlign: 'right' }}>Credits</th></tr></thead><tbody>
            {list.map(u => { const cr = e.activePasses(u.id).reduce((a, p) => a + e.bal(p.id), 0), mine = D.bookings.filter(b => b.user_id === u.id);
              const next = mine.filter(b => b.status === 'confirmed').map(b => e.sess(b.session_id)).filter((x): x is Session => !!x && e.start(x) > now).sort((a, b) => e.start(a) - e.start(b))[0];
              const open = () => go('customer', { uid: u.id });
              return <tr key={u.id} role="button" tabIndex={0} onClick={open} onKeyDown={ev => ev.key === 'Enter' && open()} style={{ opacity: u.active ? 1 : 0.6 }}>
                <td><span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Avatar initials={((u.first[0] || '?') + (u.last[0] || '')).toUpperCase()} size={32} /><span className="t-strong14">{u.first} {u.last}{!u.active ? ' (deactivated)' : ''}</span></span></td>
                <td>{u.email}</td><td style={{ whiteSpace: 'nowrap' }}>{fmtTs(u.joined)}</td><td>{mine.filter(b => b.status === 'attended').length}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{next ? `${e.cls(next.cls).name}, ${fmtD(next.date)}` : '—'}</td><td className="num" style={{ color: 'var(--brand)' }}>{cr ? `${cr} credits` : `No ${T.bundle}`}</td>
              </tr>; })}
            {list.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center' }}>No customers match.</td></tr>}
          </tbody></table> :
          <div className="card-md col">
            {list.map(u => { const cr = e.activePasses(u.id).reduce((a, p) => a + e.bal(p.id), 0); return <button key={u.id} className="listbtn" style={{ padding: '10px 14px', gap: 12, justifyContent: 'flex-start' }} onClick={() => go('customer', { uid: u.id })}>
              <Avatar initials={((u.first[0] || '?') + (u.last[0] || '')).toUpperCase()} size={36} />
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}><span className="t-strong14">{u.first} {u.last}{!u.active ? ' (deactivated)' : ''}</span><span className="t-muted12" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email}</span></span>
              <span style={{ font: '500 12px/16px var(--font-body)', color: 'var(--brand)', flex: 'none' }}>{cr ? `${cr} credits` : `No ${T.bundle}`}</span>
            </button>; })}
            {list.length === 0 && <span className="t-small" style={{ textAlign: 'center', padding: 20 }}>No customers match.</span>}
          </div>}
        </div>
      );
    },

    customer: () => {
      const u = e.user(P.uid); if (!u) return <Missing />;
      const bks = D.bookings.filter(b => b.user_id === u.id && e.sess(b.session_id)).sort((a, b) => e.start(e.sess(b.session_id)!) - e.start(e.sess(a.session_id)!));
      const att = bks.filter(b => b.status === 'attended').length, ns = bks.filter(b => b.status === 'noshow').length;
      const passes = D.passes.filter(p => p.user_id === u.id).sort((a, b) => ms(b.purchased) - ms(a.purchased));
      const pays = D.payments.filter(p => p.user_id === u.id).sort((a, b) => ms(b.at) - ms(a.at)).slice(0, 6);
      const noteVal = notes ?? D.notes[u.id] ?? '';
      const profile = (<>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><Avatar initials={((u.first[0] || '?') + (u.last[0] || '')).toUpperCase()} size={56} />
            <div className="col" style={{ gap: 2, minWidth: 0 }}><span style={{ font: '700 22px/28px var(--font-display)', color: 'var(--text-strong)' }}>{u.first} {u.last}</span><span style={{ font: '400 13px/18px var(--font-body)', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{u.email}</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Customer since {fmtTs(u.joined)}</span></div></div>
          <div className="card-sm" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 2, font: '400 13px/20px var(--font-body)', color: 'var(--text-body)' }}>
            <span>{att} attended · {ns} no-show · {bks.filter(b => b.status === 'cancelled').length} cancelled</span><span style={{ color: 'var(--text-subtle)' }}>{u.marketing ? 'Opted in to marketing' : 'Essential messages only'}</span>
          </div>
          <div className="col" style={{ gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 className="t-h2s">{T.Bundles}</h2><SmallButton tone="outline" onClick={() => act('grant_comp_credit', { p_user: u.id }, 'Complimentary credit granted.')}>+ Comp Credit</SmallButton></div>
            {passes.map(p => { const active = ms(p.expires) > now; return <div key={p.id} className="card-sm" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div className="col"><span className="t-strong14">{e.prod(p.product).name}{p.comp ? ' (comp)' : ''}</span><span className="t-muted12">{e.bal(p.id)} / {p.total} credits · {active ? 'Expires ' : 'Expired '}{fmtTs(p.expires)}</span></div>
              {active && <SmallButton onClick={() => { setSel(p.id); setAdj({ delta: 1, reason: '', err: '' }); setSheet('adjust'); }}>Adjust</SmallButton>}
            </div>; })}
            {passes.length === 0 && <span style={{ font: '400 13px/18px var(--font-body)', color: 'var(--text-muted)' }}>No {T.bundles}.</span>}
          </div>
      </>);
      const history = (<>
          {bks.length > 0 && <div className="col" style={{ gap: 8 }}><h2 className="t-h2s">Bookings</h2><div className="card-sm col">
            {bks.slice(0, wide ? 20 : 8).map(b => { const s = e.sess(b.session_id)!, x = st(b.status); return <button key={b.id} className="listbtn" style={{ padding: '10px 14px' }} onClick={() => { setSel(b.id); setSheet('booking'); }}>
              <span className="col"><span style={{ font: '600 13px/18px var(--font-body)', color: 'var(--text-strong)' }}>{e.cls(s.cls).name}</span><span className="t-muted12">{fmtD(s.date)} · {fmtT(hhmm(s.start_time))}</span></span><Pill tone={x} style={{ alignSelf: 'center' }}>{x.label}</Pill>
            </button>; })}
          </div></div>}
          {pays.length > 0 && <div className="col" style={{ gap: 8 }}><h2 className="t-h2s">Payments</h2><div className="card-sm col">
            {pays.map(p => <div key={p.id} className="listrow" style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span className="col" style={{ minWidth: 0 }}><span style={{ font: '500 13px/18px var(--font-body)', color: 'var(--text-strong)' }}>{p.label}</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-muted)' }}>{fmtTs(p.at)} · {st(p.status).label}</span></span>
              <span style={{ font: '700 13px/18px var(--font-body)', color: 'var(--text-strong)', flex: 'none' }}>{money(p.amount)}</span>
            </div>)}
          </div></div>}
      </>);
      const notesBlock = (<>
          <div className="col" style={{ gap: 8 }}><h2 className="t-h2s">Internal Notes</h2>
            <textarea className="input" rows={3} value={noteVal} onChange={ev => setNotes(ev.target.value)} placeholder="Injuries, preferences… (never shown to the customer)" aria-label="Internal notes" style={{ fontSize: 14, lineHeight: '20px' }} />
            <SmallButton tone="brand" onClick={async () => { const r = await act('save_customer_note', { p_user: u.id, p_notes: noteVal }, 'Internal note saved (never shown to the customer).'); if (!r.err) setNotes(null); }} style={{ alignSelf: 'flex-end' }}>Save Note</SmallButton>
          </div>
          <Button variant="outline" fullWidth onClick={() => confirm(u.active ? `Deactivate ${u.first}’s account?` : `Reactivate ${u.first}’s account?`, u.active ? 'They won’t be able to sign in or book. Their history is kept.' : 'They’ll be able to sign in and book again.', u.active ? 'Deactivate' : 'Reactivate', () => act('set_customer_active', { p_user: u.id, p_active: !u.active }))}>{u.active ? 'Account active' : 'Account deactivated'} — Change</Button>
      </>);
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 16 }}>
          {wide ? <div className="split"><div>{profile}{notesBlock}</div><div>{history}</div></div> : <>{profile}{history}{notesBlock}</>}
        </div>
      );
    },

    more: () => (
      <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><Avatar initials={meLabel.ini} size={48} /><div className="col"><span style={{ font: '700 20px/26px var(--font-display)', color: 'var(--text-strong)' }}>{meLabel.name}</span><span style={{ font: '500 13px/18px var(--font-body)', color: 'var(--brand)' }}>{meLabel.role}</span></div></div>
        <div className="card-md col">
          <NavRow label="Appointment Requests" onClick={() => go('requests')} right={pend.length > 0 && <span style={{ minWidth: 22, height: 22, borderRadius: 11, background: 'var(--brand)', color: '#fff', font: '600 12px/22px var(--font-body)', textAlign: 'center', padding: '0 6px' }}>{pend.length}</span>} />
          {C.features.events && <NavRow label={`Events & ${T.Events}`} onClick={() => go('events')} />}
          <NavRow label={`${T.Bundles} & Pricing`} onClick={() => go('products')} />
          <NavRow label="Payments" onClick={() => go('payments')} />
          <NavRow label="Reports & Export" onClick={() => go('reports')} />
          <NavRow label={T.Sessions} onClick={() => go('classes')} />
          <NavRow label={T.Providers} onClick={() => go('instructors')} />
          <NavRow label={`${T.Venue} Settings`} onClick={() => go('settings')} />
          <NavRow label="Audit Log" onClick={() => go('audit')} />
        </div>
        <Button variant="outline" fullWidth onClick={() => { sb.signOut(sm?.signIn); setStack([]); setSheet(null); }}>Sign Out</Button>
        {onSwitch && <button onClick={onSwitch} className="t-quiet">Switch to the {T.Customer} App</button>}
      </div>
    ),

    requests: () => {
      const reqs = D.requests.slice().sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1) || ms(b.created) - ms(a.created));
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="cards">{reqs.map(r => { const x = st(r.status); return (
            <div key={r.id} className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ font: '600 15px/20px var(--font-body)', color: 'var(--text-strong)' }}>{e.userName(r.user_id)}</span><Pill tone={x}>{x.label.replace(' — not confirmed', '')}</Pill></div>
              <span style={{ font: '600 13px/18px var(--font-body)', color: 'var(--brand)' }}>{r.enquiry || e.svc(r.service)?.name || r.service}</span>
              <span style={{ font: '400 13px/18px var(--font-body)', color: 'var(--text-body)' }}>{r.slot === 'Enquiry' ? 'General enquiry' : `Preferred ${fmtD(r.date)} · ${r.slot}`}</span>
              {r.msg && <span style={{ font: 'italic 400 13px/20px var(--font-body)', color: 'var(--text-body)' }}>“{r.msg}”</span>}
              <span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Received {fmtTsT(r.created)}</span>
              {r.status === 'pending' && <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <SmallButton tone="brand" onClick={() => act('set_request_status', { p_request: r.id, p_status: 'accepted' }, 'Accepted — customer notified.')}>Accept</SmallButton>
                <SmallButton tone="outline" onClick={() => act('set_request_status', { p_request: r.id, p_status: 'declined' }, 'Declined — customer notified.')}>Decline</SmallButton>
              </div>}
              {r.status === 'accepted' && <SmallButton tone="outline" onClick={() => act('set_request_status', { p_request: r.id, p_status: 'completed' })} style={{ alignSelf: 'flex-start' }}>Mark Completed</SmallButton>}
            </div>); })}</div>
          {reqs.length === 0 && <span className="t-small" style={{ textAlign: 'center', padding: 20 }}>No requests yet.</span>}
        </div>
      );
    },

    events: () => (
      <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="cards">{D.events.map(x => <div key={x.id} className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="t-card">{x.name}</span>
          <span className="t-muted12">{x.date ? `${fmtD(x.date)} · ${fmtT(hhmm(x.start_time!))}` : 'Dates on enquiry'} · {x.price == null ? 'On enquiry' : money(x.price) + (x.early != null ? ` · early-bird ${money(x.early)}` : '')}</span>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ font: '600 13px/18px var(--font-body)', color: 'var(--brand)' }}>{x.cap ? `${e.evTaken(x.id)} / ${x.cap} booked` : 'Enquiries only'}</span>
            <Toggle on={x.published} label={<span style={{ font: '500 12px/16px var(--font-body)', color: 'var(--text-body)' }}>{x.published ? 'Published' : 'Hidden'}</span>} onClick={() => act('set_event_published', { p_event: x.id, p_published: !x.published })} style={{ width: 'auto', gap: 8 }} />
          </div>
        </div>)}</div>
      </div>
    ),

    products: () => (
      <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ font: '400 13px/20px var(--font-body)', color: 'var(--text-muted)' }}>Price changes apply to future purchases only. Existing {T.bundles} keep their credits and expiry.</span>
        <div className="cards">{D.products.map(p => {
          const sold = D.payments.filter(x => x.kind === 'Pass' && x.product_id === p.id && x.status !== 'failed');
          const input = prices[p.id] ?? (p.price / 100).toFixed(2);
          const save = async () => { const v = parseFloat(input); if (isNaN(v) || v < 0) return toast('Enter a valid price.'); const r = await act('set_product_price', { p_product: p.id, p_price: Math.round(v * 100) }, 'Price updated for future purchases.'); if (!r.err) setPrices(({ [p.id]: _, ...rest }) => rest); };
          return (
            <div key={p.id} className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="t-card">{p.name}</span><span style={{ font: '700 16px/21px var(--font-body)', color: 'var(--brand)' }}>{money(p.price)}</span></div>
              <span className="t-muted12">{p.credits} credits · {p.weeks} weeks · {p.scope === 'kids' ? kidsCat || 'Kids' : `Adult ${T.sessions}`} · {sold.length} sold · {money(sold.reduce((a, x) => a + x.amount, 0))}</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ font: '600 14px/20px var(--font-body)', color: 'var(--text-body)' }}>{C.currencySymbol}</span>
                <input inputMode="decimal" aria-label={`${p.name} price`} value={input} onChange={ev => setPrices({ ...prices, [p.id]: ev.target.value })} style={{ width: 90, height: 36, border: '1px solid var(--border-input)', borderRadius: 8, padding: '0 10px', font: '400 14px/20px var(--font-body)' }} />
                <SmallButton onClick={save}>Save</SmallButton>
                <span style={{ flex: 1 }} />
                <Toggle on={p.on_sale} label={<span style={{ font: '500 12px/16px var(--font-body)', color: 'var(--text-body)' }}>{p.on_sale ? 'On sale' : 'Not on sale'}</span>} onClick={() => act('set_product_on_sale', { p_product: p.id, p_on_sale: !p.on_sale })} style={{ width: 'auto', gap: 8 }} />
              </div>
            </div>);
        })}</div>
      </div>
    ),

    payments: () => {
      const ql = pq.trim().toLowerCase();
      const pays = D.payments.filter(p => ms(p.at) <= now).filter(p => !ql || `${e.userName(p.user_id)} ${p.label} ${p.ref}`.toLowerCase().includes(ql)).sort((a, b) => ms(b.at) - ms(a.at)).slice(0, 50);
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input type="search" aria-label="Search payments" placeholder="Search name, item or reference" value={pq} onChange={ev => setPq(ev.target.value)} className="input sm" style={wide ? { maxWidth: 420 } : undefined} />
          <span style={{ font: '500 12px/16px var(--font-body)', color: 'var(--brand-ink)', background: 'var(--surface-blush)', borderRadius: 6, padding: '6px 10px' }}>Test mode — no real money moves</span>
          {wide ? <table className="tbl"><thead><tr><th>When</th><th>{T.Customer}</th><th>Item</th><th>Reference</th><th>Status</th><th style={{ textAlign: 'right' }}>Amount</th><th /></tr></thead><tbody>
            {pays.map(p => { const x = st(p.status), name = e.userName(p.user_id); return <tr key={p.id}>
              <td style={{ whiteSpace: 'nowrap' }}>{fmtTsT(p.at)}</td><td className="t-strong14">{name}</td><td>{p.label}</td><td className="t-muted12">{p.ref}</td><td><Pill tone={x}>{x.label}</Pill></td><td className="num">{money(p.amount)}</td>
              <td style={{ textAlign: 'right' }}>{p.status === 'succeeded' && <SmallButton tone="outline" onClick={() => confirm(`Refund ${money(p.amount)} to ${name.split(' ')[0]}?`, `${p.label} · ${p.ref}. In test mode no money moves; in production this calls the payment provider and is confirmed by webhook.`, 'Issue Refund', () => act('refund_payment', { p_payment: p.id }, 'Refund recorded.'))}>Refund</SmallButton>}</td>
            </tr>; })}
          </tbody></table> :
          <div className="card-md col">
            {pays.map(p => { const x = st(p.status), name = e.userName(p.user_id); return <div key={p.id} className="listrow" style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ font: '600 13px/18px var(--font-body)', color: 'var(--text-strong)' }}>{name}</span><span style={{ font: '700 13px/18px var(--font-body)', color: 'var(--text-strong)' }}>{money(p.amount)}</span></div>
              <span className="t-muted12">{p.label}</span>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>{fmtTsT(p.at)} · <span style={{ padding: '0 6px', borderRadius: 4, background: x.bg, color: x.fg, fontWeight: 600 }}>{x.label}</span></span>
                {p.status === 'succeeded' && <button onClick={() => confirm(`Refund ${money(p.amount)} to ${name.split(' ')[0]}?`, `${p.label} · ${p.ref}. In test mode no money moves; in production this calls the payment provider and is confirmed by webhook.`, 'Issue Refund', () => act('refund_payment', { p_payment: p.id }, 'Refund recorded.'))} className="t-link" style={{ padding: '6px 0', fontSize: 12, lineHeight: '16px' }}>Refund</button>}
              </div>
            </div>; })}
          </div>}
        </div>
      );
    },

    reports: () => {
      const from = now - period * 864e5;
      const pays = D.payments.filter(p => ms(p.at) >= from && ms(p.at) <= now && p.status !== 'failed');
      const gross = pays.reduce((a, p) => a + p.amount, 0), refunds = pays.filter(p => p.status === 'refunded').reduce((a, p) => a + p.amount, 0);
      const pastS = D.sessions.filter(s => s.status !== 'cancelled' && e.start(s) >= from && e.start(s) <= now);
      const pastIds = new Set(pastS.map(s => s.id));
      const pastB = D.bookings.filter(b => pastIds.has(b.session_id));
      const att = pastB.filter(b => b.status === 'attended').length, ns = pastB.filter(b => b.status === 'noshow').length;
      const occ = pastS.length ? Math.round(pastS.reduce((a, s) => a + e.taken(s.id) / s.cap, 0) / pastS.length * 100) : 0;
      const allB = D.bookings.filter(b => ms(b.created) >= from && ms(b.created) <= now);
      const byCls: Record<string, number> = {};
      pastB.filter(b => ['attended', 'noshow'].includes(b.status)).forEach(b => { const n = e.cls(e.sess(b.session_id)!.cls).name; byCls[n] = (byCls[n] || 0) + 1; });
      const top = Object.entries(byCls).sort((a, b) => b[1] - a[1]).slice(0, 5), mx = top.length ? top[0][1] : 1;
      const passPays = pays.filter(p => p.kind === 'Pass');
      const tiles: [string, string][] = [['Bookings', String(allB.length)], [`${T.Sessions} run`, String(pastS.length)], ['Avg occupancy', occ + '%'], ['Attendance rate', att + ns ? Math.round(att / (att + ns) * 100) + '%' : '—'],
        ['Cancellation rate', allB.length ? Math.round(allB.filter(b => b.status === 'cancelled').length / allB.length * 100) + '%' : '—'], [`New ${T.customers}`, String(D.profiles.filter(u => u.role === 'customer' && ms(u.joined) >= from).length)]];
      const exportCsv = async () => {
        await rpc('log_export', { p_days: period });
        const rows = [['Booking ID', T.Customer, 'Email', T.Session, 'Date', 'Time', T.Provider, 'Status', 'Method', `Amount (${C.currency})`]].concat(pastB.map(b => {
          const s = e.sess(b.session_id)!, u = e.user(b.user_id);
          return [b.id, u ? `${u.first} ${u.last}` : '', u?.email || '', e.cls(s.cls).name, s.date, hhmm(s.start_time), e.ins(s.ins).name, b.status, b.method || '', (b.amount / 100).toFixed(2)];
        }));
        download(`${C.id}-bookings-last-${period}-days.csv`, rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
        toast('CSV downloaded.');
      };
      return (
        <div className="narrow" style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8 }}>{[7, 30, 90].map(n => <Chip key={n} on={period === n} label={`Last ${n} days`} onClick={() => setPeriod(n)} style={{ flex: 1, height: 36, fontSize: 12, padding: 0 }} />)}</div>
          <div style={{ borderRadius: 16, padding: 18, background: 'var(--brand-gradient)', color: '#fff', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ font: '500 12px/16px var(--font-body)' }}>Net revenue (test mode)</span><span style={{ font: '700 34px/40px var(--font-display)' }}>{money(gross - refunds)}</span><span style={{ font: '400 12px/16px var(--font-body)' }}>{money(gross)} taken · −{money(refunds)} refunded</span>
          </div>
          <div className="stats">
            {tiles.map(([l, v]) => <div key={l} className="card-sm" style={{ padding: '12px 14px' }}><div style={{ font: '500 12px/16px var(--font-body)', color: 'var(--text-muted)' }}>{l}</div><div style={{ font: '700 24px/30px var(--font-display)', color: 'var(--text-strong)' }}>{v}</div></div>)}
          </div>
          <div className="card-sm" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', font: '500 13px/20px var(--font-body)', color: 'var(--text-body)' }}><span>{T.Bundle} sales</span><span style={{ fontWeight: 600, color: 'var(--text-strong)' }}>{passPays.length} · {money(passPays.reduce((a, p) => a + p.amount, 0))}</span></div>
          {top.length > 0 && <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ font: '600 16px/22px var(--font-display)', color: 'var(--text-strong)' }}>Most Popular {T.Sessions}</span>
            {top.map(([name, n]) => <div key={name} className="col" style={{ gap: 4 }}><div style={{ display: 'flex', justifyContent: 'space-between', font: '500 13px/18px var(--font-body)', color: 'var(--text-body)' }}><span>{name}</span><span>{n}</span></div><div className="bar"><div style={{ width: Math.round(n / mx * 100) + '%' }} /></div></div>)}
          </div>}
          <Button variant="outline" fullWidth onClick={exportCsv}>Export Bookings CSV</Button>
        </div>
      );
    },

    instructors: () => (
      <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ font: '400 13px/20px var(--font-body)', color: 'var(--text-muted)' }}>Hidden {T.providers} don’t appear to {T.customers}.</span>
          <SmallButton tone="brand" onClick={() => openIns()}>+ Add {T.Provider}</SmallButton>
        </div>
        <div className="cards">{D.instructors.map(i => <div key={i.id} onClick={() => openIns(i.id)} role="button" tabIndex={0} className="card-sm" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', opacity: i.active ? 1 : 0.6 }}>
          <Avatar initials={i.ini} size={40} />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}><span className="t-strong14">{i.name}{i.active ? '' : ' (hidden)'}</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-muted)' }}>{i.role} · {D.sessions.filter(s => s.ins === i.id && e.start(s) > now && s.status !== 'cancelled').length} upcoming sessions</span></div>
          <span onClick={ev => ev.stopPropagation()}><Toggle on={i.active} onClick={() => act('set_instructor_active', { p_ins: i.id, p_active: !i.active })} style={{ width: 'auto' }} /></span>
        </div>)}</div>
      </div>
    ),

    insEdit: () => {
      const save = async () => {
        if (!inf.name.trim()) return setInf({ ...inf, err: `Please enter the ${T.provider}’s name.` });
        setInf({ ...inf, busy: true, err: '' });
        const r = await rpc('save_instructor', { p_id: inf.id || null, p_name: inf.name, p_role: inf.role, p_bio: inf.bio });
        if (r.err) return setInf(f => ({ ...f, busy: false, err: r.err! }));
        setInf(f => ({ ...f, busy: false })); back(); toast(inf.id ? `${T.Provider} updated.` : `${inf.name.trim()} added to the team.`);
      };
      const cur = inf.id ? D.instructors.find(i => i.id === inf.id) : undefined;
      const classCount = cur ? D.classes.filter(c => c.ins === cur.id && c.active).length : 0;
      return (
        <div style={{ padding: pad('20px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="lay"><div>
          <label className="field">Name<input className="input" value={inf.name} onChange={ev => setInf({ ...inf, name: ev.target.value, err: '' })} placeholder="e.g. Amy Lee" /></label>
          <label className="field">Role<input className="input" value={inf.role} onChange={ev => setInf({ ...inf, role: ev.target.value })} placeholder={C.defaults.providerRole} /></label>
          <label className="field">Bio<textarea className="input" rows={4} value={inf.bio} onChange={ev => setInf({ ...inf, bio: ev.target.value })} placeholder="A sentence or two for the Meet the Team page" /></label>
          {cur && <Toggle on={cur.active} label={`Shown to ${T.customers}`} onClick={() => act('set_instructor_active', { p_ins: cur.id, p_active: !cur.active })} />}
          <Err text={inf.err} />
          <Button onClick={save} disabled={inf.busy}>{inf.busy ? 'Saving…' : inf.id ? 'Save Changes' : `Add ${T.Provider}`}</Button>
          </div><div>
          {cur && coverCard(cur)}
          {cur && <Button variant="outline" fullWidth onClick={() => confirm(`Remove ${cur.name}?`, classCount ? `${cur.name} is the ${T.provider} for ${classCount} ${classCount > 1 ? T.sessions : T.session}. They’ll be hidden rather than deleted, so past bookings stay intact — reassign their ${T.sessions} afterwards.` : 'If they’ve never taught a session they’ll be deleted; otherwise they’ll be hidden so past bookings stay intact.', `Remove ${T.Provider}`, async () => { const r = await rpc('remove_instructor', { p_id: cur.id }); toast(r.err || String(r.msg)); if (!r.err) back(); })}>Remove {T.Provider}</Button>}</div></div>
        </div>
      );
    },

    classes: () => {
      const list = D.classes.slice().sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ font: '400 13px/20px var(--font-body)', color: 'var(--text-muted)' }}>Add sessions for a {T.session} from the {T.Timetable}.</span>
            <SmallButton tone="brand" onClick={() => openClass()}>+ Add {T.Session}</SmallButton>
          </div>
          <div className="cards">{list.map(c => <div key={c.id} onClick={() => openClass(c.id)} role="button" tabIndex={0} className="card-sm" style={{ padding: 10, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', opacity: c.active ? 1 : 0.6 }}>
            <img src={img(c.img)} alt="" style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', flex: 'none' }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="t-card">{c.name}{c.active ? '' : ' (archived)'}</span>
              <span className="t-muted12">{e.ins(c.ins).name} · {c.dur} min · {c.format}</span>
              <span style={{ font: '600 12px/16px var(--font-body)', color: 'var(--brand)' }}>{c.price === 0 ? 'Free' : money(c.price)}{c.pass ? ` or ${T.bundle}` : ''}</span>
            </div>
            <span style={{ color: 'var(--brand)', font: '400 20px/20px var(--font-body)' }}>›</span>
          </div>)}</div>
        </div>
      );
    },

    classEdit: () => {
      const cur = cf2.id ? D.classes.find(c => c.id === cf2.id) : undefined;
      const f = cf2, set = (o: Partial<typeof EMPTY_CLASS>) => setCf2({ ...cf2, ...o, err: '' });
      const insOpts = D.instructors.filter(i => i.active || i.id === f.ins);
      const cats = C.categories.includes(f.cat) ? C.categories : [...C.categories, f.cat];
      const photos: [string, string][] = PHOTOS.some(p => p[0] === f.img) ? PHOTOS : [[f.img, 'Current photo'], ...PHOTOS];
      const levels = [...new Set(D.classes.map(c => c.level))];
      const upcoming = cur ? D.sessions.filter(s => s.cls === cur.id && s.status !== 'cancelled' && e.start(s) > now).length : 0;
      const save = async () => {
        const price = parseFloat(f.price);
        if (!f.name.trim()) return set({ err: `Please enter a ${T.session} name.` });
        if (!f.ins) return set({ err: `Please choose an ${T.provider}.` });
        if (isNaN(price) || price < 0) return set({ err: 'Enter a valid price.' });
        setCf2({ ...f, busy: true, err: '' });
        const r = await rpc('save_class', { p_id: f.id || null, p_name: f.name, p_cat: f.cat, p_ins: f.ins, p_dur: Number(f.dur), p_level: f.level, p_price: Math.round(price * 100),
          p_pass: f.pass, p_format: f.format, p_img: f.img, p_descr: f.descr, p_access: f.access });
        if (r.err) return setCf2(x => ({ ...x, busy: false, err: r.err! }));
        setCf2(x => ({ ...x, busy: false })); back(); toast(f.id ? `${T.Session} updated.` : `${f.name.trim()} added — now add sessions from the ${T.Timetable}.`);
      };
      const half = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 } as const;
      return (
        <div className="narrow" style={{ padding: pad('20px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 14 }}>
          <img src={img(f.img)} alt="" style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 12 }} />
          <label className="field">Photo<select className="input" value={f.img} onChange={ev => set({ img: ev.target.value })}>{photos.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field">{T.Session} name<input className="input" value={f.name} onChange={ev => set({ name: ev.target.value })} placeholder="e.g. Yin Yoga" /></label>
          <div style={half}>
            <label className="field">Category<select className="input" value={f.cat} onChange={ev => set({ cat: ev.target.value })}>{cats.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label className="field">{T.Provider}<select className="input" value={f.ins} onChange={ev => set({ ins: ev.target.value })}><option value="">Choose…</option>{insOpts.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
          </div>
          <div style={half}>
            <label className="field">Length (min)<input className="input" type="number" min={15} max={240} step={5} value={f.dur} onChange={ev => set({ dur: Number(ev.target.value) })} /></label>
            <label className="field">Drop-in price ({C.currencySymbol})<input className="input" inputMode="decimal" value={f.price} onChange={ev => set({ price: ev.target.value })} /></label>
          </div>
          <div style={half}>
            <label className="field">Format<select className="input" value={f.format} onChange={ev => set({ format: ev.target.value })}>{['In studio', 'Online', 'Hybrid'].map(x => <option key={x} value={x}>{x}</option>)}</select></label>
            <label className="field">Level<input className="input" list="class-levels" value={f.level} onChange={ev => set({ level: ev.target.value })} /><datalist id="class-levels">{levels.map(l => <option key={l} value={l} />)}</datalist></label>
          </div>
          <Toggle on={f.pass} label={`Can be booked with a ${T.bundleFull}`} sub={kidsCat && f.cat === kidsCat ? C.copy.kidsPassNames : C.copy.adultPassNames} onClick={() => set({ pass: !f.pass })} />
          <label className="field">Description<textarea className="input" rows={4} value={f.descr} onChange={ev => set({ descr: ev.target.value })} placeholder={`What to expect in this ${T.session}`} /></label>
          <label className="field">Accessibility notes<textarea className="input" rows={2} value={f.access} onChange={ev => set({ access: ev.target.value })} placeholder="Props provided, seated options…" /></label>
          {cur && <span className="t-meta">Changes to the instructor and length apply to sessions you add from now on. Name, price and description update everywhere.</span>}
          <Err text={f.err} />
          <Button onClick={save} disabled={f.busy}>{f.busy ? 'Saving…' : f.id ? 'Save Changes' : `Add ${T.Session}`}</Button>
          {cur && (cur.active
            ? <Button variant="outline" fullWidth onClick={() => confirm(`Remove ${cur.name}?`, upcoming ? `${cur.name} has ${upcoming} upcoming session${upcoming > 1 ? 's' : ''}. It will be archived (so booking history stays intact) and those sessions stay on the timetable until you cancel them.` : 'If it has never run it will be deleted; otherwise it will be archived so booking history stays intact.', `Remove ${T.Session}`, async () => { const r = await rpc('remove_class', { p_id: cur.id }); toast(r.err || String(r.msg)); if (!r.err) back(); })}>Remove {T.Session}</Button>
            : <Button variant="outline" fullWidth onClick={() => act('set_class_active', { p_id: cur.id, p_active: true }, `${cur.name} restored.`)}>Restore {T.Session}</Button>)}
        </div>
      );
    },

    settings: () => {
      const S = D.settings;
      const save = (o: Partial<typeof S>) => act('set_settings', { p_cancel_hours: o.cancel_hours ?? S.cancel_hours, p_offer_hours: o.offer_hours ?? S.offer_hours, p_reminders: o.reminders ?? S.reminders });
      return (
        <div style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="lay"><div>
          <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span className="col"><span style={{ font: '500 14px/20px var(--font-body)', color: 'var(--text-strong)' }}>Cancellation notice</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Hours before {T.session} for a free cancellation</span></span>
              <Stepper label="cancellation notice" value={`${S.cancel_hours}h`} onDec={() => S.cancel_hours > 0 && save({ cancel_hours: S.cancel_hours - 1 })} onInc={() => S.cancel_hours < 72 && save({ cancel_hours: S.cancel_hours + 1 })} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span className="col"><span style={{ font: '500 14px/20px var(--font-body)', color: 'var(--text-strong)' }}>Waitlist claim window</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Time to claim an offered place</span></span>
              <Stepper label="claim window" value={`${S.offer_hours}h`} onDec={() => S.offer_hours > 1 && save({ offer_hours: S.offer_hours - 1 })} onInc={() => S.offer_hours < 24 && save({ offer_hours: S.offer_hours + 1 })} />
            </div>
            <Toggle on={S.reminders} label={`${T.Session} reminder emails`} sub={`Sent 24 hours before, unless the ${T.customer} has turned them off`} onClick={() => save({ reminders: !S.reminders })} />
            {C.features.kidsPasses && S.kids_category !== undefined && <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span className="col"><span style={{ font: '500 14px/20px var(--font-body)', color: 'var(--text-strong)' }}>Kids {T.bundle} covers</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>Category kids {T.bundles} can be used for</span></span>
              <select value={S.kids_category ?? ''} onChange={ev => act('set_kids_category', { p_cat: ev.target.value || null }, 'Kids pass category updated.')} style={{ height: 40, maxWidth: 160, border: '1px solid var(--border-input)', borderRadius: 8, padding: '0 10px', font: '400 14px/20px var(--font-body)', background: '#fff' }}>
                <option value="">No kids {T.bundles}</option>
                {[...new Set([...C.categories, ...D.classes.map(c => c.cat)])].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>}
          </div>
          </div><div>
          {closedCard()}
          <div className="card-md" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6, font: '400 13px/20px var(--font-body)', color: 'var(--text-body)' }}>
            <span style={{ font: '600 16px/22px var(--font-display)', color: 'var(--text-strong)' }}>{T.Venue} Details</span><span>{C.name}</span><span>{C.venue.address}</span><span>{C.contact.email}</span><span>Time zone {C.timeZone} · Currency {C.currency} ({C.currencySymbol})</span>
          </div>
          {me!.role === 'owner' && <Button variant="outline" fullWidth onClick={() => confirm('Reset demonstration data?', `All bookings, passes, payments and requests are replaced with a fresh demo set built around today. The audit log is kept. Don’t use this once the ${T.venue} is live.`, 'Reset Demo', () => act('reset_demo', {}, 'Demo data reset.'))}>Reset Demo Data</Button>}</div></div>
        </div>
      );
    },

    audit: () => (
      <div className="narrow" style={{ padding: pad('16px 16px 28px'), display: 'flex', flexDirection: 'column', gap: 8 }}>
        {D.audit.slice(0, 60).map(a => <div key={a.id} style={{ background: '#fff', borderRadius: 10, padding: '10px 12px', boxShadow: '0 1px 3px rgba(0,0,0,.06)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ font: '500 13px/18px var(--font-body)', color: 'var(--text-strong)' }}>{a.action}</span><span style={{ font: '400 11px/16px var(--font-body)', color: 'var(--text-subtle)' }}>{a.actor_label} · {fmtTsT(a.at)}</span>
        </div>)}
      </div>
    )
  };

  // ---------------------------------------------------------------- sheets
  const sheets: Record<string, () => ReactNode> = {
    confirm: () => cf && <>
      <span className="t-sheet">{cf.title}</span>
      <span style={{ font: '400 14px/22px var(--font-body)', color: 'var(--text-body)' }}>{cf.body}</span>
      <Button onClick={() => { setSheet(null); cf.run(); }}>{cf.label}</Button>
      <Button variant="outline" fullWidth onClick={() => setSheet(null)}>Go Back</Button>
    </>,
    booking: () => {
      const b = D.bookings.find(x => x.id === sel), s = b && e.sess(b.session_id); if (!b || !s) return null;
      const u = e.user(b.user_id), x = st(b.status), late = (e.start(s) - now) / 36e5 < D.settings.cancel_hours;
      const pay = b.payment_id ? D.payments.find(p => p.id === b.payment_id) : undefined;
      const run = async (fn: string, args: Record<string, unknown>, ok: (r: Record<string, unknown>) => string) => { setSheet(null); const r = await rpc(fn, args); toast(r.err || ok(r)); };
      return <>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
          <div className="col" style={{ minWidth: 0 }}><span className="t-sheet">{u ? `${u.first} ${u.last}` : 'Customer'}</span><span style={{ font: '400 13px/18px var(--font-body)', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{u?.email}</span></div>
          <Pill tone={x} style={{ lineHeight: '22px' }}>{x.label}</Pill>
        </div>
        <div style={{ background: 'var(--surface-alt)', borderRadius: 12, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 4, font: '400 13px/20px var(--font-body)', color: 'var(--text-body)' }}>
          <span style={{ fontWeight: 600, color: 'var(--text-strong)' }}>{e.cls(s.cls).name}</span><span>{fmtDL(s.date)} · {fmtT(hhmm(s.start_time))} · {e.ins(s.ins).name}</span><span>{e.payLabel(b) || '—'}</span><span style={{ color: 'var(--text-subtle)', fontSize: 11 }}>Ref {pay ? pay.ref : '—'}</span>
        </div>
        {b.status !== 'cancelled' && <>
          {['confirmed', 'attended', 'noshow'].includes(b.status) && <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1 }}><Button variant="outline" fullWidth onClick={() => run('set_attendance', { p_booking: b.id, p_status: 'attended' }, () => 'Marked as attended.')}>Attended</Button></div>
            <div style={{ flex: 1 }}><Button variant="outline" fullWidth onClick={() => run('set_attendance', { p_booking: b.id, p_status: 'noshow' }, () => 'Marked as no-show.')}>No-show</Button></div>
          </div>}
          <span style={{ font: '400 12px/18px var(--font-body)', color: 'var(--text-muted)' }}>{late ? `Inside the ${D.settings.cancel_hours}-hour window — a standard cancellation won’t return credit or payment.` : `Outside the ${D.settings.cancel_hours}-hour window — credit/payment is returned as standard.`}</span>
          <Button variant="outline" fullWidth onClick={() => run('cancel_booking', { p_booking: b.id, p_override: false }, r => (r.restore || r.waitlist ? 'Cancelled — credit/payment returned.' : 'Cancelled — no credit returned (late).'))}>Cancel (Standard Policy)</Button>
          <Button onClick={() => run('cancel_booking', { p_booking: b.id, p_override: true }, () => 'Cancelled with override — credit/payment returned.')}>Cancel &amp; Restore Credit/Refund</Button>
        </>}
        <button onClick={() => { setSheet(null); go('customer', { uid: b.user_id }); }} className="t-link" style={{ padding: 8 }}>View Customer Profile</button>
      </>;
    },
    adjust: () => {
      const p = D.passes.find(x => x.id === sel); if (!p) return null;
      const bal = e.bal(p.id);
      const save = async () => { const r = await rpc('adjust_credits', { p_pass: p.id, p_delta: adj.delta, p_reason: adj.reason }); if (r.err) return setAdj({ ...adj, err: r.err }); setSheet(null); toast('Credits adjusted and logged.'); };
      return <>
        <span className="t-sheet">Adjust Credits</span>
        <span style={{ font: '400 14px/20px var(--font-body)', color: 'var(--text-body)' }}>{e.prod(p.product).name} · current balance {bal}</span>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <button className="step" style={{ width: 48, height: 48, borderRadius: 10, fontSize: 20 }} aria-label="Decrease" onClick={() => setAdj({ ...adj, delta: adj.delta - 1 === 0 ? -1 : adj.delta - 1, err: '' })}>−</button>
          <span style={{ font: '700 32px/40px var(--font-display)', color: 'var(--brand)', minWidth: 60, textAlign: 'center' }}>{(adj.delta > 0 ? '+' : '') + adj.delta}</span>
          <button className="step" style={{ width: 48, height: 48, borderRadius: 10, fontSize: 20 }} aria-label="Increase" onClick={() => setAdj({ ...adj, delta: adj.delta + 1 === 0 ? 1 : adj.delta + 1, err: '' })}>+</button>
        </div>
        <span style={{ font: '500 13px/18px var(--font-body)', color: 'var(--text-muted)', textAlign: 'center' }}>New balance: {bal + adj.delta}</span>
        <label className="field">Reason (required)<input className="input" value={adj.reason} onChange={ev => setAdj({ ...adj, reason: ev.target.value, err: '' })} placeholder="e.g. Goodwill — class moved" style={{ fontSize: 15, padding: '0 12px' }} /></label>
        <Err text={adj.err} />
        <Button onClick={save}>Save Adjustment</Button>
      </>;
    }
  };

  const title = TITLES[scr] || '';
  if (wide) {
    // Which sidebar entry a screen belongs to.
    const PARENT: Record<string, string> = { session: 'sessions', newSession: 'sessions', customer: 'customers', classEdit: 'classes', insEdit: 'instructors' };
    const here = PARENT[scr] || scr;
    const navItem = (key: string, label: string, icon: ReactNode, badge?: number) => (
      <button key={key} className="od-nav" aria-current={here === key ? 'page' : undefined} onClick={() => tab(key)} title={label}>
        {icon}<span className="lbl">{label}</span>{!!badge && <span className="od-badge">{badge}</span>}
      </button>);
    return (
      <div className="od" aria-label={T.management}>
        <nav className="od-side" aria-label="Studio">
          <div className="od-brand"><img src={IMG.logo} alt={C.name} style={{ height: 40, background: '#fff', borderRadius: 8, padding: '3px 6px', flex: 'none' }} /><span style={{ font: '600 14px/18px var(--font-body)' }}>{T.management}</span></div>
          {navItem('dash', 'Dashboard', ICONS.dash)}
          {navItem('sessions', T.Timetable, ICONS.calendar)}
          {navItem('bookings', 'Bookings', ICONS.check)}
          {navItem('customers', T.Customers, ICONS.people)}
          {navItem('requests', 'Requests', ICONS.inbox, pend.length)}
          <span className="od-group">Manage</span>
          {navItem('classes', T.Sessions, ICONS.mat)}
          {navItem('instructors', T.Providers, ICONS.user)}
          {C.features.events && navItem('events', `Events & ${T.Events}`, ICONS.star)}
          {navItem('products', `${T.Bundles} & Pricing`, ICONS.ticket)}
          {navItem('payments', 'Payments', ICONS.card)}
          {navItem('reports', 'Reports', ICONS.chart)}
          {navItem('settings', `${T.Venue} Settings`, ICONS.gear)}
          {navItem('audit', 'Audit Log', ICONS.list)}
          <div className="od-me">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Avatar initials={meLabel.ini} size={34} /><span className="col lbl" style={{ minWidth: 0 }}><span style={{ font: '600 13px/18px var(--font-body)' }}>{meLabel.name}</span><span style={{ font: '400 12px/16px var(--font-body)', color: 'rgba(255,255,255,.6)' }}>{meLabel.role}</span></span></div>
            {onSwitch && <button onClick={onSwitch} title={`Open the ${T.Customer} App`}><span className="lbl">Open the {T.Customer} App</span><span aria-hidden="true">↗</span></button>}
            <button onClick={() => { sb.signOut(sm?.signIn); setStack([]); setSheet(null); }} title="Sign Out"><span className="lbl">Sign Out</span><span className="only-narrow" aria-hidden="true">⎋</span></button>
          </div>
        </nav>
        <main className="od-main">
          <header className="od-top">
            {stack.length > 0 && <Back onClick={back} color="var(--text-strong)" />}
            <h1 style={{ paddingLeft: stack.length ? 0 : 8 }}>{title || { dash: 'Dashboard', sessions: T.Timetable, bookings: 'Bookings', customers: T.Customers }[scr] || ''}</h1>
            {scr !== 'dash' && <span className="t-small">{fmtDL(today)}</span>}
          </header>
          <div className="od-body" ref={scrollRef}><div className="od-page">{(screens[scr] || Missing)()}</div></div>
        </main>
        <Toast text={toastText} />
        <Sheet open={!!sheet} onClose={() => setSheet(null)} mobile={false}>{sheet && sheets[sheet]()}</Sheet>
      </div>
    );
  }
  return (
    <Phone mobile={mobile} wide={wide} dark label={T.management}>
      {isTab && <div style={{ height: 60, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', background: 'var(--surface-dark)', color: '#fff' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><img src={IMG.logo} alt={C.name} style={{ height: 36, background: '#fff', borderRadius: 8, padding: '3px 6px' }} /><span style={{ font: '600 13px/18px var(--font-body)' }}>{T.Venue}</span></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ font: '500 12px/16px var(--font-body)', color: 'var(--border-input)' }}>{meLabel.role}</span><Avatar initials={meLabel.ini} size={34} /></div>
      </div>}
      {!isTab && <BackHeader title={title} onBack={back} dark />}
      <Scroll ref={scrollRef}>{(screens[scr] || Missing)()}</Scroll>
      <Toast text={toastText} />
      <TabBar label="Studio" mobile={mobile} active={scr} onPick={tab} tabs={[
        { key: 'dash', label: 'Dashboard', icon: ICONS.dash }, { key: 'sessions', label: T.Timetable, icon: ICONS.calendar }, { key: 'bookings', label: 'Bookings', icon: ICONS.check },
        { key: 'customers', label: T.Customers, icon: ICONS.people }, { key: 'more', label: 'More', icon: ICONS.more }]} />
      <Sheet open={!!sheet} onClose={() => setSheet(null)} mobile={mobile}>{sheet && sheets[sheet]()}</Sheet>
    </Phone>
  );
}

function Missing() {
  return <div style={{ padding: 24 }} className="t-small">This item is no longer available.</div>;
}
