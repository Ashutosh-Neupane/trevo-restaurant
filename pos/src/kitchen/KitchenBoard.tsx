import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Badge,
  Button,
  cn,
  EmptyState,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  showToast,
  Skeleton,
  TrevoLogo,
  ScrollFade,
  SegmentedControl,
} from '@trevo/ui';
import {
  Bell,
  ChefHat,
  BellOff,
  BellRing,
  ChevronsUpDown,
  History,
  Maximize,
  Minimize,
  Monitor,
  RefreshCw,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';
import { getRealtimeSocket, subscribeToChannels } from '../lib/realtime';
import {
  confirmCancelledKot,
  errorText,
  fetchActiveKots,
  fetchServedKots,
  isCancelType,
  isTakeaway,
  itemQty,
  kotStartedAt,
  notifyDelay,
  orderNumber,
  recallKot,
  serveKot,
  advanceKot,
  fetchKitchenSteps,
  type KitchenStep,
  finishKotOnExit,
  startKot,
  tableLabel,
  type Kot,
} from './api';
import {
  chimeFor,
  courseOf,
  formatTimeOfDay,
  shortTable,
  PREF_KEYS,
  playChime,
  readPref,
  unlockAudio,
  writePref,
  type Density,
} from './kitchenUtils';
import TicketCard, { STRIKE_KEY } from './TicketCard';
import KitchenShell from './KitchenShell';

type Filter = 'all' | 'new' | 'modified' | 'cancelled' | 'takeaway';

const FILTERS: { id: Filter; label: string; match: (k: Kot) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'new', label: 'New', match: (k) => k.type === 'New Order' || k.type === 'Duplicate' },
  { id: 'modified', label: 'Added items', match: (k) => k.type === 'Order Modified' },
  { id: 'cancelled', label: 'Cancelled', match: (k) => isCancelType(k.type) },
  { id: 'takeaway', label: 'Takeaway', match: isTakeaway },
];

const UNDO_MS = 5000;
const POLL_MS = 20000;
const LATE_REPEAT_MS = 60000;

