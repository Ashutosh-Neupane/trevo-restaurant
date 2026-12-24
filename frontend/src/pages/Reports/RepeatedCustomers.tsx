import { useCallback, useEffect, useState } from 'react';
import { call } from '@trevo/core';
import { DataTable, type DataTableColumn } from '@trevo/ui';
import { Users, UserPlus, Repeat, Percent } from 'lucide-react';
import { useBranchContext } from '../../context/BranchContext';
import { DateRangeFilter, type DateRangeValue } from '../../components/reports/DateRangeFilter';
import { BarChartCard } from '../../components/reports/charts/BarChartCard';
import { toApiDate } from '../../lib/reportDate';
import { startOfMonth, endOfDay } from 'date-fns';
import { ReportError, ReportLoading, ReportStat } from '../../components/reports/ReportStates';

interface DayRow {
  date: string;
  total_customers: number;
  new_customers: number;
  repeat_customers: number;
  repeat_rate_percent: number;
}

interface RepeatedCustomersData {
  rows: DayRow[];
  summary: {
    total_customers: number;
    new_customers: number;
    repeat_customers: number;
    avg_repeat_rate_percent: number;
  };
}

const columns: DataTableColumn<DayRow>[] = [
  { key: 'date', header: 'Date' },
  { key: 'total_customers', header: 'Total', align: 'right' },
  { key: 'new_customers', header: 'New', align: 'right' },
  { key: 'repeat_customers', header: 'Repeat', align: 'right' },
  { key: 'repeat_rate_percent', header: 'Repeat Rate', render: (r) => `${r.repeat_rate_percent}%`, align: 'right' },
];

export function RepeatedCustomers() {
  const { activeBranchId, isMultiBranch } = useBranchContext();
  const [range, setRange] = useState<DateRangeValue>(() => ({
    from: startOfMonth(new Date()),
    to: endOfDay(new Date()),
  }));
  const [data, setData] = useState<RepeatedCustomersData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      setError(null);
      const branch = activeBranchId === 'all' ? undefined : activeBranchId;
      const res = await call<{ message: RepeatedCustomersData }>('trevo.trevo.report_api.customers.get_repeated_customers', {
        branch,
        start_date: toApiDate(range.from),
        end_date: toApiDate(range.to),
      });
      setData(res.message ?? (res as unknown as RepeatedCustomersData));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report data.');
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId, range]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-title text-foreground">Repeated Customers</h1>
          <p className="mt-1 text-body text-muted-foreground">
            New vs. repeat visits {isMultiBranch && activeBranchId === 'all' ? '· All Branches' : ''}
          </p>
        </div>
        <DateRangeFilter value={range} onChange={setRange} />
      </div>

      {error && <ReportError message={error} />}

      {isLoading && !data ? (
        <ReportLoading />
      ) : data ? (
        <>
          <div className="enter-list grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <ReportStat label="Total Visits" value={data.summary.total_customers} icon={<Users className="w-4 h-4" />} />
            <ReportStat label="New Customers" value={data.summary.new_customers} icon={<UserPlus className="w-4 h-4" />} />
            <ReportStat label="Repeat Visits" value={data.summary.repeat_customers} icon={<Repeat className="w-4 h-4" />} />
            <ReportStat
              label="Avg Repeat Rate"
              value={`${data.summary.avg_repeat_rate_percent}%`}
              icon={<Percent className="w-4 h-4" />}
            />
          </div>

          <BarChartCard
            title="New vs Repeat Visits"
            data={data.rows}
            xKey="date"
            yKeys={['new_customers', 'repeat_customers']}
            labels={{ new_customers: 'New Customers', repeat_customers: 'Repeat Customers' }}
            money={false}
          />

          <DataTable exportFileName="repeated-customers" columns={columns} rows={data.rows} isLoading={isLoading} />
        </>
      ) : null}
    </div>
  );
}
