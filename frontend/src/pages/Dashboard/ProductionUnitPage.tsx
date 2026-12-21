import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useBranchContext } from '../../context/BranchContext';
import { Factory, Plus } from 'lucide-react';
import { Button, showToast, PageHeader, EmptyState, SkeletonRows } from '@trevo/ui';
import { createEmptyItemGroupRow } from '../../components/kitchens/kitchenModel';
import { FixGroupRow, KitchenForm, KitchenTable, LostDishesNotice, type ItemGroupRow, type KitchenFormValues, type ProductionUnitRecord } from '../../components/kitchens/KitchenParts';
import { dashboardService } from '../../services/dashboard';
import { call, parseFrappeError } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import SideDrawer from '../../components/layout/SideDrawer';
import { loadKitchenOverview, mapGroupToKitchen, sendDishesToKitchen, type KitchenOverview, type LostDish } from '../../services/kitchens';

interface ProductionUnitForm {
  production_unit_name: string;
  branch: string;
  item_groups: string[];
}

const ProductionUnitPage: React.FC = () => {
  const { activeBranchId, isMultiBranch } = useBranchContext();
  const [units, setUnits] = useState<ProductionUnitRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [editingUnit, setEditingUnit] = useState<ProductionUnitRecord | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [overview, setOverview] = useState<KitchenOverview | null>(null);
  const [fixOpen, setFixOpen] = useState<boolean>(false);
  const [fixing, setFixing] = useState<boolean>(false);

  const [branches, setBranches] = useState<{ name: string }[]>([]);
  const [itemGroupOptions, setItemGroupOptions] = useState<{ name: string; item_group_name?: string }[]>([]);

  const [newUnit, setNewUnit] = useState<KitchenFormValues>({
    production_unit_name: '',
    branch: '',
  });
  const originalUnit = useRef<ProductionUnitForm | null>(null);

  const [itemGroupRows, setItemGroupRows] = useState<ItemGroupRow[]>([createEmptyItemGroupRow()]);

  const fetchBranches = useCallback(async (isCurrent: () => boolean = () => true) => {
    try {
      const res = await dashboardService.getModuleRecords<{ name: string }>('Branch', 'all');
      if (isCurrent()) setBranches(res || []);
    } catch {
      if (isCurrent()) setBranches([]);
    }
  }, []);

  const fetchItemGroupOptions = useCallback(async (isCurrent: () => boolean = () => true) => {
    try {
      let groups = await dashboardService.getModuleRecords<{ name: string; item_group_name?: string }>('Item Group', 'all');
      if (!groups || groups.length === 0) {
        if (!isCurrent()) return;
        const res = await call<FrappeResponse<Array<{ name: string; item_group_name?: string }>>>('frappe.client.get_list', {
          doctype: 'Item Group',
          fields: ['name', 'item_group_name'],
          limit_page_length: 1000,
        });
        groups = res.message;
      }
      if (isCurrent()) setItemGroupOptions(groups || []);
    } catch {
      if (isCurrent()) setItemGroupOptions([]);
    }
  }, []);

  const fetchUnits = useCallback(async (isCurrent: () => boolean = () => true) => {
    setLoading(true);
    try {
      const records = await dashboardService.getModuleRecords<ProductionUnitRecord>('Trevo Production Unit', activeBranchId);
      const routed = await loadKitchenOverview(activeBranchId).catch(() => null);
      if (isCurrent()) {
        setUnits(records || []);
        setOverview(routed);
      }
    } catch {
      if (isCurrent()) {
        setUnits([]);
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    let active = true;
    void fetchBranches(() => active);
    void fetchItemGroupOptions(() => active);
    void fetchUnits(() => active);
    return () => {
      active = false;
    };
  }, [fetchBranches, fetchItemGroupOptions, fetchUnits]);

  const lost = overview?.lost ?? [];
  const lostByGroup = Object.entries(
    lost.reduce<Record<string, LostDish[]>>((acc, d) => {
      const key = `${d.branch ?? ''}|${d.item_group ?? ''}`;
      (acc[key] ||= []).push(d);
      return acc;
    }, {}),
  );
  const kitchenOptionsFor = (branch?: string) =>
    units
      .filter((u) => !u.disable && (!branch || !u.branch || u.branch === branch))
      .map((u) => ({ value: u.name, label: u.production || u.name }));

  const fixDishes = async (action: () => Promise<void>, done: string) => {
    setFixing(true);
    try {
      await action();
      showToast.success(done);
      await fetchUnits();
      setFixOpen(false);
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not change where these dishes go'));
    } finally {
      setFixing(false);
    }
  };

  const openAddDrawer = () => {
    setEditingUnit(null);
    setNewUnit({
      production_unit_name: '',
      branch: activeBranchId !== 'all' ? activeBranchId : (branches[0]?.name || ''),
    });
    setItemGroupRows([createEmptyItemGroupRow()]);
    setIsDrawerOpen(true);
  };

  // Off: no tickets for this kitchen and the POS works like a counter cafe. On: it is back as it was.
  const toggleUnit = async (unit: ProductionUnitRecord, on: boolean) => {
    try {
      await call('trevo.trevo.api.trevo_counter_items.set_kitchen_on', { unit: unit.name, on: on ? 1 : 0 });
      showToast.success(on ? 'Kitchen is on. New orders make kitchen tickets again.' : 'Kitchen is off. New orders go to the counter with no kitchen ticket.');
      await fetchUnits();
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not change the kitchen'));
    }
  };

  const openEditDrawer = async (unit: ProductionUnitRecord) => {
    setEditingUnit(unit);
    try {
      const doc = await call<FrappeResponse<ProductionUnitRecord>>('frappe.client.get', {
        doctype: 'Trevo Production Unit',
        name: unit.name
      });
      const data = doc.message;
      
      let rows: ItemGroupRow[] = [];
      if (Array.isArray(data.item_groups) && data.item_groups.length > 0) {
        rows = data.item_groups.map((ig) => ({
          id: `ig-row-${Math.random().toString(36).substring(2, 9)}`,
          item_group: ig.item_group || '',
        }));
      } else if (typeof data.item_groups === 'string' && data.item_groups) {
        rows = data.item_groups.split(',').map((g: string) => ({
          id: `ig-row-${Math.random().toString(36).substring(2, 9)}`,
          item_group: g.trim(),
        })).filter((r: ItemGroupRow) => r.item_group);
      }
      
      if (rows.length === 0) {
        rows = [createEmptyItemGroupRow()];
      }
      
      const initialForm = {
        production_unit_name: data.production || data.production_unit_name || data.name,
        branch: data.branch || '',
        item_groups: rows.map(r => r.item_group.trim()).filter(g => g).sort(),
      };
      setNewUnit({
        production_unit_name: initialForm.production_unit_name,
        branch: initialForm.branch,
      });
      setItemGroupRows(rows);
      originalUnit.current = initialForm;
    } catch {
      const initialForm = {
        production_unit_name: unit.production || unit.production_unit_name || unit.name,
        branch: unit.branch || '',
        item_groups: [],
      };
      setNewUnit({
        production_unit_name: initialForm.production_unit_name,
        branch: initialForm.branch,
      });
      setItemGroupRows([createEmptyItemGroupRow()]);
      originalUnit.current = initialForm;
    }
    
    setIsDrawerOpen(true);
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prodName = newUnit.production_unit_name.trim();
    if (!prodName) {
      showToast.error('Kitchen name is required');
      return;
    }

    const selectedGroups = itemGroupRows
      .map(r => r.item_group.trim())
      .filter(g => g);

    if (selectedGroups.length === 0) {
      showToast.error('Please select at least one Item Group');
      return;
    }

    const hasDup = selectedGroups.some((group, idx) => selectedGroups.indexOf(group) !== idx);
    if (hasDup) {
      showToast.error('Duplicate Item Groups are not allowed');
      return;
    }

    if (editingUnit && originalUnit.current) {
      const original = {
        production_unit_name: (originalUnit.current.production_unit_name || '').trim(),
        branch: originalUnit.current.branch || '',
        item_groups: originalUnit.current.item_groups || [],
      };
      const current = {
        production_unit_name: prodName,
        branch: newUnit.branch || '',
        item_groups: [...selectedGroups].sort(),
      };
      if (JSON.stringify(original) === JSON.stringify(current)) {
        showToast.warning('No changes in document');
        return;
      }
    }

    setSaving(true);
    try {
      const childTableData = selectedGroups.map(group => ({
        doctype: 'Trevo Production Item Groups',
        item_group: group
      }));

      const payload = {
        production: prodName,
        branch: newUnit.branch,
        item_groups: childTableData
      };

      if (editingUnit) {
        await call('frappe.client.set_value', {
          doctype: 'Trevo Production Unit',
          name: editingUnit.name,
          fieldname: payload,
        });
      } else {
        await call('frappe.client.insert', {
          doc: {
            doctype: 'Trevo Production Unit',
            ...payload
          },
        });
      }
      fetchUnits();
      setIsDrawerOpen(false);
      showToast.success(`Kitchen & printer ${editingUnit ? 'updated' : 'added'} successfully`);
    } catch (err) {
      console.error('Failed to save Production Unit', err);
      showToast.error(parseFrappeError(err, 'Failed to save Kitchen & printer'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Kitchens & printers"
        description="Choose which kitchen or printer prepares each kind of dish."
        actions={
          <>
          <Button
            onClick={openAddDrawer}
            className="gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add kitchen</span>
          </Button>
          </>
        }
      />

      {loading ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <SkeletonRows rows={5} />
        </div>
      ) : units.length === 0 ? (
        <EmptyState
          icon={<Factory />}
          title="No kitchens yet"
          text="Add a kitchen or printer so orders reach the right place."
          action={
            <Button onClick={openAddDrawer} className="gap-1.5">
              <Plus className="w-4 h-4" />
              <span>Add kitchen</span>
            </Button>
          }
        />
      ) : (
        <>
        {lost.length > 0 && <LostDishesNotice lost={lost} onFix={() => setFixOpen(true)} />}
        <KitchenTable units={units} overview={overview} isMultiBranch={isMultiBranch} onEdit={openEditDrawer} onToggle={toggleUnit} />
        </>
      )}

      <SideDrawer isOpen={fixOpen} onClose={() => setFixOpen(false)} title="Dishes that go nowhere">
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            These dishes need the kitchen, but their item group is in no kitchen. Choose a kitchen for each group: either only these dishes, or everything in that group.
          </p>
          {lostByGroup.map(([key, dishes]) => (
            <FixGroupRow
              key={key}
              itemGroup={dishes[0].item_group ?? ''}
              dishes={dishes}
              kitchens={kitchenOptionsFor(dishes[0].branch)}
              busy={fixing}
              onMapGroup={(unit) => fixDishes(() => mapGroupToKitchen(unit, dishes[0].item_group ?? ''), `${dishes[0].item_group} now goes to ${unit}`)}
              onSendDishes={(unit) => fixDishes(() => sendDishesToKitchen(dishes.map((d) => d.item), unit), `${dishes.length === 1 ? 'The dish now goes' : 'The dishes now go'} to ${unit}`)}
            />
          ))}
        </div>
      </SideDrawer>

      {/* Add/Edit SideDrawer */}
      <SideDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title={editingUnit ? 'Edit Kitchen & printer' : 'Add Kitchen & printer'}
      >
        <KitchenForm
          values={newUnit}
          onChange={setNewUnit}
          rows={itemGroupRows}
          onRowsChange={setItemGroupRows}
          itemGroupOptions={itemGroupOptions}
          branches={branches}
          isMultiBranch={isMultiBranch}
          editing={!!editingUnit}
          saving={saving}
          onSubmit={handleSaveUnit}
          onCancel={() => setIsDrawerOpen(false)}
        />
      </SideDrawer>
    </div>
  );
};

export default ProductionUnitPage;
