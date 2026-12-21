import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { EmptyState, SkeletonCard, SkeletonChart, StatCard, cn } from '@trevo/ui';

/** A failed report load: red panel with an icon, read out by screen readers. */
export function ReportError({ message, className }: { message: ReactNode; className?: string }) {
  return (
    <div role="alert" className={cn('enter-fade flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-body text-red-800', className)}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
      <p className="min-w-0 break-words">{message}</p>
    </div>
  );
}

/** First load of a report: placeholders shaped like the stat cards and the chart that are coming. */
export function ReportLoading({ cards = 3, chart = true }: { cards?: number; chart?: boolean }) {
  return (
    <div className="space-y-6">
      <div className={cn('grid grid-cols-2 gap-3 sm:gap-4', cards >= 4 ? 'lg:grid-cols-4' : 'sm:grid-cols-3')}>
        {Array.from({ length: cards }, (_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
      {chart && (
        <div className="rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
          <SkeletonChart className="h-56" />
        </div>
      )}
    </div>
  );
}

/** "Pick someone first" panel for reports that need a choice before they show data. */
export function ReportPrompt({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return <EmptyState className="enter-fade py-10" icon={icon} title={title} text={text} />;
}

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface Parsed {
  raw: string;
  num: number;
  decimals: number;
  grouped: boolean;
  indian: boolean;
}

function parse(text: string): Parsed | null {
  const m = text.match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!m) return null;
  const num = parseFloat(m[0].replace(/,/g, ''));
  if (!Number.isFinite(num)) return null;
  const grouped = m[0].includes(',');
  // Nepali money groups by lakh (1,50,627); below 1,00,000 both styles look the same.
  const indian = Math.abs(num) < 100000 || /\d,\d\d,\d{3}/.test(m[0]);
  return { raw: m[0], num, decimals: (m[0].split('.')[1] ?? '').length, grouped, indian };
}

function show(text: string, p: Parsed, n: number): string {
  const body = Math.abs(n).toLocaleString(p.indian ? 'en-IN' : 'en-US', {
    minimumFractionDigits: p.decimals,
    maximumFractionDigits: p.decimals,
    useGrouping: p.grouped,
  });
  return text.replace(p.raw, `${n < 0 ? '-' : ''}${body}`);
}

/**
 * A number that counts up to its value when it first appears (and glides to a new value
 * after a refresh). Keeps the text format it was given, e.g. "Rs 1,50,627". The last frame is
 * always the exact text. Reduced motion: the value simply appears.
 */
function CountUp({ value, duration = 600 }: { value: string | number; duration?: number }) {
  const text = String(value);
  const from = useRef<number | null>(null);
  const [shown, setShown] = useState(() => {
    const p = parse(text);
    return p && p.num !== 0 && !reduceMotion() ? show(text, p, 0) : text;
  });

  useEffect(() => {
    const p = parse(text);
    const start = from.current ?? 0;
    if (p) from.current = p.num;
    if (!p || start === p.num || reduceMotion()) {
      setShown(text);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      if (t >= 1) {
        setShown(text);
        return;
      }
      setShown(show(text, p, start + (p.num - start) * eased));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setShown(text);
    };
  }, [text, duration]);

  return <span className="tabular-nums">{shown}</span>;
}

/** StatCard class: steps the value down a size on phones so money fits one line in a two-column grid. */
export const PHONE_VALUE = 'max-sm:[&>div:nth-child(2)]:text-[1.1875rem] max-sm:[&>div:nth-child(2)]:leading-7';

/**
 * The report stat card: counts its number up on arrival and steps the value down a size on
 * phones, so "Rs 10,041.80" stays on one line in the two-column grid.
 */
export function ReportStat({ value, className, ...props }: ComponentProps<typeof StatCard>) {
  const animated = typeof value === 'string' || typeof value === 'number' ? <CountUp value={value} /> : value;
  return (
    <StatCard
      {...props}
      className={cn(PHONE_VALUE, className)}
      value={animated}
    />
  );
}
