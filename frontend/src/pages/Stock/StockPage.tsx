import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Button, EmptyState, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@trevo/ui';
import { useWorkingBranch } from '../../context/BranchContext';
import { WastageReport } from '../../components/stock/WastageReport';
import { UsageTab } from '../../components/stock/UsageTab';
import { StockNotices } from '../../components/stock/StockNotices';
import { IngredientList, RecipeList } from '../../components/stock/StockLists';
import { StockHeaderActions } from '../../components/stock/StockHeaderActions';
import { StockToolbar } from '../../components/stock/StockToolbar';
import { StockDrawers, type Open } from '../../components/stock/StockDrawers';
import { stockView } from '../../components/stock/stockView';
import { useStockData } from '../../components/stock/useStockData';

export function StockPage() {
  // Stock is kept branch by branch, so "All branches" cannot be one total: show the first branch and say so.
  const { branch, note: branchNote } = useWorkingBranch();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = params.get('tab') ?? 'ingredients';
  const lowOnly = params.get('low') === '1';
  const { stock, dishes, error, load, retry } = useStockData(branch);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open | null>(null);

  const close = () => setOpen(null);
  const saved = () => {
    close();
    void load();
  };
  const setParam = (next: Record<string, string>) => setParams(next, { replace: true });
  const { ingredients, bought, lowCount, shownIngredients, shownDishes, withoutRecipe } = stockView(stock, dishes, search, lowOnly);
  const details = open?.kind === 'details' ? ingredients.find((i) => i.item === open.item) : undefined;

  if (error) {
    return <EmptyState icon={<AlertTriangle />} title="Stock could not be shown" text={error} action={<Button onClick={() => void load()}>Try again</Button>} />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        className="mb-0"
        title="Stock & recipes"
        description="Buying adds stock. Every paid bill takes out what its recipes use."
        actions={bought.length > 0 && <StockHeaderActions dayEnd={!!stock?.day_end_check} onCount={() => setOpen({ kind: 'count' })} onBuy={() => setOpen({ kind: 'buy' })} />}
      />

      {/* under the title, not above it: the page starts with its name */}
      {branchNote && (
        <p className="-mt-2 text-sm text-gray-500">Stock is kept branch by branch. Showing <strong>{branchNote}</strong>; pick another branch at the top to see its stock.</p>
      )}
      {stock && <StockNotices stock={stock} hasBought={bought.length > 0} onCount={() => setOpen({ kind: 'count' })} onSample={() => navigate('/settings/sample')} onPrices={() => setParam({ tab: 'ingredients' })} onRetry={retry} />}

      <Tabs value={tab} onValueChange={(v) => setParam({ tab: v })}>
        <TabsList className="max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1">
          <TabsTrigger value="ingredients">Ingredients</TabsTrigger>
          <TabsTrigger value="recipes">Recipes</TabsTrigger>
          <TabsTrigger value="usage">Usage</TabsTrigger>
          {stock?.day_end_check && <TabsTrigger value="wastage">Day-end check</TabsTrigger>}
        </TabsList>

        {tab !== 'usage' && tab !== 'wastage' && (
          <StockToolbar tab={tab} search={search} onSearch={setSearch} lowOnly={lowOnly} lowCount={lowCount} hasIngredients={ingredients.length > 0} withoutRecipe={withoutRecipe} onToggleLow={() => setParam(lowOnly ? {} : { low: '1' })} onNew={() => setOpen({ kind: 'new' })} />
        )}

        <TabsContent value="ingredients" className="enter-fade">
          <IngredientList stock={stock} ingredients={ingredients} shown={shownIngredients} lowOnly={lowOnly} onOpen={(item) => setOpen({ kind: 'details', item })} onNew={() => setOpen({ kind: 'new' })} />
        </TabsContent>

        <TabsContent value="recipes" className="enter-fade">
          <RecipeList dishes={dishes} shown={shownDishes} onOpen={(dish) => setOpen({ kind: 'dish', dish })} />
        </TabsContent>

        <TabsContent value="usage" className="enter-fade">
          <UsageTab branch={branch} />
        </TabsContent>

        <TabsContent value="wastage" className="enter-fade">
          <WastageReport branch={branch} />
        </TabsContent>
      </Tabs>

      <StockDrawers branch={branch} open={open} stock={stock} bought={bought} details={details} onClose={close} onSaved={saved} onChanged={() => void load()} onOpen={setOpen} />
    </div>
  );
}
