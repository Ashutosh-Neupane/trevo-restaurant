import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Button, Card } from '@trevo/ui';
import { Download, Share, SquarePlus } from 'lucide-react';
import { SettingsHeader } from './SettingsHome';

/** The browser's own install prompt (Chrome, Edge, Android). Not in the TypeScript DOM types. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const APPS = [
  { name: 'Waiter and cashier', path: '/pos/', hint: 'Tables, orders, bills. Put this on every waiter phone.' },
  { name: 'Kitchen screen', path: '/kitchen/', hint: 'Tickets for the kitchen tablet or phone.' },
  { name: 'Manager', path: '/trevo/', hint: 'Reports, menu and settings.' },
];

type Device = 'iphone' | 'mac-safari' | 'phone' | 'other';

function detectDevice(): Device {
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIos) return 'iphone';
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua)) return 'mac-safari';
  // Android, or any touch screen without a mouse: there is no address-bar icon to point at.
  if (/Android/.test(ua) || window.matchMedia('(pointer: coarse) and (hover: none)').matches) return 'phone';
  return 'other';
}

function Qr({ text }: { text: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, { margin: 1, width: 240 }).then((d) => live && setSrc(d));
    return () => {
      live = false;
    };
  }, [text]);
  return src ? <img src={src} alt={`QR code for ${text}`} className="h-32 w-32 shrink-0 rounded-lg border border-border" /> : <div className="h-32 w-32" />;
}

export const InstallPage: React.FC = () => {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const device = detectDevice();

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const secure = window.isSecureContext;
  const standalone = window.matchMedia('(display-mode: standalone)').matches;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <SettingsHeader title="Install the app" subtitle="Put Trevo on a phone or computer like a normal app, with its own icon." />

      {!secure && (
        <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          This address is not secure (https). Phones only allow installing, and working offline, from a secure address.
          Ask whoever set up Trevo to turn on https.
        </Card>
      )}

      <Card className="space-y-3 p-5">
        <h2 className="text-heading font-semibold">Install this page</h2>
        {standalone || installed ? (
          <p className="text-body text-muted-foreground">Already installed on this device.</p>
        ) : prompt ? (
          <>
            <p className="text-body text-muted-foreground">One tap. The icon appears on your desktop or home screen.</p>
            <Button
              onClick={() => {
                void prompt.prompt().then(() => setPrompt(null));
              }}
            >
              <Download className="me-2 h-4 w-4" /> Install
            </Button>
          </>
        ) : device === 'iphone' ? (
          <ol className="space-y-3 text-body">
            <li className="flex items-start gap-2">
              <Share className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Open this page in <strong>Safari</strong> and tap the <strong>Share</strong> button.</span>
            </li>
            <li className="flex items-start gap-2">
              <SquarePlus className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</span>
            </li>
          </ol>
        ) : device === 'phone' ? (
          <p className="text-body">
            Open the browser menu (<strong>⋮</strong> in Chrome) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
          </p>
        ) : device === 'mac-safari' ? (
          <p className="text-body">
            In Safari choose <strong>File → Add to Dock</strong>. The app opens in its own window from the Dock.
          </p>
        ) : (
          <p className="text-body text-muted-foreground">
            Use the install icon at the right end of the address bar (Chrome or Edge), or open this page in one of them.
          </p>
        )}
      </Card>

      <div className="space-y-3">
        <h2 className="text-heading font-semibold">Send it to a phone</h2>
        <p className="text-body text-muted-foreground">Scan the code with the phone camera, then follow the steps above on that phone.</p>
        {APPS.map((a) => {
          const url = `${window.location.origin}${a.path}`;
          return (
            <Card key={a.path} className="flex items-center gap-4 p-4">
              <Qr text={url} />
              <div className="min-w-0">
                <p className="font-semibold">{a.name}</p>
                <p className="text-body text-muted-foreground">{a.hint}</p>
                <a href={url} className="mt-1 block min-h-11 break-all py-2.5 text-sm text-primary-700 underline sm:min-h-0 sm:py-0">{url}</a>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default InstallPage;
