import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { call, parseFrappeError } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import { Button, Card, EmptyState, Input, PageHeader, Skeleton, SkeletonCard, showToast } from '@trevo/ui';
import { Download, ExternalLink, Printer, QrCode, ShieldCheck, Utensils } from 'lucide-react';
import { useBranchContext } from '../../context/BranchContext';
import { Switch } from '../../components/ui/switch';

const API = 'trevo.trevo.api.trevo_menu';

interface TableQR {
  name: string;
  restaurant_room: string | null;
  no_of_seats: number | null;
  url: string;
}

interface RestaurantQR {
  name: string;
  branch: string;
  logo: string | null;
  tagline: string | null;
  public_menu: number;
  menu_url: string;
  tables: TableQR[];
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** "T1" for "Cafe Patan T1" and "Main" for "Cafe Patan Main": the branch is the section heading already. */
function withoutBranch(name: string, ...branches: (string | null | undefined)[]): string {
  for (const b of branches) {
    if (!b) continue;
    if (name.startsWith(`${b} `) && name.length > b.length + 1) return name.slice(b.length + 1);
    if (name.endsWith(` - ${b}`) && name.length > b.length + 3) return name.slice(0, -(b.length + 3));
  }
  return name;
}

const QR_OPTIONS = { width: 480, margin: 1, color: { dark: '#064e3b', light: '#ffffff' } };

function useQR(text: string) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, QR_OPTIONS).then((d) => live && setSrc(d));
    return () => {
      live = false;
    };
  }, [text]);
  return src;
}

function QRImage({ text, className }: { text: string; className?: string }) {
  const src = useQR(text);
  return src ? <img src={src} alt="QR code" className={className} /> : <div className={className} />;
}

function downloadQR(text: string, filename: string) {
  QRCode.toDataURL(text, { ...QR_OPTIONS, width: 1024 }).then((d) => {
    const a = document.createElement('a');
    a.href = d;
    a.download = `${filename}.png`;
    a.click();
  });
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Opens a print-ready sheet of QR cards (A4, 2 per row) in a new tab. */
async function printCards(restaurant: string, cards: { title: string; subtitle: string; url: string }[]) {
  const images = await Promise.all(cards.map((c) => QRCode.toDataURL(c.url, { ...QR_OPTIONS, width: 600 })));
  const body = cards
    .map(
      (c, i) => `<div class="card">
        <div class="brand">${escapeHtml(restaurant)}</div>
        <img src="${images[i]}" alt="">
        <div class="title">${escapeHtml(c.title)}</div>
        <div class="sub">${escapeHtml(c.subtitle)}</div>
      </div>`,
    )
    .join('');
  const win = window.open('', '_blank');
  if (!win) {
    showToast.error('Allow pop-ups to print QR codes');
    return;
  }
  win.document.write(`<!doctype html><html><head><title>${escapeHtml(restaurant)} QR codes</title>
    <style>
      @page { size: A4; margin: 12mm; }
      body { font-family: Inter, system-ui, sans-serif; margin: 0; color: #064e3b; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; }
      .card { border: 2px solid #059669; border-radius: 16px; padding: 8mm; text-align: center; break-inside: avoid; }
      .brand { font-size: 14px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: #047857; }
      img { width: 62mm; height: 62mm; margin: 4mm auto; display: block; }
      .title { font-size: 22px; font-weight: 700; }
      .sub { font-size: 13px; color: #475569; margin-top: 2mm; }
    </style></head><body><div class="grid">${body}</div>
    <script>window.onload = () => setTimeout(() => window.print(), 200)</script></body></html>`);
  win.document.close();
}

export const QRCodesPage: React.FC = () => {
  const { activeBranchId } = useBranchContext();
  const [data, setData] = useState<RestaurantQR[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await call.get<FrappeResponse<RestaurantQR[]>>(`${API}.get_qr_setup`, { branch: activeBranchId });
      const rows = res.message;
      // The server sends paths; QR codes need full links on this site's address.
      const abs = (path: string) => new URL(path, window.location.origin).toString();
      setData(
        rows.map((r) => ({
          ...r,
          menu_url: abs(r.menu_url),
          tables: r.tables.map((t) => ({ ...t, url: abs(t.url) })),
        })),
      );
    } catch (e) {
      showToast.error(parseFrappeError(e));
      setData([]);
    }
  }, [activeBranchId]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  async function run(key: string, method: string, args: Record<string, unknown>, done: string) {
    setBusy(key);
    try {
      await call.post(`${API}.${method}`, args);
      showToast.success(done);
      await load();
    } catch (e) {
      showToast.error(parseFrappeError(e));
    } finally {
      setBusy(null);
    }
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-[1600px] space-y-4">
        <Skeleton className="h-8 w-40" />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-6">
      <PageHeader
        className="mb-0"
        title="QR codes"
        description="Print menu QR codes for the entrance and every table. Guests can only look at the menu; orders are still taken by your staff."
      />

      {data.length === 0 && (
        <EmptyState
          icon={<QrCode />}
          title="No restaurant set up for this branch"
          text="Finish setting up your restaurant in Settings, then come back to print QR codes."
        />
      )}

      {data.map((r) => (
        <RestaurantQRs key={r.name} r={r} busy={busy} run={run} />
      ))}
    </div>
  );
};

