import React, { useState } from 'react';
import { useBranchContext, useWorkingBranch } from '../../context/BranchContext';
import { Plus } from 'lucide-react';
import { Button, PageHeader, showToast } from '@trevo/ui';
import { parseFrappeError } from '@trevo/core';
import { CourseForm } from '../../components/menu/CourseForm';
import { MenuToolbar } from '../../components/menu/MenuToolbar';
import { NoMenuItems } from '../../components/menu/NoMenuItems';
import { CourseChips, CourseList, MenuGridSkeleton, MenuItemGrid, MenuItemTable, type MenuItemRecord } from '../../components/menu/MenuItemViews';
import SideDrawer from '../../components/layout/SideDrawer';
import { RecipeEditor } from '../../components/stock/RecipeEditor';
import type { DishRecipe } from '../../services/stock';
import { DishForm } from '../../components/menu/DishForm';
import { MenuForm } from '../../components/menu/MenuForm';
import { courseCategories, drawerTitleFor, emptyNewItem, filterDishes, type DrawerMode } from '../../components/menu/menuTypes';
import { useCourseForm } from '../../hooks/useCourseForm';
import { useDishForm } from '../../hooks/useDishForm';
import { useMenuData } from '../../hooks/useMenuData';
import { useMenuForm } from '../../hooks/useMenuForm';
import {
  addDishToMenu, createCourse, createDishItem, updateDish,
} from '../../services/menu';

