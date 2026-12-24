import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  ChevronRight,
  ClipboardList,
  Clock,
  ExternalLink,
  LayoutGrid,
  ShoppingCart,
  TrendingUp,
  Users,
  ChefHat,
  CheckCircle2,
  Lock,
  Wallet,
  TrendingDown,
  BarChart3,
} from 'lucide-react';
import { Button, cn, Skeleton } from '@trevo/ui';
import { formatCurrency, call } from '@trevo/core';
import POSClosingDialog from '../components/POSClosingDialog';
import { getTillSession, type TillSession } from '../lib/pos-opening-api';
import { getClosingSummary, type ClosingSummary } from '../lib/pos-closing-api';
import { usePOSStore } from '../store/pos-store';

/** "Nepal Street T1" → "T1" when every table shares the branch name in front; long names are cut. */
function shortTable(name: string, all: string[]): string {
  const space = name.lastIndexOf(' ');
  const prefix = space > 0 ? name.slice(0, space + 1) : '';
  const short = prefix && all.every((t) => t.startsWith(prefix)) ? name.slice(prefix.length) : name;
  return short.length > 8 ? `${short.slice(0, 7)}…` : short;
}

/** "Nepal Street T2: Momo ready" → "T2: Momo ready": the branch is already known on this screen. */
function dropBranch(text: string, branch?: string): string {
  return branch && text.startsWith(`${branch} `) ? text.slice(branch.length + 1) : text;
}

interface DashboardStats {
  todays_sales: number;
  orders_today: number;
  avg_order_value: number;
  active_tables: number;
  total_tables: number;
}
interface ServiceLineRow {
  table: string;
  stage: 'open' | 'seated' | 'fired' | 'served' | 'over';
  minutes: number | null;
}
interface ShiftMetrics {
  sales: number;
  covers: number;
  avg_per_cover: number;
  avg_ticket_minutes: number | null;
}
interface Baseline {
  sample_days: number;
  median_sales: number;
  median_covers: number;
}
interface FloorLoadRow {
  waiter: string;
  table_count: number;
}
interface RunningLowItem {
  item_name: string;
  eta_minutes: number | null;
  remaining: number;
  qty_sold_today: number;
  data_quality_issue?: boolean;
}
interface AttentionAction {
  kind: 'close_session' | 'orders' | 'tables' | 'kitchen' | 'desk' | 'stock';
  label: string;
  target: string;
  references?: string[];
}
interface AttentionItem {
  type: string;
  message: string;
  severity: 'high' | 'medium' | 'low';
  action?: AttentionAction;
}
interface NotificationRow {
  name: string;
  subject: string;
  creation: string;
}
interface ApiRes<T> {
  message: T;
}

function getRelativeTime(creationDate: string): string {
  const diffMs = Date.now() - new Date(creationDate).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days > 1 ? 's' : ''} ago`;
}

function formatETA(minutes: number | null): string {
  if (minutes === null) return 'Holds';
  if (minutes <= 90) return `~${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `~${h} hr${m > 0 ? ` ${m} min` : ''}`;
}

/** Bar label: minutes up to two hours, then hours, so a stale table reads "53h" not "3228m". */
function shortMinutes(m: number): string {
  return m < 120 ? `${m}m` : `${Math.round(m / 60)}h`;
}

/** "today", or "17 Dec" for an older day. */
function dayLabel(iso: string): string {
  const day = iso.slice(0, 10);
  if (!day) return '';
  const d = new Date(`${day}T00:00:00`);
  if (Number.isNaN(d.getTime())) return day;
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return 'today';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const STAGE_COLOR: Record<ServiceLineRow['stage'], string> = {
  open: 'bg-gray-300',
  seated: 'bg-primary-300',
  fired: 'bg-primary-500',
  served: 'bg-primary-700',
  over: 'bg-red-500',
};

type Load<T> = { data: T; loading: boolean; error: boolean };
const initial = <T,>(data: T): Load<T> => ({ data, loading: true, error: false });

function SectionCard({
  title,
  icon: Icon,
  right,
  className,
  children,
}: {
  title: string;
  icon?: ComponentType<{ className?: string }>;
  right?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn('rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5', className)}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-heading font-semibold text-gray-900">
          {Icon && <Icon className="h-4 w-4 text-gray-500" />}
          {title}
        </h3>
        {right}
      </div>
      {children}
    </section>
  );
}

const Muted = ({ children }: { children: React.ReactNode }) => <p className="py-2 text-sm text-gray-500">{children}</p>;
const Failed = () => <p className="py-2 text-sm text-red-600">Could not load this section.</p>;

