import { useRef, useState } from 'react';
import { showToast } from '@trevo/ui';
import { parseFrappeError } from '@trevo/core';
import type { MenuItemRecord } from '../components/menu/MenuItemViews';
import { emptyNewItem, type DishItem, type TrevoMenuRecord, type VariantRow } from '../components/menu/menuTypes';
import { loadDishStations, loadDishVariants, loadNeedsKitchen, uploadImageFile } from '../services/menu';

/** State of the add / edit dish form: the fields, the variants, the photo and what is being edited. */
export function useDishForm(menus: TrevoMenuRecord[], selectedMenu: string, allItems: DishItem[]) {
  const [newItem, setNewItem] = useState(emptyNewItem);
  const [editingItem, setEditingItem] = useState<MenuItemRecord | null>(null);
  const [variantRows, setVariantRows] = useState<VariantRow[]>([]);
  const variantsDirty = useRef(false);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);

  const defaultTargetMenu = selectedMenu === 'all' ? (menus[0]?.name || '') : selectedMenu;

  const startAdd = () => {
    setEditingItem(null);
    setVariantRows([]);
    variantsDirty.current = false;
    setNewItem({ ...emptyNewItem(), target_menu: defaultTargetMenu });
  };

  const startEdit = (item: MenuItemRecord) => {
    setEditingItem(item);
    const matchedItem = allItems.find((i) => i.name === item.item);
    const initialImage = item.image || matchedItem?.image || '';
    let initialImageName = '';
    if (initialImage) {
      initialImageName = initialImage.split('/').pop()?.split('?')[0] || 'attached_image.png';
      if (initialImageName.startsWith('data:')) initialImageName = 'image.png';
    }

    setNewItem({
      ...emptyNewItem(),
      item_name: item.item_name || '',
      rate: item.rate?.toString() || '',
      course: item.course || '',
      image: initialImage,
      image_name: initialImageName,
      target_menu: defaultTargetMenu,
      special_dish: !!item.special_dish,
      disabled: !!item.disabled,
      food_type: matchedItem?.custom_food_type || '',
      prep_time: matchedItem?.custom_prep_time ? String(matchedItem.custom_prep_time) : '',
      description: matchedItem?.custom_guest_description || '',
      needs_kitchen: null,
      kitchen_station: null,
    });
    if (item.item) {
      const code = item.item;
      loadNeedsKitchen([code])
        .then((m) => setNewItem((prev) => (prev.item_name === (item.item_name || '') ? { ...prev, needs_kitchen: m[code] !== 0 } : prev)))
        .catch(() => undefined); // stays unknown: saving then leaves the dish where it is
      loadDishStations([code])
        .then((m) => setNewItem((prev) => (prev.item_name === (item.item_name || '') ? { ...prev, kitchen_station: m[code] || '' } : prev)))
        .catch(() => undefined);
    }

    setVariantRows([]);
    variantsDirty.current = false;
    const menuForItem = selectedMenu === 'all' ? menus[0]?.name : selectedMenu;
    if (menuForItem && item.item) {
      setVariantsLoading(true);
      loadDishVariants(menuForItem, item.item)
        .then(setVariantRows)
        .catch(() => setVariantRows([]))
        .finally(() => setVariantsLoading(false));
    }
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast.error('Image size must be under 5MB');
      return;
    }

    setUploadingImage(true);
    try {
      const fileUrl = await uploadImageFile(file);
      setNewItem((prev) => ({ ...prev, image: fileUrl, image_name: file.name }));
      showToast.success('Image uploaded successfully');
    } catch (err: unknown) {
      console.error('Failed to upload image', err);
      showToast.error(`Failed to upload image: ${parseFrappeError(err, 'Server error')}`);
      e.target.value = '';
    } finally {
      setUploadingImage(false);
    }
  };

  return {
    newItem, setNewItem, editingItem,
    variantRows, setVariantRows, variantsDirty, variantsLoading,
    photoInput, uploadingImage,
    startAdd, startEdit, handleImageFileChange,
  };
}