export const MenuPage: React.FC = () => {
  const { activeBranchId, isMultiBranch } = useBranchContext();
  // recipes and food cost belong to one branch's stock: "all branches" uses the first, like the Stock page
  const { branch: recipeBranch } = useWorkingBranch();
  const {
    menus, selectedMenu, setSelectedMenu, availableCourses, setAvailableCourses, items, loading, branchOptions, allItems,
    fetchMenus, fetchMenuItems, fetchCourses, fetchAllItems,
  } = useMenuData(activeBranchId);
  const {
    newItem, setNewItem, editingItem, variantRows, setVariantRows, variantsDirty, variantsLoading, photoInput, uploadingImage,
    startAdd, startEdit, handleImageFileChange,
  } = useDishForm(menus, selectedMenu, allItems);
  const {
    newMenu, setNewMenu, newMenuRows, setNewMenuRows, createEmptyRow, creatingItemForRowIndex, setCreatingItemForRowIndex, savingMenu,
    startAdd: startAddMenu, handleSaveMenu, handleBulkUploadParsed,
  } = useMenuForm({ activeBranchId, allItems, availableCourses, fetchAllItems, fetchCourses, fetchMenus, setSelectedMenu });
  const {
    newCourseName, setNewCourseName, newCourseIcon, setNewCourseIcon, savingCourse, returnToAddItemFromCourse, courseFromList,
    iconCourse, setIconCourse, startAdd: startAddCourse, handleSaveCourse, saveCourseIcon,
  } = useCourseForm({ availableCourses, setAvailableCourses, fetchCourses });

  const [search, setSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [drawerMode, setDrawerMode] = useState<DrawerMode>('none');

  const [savingItem, setSavingItem] = useState<boolean>(false);
  const [recipeDish, setRecipeDish] = useState<DishRecipe | null>(null);
  const [recipeVersion, setRecipeVersion] = useState(0);

  const openAddItemDrawer = () => {
    startAdd();
    setDrawerMode('add-item');
  };

  const openEditItemDrawer = (item: MenuItemRecord) => {
    startEdit(item);
    setDrawerMode('edit-item');
  };

  const getItemImage = (item: MenuItemRecord): string | undefined => {
    if (item.image) return item.image;
    const matched = allItems.find(i => i.name === item.item);
    return matched?.image || undefined;
  };

  const openAddMenuDrawer = () => {
    startAddMenu();
    setDrawerMode('add-menu');
  };

  const openAddCourseDrawer = (fromAddItem = false) => {
    startAddCourse(fromAddItem);
    setDrawerMode('add-course');
  };

  const closeDrawer = () => {
    if (drawerMode === 'add-course' && !returnToAddItemFromCourse.current && courseFromList.current) {
      courseFromList.current = false;
      setDrawerMode('courses');
    } else if (returnToAddItemFromCourse.current) {
      returnToAddItemFromCourse.current = false;
      setDrawerMode('add-item');
    } else if (creatingItemForRowIndex !== null) {
      setCreatingItemForRowIndex(null);
      setDrawerMode('add-menu');
    } else {
      setDrawerMode('none');
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.item_name || !newItem.rate) return;
    if (creatingItemForRowIndex === null && !newItem.target_menu) return;

    // Ensure image is a valid URL and not raw base64 data
    const image = newItem.image ? newItem.image.trim() : '';
    if (image.startsWith('data:') || image.startsWith('blob:')) {
      showToast.error('Invalid image data. Please upload the image again.');
      return;
    }

    setSavingItem(true);
    let course = newItem.course;
    try {
      // If adding a new course inline, create it first
      if (newItem.is_adding_new_course && newItem.new_course_name.trim()) {
        try {
          await createCourse(newItem.new_course_name.trim());
          course = newItem.new_course_name.trim();
          await fetchCourses();
        } catch (err) {
          console.error('Failed to create course', err);
        }
      }

      if (editingItem) {
        const updated = await updateDish(editingItem, newItem, course, image, variantRows, variantsDirty.current, activeBranchId);
        if (!updated) {
          showToast.error('Could not find the item to update');
          return;
        }
      } else {
        const itemCode = await createDishItem(newItem, course, image, activeBranchId);
        await fetchAllItems();
        if (creatingItemForRowIndex !== null) {
          setNewMenuRows((rows) => rows.map((row, i) => (i === creatingItemForRowIndex
            ? { ...row, item: itemCode, item_name: newItem.item_name, price: parseFloat(newItem.rate) || 0 }
            : row)));
          setCreatingItemForRowIndex(null);
          setDrawerMode('add-menu');
        } else {
          await addDishToMenu(itemCode, newItem, course, image, variantRows, variantsDirty.current);
        }
      }

      // Refresh both allItems and menu items so the list shows the new, replaced or removed photo at once
      await Promise.all([
        fetchAllItems(),
        creatingItemForRowIndex === null ? fetchMenuItems(selectedMenu) : Promise.resolve(),
      ]);

      showToast.success('Item saved');
      if (creatingItemForRowIndex === null) closeDrawer();
    } catch (err) {
      console.error('Failed to save Item', err);
      showToast.error(parseFrappeError(err, 'Failed to save item'));
    } finally {
      setSavingItem(false);
    }
  };

  const filteredItems = filterDishes(items, search, categoryFilter);
  const categories = courseCategories(items, availableCourses);
  const drawerTitle = drawerTitleFor(drawerMode);

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto">
      <PageHeader className="mb-2 sm:mb-2" title="Menu" description="The dishes, prices and photos your staff and guests see." />

      <MenuToolbar
        menus={menus}
        selectedMenu={selectedMenu}
        onSelectMenu={setSelectedMenu}
        viewMode={viewMode}
        onViewMode={setViewMode}
        search={search}
        onSearch={setSearch}
        onCourses={() => setDrawerMode('courses')}
        onAddMenu={openAddMenuDrawer}
        onAddItem={openAddItemDrawer}
      />

      <CourseChips items={items} categories={categories} value={categoryFilter} onChange={setCategoryFilter} />

      {/* Content Area */}
      {loading ? (
        <MenuGridSkeleton />
      ) : filteredItems.length === 0 ? (
        <NoMenuItems filtered={!!search || categoryFilter !== 'all'} canAdd={menus.length > 0} onAdd={openAddItemDrawer} />
      ) : viewMode === 'grid' ? (
        <MenuItemGrid items={filteredItems} courses={availableCourses} imageOf={getItemImage} onEdit={openEditItemDrawer} />
      ) : (
        <MenuItemTable items={filteredItems} courses={availableCourses} imageOf={getItemImage} onEdit={openEditItemDrawer} />
      )}

      {/* Add/Edit Item Drawer — fields in order of use; rarely used ones under "More options". */}
      <SideDrawer
        isOpen={drawerMode === 'add-item' || drawerMode === 'edit-item'}
        onClose={closeDrawer}
        title={drawerTitle}
        size="lg"
        footer={
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={closeDrawer} disabled={savingItem}>Cancel</Button>
            <Button type="submit" form="dish-form" disabled={savingItem}>
              {savingItem ? 'Saving…' : editingItem ? 'Save changes' : 'Create dish'}
            </Button>
          </div>
        }
      >
        <DishForm
          branch={activeBranchId}
          recipeBranch={recipeBranch}
          newItem={newItem}
          setNewItem={setNewItem}
          editingItem={editingItem}
          menus={menus}
          availableCourses={availableCourses}
          creatingItemForRowIndex={creatingItemForRowIndex}
          photoInput={photoInput}
          uploadingImage={uploadingImage}
          onImageFileChange={handleImageFileChange}
          variantRows={variantRows}
          setVariantRows={setVariantRows}
          variantsDirty={variantsDirty}
          variantsLoading={variantsLoading}
          recipeVersion={recipeVersion}
          onEditRecipe={setRecipeDish}
          onAddCourse={() => openAddCourseDrawer(true)}
          onSubmit={handleSaveItem}
        />
      </SideDrawer>

      {/* Add New Menu Drawer */}
      <SideDrawer
        isOpen={drawerMode === 'add-menu'}
        onClose={closeDrawer}
        title="Add New Menu"
      >
        <MenuForm
          newMenu={newMenu}
          setNewMenu={setNewMenu}
          isMultiBranch={isMultiBranch}
          branchOptions={branchOptions}
          newMenuRows={newMenuRows}
          setNewMenuRows={setNewMenuRows}
          allItems={allItems}
          createEmptyRow={createEmptyRow}
          saving={savingMenu}
          onCreateDishForRow={(index) => {
            setCreatingItemForRowIndex(index);
            setNewItem(emptyNewItem());
            setDrawerMode('add-item');
          }}
          onBulkUploadParsed={handleBulkUploadParsed}
          onSubmit={(e) => handleSaveMenu(e, closeDrawer)}
          onCancel={closeDrawer}
        />
      </SideDrawer>

      {/* Courses: every course with its icon */}
      <SideDrawer isOpen={drawerMode === 'courses'} onClose={closeDrawer} title="Courses">
        <div className="space-y-3 text-sm">
          <p className="text-gray-500">Courses group dishes on the POS and the QR menu. Tap Change icon to pick a different picture.</p>
          <CourseList courses={availableCourses} items={items} openCourse={iconCourse} onToggle={setIconCourse} onIcon={saveCourseIcon} />
        </div>
        <div className="mt-6 flex justify-end">
          <Button type="button" onClick={() => { openAddCourseDrawer(false); courseFromList.current = true; }}>
            <Plus className="mr-1 h-4 w-4" /> Add course
          </Button>
        </div>
      </SideDrawer>

      {/* Add New Course Drawer */}
      <SideDrawer
        isOpen={drawerMode === 'add-course'}
        onClose={closeDrawer}
        title="Add New Course"
      >
        <CourseForm
          name={newCourseName}
          onName={setNewCourseName}
          icon={newCourseIcon}
          onIcon={setNewCourseIcon}
          saving={savingCourse}
          onSubmit={(e) => handleSaveCourse(
            e,
            (name) => {
              setNewItem((prev) => ({ ...prev, course: name }));
              setDrawerMode('add-item');
            },
            closeDrawer,
          )}
          onCancel={closeDrawer}
        />
      </SideDrawer>

      {recipeDish && (
        <RecipeEditor
          branch={recipeBranch}
          item={recipeDish.item}
          name={recipeDish.name}
          price={recipeDish.price}
          onClose={() => setRecipeDish(null)}
          onSaved={() => {
            setRecipeDish(null);
            setRecipeVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};

export default MenuPage;