function RestaurantQRs({
  r,
  busy,
  run,
}: {
  r: RestaurantQR;
  busy: string | null;
  run: (key: string, method: string, args: Record<string, unknown>, done: string) => Promise<void>;
}) {
  const [tagline, setTagline] = useState(r.tagline ?? '');
  const slug = r.name.replace(/\s+/g, '-').toLowerCase();

  return (
    <section className="enter-fade space-y-4">
      <h2 className="text-lg font-semibold text-gray-800">{r.name}</h2>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:items-start">
        {/* Left column stays in view while the long table grid scrolls beside it */}
        <div className="space-y-4 lg:sticky lg:top-4">
        {/* Menu QR */}
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-semibold text-gray-900">
                <Utensils className="h-4 w-4 text-primary-600" /> Digital menu
              </h3>
              <p className="mt-1 text-sm text-gray-500">Guests scan to see dishes, photos and prices. View only.</p>
            </div>
            <label className="flex shrink-0 items-center gap-2 text-sm font-medium text-gray-600">
              {r.public_menu ? 'On' : 'Off'}
              <Switch
                aria-label={`Digital menu for ${r.name}`}
                checked={!!r.public_menu}
                disabled={busy === `pub-${r.name}`}
                onCheckedChange={(v: boolean) =>
                  run(`pub-${r.name}`, 'set_public_menu', { restaurant: r.name, enabled: v ? 1 : 0 }, v ? 'Menu QR turned on' : 'Menu QR turned off')
                }
              />
            </label>
          </div>

          <div className={`mt-4 flex flex-col items-center gap-4 transition-opacity duration-200 sm:flex-row lg:flex-col 2xl:flex-row ${r.public_menu ? '' : 'opacity-40'}`}>
            <QRImage text={r.menu_url} className="h-40 w-40 shrink-0 rounded-xl border p-2 lg:h-44 lg:w-44" />
            <div className="w-full space-y-2">
              <label className="block text-sm font-medium text-gray-600" htmlFor={`tagline-${slug}`}>
                Tagline on the menu
              </label>
              <div className="flex gap-2">
                <Input
                  className="min-w-0 flex-1"
                  id={`tagline-${slug}`}
                  value={tagline}
                  maxLength={140}
                  placeholder="e.g. Momos since 2010"
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTagline(e.target.value)}
                />
                <Button
                  variant="outline"
                  disabled={tagline === (r.tagline ?? '') || busy === `tag-${r.name}`}
                  onClick={() =>
                    run(`tag-${r.name}`, 'set_public_menu', { restaurant: r.name, enabled: r.public_menu, tagline }, 'Tagline saved')
                  }
                >
                  Save
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => window.open(r.menu_url, '_blank', 'noopener')}>
                  <ExternalLink className="mr-1.5 h-4 w-4" /> Open
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadQR(r.menu_url, `${slug}-menu-qr`)}>
                  <Download className="mr-1.5 h-4 w-4" /> PNG
                </Button>
                <Button
                  size="sm"
                  onClick={() => printCards(r.name, [{ title: 'Scan for our menu', subtitle: r.tagline || 'Dishes, photos and prices', url: r.menu_url }])}
                >
                  <Printer className="mr-1.5 h-4 w-4" /> Print
                </Button>
              </div>
            </div>
          </div>
        </Card>

        <p className="flex items-start gap-2 rounded-xl bg-primary-50 px-4 py-3 text-sm text-primary-800">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          QR codes are view-only. Someone who opens the link from outside cannot place an order or book a table.
        </p>
        </div>

        {/* Table cards: same view-only menu, labelled with the table */}
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-semibold text-gray-900">
                <QrCode className="h-4 w-4 text-primary-600" /> Table cards
              </h3>
              <p className="mt-1 text-sm text-gray-500">One card per table. The menu shows the table name so guests can tell staff.</p>
            </div>
            {r.tables.length > 0 && (
              <Button
                size="sm"
                disabled={!r.public_menu}
                onClick={() =>
                  printCards(
                    r.name,
                    r.tables.map((t) => ({ title: `Table ${t.name}`, subtitle: 'Scan for our menu', url: t.url })),
                  )
                }
              >
                <Printer className="mr-1.5 h-4 w-4" /> Print all ({r.tables.length})
              </Button>
            )}
          </div>

          <div className={`enter-list mt-4 grid grid-cols-2 gap-3 transition-opacity sm:max-h-[28rem] sm:overflow-y-auto lg:max-h-none lg:overflow-visible duration-200 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 ${r.public_menu ? '' : 'opacity-40'}`}>
            {[...r.tables].sort((a, b) => natural(withoutBranch(a.name, r.branch, r.name), withoutBranch(b.name, r.branch, r.name))).map((t) => (
              <QRTile
                key={t.name}
                title={withoutBranch(t.name, r.branch, r.name)}
                fullName={t.name}
                subtitle={[t.restaurant_room && withoutBranch(t.restaurant_room, r.branch, r.name), t.no_of_seats ? `${t.no_of_seats} seats` : null].filter(Boolean).join(' · ')}
                url={t.url}
                file={`${slug}-table-${t.name}`}
              />
            ))}
            {r.tables.length === 0 && (
              <p className="col-span-full py-6 text-center text-sm text-gray-500">Add tables to print a card for each one.</p>
            )}
          </div>
        </Card>
      </div>
    </section>
  );
}

function QRTile({ title, fullName, subtitle, url, file }: { title: string; fullName: string; subtitle: string; url: string; file: string }) {
  return (
    <div className="flex flex-col rounded-xl border border-border bg-white p-2.5 text-center transition-[border-color,box-shadow] duration-200 hover:border-primary/30 hover:shadow-sm">
      <QRImage text={url} className="mx-auto aspect-square w-full" />
      <p className="mt-1.5 line-clamp-2 break-words text-sm font-semibold leading-5 text-gray-900" title={fullName}>
        {title}
      </p>
      <p className="line-clamp-2 text-sm leading-5 text-gray-500" title={subtitle || undefined}>{subtitle || ' '}</p>
      <Button type="button" variant="ghost" size="sm" onClick={() => downloadQR(url, file)} className="mt-1.5 w-full text-primary-700 hover:text-primary-700">
        Download
        <span className="sr-only"> {fullName}</span>
      </Button>
    </div>
  );
}

export default QRCodesPage;
