import { FC } from 'react';
import { Button, cn, ItemThumb } from '@trevo/ui';
import { Plus } from 'lucide-react';
import { formatCurrency } from '@trevo/core';

interface MenuCardProps {
  id: string;
  name: string;
  price: number;
  item_image: string | null;
  course?: string;
  /** Course name (tints the placeholder) and its stored icon. */
  courseKey?: string;
  courseIcon?: string | null;
  item: string;
  /** Units of this dish currently in the cart. */
  qty?: number;
  /** 1 = veg, 0 = non-veg, null/undefined = unmarked. */
  isVeg?: 0 | 1 | null;
  soldOut?: boolean;
  onClick?: () => void;
  /** Touch layouts: one-tap add (a tap on the tile itself opens the customise dialog). */
  onQuickAdd?: () => void;
  disabled?: boolean;
}

const FoodMark: FC<{ veg: boolean }> = ({ veg }) => (
  <span
    title={veg ? 'Veg' : 'Non-veg'}
    className={cn(
      'flex h-4 w-4 items-center justify-center rounded-[3px] border-[1.5px] bg-white',
      veg ? 'border-green-600' : 'border-red-600'
    )}
  >
    <span className={cn('h-2 w-2 rounded-full', veg ? 'bg-green-600' : 'bg-red-600')} />
  </span>
);

const MenuCard: FC<MenuCardProps> = ({
  name,
  price,
  item_image,
  course,
  courseKey,
  courseIcon,
  qty = 0,
  isVeg,
  soldOut,
  onClick,
  onQuickAdd,
  disabled,
}) => {
  const blocked = disabled || soldOut;

  return (
    <div
      role="button"
      tabIndex={blocked ? -1 : 0}
      aria-label={name}
      aria-disabled={blocked}
      onClick={blocked ? undefined : onClick}
      onKeyDown={(e) => {
        if (!blocked && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick?.();
        }
      }}
      className={cn(
        'group relative flex min-w-0 cursor-pointer select-none flex-col overflow-hidden rounded-xl border bg-white shadow-xs transition-[box-shadow,border-color,transform] duration-150 ease-out',
        'hover:border-gray-300 hover:shadow-md active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        qty > 0 ? 'border-primary ring-1 ring-primary/30' : 'border-gray-200',
        blocked && 'cursor-not-allowed opacity-60 hover:shadow-xs active:scale-100',
        disabled && !soldOut && 'pointer-events-none'
      )}
    >
      {/* Every dish gets the same 4:3 picture area: its photo, or a tinted tile with its first letter. */}
      <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-gray-100">
        <ItemThumb
          src={item_image}
          label={name}
          courseIcon={courseIcon}
          courseName={courseKey ?? course}
          imgClassName={cn('transition-transform duration-300 ease-out group-hover:scale-105', soldOut && 'grayscale')}
        />
        {isVeg != null && (
          <span className="absolute start-2 top-2 rounded-[4px] shadow-sm">
            <FoodMark veg={isVeg === 1} />
          </span>
        )}
        {qty > 0 && (
          <span className="absolute end-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-white shadow-sm ring-2 ring-white">
            {qty}
          </span>
        )}
        {soldOut && (
          <span className="absolute inset-x-0 bottom-0 bg-gray-900/75 py-1 text-center text-xs font-semibold uppercase tracking-wide text-white">
            Sold out
          </span>
        )}
        {onQuickAdd && !blocked && (
          <Button size="icon"
            type="button"
            aria-label={`Add ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              onQuickAdd();
            }}
            className="absolute bottom-2 end-2 h-10 w-10 rounded-full shadow-md ring-2 ring-white"
          >
            <Plus className="h-5 w-5" />
          </Button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 px-2.5 pb-2.5 pt-2">
        <h3 className="line-clamp-2 text-sm font-medium leading-5 text-gray-900" title={name}>
          {name}
        </h3>
        <div className="mt-auto flex min-w-0 items-baseline justify-between gap-2 pt-0.5">
          <span className="shrink-0 text-sm font-semibold tabular-nums leading-5 text-gray-900">{formatCurrency(price)}</span>
          {course && (
            <span className="min-w-0 truncate text-caption leading-4 text-gray-500" title={course}>
              {course}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default MenuCard;
