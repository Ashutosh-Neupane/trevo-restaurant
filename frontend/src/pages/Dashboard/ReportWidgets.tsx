import React from 'react';
import { formatCurrency } from '@trevo/core';
import { Card, CardHeader, CardTitle, CardContent, CardDescription, Badge, EmptyState, SkeletonRows } from '@trevo/ui';
import { Receipt } from 'lucide-react';
import { format, isValid, parseISO } from 'date-fns';
import { TransactionRecord } from '../../services/dashboard';

/** "16:52:39.864918" -> "16:52" */
const shortTime = (t?: string) => (t || '').split('.')[0].slice(0, 5);

/** "2026-12-04" -> "4 Dec" */
const shortDate = (d?: string) => {
  const parsed = d ? parseISO(d) : null;
  return parsed && isValid(parsed) ? format(parsed, 'd MMM') : d || '';
};

interface ReportWidgetsProps {
  recentTransactions: TransactionRecord[];
  loading: boolean;
}

const ReportWidgets: React.FC<ReportWidgetsProps> = ({ recentTransactions, loading }) => {
  return (
    <div className="space-y-6">
      {/* Live POS Transactions */}
      <Card padding="none" className="rounded-xl border border-gray-200 bg-white shadow-xs overflow-hidden">
        <CardHeader className="border-b border-border">
          <CardTitle>Recent bills</CardTitle>
          <CardDescription>Open orders and paid bills, newest first</CardDescription>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <SkeletonRows rows={5} />
          ) : recentTransactions.length === 0 ? (
            <EmptyState
              className="m-4"
              icon={<Receipt />}
              title="No bills yet today"
              text="Bills appear here as soon as the first order is taken."
            />
          ) : (
            <>
            {/* Phone: one card per bill */}
            <ul className="enter-list md:hidden divide-y divide-gray-100">
              {recentTransactions.map((tx) => (
                <li key={tx.name} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 font-semibold text-gray-900">
                      <span className="break-words">{tx.restaurant_table || 'Counter'}</span>
                      <span className="whitespace-nowrap text-sm font-normal text-gray-500">{tx.order_type || 'Dine In'}</span>
                    </p>
                    {/* the date too: the list runs over several days, and times alone look out of order */}
                    <p className="truncate text-sm text-gray-500">
                      <span className="whitespace-nowrap">{shortDate(tx.posting_date)}, {shortTime(tx.posting_time)}</span> · {tx.name}
                    </p>
                    {tx.customer && tx.customer !== 'Walk-in Customer' && (
                      <p className="truncate text-sm text-gray-500">{tx.customer}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-end">
                    <p className="font-bold text-gray-900 tabular-nums">{formatCurrency(tx.grand_total)}</p>
                    <Badge variant={tx.status === 'Paid' || tx.status === 'Consolidated' ? 'success' : 'warning'}>{tx.status}</Badge>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-sm text-gray-600 font-semibold border-b border-gray-100">
                  <tr>
                    <th className="px-5 py-3">Bill</th>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Table</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">When</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="enter-list divide-y divide-gray-100 font-medium text-gray-700">
                  {(
                    recentTransactions.map((tx) => (
                      <tr key={tx.name} className="transition-colors hover:bg-gray-50">
                        <td className="px-5 py-3.5 font-semibold text-primary-700 tabular-nums">{tx.name}</td>
                        <td className="px-5 py-3.5 text-gray-900 font-semibold">{tx.customer || 'Walk-in Customer'}</td>
                        <td className="px-5 py-3.5 text-gray-600">{tx.restaurant_table || 'Counter'}</td>
                        <td className="px-5 py-3.5">
                          <Badge
                            variant="outline"
                            className="border-primary/20 bg-primary/10 text-primary font-semibold"
                          >
                            {tx.order_type || 'Dine In'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-gray-500">{shortDate(tx.posting_date)}, {shortTime(tx.posting_time)}</td>
                        <td className="px-5 py-3.5">
                          <Badge variant={tx.status === 'Paid' || tx.status === 'Consolidated' ? 'success' : 'warning'}>
                            {tx.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-right font-semibold tabular-nums text-gray-900">
                          {formatCurrency(tx.grand_total)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default ReportWidgets;
