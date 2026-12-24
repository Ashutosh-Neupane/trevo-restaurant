import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { usePOSStore } from '../store/pos-store';
import { Button, cn, ScrollFade } from '@trevo/ui';
import { getAggregators, type Aggregator } from '../lib/aggregator-api';
import { t } from '../i18n';
import { SLIDE_ROW } from './OrderTypeSelect';

interface AggregatorSelectProps {
  disabled?: boolean;
}

/** Delivery apps as one row of chips that slides sideways when they do not all fit. */
export function AggregatorSelect({ disabled }: AggregatorSelectProps) {
  const { selectedAggregator, setSelectedAggregator, fetchAggregatorMenu } = usePOSStore();
  const [aggregators, setAggregators] = useState<Aggregator[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchAggregatorsList = async () => {
      setLoading(true);
      try {
        const data = await getAggregators();
        setAggregators(data);
      } catch (error) {
        console.error('Failed to fetch aggregators:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchAggregatorsList();
  }, []);

  const handleAggregatorChange = async (value: string) => {
    const aggregator = aggregators.find(a => a.customer === value);
    setSelectedAggregator(aggregator || null);

    if (aggregator) {
      await fetchAggregatorMenu(aggregator.customer);
    }
  };

  if (loading || aggregators.length === 0) {
    return (
      <p className="flex h-11 items-center px-1 text-sm text-gray-500 lg:h-10">
        {loading ? 'Loading aggregators...' : t('cart.no_aggregators')}
      </p>
    );
  }

  return (
    <ScrollFade
      role="group"
      aria-label="Select an aggregator"
      className={cn('min-h-11 items-center gap-1.5 lg:min-h-10', SLIDE_ROW, disabled && 'pointer-events-none opacity-50')}
    >
      {aggregators.map((aggregator) => {
        const active = selectedAggregator?.customer === aggregator.customer;
        return (
          <Button
            key={aggregator.customer}
            type="button"
            size="sm"
            variant={active ? 'default' : 'outline'}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => {
              if (!active) void handleAggregatorChange(aggregator.customer);
            }}
            className="shrink-0 gap-1 rounded-full px-3.5 capitalize"
          >
            {active && <Check className="h-3.5 w-3.5" />}
            {aggregator.customer}
          </Button>
        );
      })}
    </ScrollFade>
  );
}
