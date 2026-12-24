import { ReportBarItem, ReportFilters } from '../../../components/reports/ReportBar';
import { formatCurrency } from '@trevo/core';
import { AlertTriangle, Download, PlugZap } from 'lucide-react';
import { PHONE_VALUE } from '../../../components/reports/ReportStates';
import { Badge, buttonVariants, DataTable, EmptyState, PageHeader, Skeleton, StatCard, type DataTableColumn } from '@trevo/ui';
import { useBranchContext } from '../../../context/BranchContext';
import {
  excelUrl,
  type BillRow,
  type BillTotals,
  type IrdReportKey,
  type IrdResponse,
  type MaterializedRow,
  type MaterializedTotals,
  type VatRow,
  type VatTotals,
} from './irdApi';
import { IrdPeriodFilter } from './IrdPeriodFilter';
import { useIrdReport, type AnyRow, type AnyTotals } from './useIrdReport';

interface ReportDef {
  title: string;
  description: string;
  method: string;
  wholeYear: boolean;
  allowMonth: boolean;
}

const DEFS: Record<IrdReportKey, ReportDef> = {
  sales: { title: 'Sales register', description: 'One row per tax invoice, as IRD expects it.', method: 'get_sales_register', wholeYear: false, allowMonth: true },
  sales_return: { title: 'Sales return register', description: 'Credit notes issued against tax invoices.', method: 'get_sales_return_register', wholeYear: false, allowMonth: true },
  cancellation: { title: 'Cancellation register', description: 'Cancelled bills with the reason and who cancelled them.', method: 'get_cancellation_register', wholeYear: false, allowMonth: true },
  materialized: { title: 'Materialized view', description: 'Every issued bill, active and cancelled, in the IRD layout.', method: 'get_materialized_view', wholeYear: false, allowMonth: true },
  vat_summary: { title: 'Monthly VAT summary', description: 'Taxable sales, VAT and returns per BS month.', method: 'get_vat_summary', wholeYear: true, allowMonth: false },
};

const money = (n: number) => formatCurrency(n);
const right = { align: 'right' as const };

function billColumns(report: IrdReportKey): DataTableColumn<BillRow>[] {
  const cols: DataTableColumn<BillRow>[] = [
    { key: 'date_bs', header: 'Date (BS)', csv: (r) => r.date_bs },
    { key: 'invoice', header: 'Bill no.' },
    { key: 'customer_name', header: 'Buyer' },
    { key: 'pan', header: 'PAN', render: (r) => r.pan || '-' },
  ];
  if (report === 'sales_return') cols.push({ key: 'return_against', header: 'Against', render: (r) => r.return_against || '-' });
  if (report === 'cancellation') {
    cols.push({ key: 'reason', header: 'Reason', render: (r) => r.reason || '-' });
    cols.push({ key: 'cancelled_by', header: 'Cancelled by', render: (r) => r.cancelled_by || '-' });
  }
  cols.push(
    { key: 'total_sales', header: 'Total', render: (r) => money(r.total_sales), ...right },
    { key: 'exempt', header: 'Exempt', render: (r) => money(r.exempt), ...right },
    { key: 'taxable', header: 'Taxable', render: (r) => money(r.taxable), ...right },
    { key: 'vat', header: 'VAT', render: (r) => money(r.vat), ...right }
  );
  return cols;
}

const materializedColumns: DataTableColumn<MaterializedRow>[] = [
  { key: 'fiscal_year', header: 'Fiscal year' },
  { key: 'bill_no', header: 'Bill no.' },
  { key: 'customer_name', header: 'Buyer' },
  { key: 'pan', header: 'PAN', render: (r) => r.pan || '-' },
  { key: 'date_bs', header: 'Date (BS)' },
  { key: 'amount', header: 'Amount', render: (r) => money(r.amount), ...right },
  { key: 'discount', header: 'Discount', render: (r) => money(r.discount), ...right },
  { key: 'taxable', header: 'Taxable', render: (r) => money(r.taxable), ...right },
  { key: 'tax', header: 'Tax', render: (r) => money(r.tax), ...right },
  { key: 'total', header: 'Total', render: (r) => money(r.total), ...right },
  {
    key: 'is_active',
    header: 'Status',
    render: (r) => <Badge variant={r.is_active === 'Yes' ? 'success' : 'cancelled'}>{r.is_active === 'Yes' ? 'Active' : 'Cancelled'}</Badge>,
    csv: (r) => r.is_active,
  },
  { key: 'is_printed', header: 'Printed' },
];

const vatColumns: DataTableColumn<VatRow>[] = [
  { key: 'month', header: 'Month' },
  { key: 'bills', header: 'Bills', ...right },
  { key: 'total_sales', header: 'Total sales', render: (r) => money(r.total_sales), ...right },
  { key: 'exempt', header: 'Exempt', render: (r) => money(r.exempt), ...right },
  { key: 'taxable', header: 'Taxable', render: (r) => money(r.taxable), ...right },
  { key: 'vat', header: 'VAT', render: (r) => money(r.vat), ...right },
  { key: 'return_vat', header: 'Return VAT', render: (r) => money(r.return_vat), ...right },
  { key: 'net_taxable', header: 'Net taxable', render: (r) => money(r.net_taxable), ...right },
  { key: 'net_vat', header: 'Net VAT', render: (r) => money(r.net_vat), ...right },
];

