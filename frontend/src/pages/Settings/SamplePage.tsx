import React, { useCallback, useEffect, useState } from 'react';
import { call, parseFrappeError } from '@trevo/core';
import { Button, Card, SkeletonCard, showToast } from '@trevo/ui';
import { useWorkingBranch } from '../../context/BranchContext';
import { ChevronRight } from 'lucide-react';
import { SettingsHeader } from './SettingsHome';

const API = 'trevo.trevo.api.trevo_sample';

interface Status {
  loaded: boolean;
  dishes: number;
  cafe_dishes?: number;
  tables: number;
  will_add: { dishes: number; tables: number; recipes: number };
  cafe_will_add?: { dishes: number; counter_dishes: number; tables: number };
}
interface Credit { dish: string; author: string; licence: string; licence_url: string; source_page: string }
interface Loaded { dishes: number; tables: number; recipes: number; skipped: number; note: string | null }

const get = async <T,>(method: string, args: Record<string, unknown>): Promise<T> =>
  ((await call.get(`${API}.${method}`, args)) as { message: T }).message;
const post = async <T,>(method: string, args: Record<string, unknown>): Promise<T> =>
  ((await call.post(`${API}.${method}`, args)) as { message: T }).message;

export const SamplePage: React.FC = () => {
  const { branch, ready } = useWorkingBranch();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [credits, setCredits] = useState<Credit[]>([]);

  const load = useCallback(async () => {
    try {
      setStatus(await get<Status>('get_status', { branch }));
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not check the sample'));
    }
  }, [branch]);

  useEffect(() => {
    if (!ready) return;
    void load();
    get<Credit[]>('get_credits', {}).then(setCredits).catch(() => setCredits([]));
  }, [load, ready]);

  const add = async (kind: 'restaurant' | 'cafe' = 'restaurant', kitchen = 1) => {
    setBusy(true);
    try {
      const r = await post<Loaded>('load_sample', { branch, kind, kitchen });
      showToast.success(`Added ${r.dishes} dishes, ${r.tables} tables and ${r.recipes} recipes`);
      if (r.note) showToast.error(r.note);
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not add the sample'));
    } finally {
      setBusy(false);
      void load();
    }
  };

  const photos = async () => {
    setBusy(true);
    try {
      const r = await post<{ added: number; failed: string[] }>('add_photos', { branch });
      showToast.success(r.added ? `Added ${r.added} photos` : 'No new photos to add');
      if (r.failed.length) showToast.error(`Could not download ${r.failed.length} photos. Try again later.`);
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not add photos'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!sure) {
      setSure(true);
      return;
    }
    setBusy(true);
    try {
      const r = await post<{ removed: number; hidden: number }>('remove_sample', { branch });
      showToast.success(r.hidden ? `Removed ${r.removed}. ${r.hidden} used in bills were hidden, not deleted.` : `Removed ${r.removed} sample items`);
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not remove the sample'));
    } finally {
      setBusy(false);
      setSure(false);
      void load();
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <SettingsHeader title="Sample restaurant" subtitle="A starter Nepali menu so you can try Trevo today. Remove it any time." />
      {!status ? (
        <SkeletonCard />
      ) : (
        <Card className="space-y-4 p-5">
          <ul className="list-disc space-y-1 ps-5 text-body text-foreground">
            <li>{status.will_add.dishes} dishes: momo, meals, noodles, snacks, drinks, desserts</li>
            <li>{status.will_add.tables} tables</li>
            <li>{status.will_add.recipes} recipes with ingredients, so stock and profit can work</li>
          </ul>
          {status.cafe_will_add && (
            <p className="text-sm text-gray-700">
              <b>Sample cafe:</b> {status.cafe_will_add.dishes} items (coffee, tea, light bites, cakes, cookies, bottled drinks).{' '}
              {status.cafe_will_add.counter_dishes} of them (cakes, cookies, bottles) are served from the counter and never go to the kitchen.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            The prices are only a guess. Change them in Menu. Your own dishes and tables are never changed. Ingredient prices and opening stock are examples too: count your shelf and enter your real buying prices.
          </p>
          {status.loaded && (
            <p role="status" className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
              Sample is in: {status.dishes} dishes and {status.tables} tables{status.cafe_dishes ? `, and ${status.cafe_dishes} cafe items` : ''}.
            </p>
          )}
          {/* phones: one full-width button a row, so the buttons line up instead of a ragged staircase */}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button onClick={() => void add('restaurant')} disabled={busy}>{busy ? 'Working…' : status.loaded ? 'Add what is missing' : 'Add sample restaurant'}</Button>
            <Button variant="outline" onClick={() => void add('cafe')} disabled={busy}>Add sample cafe</Button>
            <Button variant="outline" onClick={() => void add('cafe', 0)} disabled={busy}>Add sample cafe (no kitchen)</Button>
            {status.loaded && <Button variant="outline" onClick={photos} disabled={busy}>Add sample photos</Button>}
            {status.loaded && (
              <Button variant={sure ? 'destructive' : 'outline'} onClick={remove} disabled={busy}>
                {sure ? 'Tap again to remove' : 'Remove sample'}
              </Button>
            )}
          </div>
        </Card>
      )}
      {credits.length > 0 && (
        <details className="group rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 font-medium text-gray-900 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90" aria-hidden="true" />
            Photo credits ({credits.length})
          </summary>
          <p className="mb-2 text-muted-foreground">Photos come from Wikimedia Commons and are shared under the licences below.</p>
          <ul>
            {credits.map((c) => (
              <li key={c.dish} className="flex min-h-11 items-center">
                <span>{c.dish}: <a className="-my-3 inline-block py-3 underline" href={c.source_page} target="_blank" rel="noreferrer">photo by {c.author}</a>, {c.licence}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};
