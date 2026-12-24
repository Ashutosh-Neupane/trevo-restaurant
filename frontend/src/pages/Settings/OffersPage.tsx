import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock, Gift, Percent, Pencil, Plus, Receipt, Repeat, Tag, Trash2, type LucideIcon } from 'lucide-react';
import { formatCurrency, parseFrappeError } from '@trevo/core';
import { Badge, Button, Card, EmptyState, Input, Select, SelectItem, SkeletonCard, Switch, showToast } from '@trevo/ui';
import { cn } from '@trevo/ui';
import { useBranchContext } from '../../context/BranchContext';
import SideDrawer from '../../components/layout/SideDrawer';
import { Field, NumberField } from '../../components/stock/fields';
import { offersService, WEEKDAYS, type Offer, type OfferDish, type OfferInput, type OfferKind, type Weekday } from '../../services/offers';
import { SettingsHeader } from './SettingsHome';

const ALL_DAYS: Weekday[] = [...WEEKDAYS];

/** The offers restaurants run most, each a ready start for the form. */
const TEMPLATES: { id: string; icon: LucideIcon; title: string; text: string; start: Partial<OfferInput> & { kind: OfferKind } }[] = [
  { id: 'bogo', icon: Repeat, title: 'Buy 1 get 1 free', text: 'Order one plate, the second is free. Also buy 2 get 1.', start: { kind: 'bogo', title: 'Buy 1 get 1 free', buy: 1, get: 1 } },
  { id: 'free_dish', icon: Gift, title: 'Free dish with a dish', text: 'A free lassi with every Thakali set.', start: { kind: 'free_dish', title: 'Free drink with a set', buy: 1, get: 1 } },
  { id: 'happy', icon: Clock, title: 'Happy hour', text: 'Percent off chosen dishes at quiet hours.', start: { kind: 'percent', title: 'Happy hour', value: 20, from_time: '15:00', to_time: '17:00' } },
  { id: 'day', icon: CalendarDays, title: 'Day of the week', text: '"Momo Tuesday": a deal on one day.', start: { kind: 'percent', title: 'Momo Tuesday', value: 15, days: ['Tue'] } },
  { id: 'percent', icon: Percent, title: 'Percent off dishes', text: 'Festival offer: 10% off chosen dishes.', start: { kind: 'percent', title: 'Dashain offer', value: 10 } },
  { id: 'price', icon: Tag, title: 'Rupees off or special price', text: 'Rs 50 off, or a fixed price for a dish.', start: { kind: 'amount', title: 'Rs 50 off', value: 50 } },
  { id: 'bill_percent', icon: Receipt, title: 'Spend and save', text: 'Bills of Rs 3,000 or more get 10% off.', start: { kind: 'bill_percent', title: '10% off over Rs 3,000', value: 10, min_amount: 3000 } },
  { id: 'bill_free', icon: Gift, title: 'Spend and get a free dish', text: 'A free dessert on bills of Rs 2,000 or more.', start: { kind: 'bill_free', title: 'Free dessert over Rs 2,000', get: 1, min_amount: 2000 } },
];

const ON_DISHES: OfferKind[] = ['percent', 'amount', 'price', 'bogo', 'free_dish'];
const FREE: OfferKind[] = ['bogo', 'free_dish'];

function describe(o: Offer, name: (item: string | null) => string): string {
  switch (o.kind) {
    case 'percent':
      return `${o.value}% off`;
    case 'amount':
      return `${formatCurrency(o.value)} off each`;
    case 'price':
      return `Special price ${formatCurrency(o.value)}`;
    case 'bogo':
      return `Buy ${o.buy} get ${o.get} free`;
    case 'free_dish':
      return `Buy ${o.buy}, get ${o.get} ${name(o.free_dish)} free`;
    case 'bill_percent':
      return `${o.value}% off bills of ${formatCurrency(o.min_amount)} or more`;
    case 'bill_free':
      return `${o.get} ${name(o.free_dish)} free on bills of ${formatCurrency(o.min_amount)} or more`;
  }
}

