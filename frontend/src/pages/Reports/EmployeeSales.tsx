import { useCallback, useEffect, useState } from 'react';
import { call, formatCurrency } from '@trevo/core';
import { DataTable, type DataTableColumn } from '@trevo/ui';
import { Users, Wallet, Receipt } from 'lucide-react';
import { useBranchContext } from '../../context/BranchContext';
import { DateRangeFilter, type DateRangeValue } from '../../components/reports/DateRangeFilter';
import { BarChartCard } from '../../components/reports/charts/BarChartCard';
import { toApiDate } from '../../lib/reportDate';
import { startOfMonth, endOfDay } from 'date-fns';
import { ReportError, ReportStat } from '../../components/reports/ReportStates';

interface EmployeeRow {
  employee_id: string;
  employee_name: string;
  total_invoices: number;
  sales_amount: number;
  average_invoice_value: number;
  rank: number;
}

interface EmployeeSalesData {
  employees: EmployeeRow[];
  summary: { total_employees: number; period_total_invoices: number; period_total_sales: number };
}

const columns: DataTableColumn<EmployeeRow>[] = [
  { key: 'rank', header: 'Rank' },
  { key: 'employee_name', header: 'Employee' },
  { key: 'total_invoices', header: 'Invoices', align: 'right' },
  { key: 'sales_amount', header: 'Sales Amount', render: (r) => formatCurrency(r.sales_amount), align: 'right' },
  { key: 'average_invoice_value', header: 'Avg / Invoice', render: (r) => formatCurrency(r.average_invoice_value), align: 'right' },
];

export function EmployeeSales() {
  const { activeBranchId, isMultiBranch } = useBranchContext();
  const [range, setRange] = useState<DateRangeValue>(() => ({
    from: startOfMonth(new Date()),
    to: endOfDay(new Date()),
  }));
  const [data, setData] = useState<EmployeeSalesData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      setError(null);
      const branch = activeBranchId === 'all' ? undefined : activeBranchId;
      const res = await call<{ message: EmployeeSalesData }>('trevo.trevo.report_api.employees.get_employee_sales', {
        branch,
        start_date: toApiDate(range.from),
        end_date: toApiDate(range.to),
      });
      setData(res.message ?? (res as unknown as EmployeeSalesData));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report data.');
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId, range]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const top10 = data?.employees.slice(0, 10) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-title text-foreground">Employee Sales</h1>
          <p className="mt-1 text-body text-muted-foreground">
            Staff leaderboard {isMultiBranch && activeBranchId === 'all' ? '· All Branches' : ''}
          </p>
        </div>
        <DateRangeFilter value={range} onChange={setRange} />
      </div>

      {error && <ReportError message={error} />}

      {data && (
        <>
          <div className="enter-list grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            <ReportStat label="Staff" value={data.summary.total_employees} icon={<Users className="w-4 h-4" />} />
            <ReportStat
              label="Total Invoices"
              value={data.summary.period_total_invoices}
              icon={<Receipt className="w-4 h-4" />}
            />
            <ReportStat
              label="Total Sales"
              value={formatCurrency(data.summary.period_total_sales)}
              icon={<Wallet className="w-4 h-4" />}
            />
          </div>

          {top10.length >= 2 && (
            <BarChartCard
              title={`Top ${Math.min(10, top10.length)} by Sales`}
              data={top10}
              xKey="employee_name"
              yKeys={['sales_amount']}
              labels={{ sales_amount: 'Sales Amount' }}
              horizontal
            />
          )}
        </>
      )}

      <DataTable exportFileName="employee-sales" phoneTitleKey="employee_name" phoneSummaryKey="sales_amount" columns={columns} rows={data?.employees ?? []} isLoading={isLoading} />
    </div>
  );
}
