import { useCallback, useEffect, useState } from 'react';
import { ReportFilters } from '../../components/reports/ReportBar';
import { call, formatCurrency } from '@trevo/core';
import { EmptyState, DataTable, PageHeader, SkeletonCard, SkeletonChart, type DataTableColumn } from '@trevo/ui';
import { BarChart3, Wallet, Receipt, TrendingUp, Trophy } from 'lucide-react';
import { useBranchContext } from '../../context/BranchContext';
import { BarChartCard } from '../../components/reports/charts/BarChartCard';
import { toApiDate } from '../../lib/reportDate';
import { DatePicker } from '../../components/setup/DatePicker';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { ReportError, ReportStat } from '../../components/reports/ReportStates';

interface IntervalRow {
  interval_label: string;
  start_hour: number;
  end_hour: number;
  sales: number;
  bills: number;
  pct_of_daily_total: number;
  avg_transaction_value: number;
}

interface TimeWiseSalesData {
  branch: string | null;
  date: string;
  bucket_size_hours: number;
  intervals: IntervalRow[];
  summary: {
    total_sales: number;
    total_bills: number;
    avg_sale_per_bill: number;
    peak_interval: string | null;
    peak_interval_sales: number;
  };
}

const columns: DataTableColumn<IntervalRow>[] = [
  { key: 'interval_label', header: 'Time Interval' },
  { key: 'sales', header: 'Sales', render: (r) => formatCurrency(r.sales), align: 'right' },
  { key: 'bills', header: 'Bills', align: 'right' },
  { key: 'pct_of_daily_total', header: '% of Day', render: (r) => `${r.pct_of_daily_total}%`, align: 'right' },
  { key: 'avg_transaction_value', header: 'Avg / Bill', render: (r) => formatCurrency(r.avg_transaction_value), align: 'right' },
];

const BUCKET_OPTIONS = [1, 2, 4];

export function TimeWiseSales() {
  const { activeBranchId, isMultiBranch } = useBranchContext();
  const [date, setDate] = useState<string>(() => toApiDate(new Date()));
  const [bucketSize, setBucketSize] = useState(2);
  const [data, setData] = useState<TimeWiseSalesData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      setError(null);
      const branch = activeBranchId === 'all' ? undefined : activeBranchId;
      const res = await call<{ message: TimeWiseSalesData }>('trevo.trevo.report_api.sales.get_time_wise_sales', {
        branch,
        date,
        bucket_size_hours: bucketSize,
      });
      setData(res.message ?? (res as unknown as TimeWiseSalesData));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report data.');
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId, date, bucketSize]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Time Wise Sales"
        description={`Which hours are busiest${isMultiBranch && activeBranchId === 'all' ? ' · All branches' : ''}`}
        actions={
        <ReportFilters title="Filters">
          <div className="w-full sm:w-40">
            <SearchableSelect
              id="bucket-size"
              value={String(bucketSize)}
              onChange={(_, val) => setBucketSize(Number(val))}
              options={BUCKET_OPTIONS.map((b) => ({
                value: String(b),
                label: `${b}-hour buckets`,
              }))}
              strict
            />
          </div>
          <DatePicker
            id="timewise-sales-date"
            value={date}
            maxDate={toApiDate(new Date())}
            onChange={(_id, val) => setDate(val)}
            className="w-full sm:w-36"
          />
        </ReportFilters>
        }
      />

      {error && <ReportError message={error} />}

      {isLoading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
          <SkeletonChart />
        </div>
      ) : data ? (
        <>
          {data.summary.total_bills > 0 ? (
            <BarChartCard
              title="Sales by time of day"
              description="Each bar is one time slot"
              data={data.intervals}
              xKey="interval_label"
              yKeys={['sales']}
              labels={{ sales: 'Sales' }}
            />
          ) : (
            <EmptyState icon={<BarChart3 />} title="No sales on this day" text="Pick another date to see which hours were busiest." />
          )}

          <div className="enter-list grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <ReportStat
              label="Total Sales"
              value={formatCurrency(data.summary.total_sales)}
              icon={<Wallet className="w-4 h-4" />}
            />
            <ReportStat label="Total Bills" value={data.summary.total_bills} icon={<Receipt className="w-4 h-4" />} />
            <ReportStat
              label="Avg / Bill"
              value={formatCurrency(data.summary.avg_sale_per_bill)}
              icon={<TrendingUp className="w-4 h-4" />}
            />
            <ReportStat
              label="Peak Interval"
              value={
                data.summary.peak_interval && data.summary.peak_interval_sales > 0
                  ? data.summary.peak_interval.replace(/ (AM|PM)/g, '\u00a0$1') // "02 AM" never splits over two lines
                  : '—'
              }
              delta={
                data.summary.peak_interval && data.summary.peak_interval_sales > 0
                  ? { value: formatCurrency(data.summary.peak_interval_sales), direction: 'up' }
                  : undefined
              }
              icon={<Trophy className="w-4 h-4" />}
            />
          </div>

          <DataTable phoneSummaryKey="sales" phoneKeys={['bills', 'pct_of_daily_total']} exportFileName="time-wise-sales" columns={columns} rows={data.intervals} isLoading={isLoading} />
        </>
      ) : null}
    </div>
  );
}