function whenParts(o: Offer): string[] {
  const parts: string[] = [];
  if (o.days.length && o.days.length < 7) parts.push(WEEKDAYS.filter((d) => o.days.includes(d)).join(', '));
  if (o.from_time && o.to_time) parts.push(`${o.from_time}–${o.to_time}`);
  if (o.valid_from && o.valid_upto) parts.push(`${o.valid_from} to ${o.valid_upto}`);
  else if (o.valid_upto) parts.push(`until ${o.valid_upto}`);
  else if (o.valid_from) parts.push(`from ${o.valid_from}`);
  return parts.length ? parts : ['Every day, all day'];
}

function blank(start: Partial<OfferInput> & { kind: OfferKind }): OfferInput {
  return {
    title: '',
    value: 0,
    dishes: [],
    valid_from: null,
    valid_upto: null,
    min_qty: 0,
    buy: 1,
    get: 1,
    free_dish: null,
    min_amount: 0,
    days: ALL_DAYS,
    from_time: null,
    to_time: null,
    coupon: null,
    coupon_uses: 0,
    ...start,
  };
}

function TemplatePicker({ onPick, onClose }: { onPick: (start: OfferInput) => void; onClose: () => void }) {
  return (
    <SideDrawer isOpen onClose={onClose} title="What kind of offer?">
      <div className="grid gap-3 sm:grid-cols-2">
        {TEMPLATES.map((t) => (
          <Button
            key={t.id}
            type="button"
            variant="outline"
            onClick={() => onPick(blank(t.start))}
            className="h-auto min-h-24 flex-col items-start justify-start gap-1.5 whitespace-normal rounded-xl p-4 text-left font-normal hover:border-primary-300 hover:bg-primary-50/40"
          >
            <span className="flex items-center gap-2 font-semibold text-gray-900">
              <t.icon className="h-4 w-4 text-primary-700" /> {t.title}
            </span>
            <span className="text-sm text-gray-500">{t.text}</span>
          </Button>
        ))}
      </div>
    </SideDrawer>
  );
}