function KpiCard({
  label,
  value,
  icon: Icon,
  tone,
  loading,
  index,
}: {
  label: string;
  value: string;
  icon: ComponentType<{ className?: string }>;
  tone: string;
  loading: boolean;
  index: number;
}) {
  return (
    <div
      className="animate-rise min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5"
      style={{ '--i': index } as React.CSSProperties}
    >
      <div className="mb-2 flex items-center justify-between gap-2 sm:mb-3">
        <span className="text-caption font-medium text-gray-500">{label}</span>
        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', tone)} aria-hidden="true">
          <Icon className="h-4 w-4" />
        </span>
      </div>
      {loading ? (
        <Skeleton className="h-8 w-24" />
      ) : (
        <p className="truncate text-2xl font-bold tracking-tight text-gray-900 tabular-nums sm:text-display" title={value}>
          <span key={value} className="animate-pop inline-block origin-left">{value}</span>
        </p>
      )}
    </div>
  );
}

export default function Dashboard() {
  const { posProfile, requestOpeningCheck } = usePOSStore();
  const navigate = useNavigate();
  const branch = posProfile?.branch;
  const [closingEntry, setClosingEntry] = useState<string | null>(null);
  const [till, setTill] = useState<{ session: TillSession; summary: ClosingSummary | null } | null>(null);
  const [params, setParams] = useSearchParams();
  const [reloadKey, setReloadKey] = useState(0);
  const [stats, setStats] = useState<Load<DashboardStats | null>>(initial(null));
  const [serviceLine, setServiceLine] = useState<Load<ServiceLineRow[]>>(initial([]));
  const [metrics, setMetrics] = useState<Load<{ shift: ShiftMetrics; baseline: Baseline } | null>>(initial(null));
  const [floorLoad, setFloorLoad] = useState<Load<FloorLoadRow[]>>(initial([]));
  const [runningLow, setRunningLow] = useState<Load<RunningLowItem[]>>(initial([]));
  const [attention, setAttention] = useState<Load<AttentionItem[]>>(initial([]));
  const [notifications, setNotifications] = useState<Load<NotificationRow[]>>(initial([]));

  // The till: open since when, what it holds, and the way to close it (also opened by /pos/dashboard?close=1).
  useEffect(() => {
    let live = true;
    getTillSession()
      .then(async (session) => {
        if (!live) return;
        if (!session) return setTill(null);
        // the money summary is for those who may close the till; the server refuses it to the others
        const summary = session.can_close ? await getClosingSummary(session.name).catch(() => null) : null;
        if (live) setTill({ session, summary });
      })
      .catch(() => live && setTill(null));
    return () => {
      live = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (params.get('close') === '1' && till?.session.can_close) {
      setClosingEntry(till.session.name);
      params.delete('close');
      setParams(params, { replace: true });
    }
  }, [params, till, setParams]);

  const run = useCallback(async <T,>(set: (l: Load<T>) => void, fallback: T, fn: () => Promise<T>) => {
    try {
      set({ data: await fn(), loading: false, error: false });
    } catch (err) {
      console.error('Dashboard section failed', err);
      set({ data: fallback, loading: false, error: true });
    }
  }, []);

  useEffect(() => {
    if (!branch) return;
    const params = { branch };
    const list = <T,>(res: ApiRes<T>, fallback: T): T => (Array.isArray(fallback) && !Array.isArray(res.message) ? fallback : res.message);

    void run(setStats, null, async () => (await call.get('trevo.trevo.api.trevo_dashboard.get_dashboard_stats', params) as ApiRes<DashboardStats>).message);
    void run(setServiceLine, [], async () => list(await call.get('trevo.trevo.api.trevo_service_line.get_service_line', params) as ApiRes<ServiceLineRow[]>, []));
    void run(setMetrics, null, async () => {
      const [shift, baseline] = await Promise.all([
        call.get('trevo.trevo.api.trevo_dashboard.get_shift_metrics', params) as Promise<ApiRes<ShiftMetrics>>,
        call.get('trevo.trevo.api.trevo_dashboard.get_baseline', params) as Promise<ApiRes<Baseline>>,
      ]);
      return { shift: shift.message, baseline: baseline.message };
    });
    void run(setFloorLoad, [], async () => list(await call.get('trevo.trevo.api.trevo_dashboard.get_floor_load', params) as ApiRes<FloorLoadRow[]>, []));
    void run(setRunningLow, [], async () => list(await call.get('trevo.trevo.api.trevo_service_line.get_running_low', params) as ApiRes<RunningLowItem[]>, []));
    void run(setAttention, [], async () => list(await call.get('trevo.trevo.api.trevo_dashboard.get_needs_attention', params) as ApiRes<AttentionItem[]>, []));
    void run(setNotifications, [], async () => {
      const res = (await call.get('frappe.client.get_list', {
        doctype: 'Notification Log',
        fields: ['name', 'subject', 'creation'],
        order_by: 'creation desc',
        limit_page_length: 8,
      })) as ApiRes<NotificationRow[]>;
      return res.message ?? [];
    });
  }, [branch, reloadKey, run]);

  const runAction = (action: AttentionAction) => {
    const refs = (action.references ?? []).map(encodeURIComponent).join(',');
    switch (action.kind) {
      case 'close_session':
        setClosingEntry(action.target);
        break;
      case 'orders':
        navigate(`/orders?names=${refs}`);
        break;
      case 'tables':
        navigate(`/tables?highlight=${refs}`);
        break;
      case 'kitchen':
        window.open('/kitchen', '_blank', 'noopener');
        break;
      case 'stock':
        // a page of this site only ("/x", not "//other.site" or "javascript:")
        if (/^\/(?![/\\])/.test(action.target)) window.location.assign(action.target);
        break;
      case 'desk':
        window.open(action.target, '_blank', 'noopener');
        break;
    }
  };

  const s = stats.data;
  const maxMinutes = Math.max(90, ...serviceLine.data.map((r) => r.minutes ?? 0));
  const maxTables = Math.max(1, ...floorLoad.data.map((f) => f.table_count));
  const overCount = serviceLine.data.filter((r) => r.stage === 'over').length;
  const occupancyPct = s && s.total_tables ? Math.round((s.active_tables / s.total_tables) * 100) : 0;

  const kpis = [
    // Sales lead in the brand colour; the rest stay neutral so the numbers, not the icons, carry the eye.
    { label: "Today's sales", value: formatCurrency(s?.todays_sales ?? 0), icon: TrendingUp, tone: 'bg-primary-50 text-primary-700' },
    { label: 'Orders today', value: String(s?.orders_today ?? 0), icon: ShoppingCart, tone: 'bg-gray-100 text-gray-600' },
    { label: 'Avg. order value', value: formatCurrency(s?.avg_order_value ?? 0), icon: Clock, tone: 'bg-gray-100 text-gray-600' },
    { label: 'Tables in use', value: `${s?.active_tables ?? 0} / ${s?.total_tables ?? 0}`, icon: Users, tone: 'bg-gray-100 text-gray-600' },
  ];

  const pctDelta = (now: number, base: number) => (base ? Math.round(((now - base) / base) * 100) : null);

  return (
    <div className="h-full space-y-4 overflow-y-auto bg-zinc-50 p-4 pb-24 sm:space-y-5 sm:p-6">
      {till && (
        <section
          aria-label="Till"
          className="animate-rise flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-primary-200 bg-primary-50/50 p-4 shadow-xs sm:p-5"
        >
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-primary-700 shadow-xs ring-1 ring-primary-100" aria-hidden="true">
            <Wallet className="h-5 w-5" />
            <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-primary-500 ring-2 ring-white" />
          </span>
          <div className="min-w-[12rem] flex-1">
            <p className="font-semibold text-gray-900">
              The till is open since <span className="tabular-nums">{(till.session.period_start_date ?? '').slice(11, 16)}</span>{' '}
              <span className="font-normal text-gray-600">{dayLabel(till.session.period_start_date ?? '')}</span>
            </p>
            <p className="mt-0.5 text-sm text-gray-700">
              {till.summary
                ? `${till.summary.bills - (till.summary.refunds ?? 0)} paid bills, ${formatCurrency(till.summary.grand_total)} sold${
                    till.summary.unpaid_orders ? `, ${till.summary.unpaid_orders} order${till.summary.unpaid_orders === 1 ? '' : 's'} still unpaid` : ''
                  }.`
                : 'Close it at the end of the day: count the cash and the day goes into the books.'}
            </p>
          </div>
          {till.session.can_close ? (
            <Button onClick={() => setClosingEntry(till.session.name)} className="max-sm:w-full">Close day</Button>
          ) : (
            <span className="text-sm text-gray-600">Only the cashier or a manager can close it.</span>
          )}
        </section>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 sm:gap-4">
        {kpis.map((k, i) => (
          <KpiCard key={k.label} {...k} index={i} loading={stats.loading} />
        ))}
      </div>
      {stats.error && <Failed />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px] sm:gap-5">
        <div className="space-y-4 sm:space-y-5">
          <SectionCard
            title="Needs attention"
            icon={AlertTriangle}
            right={attention.data.length > 0 ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">{attention.data.length}</span> : undefined}
          >
            {attention.error ? (
              <Failed />
            ) : attention.loading ? (
              <Skeleton className="h-12 w-full" />
            ) : attention.data.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> All clear, nothing needs your attention.
              </div>
            ) : (
              <ul className="space-y-2">
                {attention.data.map((item, idx) => {
                  const high = item.severity === 'high';
                  const Icon = item.action?.kind === 'close_session' ? Lock : item.action?.kind === 'kitchen' || item.type === 'kot_errors' ? ChefHat : item.action?.kind === 'tables' ? LayoutGrid : item.action?.kind === 'orders' ? ClipboardList : AlertTriangle;
                  return (
                    <li key={`${item.type}-${idx}`} className="animate-rise" style={{ '--i': idx } as React.CSSProperties}>
                      <Button variant="plain" size="auto"
                        type="button"
                        disabled={!item.action}
                        onClick={() => item.action && runAction(item.action)}
                        className={cn(
                          'group flex w-full flex-wrap items-center justify-start gap-x-3 gap-y-2 rounded-lg border px-3 py-3 text-start transition-colors duration-150 disabled:cursor-default',
                          high ? 'border-red-200 bg-red-50/60 hover:bg-red-50' : 'border-amber-200 bg-amber-50/60 hover:bg-amber-50',
                        )}
                      >
                        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-xs', high ? 'text-red-600' : 'text-amber-700')} aria-hidden="true">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-[10rem] flex-1 text-sm text-gray-800">{item.message}</span>
                        {item.action && (
                          <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-gray-900">
                            {item.action.label}
                            {item.action.kind === 'desk' ? <ExternalLink className="h-3.5 w-3.5" /> : <ChevronRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />}
                          </span>
                        )}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Service line"
            icon={Clock}
            right={overCount > 0 ? <span className="text-xs font-semibold text-red-600">{overCount} over time</span> : undefined}
          >
            {serviceLine.error ? (
              <Failed />
            ) : serviceLine.loading ? (
              <Skeleton className="h-24 w-full" />
            ) : serviceLine.data.length === 0 ? (
              <Muted>No tables currently seated.</Muted>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-caption text-gray-500">
                  {(['open', 'seated', 'fired', 'served', 'over'] as const).map((k) => (
                    <span key={k} className="flex items-center gap-1.5 capitalize">
                      <span className={cn('h-2.5 w-2.5 rounded-sm', STAGE_COLOR[k])} />
                      {k === 'over' ? 'Over time' : k}
                    </span>
                  ))}
                </div>
                {/* Bars and table names scroll together, so a name always sits under its own bar. */}
                <div className="overflow-x-auto">
                <div className="flex h-28 w-max min-w-full items-end gap-2 border-b border-gray-200 pb-2">
                  {serviceLine.data.map((row, i) => {
                    const h = row.minutes !== null ? Math.max(6, (row.minutes / maxMinutes) * 100) : 6;
                    return (
                      <div key={row.table} className="flex h-full w-10 shrink-0 flex-col items-center justify-end">
                        {row.minutes !== null && <span className="mb-1 text-caption tabular-nums text-gray-600" title={`${row.minutes} minutes`}>{shortMinutes(row.minutes)}</span>}
                        <div
                          className={cn('animate-grow-y w-7 rounded-t-md transition-colors duration-200', STAGE_COLOR[row.stage])}
                          style={{ height: `${h}%`, '--i': i } as React.CSSProperties}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex w-max min-w-full gap-2 pt-1">
                  {serviceLine.data.map((row) => (
                    <span key={row.table} className="w-10 shrink-0 text-center text-caption text-gray-600" title={row.table}>
                      {shortTable(row.table, serviceLine.data.map((r) => r.table))}
                    </span>
                  ))}
                </div>
                </div>
              </>
            )}
          </SectionCard>

          <SectionCard title="This shift vs usual" icon={BarChart3}>
            {metrics.error ? (
              <Failed />
            ) : metrics.loading ? (
              <Skeleton className="h-20 w-full" />
            ) : !metrics.data ? (
              <Muted>No data available.</Muted>
            ) : (
              (() => {
                const { shift, baseline } = metrics.data;
                const salesDelta = pctDelta(shift.sales, baseline.median_sales);
                return (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Metric label="Sales" value={formatCurrency(shift.sales)} delta={baseline.sample_days > 0 && salesDelta !== null ? `${salesDelta >= 0 ? '+' : ''}${salesDelta}%` : undefined} usual={formatCurrency(baseline.median_sales)} good={(salesDelta ?? 0) >= 0} />
                    <Metric label="Covers" value={String(shift.covers)} delta={baseline.sample_days > 0 ? `${shift.covers - baseline.median_covers >= 0 ? '+' : ''}${shift.covers - baseline.median_covers}` : undefined} usual={String(baseline.median_covers)} good={shift.covers >= baseline.median_covers} />
                    <Metric label="Per cover" value={formatCurrency(shift.avg_per_cover)} />
                    <Metric label="Ticket time" value={shift.avg_ticket_minutes !== null ? `${shift.avg_ticket_minutes} min` : '—'} />
                  </div>
                );
              })()
            )}
          </SectionCard>
        </div>

        <div className="space-y-4 sm:space-y-5">
          <SectionCard title="Floor load" icon={Users}>
            {s && s.total_tables > 0 && (
              <div className="mb-4">
                <div className="mb-1 flex justify-between text-caption text-gray-500">
                  <span>Occupancy</span>
                  <span className="tabular-nums">{occupancyPct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                  <div className="animate-grow-x h-full rounded-full bg-amber-500 transition-[width] duration-300" style={{ width: `${occupancyPct}%` }} />
                </div>
              </div>
            )}
            {floorLoad.error ? (
              <Failed />
            ) : floorLoad.loading ? (
              <Skeleton className="h-16 w-full" />
            ) : floorLoad.data.length === 0 ? (
              <Muted>No tables currently assigned.</Muted>
            ) : (
              <ul className="space-y-3">
                {floorLoad.data.map((w) => (
                  <li key={w.waiter}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="min-w-0 truncate text-sm font-medium text-gray-800" title={w.waiter}>{w.waiter.split('@')[0]}</span>
                      <span className="shrink-0 text-caption tabular-nums text-gray-500">{w.table_count} table{w.table_count !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                      <div className="animate-grow-x h-full rounded-full bg-primary" style={{ width: `${(w.table_count / maxTables) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Running low" icon={TrendingDown}>
            {runningLow.error ? (
              <Failed />
            ) : runningLow.loading ? (
              <Skeleton className="h-16 w-full" />
            ) : runningLow.data.length === 0 ? (
              <Muted>No items selling fast enough to forecast yet.</Muted>
            ) : (
              <ul className="space-y-3">
                {runningLow.data.map((item) => (
                  <li key={item.item_name}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gray-900">{item.item_name}</span>
                      <span className="shrink-0 text-caption text-gray-500">{formatETA(item.eta_minutes)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                      <div className="animate-grow-x h-full rounded-full bg-amber-500" style={{ width: `${Math.min((item.remaining / Math.max(1, item.remaining + item.qty_sold_today)) * 100, 100)}%` }} />
                    </div>
                    {item.data_quality_issue && <p className="mt-1 text-caption text-gray-500">Stock data needs review</p>}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Recent notifications" icon={Bell}>
            {notifications.error ? (
              <Failed />
            ) : notifications.loading ? (
              <Skeleton className="h-16 w-full" />
            ) : notifications.data.length === 0 ? (
              <Muted>No recent notifications.</Muted>
            ) : (
              <ul className="divide-y divide-gray-100">
                {notifications.data.map((n) => (
                  <li key={n.name} className="flex items-start justify-between gap-3 py-2">
                    <p className="min-w-0 break-words text-sm text-gray-700">{dropBranch(n.subject.replace(/<[^>]*>/g, ''), branch)}</p>
                    <span className="shrink-0 whitespace-nowrap text-caption text-gray-500">{getRelativeTime(n.creation)}</span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      {closingEntry && (
        <POSClosingDialog
          open
          openingEntryName={closingEntry}
          onOpenChange={(open) => {
            if (!open) setClosingEntry(null);
          }}
          onClosingSubmitted={() => {
            setClosingEntry(null);
            setReloadKey((k) => k + 1);
            // The day is closed: leave the dashboard and show "Open the day" instead of the old numbers.
            requestOpeningCheck();
          }}
        />
      )}
    </div>
  );
}

/** A shift number; "delta" is the change against the usual day, shown with "vs <usual>" kept together on its own when it has to wrap. */
function Metric({ label, value, delta, usual, good }: { label: string; value: string; delta?: string; usual?: string; good?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-gray-50 p-3">
      <p className="text-caption text-gray-500">{label}</p>
      <p className="truncate text-heading font-bold tabular-nums text-gray-900">{value}</p>
      {delta && (
        <p className="mt-0.5 text-caption tabular-nums leading-snug">
          <span className={cn('font-semibold', good ? 'text-emerald-700' : 'text-red-600')}>{delta}</span>{' '}
          <span className="whitespace-nowrap text-gray-500">vs {usual}</span>
        </p>
      )}
    </div>
  );
}
