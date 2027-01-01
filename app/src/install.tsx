// "Add to Home Screen": the browser's own install prompt where there is one (Chrome and Edge on
// Android), otherwise short instructions (iPhone and iPad have no prompt). Hidden once installed.
import { useEffect, useState } from 'react';
import { C } from './config';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

// The prompt event can fire before any screen mounts, so keep it at module level.
let deferred: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(f => f());
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallEvent; changed(); });
window.addEventListener('appinstalled', () => { deferred = null; installed = true; changed(); });

const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function useInstall() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(n => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  if (installed || standalone()) return 'installed' as const;
  if (deferred) return 'prompt' as const;
  return isIOS ? 'ios' as const : 'other' as const;
}

const ShareIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Share" style={{ verticalAlign: '-3px' }}>
    <path d="M12 3v12M8 7l4-4 4 4" /><path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
  </svg>
);

// onDark: white text for the photo on the welcome screen.
export function AddToHomeScreen({ mobile, onDark }: { mobile: boolean; onDark?: boolean }) {
  const mode = useInstall();
  const [open, setOpen] = useState(false);
  if (!mobile || mode === 'installed') return null;

  const fg = onDark ? '#fff' : 'var(--brand)';
  const click = async () => {
    if (mode === 'prompt' && deferred) {
      const e = deferred; deferred = null; changed();
      await e.prompt();
      return;
    }
    setOpen(o => !o);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <button onClick={click} aria-expanded={mode === 'prompt' ? undefined : open}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', background: 'none', color: fg, font: '600 14px/20px var(--font-body)', cursor: 'pointer', padding: 8 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M12 8v6M9 11l3 3 3-3" />
        </svg>
        Add {C.shortName} to your Home Screen
      </button>
      {open && mode !== 'prompt' && (
        <div role="note" style={{ width: '100%', borderRadius: 12, padding: '12px 14px', font: '400 14px/21px var(--font-body)', textAlign: 'left',
          background: onDark ? 'rgba(255,255,255,.14)' : 'var(--surface-blush)', color: onDark ? '#fff' : 'var(--text-body)',
          backdropFilter: onDark ? 'blur(6px)' : undefined, WebkitBackdropFilter: onDark ? 'blur(6px)' : undefined }}>
          {mode === 'ios'
            ? <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>Tap <strong>Share</strong> <ShareIcon /> — at the bottom of the screen in Safari, or in the ⋯ menu in other browsers.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong>. {C.shortName} then opens full screen, like an app.</li>
              </ol>
            : <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>Open your browser menu (<strong>⋮</strong>, usually top right).</li>
                <li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
                <li>Confirm. {C.shortName} then opens full screen, like an app.</li>
              </ol>}
        </div>
      )}
    </div>
  );
}