function DishPicker({ dishes, picked, setPicked }: { dishes: OfferDish[]; picked: Set<string>; setPicked: (f: (p: Set<string>) => Set<string>) => void }) {
  const courses = useMemo(() => {
    const byCourse = new Map<string, OfferDish[]>();
    for (const d of dishes) byCourse.set(d.course || 'Other', [...(byCourse.get(d.course || 'Other') ?? []), d]);
    return [...byCourse.entries()];
  }, [dishes]);
  const flip = (items: OfferDish[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const d of items) {
        if (on) next.add(d.item);
        else next.delete(d.item);
      }
      return next;
    });

  if (dishes.length === 0) return <p className="text-sm text-gray-500">Add dishes to the menu first.</p>;
  return (
    <div className="space-y-3">
      {courses.map(([course, items]) => {
        const all = items.every((d) => picked.has(d.item));
        return (
          <div key={course} className="overflow-hidden rounded-lg border border-gray-200">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 border-b border-gray-100 bg-gray-50 px-3 text-sm font-semibold text-gray-800">
              <Switch checked={all} onCheckedChange={() => flip(items, !all)} aria-label={`All of ${course}`} />
              {course}
              <span className="ms-auto text-xs font-normal text-gray-500">all</span>
            </label>
            {items.map((d) => (
              <label key={d.item} className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm text-gray-800">
                <Switch checked={picked.has(d.item)} onCheckedChange={(v: boolean) => flip([d], v)} aria-label={d.item_name} />
                <span className="flex-1">{d.item_name}</span>
                <span className="tabular-nums text-gray-500">{formatCurrency(d.rate)}</span>
              </label>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function OfferForm({
  branch,
  start,
  dishes,
  onClose,
  onSaved,
}: {
  branch: string;
  start: OfferInput;
  dishes: OfferDish[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<OfferInput>(start);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(start.dishes));
  const [limitHours, setLimitHours] = useState(Boolean(start.from_time));
  const [needsCode, setNeedsCode] = useState(Boolean(start.coupon));
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof OfferInput>(key: K, value: OfferInput[K]) => setF((prev) => ({ ...prev, [key]: value }));

  const onDishes = ON_DISHES.includes(f.kind);
  const needsValue = ['percent', 'amount', 'price', 'bill_percent'].includes(f.kind);
  const needsFree = f.kind === 'free_dish' || f.kind === 'bill_free';
  const problem =
    !f.title.trim()
      ? 'Give the offer a name.'
      : needsValue && !(f.value > 0)
        ? 'Enter the amount.'
        : (f.kind === 'percent' || f.kind === 'bill_percent') && f.value > 100
          ? 'A discount cannot be more than 100%.'
          : onDishes && picked.size === 0
            ? 'Pick at least one dish.'
            : FREE.includes(f.kind) && (f.buy < 1 || f.get < 1)
              ? 'Buy and free must be 1 or more.'
              : needsFree && !f.free_dish
                ? 'Pick the free dish.'
                : f.kind.startsWith('bill') && !(f.min_amount > 0)
                  ? 'Enter the smallest bill amount.'
                  : f.days.length === 0
                    ? 'Pick at least one day.'
                    : limitHours && (!f.from_time || !f.to_time || f.from_time === f.to_time)
                      ? 'Set the start and end time.'
                      : needsCode && (f.coupon ?? '').length < 3
                        ? 'The code needs at least 3 letters or numbers.'
                        : null;

  const save = async () => {
    setSaving(true);
    try {
      await offersService.save(branch, {
        ...f,
        title: f.title.trim(),
        dishes: onDishes ? [...picked] : [],
        coupon: needsCode ? f.coupon : null,
        coupon_uses: needsCode ? f.coupon_uses : 0,
        from_time: limitHours ? f.from_time : null,
        to_time: limitHours ? f.to_time : null,
      });
      showToast.success('Offer saved');
      onSaved();
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not save the offer'));
    } finally {
      setSaving(false);
    }
  };

  const kindLabel =
    f.kind === 'percent'
      ? f.from_time
        ? 'Happy hour'
        : f.days.length < 7
          ? 'Day of the week'
          : 'Percent off dishes'
      : f.kind === 'amount' || f.kind === 'price'
        ? 'Rupees off or special price'
        : (TEMPLATES.find((t) => t.start.kind === f.kind)?.title ?? 'Offer');

  return (
    <SideDrawer
      isOpen
      onClose={onClose}
      title={start.name ? 'Change offer' : kindLabel}
      footer={
        <div className="flex items-center justify-end gap-3">
          {problem && <p className="me-auto text-sm text-gray-500">{problem}</p>}
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={save} disabled={saving || Boolean(problem)}>{saving ? 'Saving…' : 'Save offer'}</Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Field label="Name" htmlFor="offer-title" hint="Shown on this list, for example: Momo Tuesday">
          <Input id="offer-title" value={f.title} onChange={(e) => set('title', e.target.value)} />
        </Field>

        {(f.kind === 'percent' || f.kind === 'amount' || f.kind === 'price') && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Kind" htmlFor="offer-kind">
              <Select id="offer-kind" value={f.kind} onValueChange={(v) => set('kind', v as OfferKind)}>
                <SelectItem value="percent">Percent off</SelectItem>
                <SelectItem value="amount">Rupees off each</SelectItem>
                <SelectItem value="price">Special price</SelectItem>
              </Select>
            </Field>
            <Field label={f.kind === 'percent' ? 'Percent' : 'Amount'} htmlFor="offer-value">
              <NumberField id="offer-value" value={f.value ? String(f.value) : ''} onChange={(v) => set('value', Number(v))} suffix={f.kind === 'percent' ? '%' : 'Rs'} />
            </Field>
          </div>
        )}

        {FREE.includes(f.kind) && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Guest buys" htmlFor="offer-buy" hint="Plates of a chosen dish">
              <NumberField id="offer-buy" value={String(f.buy || '')} onChange={(v) => set('buy', Math.floor(Number(v)))} />
            </Field>
            <Field label="Gets free" htmlFor="offer-get" hint="Repeats: buy 2 get 2 free">
              <NumberField id="offer-get" value={String(f.get || '')} onChange={(v) => set('get', Math.floor(Number(v)))} />
            </Field>
          </div>
        )}

        {f.kind.startsWith('bill') && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bill from" htmlFor="offer-min-amount" hint="Before tax">
              <NumberField id="offer-min-amount" value={f.min_amount ? String(f.min_amount) : ''} onChange={(v) => set('min_amount', Number(v))} suffix="Rs" />
            </Field>
            {f.kind === 'bill_percent' ? (
              <Field label="Off the bill" htmlFor="offer-value">
                <NumberField id="offer-value" value={f.value ? String(f.value) : ''} onChange={(v) => set('value', Number(v))} suffix="%" />
              </Field>
            ) : (
              <Field label="Free plates" htmlFor="offer-get">
                <NumberField id="offer-get" value={String(f.get || '')} onChange={(v) => set('get', Math.floor(Number(v)))} />
              </Field>
            )}
          </div>
        )}

        {needsFree && (
          <Field label="Free dish" htmlFor="offer-free">
            <Select id="offer-free" value={f.free_dish ?? ''} onValueChange={(v) => set('free_dish', v)}>
              {dishes.map((d) => (
                <SelectItem key={d.item} value={d.item}>{d.item_name}</SelectItem>
              ))}
            </Select>
          </Field>
        )}

        {f.kind === 'bill_percent' && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">While this offer applies, it sets the bill's discount; a cashier's own discount on the same bill is replaced.</p>
        )}

        <section className="space-y-3 rounded-xl border border-gray-200 p-4">
          <p className="text-sm font-semibold text-gray-900">When</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
            {WEEKDAYS.map((d) => {
              const on = f.days.includes(d);
              return (
                <Button
                  key={d}
                  type="button"
                  variant="outline"
                  aria-pressed={on}
                  onClick={() => set('days', on ? f.days.filter((x) => x !== d) : [...f.days, d])}
                  className={cn(
                    'h-10 min-w-12 px-2',
                    on ? 'border-primary-600 bg-primary-600 text-white hover:bg-primary-700 hover:text-white' : 'text-gray-700',
                  )}
                >
                  {d}
                </Button>
              );
            })}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800">
            <Switch
              checked={limitHours}
              onCheckedChange={(v: boolean) => {
                setLimitHours(v);
                if (v && !f.from_time) setF((p) => ({ ...p, from_time: '15:00', to_time: '17:00' }));
              }}
              aria-label="Only some hours"
            />
            Only some hours (happy hour)
          </label>
          {limitHours && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="From" htmlFor="offer-from-time">
                <Input id="offer-from-time" type="time" value={f.from_time ?? ''} onChange={(e) => set('from_time', e.target.value || null)} />
              </Field>
              <Field label="Until" htmlFor="offer-to-time" hint="The order's time counts">
                <Input id="offer-to-time" type="time" value={f.to_time ?? ''} onChange={(e) => set('to_time', e.target.value || null)} />
              </Field>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="First day" htmlFor="offer-from" hint="Empty: from today">
              <Input id="offer-from" type="date" value={f.valid_from ?? ''} onChange={(e) => set('valid_from', e.target.value || null)} />
            </Field>
            <Field label="Last day" htmlFor="offer-upto" hint="Empty: no end">
              <Input id="offer-upto" type="date" value={f.valid_upto ?? ''} onChange={(e) => set('valid_upto', e.target.value || null)} />
            </Field>
          </div>
        </section>

        {f.kind !== 'bogo' && f.kind !== 'free_dish' && f.kind !== 'bill_free' && (
          <section className="space-y-3">
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-gray-900">
              <Switch
                checked={needsCode}
                onCheckedChange={(v: boolean) => {
                  setNeedsCode(v);
                  if (!v) setF((p) => ({ ...p, coupon: null, coupon_uses: 0 }));
                }}
                aria-label="Guests need a code"
              />
              Guests need a code
            </label>
            {needsCode && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Code" htmlFor="offer-code" hint="Letters, numbers, dashes. Example: WELCOME10">
                  <Input
                    id="offer-code"
                    value={f.coupon ?? ''}
                    maxLength={20}
                    autoCapitalize="characters"
                    placeholder="WELCOME10"
                    onChange={(e) => set('coupon', e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') || null)}
                  />
                </Field>
                <Field label="Times it can be used" htmlFor="offer-code-uses" hint="Empty: no limit">
                  <NumberField id="offer-code-uses" value={f.coupon_uses ? String(f.coupon_uses) : ''} onChange={(v) => set('coupon_uses', Number(v))} />
                </Field>
              </div>
            )}
          </section>
        )}

        {onDishes && (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-gray-900">
              {FREE.includes(f.kind) ? 'For these dishes' : 'Dishes'} <span className="font-normal text-gray-500">({picked.size} picked)</span>
            </p>
            <DishPicker dishes={dishes} picked={picked} setPicked={setPicked} />
          </div>
        )}
      </div>
    </SideDrawer>
  );
}

export function OffersPage() {
  const { activeBranchId: branch } = useBranchContext();
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [dishes, setDishes] = useState<OfferDish[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [editing, setEditing] = useState<OfferInput | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, d] = await Promise.all([offersService.list(branch), offersService.dishes(branch)]);
      setOffers(o);
      setDishes(d);
    } catch (err) {
      setOffers([]);
      showToast.error(parseFrappeError(err, 'Could not load offers'));
    }
  }, [branch]);

  useEffect(() => {
    void load();
  }, [load]);

  const names = useMemo(() => new Map(dishes.map((d) => [d.item, d.item_name])), [dishes]);
  const name = (item: string | null) => (item ? (names.get(item) ?? item) : '');

  const setActive = async (offer: Offer, active: boolean) => {
    setBusy(offer.name);
    try {
      const saved = await offersService.setActive(branch, offer.name, active);
      setOffers((prev) => prev?.map((o) => (o.name === saved.name ? saved : o)) ?? null);
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not change the offer'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (offer: Offer) => {
    setBusy(offer.name);
    try {
      await offersService.remove(branch, offer.name);
      showToast.success('Offer removed');
      await load();
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not remove the offer'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SettingsHeader
          title="Offers"
          subtitle="Buy 1 get 1, happy hour, festival discounts, spend and save. The bill applies them by itself; free plates go to the kitchen too."
        />
        <Button type="button" onClick={() => setChoosing(true)} className="gap-2">
          <Plus className="h-4 w-4" /> New offer
        </Button>
      </div>

      {offers === null ? (
        <SkeletonCard />
      ) : offers.length === 0 ? (
        <EmptyState
          icon={<Tag className="h-6 w-6" />}
          title="No offers yet"
          text="Start with Buy 1 get 1 free on momos, or a happy hour on drinks."
          action={<Button type="button" onClick={() => setChoosing(true)}>Make an offer</Button>}
        />
      ) : (
        offers.map((offer) => (
          <Card key={offer.name} className={cn('flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between', !offer.active && 'opacity-70')}>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-gray-900">{offer.title}</p>
                <Badge variant={offer.active ? 'success' : 'secondary'}>{offer.active ? 'On' : 'Off'}</Badge>
              </div>
              <p className="text-sm text-gray-700">
                {describe(offer, name)}
                {offer.min_qty > 1 && !FREE.includes(offer.kind) ? `, for ${offer.min_qty} or more` : ''}
              </p>
              <p className="text-sm text-gray-500">
                {/* each part stays on one line, so a date never breaks at its dash */}
                {whenParts(offer).map((part, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && ' · '}
                    <span className="whitespace-nowrap">{part}</span>
                  </React.Fragment>
                ))}
              </p>
              {offer.coupon && (
                <p className="text-sm font-semibold text-gray-700">
                  Code <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono">{offer.coupon}</span> · used {offer.coupon_used}
                  {offer.coupon_uses ? ` of ${offer.coupon_uses}` : ' times'}
                </p>
              )}
              {offer.dishes.length > 0 && <p className="line-clamp-2 text-sm text-gray-500">{offer.dishes.map(name).join(', ')}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Switch checked={offer.active} disabled={busy === offer.name} onCheckedChange={(v: boolean) => void setActive(offer, v)} aria-label={`${offer.title} on`} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Change ${offer.title}`} onClick={() => setEditing(offer)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${offer.title}`} disabled={busy === offer.name} onClick={() => void remove(offer)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </Card>
        ))
      )}

      {choosing && (
        <TemplatePicker
          onClose={() => setChoosing(false)}
          onPick={(start) => {
            setChoosing(false);
            setEditing(start);
          }}
        />
      )}
      {editing && (
        <OfferForm
          branch={branch}
          start={editing}
          dishes={dishes}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

export default OffersPage;
