import { useEffect, useMemo } from 'react';
import { usePOSStore, type MenuItem } from '../store/pos-store';
import MenuCard from './MenuCard';
import { Spinner } from '@trevo/ui';
import { cn } from '@trevo/ui';
import { t } from '../i18n';

interface MenuListProps {
  onItemClick: (item: MenuItem) => void;
  onQuickAdd?: (item: MenuItem) => void;
}

const MenuList: React.FC<MenuListProps> = ({ onItemClick, onQuickAdd }) => {
  const {
    menuItems,
    menuLoading,
    error,
    selectedCategory,
    searchQuery,
    quickFilter,
    fetchMenuItems,
    isMenuInteractionDisabled,
    isOrderInteractionDisabled,
    activeOrders,
    categories,
  } = usePOSStore();

  const qtyById = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of activeOrders) map.set(o.id, (map.get(o.id) ?? 0) + o.quantity);
    return map;
  }, [activeOrders]);

  const iconByCourse = useMemo(() => new Map(categories.map((c) => [c.name, c.icon])), [categories]);

  useEffect(() => {
    fetchMenuItems();
  }, [fetchMenuItems]);

  const filteredItems = useMemo(() => {
    const onMenu = new Set(menuItems.map((m) => m.item));
    return menuItems.filter(item => {
      // Variants (Chicken Momo) are picked inside their dish (Momo); they show
      // as tiles of their own only when searching, for quick ringing up.
      // With its dish switched off, a variant is not sold at all.
      if (item.variant_of && (!onMenu.has(item.variant_of) || !searchQuery)) return false;
      const searchTerm = searchQuery.toLowerCase();
      const matchesCategory = !selectedCategory || item.course === selectedCategory;
      const matchesSearch = !searchQuery || 
        item.name.toLowerCase().includes(searchTerm) ||
        item.item.toLowerCase().includes(searchTerm);
      const matchesFilter = quickFilter === 'all' || 
        (quickFilter === 'special' && item.special_dish === 1);
      
      return matchesCategory && matchesSearch && matchesFilter;
    });
  }, [menuItems, selectedCategory, searchQuery, quickFilter]);

  const isInteractionDisabled = isMenuInteractionDisabled() || isOrderInteractionDisabled();

  return (
    <div className="flex-1 overflow-auto bg-gray-50">
      <div className="p-3 pb-6 lg:p-4 lg:pb-6">
        {menuLoading ? (
          <div className="h-96">
            <Spinner message={t('common.loading_menu_items')} />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-96">
            <div className="text-red-600 text-center">
              <p className="text-lg font-medium">{t('common.error_loading_menu_items')}</p>
              <p className="text-sm mt-2">{error}</p>
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex items-center justify-center h-96">
            <div className="text-gray-500 text-center">
              <p className="text-lg font-medium">{t('common.no_items_found')}</p>
              <p className="text-sm mt-2">{t('common.try_adjusting_filters')}</p>
            </div>
          </div>
        ) : (
          <div className={cn(
            // Phones: 2 columns. Wider: as many 160px+ picture tiles as fit.
            "grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] sm:gap-3",
            isInteractionDisabled && "opacity-50 pointer-events-none"
          )}>
            {filteredItems.map((item) => (
              <MenuCard
                key={item.id}
                id={item.id}
                name={item.name}
                price={item.price}
                item_image={item.image}
                course={item.course_label || item.course}
                courseKey={item.course}
                courseIcon={iconByCourse.get(item.course)}
                item={item.item}
                qty={qtyById.get(item.id) ?? 0}
                isVeg={item.is_veg}
                soldOut={item.sold_out}
                onClick={() => onItemClick(item)}
                onQuickAdd={onQuickAdd ? () => onQuickAdd(item) : undefined}
                disabled={isInteractionDisabled}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default MenuList; 