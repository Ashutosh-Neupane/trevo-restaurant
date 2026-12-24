import { useState } from 'react';
import { usePOSStore } from '../store/pos-store';
import { useRootStore } from '../store/root-store';
import { Button, cn, SegmentedControl } from '@trevo/ui';
import PaxPromptSheet from './PaxPromptSheet';
import TableSelectionDialog from './TableSelectionDialog';
import { DEFAULT_ORDER_TYPE, DINE_IN, ORDER_TYPES , type OrderType} from '../data/order-types';
import { HandPlatter } from 'lucide-react';
import { isUserRestrictedFromTableOrders } from '@trevo/core';
import { formatMergedTableLabel } from '../lib/table-utils';
import { shortTable } from '../kitchen/kitchenUtils';
import { t } from '../i18n';

/** A sideways-sliding row that shows a thin scrollbar where there is a mouse (touch screens swipe). */
export const SLIDE_ROW =
  '[@media(hover:hover)_and_(pointer:fine)]:[scrollbar-width:thin] [@media(hover:hover)_and_(pointer:fine)]:[&::-webkit-scrollbar]:block';

interface OrderTypeSelectProps {
  disabled?: boolean;
  /** The rest of the details row (customer, pax): shown beside the table chip, all one height. */
  children?: React.ReactNode;
}

const OrderTypeSelect = ({ disabled, children }: OrderTypeSelectProps) => {
  const { selectedOrderType, setSelectedOrderType, setNoOfPax, selectedTable, tableOrder, posProfile, isUpdatingOrder } = usePOSStore();
  const { user } = useRootStore();
  const [showTableDialog, setShowTableDialog] = useState(false);
  const [paxTable, setPaxTable] = useState<string | null>(null);

  // Check if user is restricted from table orders
  const isRestrictedFromTableOrders = isUserRestrictedFromTableOrders(user, posProfile);

  const handleOrderTypeSelect = (type: OrderType) => {
    // Prevent selecting "Dine In" if user is restricted
    if (type === DINE_IN && isRestrictedFromTableOrders) {
      return;
    }
    
    setSelectedOrderType(type);
    if (type === DINE_IN) {
      setShowTableDialog(true);
    }
  };

  const handleTableDialogClose = () => {
    setShowTableDialog(false);
    // Use a timeout to allow state to update before checking
    setTimeout(() => {
      const currentState = usePOSStore.getState();
      if (currentState.selectedOrderType === DINE_IN && !currentState.selectedTable) {
        setSelectedOrderType(DEFAULT_ORDER_TYPE);
      } else if (currentState.selectedOrderType === DINE_IN && currentState.selectedTable && !currentState.isUpdatingOrder) {
        // A free table was just picked for a new order: ask for the guest count.
        setPaxTable(currentState.selectedTable);
      }
    }, 100);
  };

  const tableDisplayLabel =
    selectedTable && tableOrder?.message?.restaurant_table
      ? formatMergedTableLabel(
          tableOrder.message.restaurant_table,
          tableOrder.message.custom_merged_tables
        )
      : selectedTable;
  // "Nepal Street T1 + Nepal Street T2" shows as "T1 + T2": the branch name in front is the same on every table.
  const tableShortLabel = tableDisplayLabel ? shortTable(tableDisplayLabel, posProfile?.branch) : tableDisplayLabel;

  const options = ORDER_TYPES.map(({ value, icon: Icon }) => {
    let isUpdatingDisabled = isUpdatingOrder;
    if (isUpdatingOrder && posProfile?.edit_order_type) {
      const isCurrentTypeToggleable = selectedOrderType === 'Take Away' || selectedOrderType === 'Delivery';
      const isValueToggleable = value === 'Take Away' || value === 'Delivery';
      if (isCurrentTypeToggleable && isValueToggleable) isUpdatingDisabled = false;
    }
    const isDisabled = disabled || (value === DINE_IN && isRestrictedFromTableOrders) || isUpdatingDisabled;
    return {
      value,
      disabled: isDisabled,
      icon: <Icon className="h-4 w-4" />,
      label: t(`order_types.${value.toLowerCase().replace(/ /g, '_')}`),
    };
  });

  return (
    <div className="space-y-2">
      {/* One line. When the five types do not fit, the row slides: swipe on a phone, a thin scrollbar on desktop. */}
      <SegmentedControl
        aria-label="Order type"
        value={selectedOrderType}
        onValueChange={handleOrderTypeSelect}
        options={options}
        size="sm"
        className={cn('flex w-full', SLIDE_ROW)}
        itemClassName="flex-1 gap-1 px-2.5"
      />

      {/* Details row: table chip, then customer and pax. Same height, top-aligned, so nothing shifts. */}
      <div className="flex items-start gap-2">
        {selectedOrderType === DINE_IN && selectedTable && (
          <Button variant="outline" size="sm"
            type="button"
            onClick={() => setShowTableDialog(true)}
            disabled={disabled}
            title={tableDisplayLabel ?? undefined}
            className="h-11 max-w-[9rem] shrink-0 gap-1.5 border-primary/30 bg-primary-50 px-3 text-primary-700 shadow-sm hover:bg-primary-100 lg:h-10"
          >
            <HandPlatter className="h-4 w-4 shrink-0" /> <span className="truncate">{tableShortLabel}</span>
          </Button>
        )}
        {children}
      </div>

      <PaxPromptSheet
        table={paxTable}
        onCancel={() => setPaxTable(null)}
        onConfirm={(pax) => {
          setNoOfPax(pax);
          setPaxTable(null);
        }}
      />
      {showTableDialog && <TableSelectionDialog onClose={handleTableDialogClose} />}
    </div>
  );
};

export default OrderTypeSelect;
