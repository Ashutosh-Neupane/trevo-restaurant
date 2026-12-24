import { useEffect, useState } from 'react';
import { Clock, Phone, Users } from 'lucide-react';
import { shortTable } from '../kitchen/kitchenUtils';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Input,
  Textarea,
} from '@trevo/ui';

import { TableShapeIcon } from './TableShapeIcon';
import { CustomerPicker } from './CustomerPicker';
import { DatePicker } from './DatePicker';

import { parseFrappeError } from '@trevo/core';
import { type Table } from '../lib/table-api';
import { usePOSStore, type Customer } from '../store/pos-store';
import { nepalMobile, PHONE_HINT, typedPhone } from '../lib/nepal-phone';

export interface ReservationFormData {
  customer: string;
  customer_name: string;
  customer_phone: string;
  no_of_pax: number;
  reservedAt: string;
  notes: string;
}

interface TableReservationDialogProps {
  open: boolean;
  table: Table | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (data: ReservationFormData) => Promise<void>;
}

const TableReservationDialog = ({
  open,
  table,
  onOpenChange,
  onConfirm,
}: TableReservationDialogProps) => {
  const branch = usePOSStore((s) => s.posProfile?.branch) ?? undefined;
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [customerPhone, setCustomerPhone] = useState('');
  const [noOfPax, setNoOfPax] = useState<number>(1);
  const [reservationDate, setReservationDate] = useState('');
  const [reservationTime, setReservationTime] = useState('');
  const [minDate, setMinDate] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    setCustomer(null);
    setCustomerPhone('');
    setNoOfPax(table?.no_of_seats || 1);
    setNotes('');
    setValidationError(null);

    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');

    const todayStr = `${year}-${month}-${day}`;
    const timeStr = `${hours}:${minutes}`;

    setReservationDate(todayStr);
    setMinDate(todayStr);
    setReservationTime(timeStr);
  }, [open, table]);

  const handleCustomerChange = (selected: Customer | null) => {
    setCustomer(selected);
    if (selected?.phone) {
      setCustomerPhone(selected.phone);
    }
  };

  if (!table) return null;

  const handleSubmit = async () => {
    setValidationError(null);

    if (!customer) {
      setValidationError('Please select a customer.');
      return;
    }

    if (!customerPhone.trim()) {
      setValidationError("Please enter the customer's phone number.");
      return;
    }
    if (!nepalMobile(customerPhone)) {
      setValidationError(PHONE_HINT);
      return;
    }

    if (!noOfPax || noOfPax < 1) {
      setValidationError('Please enter a valid number of persons (minimum 1).');
      return;
    }

    if (table?.no_of_seats && Number(noOfPax) > table.no_of_seats) {
      setValidationError(`Number of persons cannot exceed the table capacity of ${table.no_of_seats}.`);
      return;
    }

    if (!reservationDate) {
      setValidationError('Please select a reservation date.');
      return;
    }

    if (!reservationTime) {
      setValidationError('Please select a reservation time.');
      return;
    }

    const selectedDt = new Date(`${reservationDate}T${reservationTime}:00`);
    const nowMargin = new Date(Date.now() - 60000); // 1-min grace margin
    if (!isNaN(selectedDt.getTime()) && selectedDt < nowMargin) {
      setValidationError('Reservation date and time cannot be in the past.');
      return;
    }

    setLoading(true);

    try {
      const reservedAt = `${reservationDate} ${reservationTime}`;

      await onConfirm({
        customer: customer.id,
        customer_name: customer.name || customer.id,
        customer_phone: nepalMobile(customerPhone),
        no_of_pax: Number(noOfPax),
        reservedAt,
        notes,
      });

      onOpenChange(false);
    } catch (err: unknown) {
      setValidationError(parseFrappeError(err, 'Failed to reserve table.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        variant="large"
        size="2xl"
        className="p-0 flex flex-col w-full max-w-2xl md:h-[740px] overflow-hidden"
      >
        {/* Header - Simplified: Table Name & Seat Count */}
        <DialogHeader className="px-5 pt-5 pb-4 pe-14 text-start shrink-0 border-b border-gray-100 sm:px-8 sm:pt-8 sm:pb-5">
          <div className="flex items-center gap-4">
            <div className="shrink-0 rounded-xl bg-emerald-100 p-3 text-emerald-700">
              <TableShapeIcon shape={table.table_shape || 'Rectangle'} />
            </div>

            <div className="min-w-0">
              <DialogTitle className="truncate text-xl font-bold text-gray-900 sm:text-2xl">
                {shortTable(table.name, branch)}
              </DialogTitle>

              <DialogDescription className="mt-0.5 text-sm font-medium text-gray-500">
                {table.no_of_seats ?? 2} seats
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-4 sm:px-8 sm:py-6">
          {validationError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
              {validationError}
            </div>
          )}

          {/* Form Card */}
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 sm:p-6">
            <div className="space-y-5">
              {/* Customer */}
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">
                  Customer <span className="text-red-500">*</span>
                </label>

                <CustomerPicker
                  value={customer}
                  onChange={handleCustomerChange}
                  disabled={loading}
                />
              </div>

              {/* Customer Phone & Number of Persons */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">
                    Phone Number <span className="text-red-500">*</span>
                  </label>

                  <div className="relative">
                    <Phone className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                    <Input
                      className="pl-10"
                      type="tel"
                      inputMode="numeric"
                      placeholder="98XXXXXXXX"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(typedPhone(e.target.value))}
                      aria-invalid={!!customerPhone && !nepalMobile(customerPhone)}
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">
                    Number of Persons <span className="text-red-500">*</span>
                  </label>

                  <div className="relative">
                    <Users className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                    <Input
                      className="pl-10"
                      type="number"
                      min={1}
                      value={noOfPax}
                      onChange={(e) => setNoOfPax(Math.max(1, parseInt(e.target.value) || 1))}
                      disabled={loading}
                    />
                  </div>
                </div>
              </div>

              {/* Reservation Date & Reservation Time */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">
                    Reservation Date <span className="text-red-500">*</span>
                  </label>

                  <DatePicker
                    id="reservation-date"
                    value={reservationDate}
                    minDate={minDate}
                    onChange={(_id, val) => setReservationDate(val)}
                    disabled={loading}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">
                    Reservation Time <span className="text-red-500">*</span>
                  </label>

                  <div className="relative">
                    <Input
                      type="time"
                      step="60"
                      className="pr-10 bg-white border border-gray-200 text-gray-700 font-medium [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
                      value={reservationTime}
                      onChange={(e) => setReservationTime(e.target.value)}
                      disabled={loading}
                    />
                    <Clock className="absolute right-3 top-3 h-4 w-4 text-gray-400 pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700">
                  Notes / Special Requests
                </label>

                <Textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Special requests, occasion, dietary requirements..."
                  disabled={loading}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <DialogFooter className="border-t bg-gray-50 px-4 py-4 shrink-0 sm:px-8 sm:py-5">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            Cancel
          </Button>

          <Button
            onClick={handleSubmit}
            disabled={loading || !customer || !customerPhone.trim()}
          >
            Reserve Table
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default TableReservationDialog;