interface Pending {
  kot: Kot;
  timer: ReturnType<typeof setTimeout>;
  startedAt: number;
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Tracks the shared realtime socket; returns an idempotent unsubscribe. */
function watchSocket(h: { onUp: (connected: boolean, reconnected: boolean) => void; onDown: () => void }): () => void {
  let cancelled = false;
  let detach: (() => void) | null = null;
  getRealtimeSocket()
    .then((s) => {
      if (cancelled) return;
      const up = () => h.onUp(true, true);
      s.on('connect', up);
      s.on('disconnect', h.onDown);
      s.on('connect_error', h.onDown);
      detach = () => {
        s.off('connect', up);
        s.off('disconnect', h.onDown);
        s.off('connect_error', h.onDown);
      };
      h.onUp(s.connected, false);
    })
    .catch(h.onDown);
  return () => {
    cancelled = true;
    detach?.();
    detach = null;
  };
}

const iconBtn = 'h-11 min-w-11 px-2.5 text-gray-600 hover:text-gray-900';
const activeBtn = 'bg-primary-50 text-primary-700 hover:bg-primary-100';

export default function KitchenBoard({ unit: unitProp, canSwitch = true }: { unit?: string; canSwitch?: boolean } = {}) {
  const params = useParams();
  const production = decodeURIComponent(unitProp ?? params.unit ?? '');

  const [kots, setKots] = useState<Kot[]>([]);
  const [branch, setBranch] = useState('');
  const [alertMins, setAlertMins] = useState<number>(15);
  const [dailyNo, setDailyNo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [course, setCourse] = useState<string | null>(null);
  const [browserOnline, setBrowserOnline] = useState(navigator.onLine);
  const [socketUp, setSocketUp] = useState(true);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showServed, setShowServed] = useState(false);
  const [served, setServed] = useState<Kot[]>([]);
  const [recallMins, setRecallMins] = useState(30);
  const [delayBanner, setDelayBanner] = useState<string | null>(null);
  const [strikes, setStrikes] = useState<Record<string, boolean>>({});
  const [density, setDensity] = useState<Density>(readPref(PREF_KEYS.density, 'normal') === 'tv' ? 'tv' : 'normal');
  const [soundOn, setSoundOn] = useState(readPref(PREF_KEYS.sound, '1') === '1');
  const [repeatLate, setRepeatLate] = useState(readPref(PREF_KEYS.repeatLate, '0') === '1');
  const [pending, setPending] = useState<Pending[]>([]);
  const notified = useRef<Set<string>>(new Set());
  const started = useRef<Set<string>>(new Set());
  const [startedNames, setStartedNames] = useState<Set<string>>(new Set());
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));
  const pendingRef = useRef<Map<string, Pending>>(new Map());
  const soundRef = useRef(soundOn);
  const strikesRef = useRef(strikes);
  const now = useNow(1000);
  const online = browserOnline && socketUp;

  useEffect(() => {
    soundRef.current = soundOn;
  }, [soundOn]);
  useEffect(() => {
    strikesRef.current = strikes;
  }, [strikes]);
  useEffect(() => writePref(PREF_KEYS.lastUnit, production), [production]);
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const load = useCallback(async () => {
    try {
      const [board, servedBoard] = await Promise.all([fetchActiveKots(), fetchServedKots().catch(() => null)]);
      setBranch(board.Branch);
      setAlertMins(Number(board.kot_alert_time) || 15);
      setDailyNo(board.daily_order_number === 1);
      setKots((board.KOT || []).filter((k) => k.production === production && !pendingRef.current.has(k.name)));
      if (servedBoard) {
        setServed((servedBoard.KOT || []).filter((k) => k.production === production && !isCancelType(k.type)));
        setRecallMins(Number(servedBoard.recall_minutes) || 30);
      }
      setLastSynced(Date.now());
    } catch (err) {
      showToast.error(errorText(err, 'Could not load kitchen orders'));
    } finally {
      setLoading(false);
    }
  }, [production]);

  useEffect(() => {
    load();
  }, [load]);

  // Restore ticked-off items (same localStorage keys the old Mosaic screen used).
  useEffect(() => {
    const next: Record<string, boolean> = {};
    kots.forEach((k) =>
      k.kot_items.forEach((i) => {
        if (localStorage.getItem(STRIKE_KEY(k.name, i.name)) === 'true') next[STRIKE_KEY(k.name, i.name)] = true;
      }),
    );
    setStrikes(next);
  }, [kots]);

  // Live updates: a new or changed KOT for this kitchen arrives on kot_update_<branch>_<unit>.
  useEffect(() => {
    if (!branch || !production) return;
    const updateChannel = `kot_update_${branch}_${production}`;
    const errorChannel = `kot_error_${branch}_${production}`;
    let disposed = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const onUpdate = (doc?: { kot?: Kot; audio_file?: string }) => {
      // change_table_in_kot publishes without a payload: just reload.
      if (!doc?.kot) {
        load();
        return;
      }
      const kot = doc.kot;
      if (soundRef.current) {
        if (doc.audio_file) {
          new Audio(window.location.origin + doc.audio_file).play().catch(() => playChime(chimeFor(kot.type)));
        } else {
          playChime(chimeFor(kot.type));
        }
      }
      // Cancellations change earlier tickets too, so reload the whole board for them.
      if (isCancelType(kot.type)) {
        load();
        return;
      }
      setKots((prev) => [kot, ...prev.filter((k) => k.name !== kot.name)]);
      // Flash the new ticket for a few seconds so it is noticed from across the pass.
      setFresh((prev) => new Set(prev).add(kot.name));
      const t = setTimeout(() => {
        timers.delete(t);
        if (!disposed) setFresh((prev) => { const next = new Set(prev); next.delete(kot.name); return next; });
      }, 6000);
      timers.add(t);
    };
    const onError = (doc: { kot?: string; invoice?: string }) => {
      setDelayBanner(`Order ${String(doc.invoice || doc.kot || '').slice(-4)} is late — check with the captain`);
      const t = setTimeout(() => {
        timers.delete(t);
        if (!disposed) setDelayBanner(null);
      }, 8000);
      timers.add(t);
    };

    const offUpdate = subscribeToChannels([updateChannel], onUpdate, () => setSocketUp(false));
    const offError = subscribeToChannels([errorChannel], onError);
    return () => {
      disposed = true;
      timers.forEach(clearTimeout);
      timers.clear();
      offUpdate();
      offError();
    };
  }, [branch, production, load]);

  // Socket connection state: reload and clear "Offline" when the socket comes back.
  useEffect(
    () =>
      watchSocket({
        onUp: (connected, reconnected) => {
          setSocketUp(connected);
          if (reconnected) load();
        },
        onDown: () => setSocketUp(false),
      }),
    [load],
  );

  useEffect(() => {
    const up = () => {
      setBrowserOnline(true);
      load();
    };
    const down = () => setBrowserOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    // Safety net in case a realtime message is missed.
    const poll = setInterval(load, POLL_MS);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      clearInterval(poll);
    };
  }, [load]);

  // Tell managers once when a ticket passes the warning time.
  useEffect(() => {
    kots.forEach((k) => {
      if (isCancelType(k.type) || notified.current.has(k.name)) return;
      if (now - kotStartedAt(k) >= alertMins * 60000) {
        notified.current.add(k.name);
        notifyDelay(k.name).catch(() => undefined);
      }
    });
  }, [kots, now, alertMins]);

  const lateCount = useMemo(
    () => kots.filter((k) => !isCancelType(k.type) && now - kotStartedAt(k) >= alertMins * 60000).length,
    [kots, now, alertMins],
  );

  // Optional reminder tone every minute while something is late.
  useEffect(() => {
    if (!repeatLate || !soundOn || lateCount === 0) return;
    const t = setInterval(() => playChime('late'), LATE_REPEAT_MS);
    return () => clearInterval(t);
  }, [repeatLate, soundOn, lateCount > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Serve any ticket still inside its undo window if the screen is left, reloaded or closed.
  useEffect(() => {
    const map = pendingRef.current;
    const flush = () => {
      map.forEach((p) => {
        clearTimeout(p.timer);
        finishKotOnExit(p.kot.name, isCancelType(p.kot.type));
      });
      map.clear();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // Starting a ticket (explicitly, or by ticking its first item) feeds the average ticket time.
  const start = useCallback((k: Kot) => {
    if (started.current.has(k.name) || k.start_time_prep) return;
    started.current.add(k.name);
    setStartedNames((prev) => new Set(prev).add(k.name));
    startKot(k.name).catch(() => undefined);
  }, []);

  const toggleStrike = useCallback(
    (k: Kot, item: string) => {
      const key = STRIKE_KEY(k.name, item);
      const nextValue = !strikesRef.current[key];
      localStorage.setItem(key, JSON.stringify(nextValue));
      setStrikes((prev) => ({ ...prev, [key]: nextValue }));
      start(k);
    },
    [start],
  );

  const clearStrikes = (kot: string) =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith(`${kot}_`))
      .forEach((k) => localStorage.removeItem(k));

  const syncPending = () => setPending(Array.from(pendingRef.current.values()));

  const undo = (k: Kot) => {
    const p = pendingRef.current.get(k.name);
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current.delete(k.name);
    syncPending();
    setKots((prev) => (prev.some((x) => x.name === k.name) ? prev : [...prev, k]));
  };

  // Done hides the ticket straight away but only tells the server after 5 s, so Undo is free
  // and the waiter is never told "ready" for a mis-tap.
  const done = (k: Kot) => {
    const cancel = isCancelType(k.type);
    setKots((prev) => prev.filter((x) => x.name !== k.name));
    const timer = setTimeout(async () => {
      pendingRef.current.delete(k.name);
      syncPending();
      setBusy(k.name);
      try {
        await (cancel ? confirmCancelledKot : serveKot)(k.name);
        clearStrikes(k.name);
        load();
      } catch (err) {
        setKots((prev) => (prev.some((x) => x.name === k.name) ? prev : [...prev, k]));
        showToast.error(errorText(err, cancel ? 'Only a manager can confirm a cancellation' : 'Could not mark as done'));
      } finally {
        setBusy(null);
      }
    }, UNDO_MS);
    pendingRef.current.set(k.name, { kot: k, timer, startedAt: Date.now() });
    syncPending();
  };

  // Kitchen steps from Settings → Kitchen to table (a Frappe Workflow on the ticket). Empty = Start / Ready only.
  const [steps, setSteps] = useState<KitchenStep[]>([]);
  useEffect(() => {
    fetchKitchenSteps()
      .then(setSteps)
      .catch(() => setSteps([]));
  }, []);

  const advance = useCallback(async (k: Kot) => {
    setBusy(k.name);
    try {
      const r = await advanceKot(k.name);
      started.current.add(k.name);
      setStartedNames((prev) => new Set(prev).add(k.name));
      setKots((prev) => prev.map((x) => (x.name === k.name ? { ...x, workflow_state: r?.state ?? x.workflow_state } : x)));
    } catch (err) {
      showToast.error(errorText(err, 'Could not move the ticket to the next step'));
    } finally {
      setBusy(null);
    }
  }, []);

  const recall = async (k: Kot) => {
    try {
      await recallKot(k.name);
      showToast.success(`${tableLabel(k)} is back on the board`);
      setServed((prev) => prev.filter((x) => x.name !== k.name));
      load();
    } catch (err) {
      showToast.error(errorText(err, 'Could not recall the order'));
    }
  };

  const setDensityPref = (d: Density) => {
    setDensity(d);
    writePref(PREF_KEYS.density, d);
  };
  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    writePref(PREF_KEYS.sound, next ? '1' : '0');
    if (next) {
      unlockAudio();
      playChime('new');
    }
  };
  const toggleRepeat = () => {
    const next = !repeatLate;
    setRepeatLate(next);
    writePref(PREF_KEYS.repeatLate, next ? '1' : '0');
    if (next) unlockAudio();
  };

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.id, kots.filter(f.match).length])) as Record<Filter, number>,
    [kots],
  );
  const courses = useMemo(() => Array.from(new Set(kots.flatMap(courseOf))).sort(), [kots]);
  const activeCourse = course && courses.includes(course) ? course : null;
  const visible = useMemo(() => {
    const match = FILTERS.find((f) => f.id === filter)!.match;
    // Oldest first: the ticket waiting longest is the one to cook next.
    return kots
      .filter(match)
      .filter((k) => !activeCourse || courseOf(k).includes(activeCourse))
      .map((k) => ({ k, at: kotStartedAt(k) }))
      .sort((a, b) => a.at - b.at || a.k.name.localeCompare(b.k.name));
  }, [kots, filter, activeCourse]);

  const tv = density === 'tv';
  const boardCols = useBoardColumns(tv);
  // Masonry: each ticket goes under the shortest column, so short and long tickets sit together without gaps.
  const columns = useMemo(() => {
    const cols: (typeof visible)[] = Array.from({ length: boardCols }, () => []);
    const heights = new Array<number>(boardCols).fill(0);
    for (const v of visible) {
      let at = 0;
      for (let i = 1; i < boardCols; i++) if (heights[i] < heights[at]) at = i;
      cols[at].push(v);
      heights[at] += ticketWeight(v.k) * (tv ? 1.3 : 1);
    }
    return cols;
  }, [visible, boardCols, tv]);

  const avgMins = useMemo(() => {
    const vals = served.map((k) => Number(k.production_time)).filter((n) => Number.isFinite(n) && n > 0);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  }, [served]);

  // On a phone "Kitchen - Nepal Street" becomes "Kitchen": the branch is the same all day.
  const shortName = branch && production.endsWith(` - ${branch}`) ? production.slice(0, -(branch.length + 3)) : production;
  const title = (
    <>
      <span className="sm:hidden">{shortName}</span>
      <span className="hidden sm:inline">{production}</span>
    </>
  );
  const filterOptions = FILTERS.map((f) => ({
    value: f.id,
    label: (
      <>
        {f.label}
        <span className="tabular-nums opacity-70">{counts[f.id]}</span>
      </>
    ),
  }));

  const header = (
    <div className="flex h-14 items-center gap-2 px-3 lg:h-16 lg:gap-3 lg:px-5">
      <span className="flex h-11 min-w-11 items-center lg:hidden">
        <TrevoLogo markOnly />
      </span>
      {canSwitch ? (
        <Link
          to="/"
          state={{ pick: true }}
          aria-label="Switch kitchen"
          title="Switch kitchen"
          className="-ms-1 flex h-11 min-w-0 items-center gap-1.5 rounded-lg px-1.5 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35"
        >
          <h1 className="truncate text-heading text-gray-900 sm:text-title" title={production}>{title}</h1>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
        </Link>
      ) : (
        <h1 className="min-w-0 truncate text-heading text-gray-900 sm:text-title" title={production}>{title}</h1>
      )}
      {lateCount > 0 && (
        <Badge variant="danger" size="lg" className="shrink-0 lg:hidden">
          {lateCount} late
        </Badge>
      )}

      <dl className="ms-3 hidden shrink-0 items-center gap-5 border-s border-gray-200 ps-4 lg:flex" aria-label="Kitchen stats">
        <Stat label="Open" value={String(kots.length)} />
        <Stat label="Late" value={String(lateCount)} tone={lateCount > 0 ? 'text-red-600' : undefined} />
        <Stat label="Avg time" value={avgMins === null ? '—' : `${avgMins} min`} />
      </dl>

      <div className="ms-auto flex shrink-0 items-center gap-0.5 lg:gap-1">
        {!online && (
          <Badge variant="danger" size="lg" className="me-1 gap-1">
            <WifiOff className="h-4 w-4" /> <span className="hidden sm:inline">Offline</span>
          </Badge>
        )}
        <span className="me-2 hidden text-caption text-muted-foreground 2xl:inline">
          Last synced {lastSynced ? formatTimeOfDay(lastSynced) : '—'}
        </span>
        <Button variant="ghost" className={cn(iconBtn, 'relative gap-2')} onClick={() => setShowServed(true)} aria-label={`Recall, ${served.length} recently done`}>
          <History className="h-5 w-5" />
          <span className="hidden text-sm xl:inline">Recall</span>
          {served.length > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-gray-100 px-1.5 text-xs font-semibold tabular-nums text-gray-700">{served.length}</span>
          )}
        </Button>
        <Button variant="ghost" className={iconBtn} onClick={load} aria-label="Refresh">
          <RefreshCw className="h-5 w-5" />
        </Button>
        <Button variant="ghost" className={iconBtn} onClick={toggleSound} aria-label={soundOn ? 'Sound on' : 'Sound off'} aria-pressed={soundOn}>
          {soundOn ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5 text-amber-600" />}
        </Button>
        <Button
          variant="ghost"
          className={cn(iconBtn, 'hidden sm:inline-flex', repeatLate && activeBtn)}
          onClick={toggleRepeat}
          aria-label="Repeat sound every minute while a ticket is late"
          aria-pressed={repeatLate}
          title="Repeat sound every minute while a ticket is late"
        >
          <BellRing className="h-5 w-5" />
        </Button>
        <Button
          variant="ghost"
          className={cn(iconBtn, 'hidden gap-2 sm:inline-flex', tv && activeBtn)}
          onClick={() => setDensityPref(tv ? 'normal' : 'tv')}
          aria-label="TV size"
          aria-pressed={tv}
        >
          <Monitor className="h-5 w-5" />
          <span className="text-sm font-semibold">TV</span>
        </Button>
        <Button
          variant="ghost"
          className={cn(iconBtn, 'hidden sm:inline-flex')}
          onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
          aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
          aria-pressed={fullscreen}
        >
          {fullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
        </Button>
      </div>
    </div>
  );

  const toolbar = (
    <>
    <div className="shrink-0 border-b border-gray-200 bg-white px-3 py-2.5 lg:px-5">
      <nav aria-label="Filters" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        {/* One row that slides sideways on a phone, like the Tables status filter, instead of wrapping into a lumpy second row. */}
        <ScrollFade className="min-w-0 sm:shrink-0">
          <SegmentedControl
            size="sm"
            className="shrink-0"
            itemClassName="whitespace-nowrap px-3 sm:px-4"
            aria-label="Show tickets"
            value={filter}
            onValueChange={setFilter}
            options={filterOptions}
          />
        </ScrollFade>
        {courses.length > 0 && (
          <ScrollFade className="min-w-0 flex-wrap items-center gap-2 sm:flex-1 sm:flex-nowrap sm:border-s sm:border-gray-200 sm:ps-3">
            {courses.map((c) => (
              <Button
                size="sm"
                type="button"
                variant={activeCourse === c ? 'default' : 'outline'}
                key={c}
                onClick={() => setCourse(activeCourse === c ? null : c)}
                aria-pressed={activeCourse === c}
                className="shrink-0 rounded-full px-4"
              >
                {c}
              </Button>
            ))}
          </ScrollFade>
        )}
      </nav>
    </div>
      {delayBanner && (
        <div className="flex items-center justify-between shrink-0 bg-red-600 px-4 py-1 text-sm font-semibold text-white">
          {delayBanner}
          <Button variant="ghost" size="icon" type="button" onClick={() => setDelayBanner(null)} aria-label="Dismiss" className="h-12 w-12 text-white hover:bg-white/15 hover:text-white">
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
    </>
  );

  return (
    <KitchenShell
      header={header}
      toolbar={toolbar}
      onClick={unlockAudio}
      overlay={(bottom) =>
        pending.length > 0 && (
          <div className={cn('fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4', bottom)} role="status">
            {pending.map((p) => (
              <div key={p.kot.name} className="flex items-center gap-4 rounded-xl bg-gray-900 py-2 ps-5 pe-2 text-white shadow-lg">
                <span className="text-base font-semibold">
                  {shortTable(tableLabel(p.kot), branch)} — {isCancelType(p.kot.type) ? 'cancellation confirmed' : 'done'}
                  <span className="ms-2 tabular-nums text-gray-400">{Math.min(UNDO_MS / 1000, Math.max(0, Math.ceil((UNDO_MS - (now - p.startedAt)) / 1000)))}s</span>
                </span>
                <Button variant="secondary" size="lg" onClick={() => undo(p.kot)}>
                  <RotateCcw className="me-2 h-4 w-4" /> Undo
                </Button>
              </div>
            ))}
          </div>
        )
      }
    >
      <div className="p-3 pb-24 lg:p-5 lg:pb-24">
        {loading ? (
          <div role="status" aria-live="polite" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            <span className="sr-only">Loading orders…</span>
            {[0, 1, 2].map((i) => (
              <div key={i} className="overflow-hidden rounded-xl border border-border bg-card shadow-xs" aria-hidden>
                <div className="space-y-2 bg-gray-50 px-4 py-4">
                  <Skeleton className="h-8 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
                <div className="space-y-4 p-4">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-5/6" />
                  <Skeleton className="h-12 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            className="mx-auto mt-6 max-w-xl py-16"
            icon={<ChefHat />}
            title="All caught up"
            text={`New orders for ${production} appear here by themselves.`}
          />
        ) : (
          <div className="flex items-start gap-3 lg:gap-4">
            {columns.map((col, ci) => (
              <div key={ci} className="flex min-w-0 flex-1 flex-col gap-3 lg:gap-4">
                {col.map(({ k, at }) => (
                  <TicketCard
                    key={k.name}
                    kot={k}
                    now={now}
                    startedAt={at}
                    alertMs={alertMins * 60000}
                    dailyNo={dailyNo}
                    density={density}
                    branch={branch}
                    course={activeCourse}
                    busy={busy === k.name}
                    isStarted={startedNames.has(k.name) || Boolean(k.start_time_prep)}
                    fresh={fresh.has(k.name)}
                    onStart={start}
                    strikes={strikes}
                    onStrike={toggleStrike}
                    onDone={done}
                    steps={steps}
                    onAdvance={advance}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <Sheet open={showServed} onOpenChange={setShowServed}>
        <SheetContent side="right" className="w-full max-w-md gap-0 sm:w-[28rem]">
          <SheetHeader className="border-b border-border">
            <SheetTitle>Recently done</SheetTitle>
            <SheetDescription>Marked ready in the last {recallMins} minutes. Recall puts an order back on the board.</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto bg-gray-50 p-3">
            {served.length === 0 ? (
              <EmptyState
                icon={<History />}
                title="Nothing to recall"
                text={`Orders marked ready in the last ${recallMins} minutes show here. Paid or cancelled orders cannot be brought back.`}
              />
            ) : (
              <ul className="space-y-2">
                {served.map((k) => (
                  <li key={k.name} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-xs">
                    <div className="min-w-0 flex-1">
                      <p className="text-heading text-gray-900">
                        {shortTable(tableLabel(k), branch)} <span className="text-body font-normal text-muted-foreground">#{orderNumber(k, dailyNo)}</span>
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-body text-muted-foreground">{k.kot_items.map((i) => `${itemQty(i, k.type)}× ${i.item_name}`).join(', ')}</p>
                    </div>
                    <Button variant="outline" size="lg" onClick={() => recall(k)}>
                      <RotateCcw className="me-1 h-4 w-4" /> Recall
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </KitchenShell>
  );
}

/** Columns on the board: 1 on a phone, then more as the screen grows (TV mode keeps the cards wider). */
function useBoardColumns(tv: boolean): number {
  const pick = () => {
    const w = typeof window === 'undefined' ? 1024 : window.innerWidth;
    if (tv) return w >= 1536 ? 3 : w >= 1024 ? 2 : 1;
    return w >= 1536 ? 4 : w >= 1280 ? 3 : w >= 640 ? 2 : 1;
  };
  const [cols, setCols] = useState(pick);
  useEffect(() => {
    const onResize = () => setCols(pick());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tv]);
  return cols;
}

/** Rough card height, enough to put each new ticket under the shortest column (oldest stay on top). */
function ticketWeight(k: Kot): number {
  const courses = new Set(k.kot_items.map((i) => i.course || '')).size;
  return (
    230 +
    k.kot_items.length * 64 +
    k.kot_items.filter((i) => i.comments).length * 44 +
    (courses > 1 ? courses * 30 : 0) +
    (k.comments ? 70 : 0)
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="leading-tight">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn('text-title font-bold tabular-nums text-gray-900', tone)}>{value}</dd>
    </div>
  );
}