interface Summary {
  label: string;
  value: string;
}

function summaryFor(report: IrdReportKey, totals: BillTotals | MaterializedTotals | VatTotals): Summary[] {
  if (report === 'vat_summary') {
    const t = totals as VatTotals;
    return [
      { label: 'Bills', value: String(t.bills) },
      { label: 'Net taxable', value: money(t.net_taxable) },
      { label: 'Net VAT payable', value: money(t.net_vat) },
    ];
  }
  if (report === 'materialized') {
    const t = totals as MaterializedTotals;
    return [
      { label: 'Bills', value: String(t.bills) },
      { label: 'Active', value: String(t.active) },
      { label: 'Taxable', value: money(t.taxable) },
      { label: 'Tax', value: money(t.tax) },
    ];
  }
  const t = totals as BillTotals;
  return [
    { label: 'Bills', value: String(t.bills) },
    { label: 'Total', value: money(t.total_sales) },
    { label: 'Taxable', value: money(t.taxable) },
    { label: 'VAT', value: money(t.vat) },
  ];
}

/** Period line, the missing-PAN warning and the totals cards above the table. */
const IrdSummary: React.FC<{ report: IrdReportKey; data: IrdResponse<AnyRow, AnyTotals> }> = ({ report, data }) => (
  <>
    <p className="text-sm text-muted-foreground">
      {data.period.from_bs} to {data.period.to_bs} (BS) · FY {data.period.fiscal_year}
      {data.company.company_name ? ` · ${data.company.company_name}` : ''}
      {data.company.pan ? ` · PAN ${data.company.pan}` : ''}
    </p>

    {data.company.pan_missing && (
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-body text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        Your company PAN is not set. IRD files need it, so add it to the company record before exporting.
      </div>
    )}

    <div className="enter-list grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {summaryFor(report, data.totals).map((s) => (
        <StatCard key={s.label} label={s.label} value={s.value} className={PHONE_VALUE} />
      ))}
    </div>
  </>
);

/** Nepal IRD report screen. Data comes from the IRD report API; shows a clear state when it is not reachable. */
function IrdReportPage({ report }: { report: IrdReportKey }) {
  const def = DEFS[report];
  const { activeBranchId, isMultiBranch } = useBranchContext();
  const { periods, period, setPeriod, data, error, offline, loading, range, branch } = useIrdReport(def, activeBranchId, isMultiBranch);

  const header = <PageHeader title={def.title} description={def.description} />;

  if (offline) {
    return (
      <div className="mx-auto max-w-[1600px]">
        {header}
        <EmptyState
          icon={<PlugZap />}
          title="Connect Trevo Compliance"
          text="IRD reports need the Trevo Compliance app on this site. Once it is connected, your bills appear here with Nepali dates, PAN and VAT, ready to export for IRD."
        />
      </div>
    );
  }

  const columns = report === 'materialized' ? materializedColumns : report === 'vat_summary' ? vatColumns : billColumns(report);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <PageHeader
        title={def.title}
        description={def.description}
      />

      {range && (
        <ReportBarItem className="ms-auto">
          <a
            className={`${buttonVariants({ variant: 'outline', size: 'sm' })} max-sm:h-11`}
            href={excelUrl(report, { from_date: range.from, to_date: range.to, branch })}
          >
            <Download className="me-1.5 h-4 w-4" /> IRD Excel
          </a>
        </ReportBarItem>
      )}
      <ReportFilters title="Period">
        {periods && period ? (
          <IrdPeriodFilter periods={periods} value={period} onChange={setPeriod} allowMonth={def.allowMonth} />
        ) : (
          <Skeleton className="h-10 w-48" />
        )}
      </ReportFilters>
      {data && <IrdSummary report={report} data={data} />}
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-body text-red-800">{error}</div>}

      <DataTable<AnyRow>
        columns={columns as DataTableColumn<AnyRow>[]}
        rows={data?.rows ?? []}
        isLoading={loading}
        emptyMessage="No bills in this period."
        exportFileName={`ird-${report}`}
        phoneTitleKey={report === 'materialized' ? 'bill_no' : undefined}
      />
    </div>
  );
}

export const IrdSalesRegister = () => <IrdReportPage report="sales" />;
export const IrdSalesReturnRegister = () => <IrdReportPage report="sales_return" />;
export const IrdCancellationRegister = () => <IrdReportPage report="cancellation" />;
export const IrdMaterializedView = () => <IrdReportPage report="materialized" />;
export const IrdVatSummary = () => <IrdReportPage report="vat_summary" />;
