import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Badge, cn, EmptyState, PageHeader, showToast, Skeleton, TrevoLogo } from '@trevo/ui';
import { ChefHat, ChevronRight } from 'lucide-react';
import { PREF_KEYS, readPref, shortRoom } from './kitchenUtils';
import KitchenBoard from './KitchenBoard';
import KitchenShell from './KitchenShell';
import { errorText, fetchActiveKots, fetchProductionUnits, kotStartedAt, type Kot, type ProductionUnit } from './api';

/** Kitchen title in the header, the way the POS shows its page title. */
function PlainHeader({ children }: { children?: ReactNode }) {
  return (
    <div className="flex h-14 items-center gap-3 px-3 lg:h-16 lg:px-5">
      <span className="flex h-11 min-w-11 items-center lg:hidden">
        <TrevoLogo markOnly />
      </span>
      {children}
    </div>
  );
}

/** Same frame as the board, shown while we work out which kitchen to open. */
function KitchenLoader() {
  return (
    <KitchenShell
      header={
        <PlainHeader>
          <Skeleton className="h-7 w-48" />
        </PlainHeader>
      }
    >
      <p role="status" aria-live="polite" className="py-20 text-center text-muted-foreground">
        Loading orders…
      </p>
    </KitchenShell>
  );
}

/**
 * Route for /kitchen and /kitchen/<unit>. Opens the board straight away when the kitchen is known:
 * the only kitchen, or the one used last time. The picker is only shown when there is a real choice
 * to make (first visit with several kitchens) or when the user taps "Switch kitchen" on the board.
 * The URL is rewritten with replace, and the board is rendered in the same element, so nothing flashes.
 */
export default function KitchenPicker() {
  const { unit: unitParam } = useParams();
  const [units, setUnits] = useState<ProductionUnit[]>([]);
  const [kots, setKots] = useState<Kot[]>([]);
  const [alertMins, setAlertMins] = useState(15);
  const [loading, setLoading] = useState(true);
  const location = useLocation();
  const navigate = useNavigate();
  const wantsPicker = Boolean((location.state as { pick?: boolean } | null)?.pick) && !unitParam;

  useEffect(() => {
    Promise.all([fetchProductionUnits(), wantsPicker ? fetchActiveKots().catch(() => null) : Promise.resolve(null)])
      .then(([u, board]) => {
        setUnits(u);
        if (board) {
          setKots(board.KOT || []);
          setAlertMins(Number(board.kot_alert_time) || 15);
        }
      })
      .catch((err) => showToast.error(errorText(err, 'Could not load kitchens')))
      .finally(() => setLoading(false));
  }, [wantsPicker]);

  const usable = units.filter((u) => u.disable !== 1);
  const last = readPref(PREF_KEYS.lastUnit, '');
  const resolved = wantsPicker
    ? null
    : (usable.find((u) => u.name === last) ?? (usable.length === 1 ? usable[0] : null))?.name ?? null;
  const target = unitParam ?? resolved;

  useEffect(() => {
    if (!unitParam && resolved) navigate(`/${encodeURIComponent(resolved)}`, { replace: true });
  }, [unitParam, resolved, navigate]);

  if (target) return <KitchenBoard unit={target} canSwitch={!loading && usable.length > 1} />;
  if (loading) return <KitchenLoader />;

  const now = Date.now();
  // Drop the branch from the names only when every kitchen is in the same branch, so two branches' "Kitchen" stay apart.
  const oneBranch = new Set(units.map((u) => u.branch ?? '')).size <= 1;
  return (
    <KitchenShell
      header={
        <PlainHeader>
          <p className="text-heading text-gray-900">Kitchen display</p>
        </PlainHeader>
      }
    >
      <div className="mx-auto max-w-4xl p-3 pt-6 lg:p-6">
        <PageHeader
          title="Which kitchen is this screen for?"
          description="Each kitchen only sees the dishes it cooks. You can bookmark the page after choosing."
        />

        {loading ? (
          <p className="py-16 text-center text-muted-foreground">Loading…</p>
        ) : units.length === 0 ? (
          <EmptyState
            icon={<ChefHat />}
            title="No kitchens are set up yet"
            text="Add one in Trevo Restaurant → Settings → Kitchens."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {units.map((u) => {
              const mine = kots.filter((k) => k.production === u.name);
              const late = mine.filter((k) => now - kotStartedAt(k) >= alertMins * 60000).length;
              const disabled = u.disable === 1;
              return (
                <li key={u.name}>
                  <Link
                    to={disabled ? '#' : `/${encodeURIComponent(u.name)}`}
                    aria-disabled={disabled}
                    className={cn(
                      'flex min-h-20 items-center gap-4 rounded-xl border border-gray-200 bg-card p-4 shadow-xs transition-[border-color,box-shadow] duration-150 hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35',
                      disabled && 'pointer-events-none opacity-50',
                    )}
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700 ring-1 ring-inset ring-primary-100">
                      <ChefHat className="h-6 w-6" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-heading text-foreground" title={u.name}>{oneBranch ? shortRoom(u.name, u.branch) : u.name}</span>
                        {u.name === last && <Badge variant="success">Last used</Badge>}
                      </span>
                      <span className="mt-0.5 block text-body text-muted-foreground">
                        {disabled ? 'Turned off' : `${mine.length} open order${mine.length === 1 ? '' : 's'}`}
                        {late > 0 && <span className="font-semibold text-red-600"> · {late} late</span>}
                      </span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </KitchenShell>
  );
}
