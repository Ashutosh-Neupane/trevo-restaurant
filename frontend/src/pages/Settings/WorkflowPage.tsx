import React, { useEffect, useState } from 'react';
import { call, parseFrappeError } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import { Button, Card, Input, SegmentedControl, SkeletonCard, Switch, cn, showToast } from '@trevo/ui';
import { ArrowDown, Plus, Trash2 } from 'lucide-react';
import { SettingsHeader } from './SettingsHome';

const API = 'trevo.trevo.api.trevo_kitchen_flow';

type Who = 'kitchen' | 'manager';
interface Step {
  state: string;
  action: string;
  who: Who;
}
interface Flow {
  steps: Step[];
  template: string;
  templates: { name: string; text: string }[];
  workflow: string | null;
  notify_waiter: number;
  track_delivery: number;
  serve_before_payment: number;
  recall_minutes: number;
}

const SWITCHES: { key: 'notify_waiter' | 'track_delivery' | 'serve_before_payment'; label: string; hint: string }[] = [
  { key: 'notify_waiter', label: 'Tell the waiter when the kitchen marks Ready', hint: 'A message and sound on the waiter phone.' },
  { key: 'track_delivery', label: 'Waiter confirms the food reached the table', hint: 'Adds the last step, Served.' },
  { key: 'serve_before_payment', label: 'Payment only after the food is served', hint: 'Needs the step above.' },
];

const MAX_STEPS = 5;
const RECALL_MIN = 5;
const RECALL_MAX = 240;

function Pill({ children, tone }: { children: React.ReactNode; tone: 'start' | 'mid' | 'end' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold',
        tone === 'start' && 'bg-blue-100 text-blue-900',
        tone === 'mid' && 'bg-amber-100 text-amber-900',
        tone === 'end' && 'bg-green-100 text-green-900',
      )}
    >
      {children}
    </span>
  );
}

export const WorkflowPage: React.FC = () => {
  const [flow, setFlow] = useState<Flow | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [recall, setRecall] = useState('30');

  const take = (f: Flow) => {
    setFlow(f);
    setSteps(f.steps);
    setRecall(String(f.recall_minutes ?? 30));
  };

  useEffect(() => {
    call
      .get<FrappeResponse<Flow>>(`${API}.get_kitchen_flow`)
      .then((r) => take(r.message))
      .catch((e: unknown) => showToast.error(parseFrappeError(e)));
  }, []);

  async function save(body: Record<string, string | number>) {
    setBusy(true);
    try {
      const r = await call.post<FrappeResponse<Flow>>(`${API}.save_kitchen_flow`, body);
      take(r.message);
      showToast.success('Saved');
    } catch (e) {
      showToast.error(parseFrappeError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!flow) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <SettingsHeader title="Kitchen to table" subtitle="The steps a ticket goes through, from order to the guest's table." />
        <SkeletonCard />
      </div>
    );
  }

  const recallChanged = recall.trim() !== '' && Number(recall) !== flow.recall_minutes;
  async function saveRecall() {
    const minutes = Number(recall);
    if (!Number.isInteger(minutes) || minutes < RECALL_MIN || minutes > RECALL_MAX) {
      showToast.error(`Recall time must be a whole number from ${RECALL_MIN} to ${RECALL_MAX} minutes.`);
      return;
    }
    setBusy(true);
    try {
      await call.post('trevo.trevo.api.trevo_workflow.save_recall_minutes', { minutes });
      setFlow({ ...flow!, recall_minutes: minutes });
      showToast.success('Saved');
    } catch (e) {
      showToast.error(parseFrappeError(e));
    } finally {
      setBusy(false);
    }
  }

  const switches = {
    notify_waiter: flow.notify_waiter,
    track_delivery: flow.track_delivery,
    serve_before_payment: flow.serve_before_payment,
  };
  const changed = JSON.stringify(steps) !== JSON.stringify(flow.steps);
  const saveSteps = () => void save({ steps: JSON.stringify(steps), ...switches });
  const setStep = (i: number, patch: Partial<Step>) => setSteps((prev) => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SettingsHeader title="Kitchen to table" subtitle="The steps a ticket goes through, from order to the guest's table." />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Start from</h2>
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Kind of place">
          {flow.templates.map((t) => {
            const on = flow.template === t.name;
            return (
              <Button
                key={t.name}
                variant="ghost"
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy}
                onClick={() => void save({ template: t.name })}
                className={cn(
                  'h-auto flex-col items-start justify-start whitespace-normal rounded-xl border p-4 text-start font-normal',
                  on ? 'border-primary bg-primary-50' : 'border-border bg-card hover:bg-muted/60',
                )}
              >
                <span className="block font-semibold text-gray-900">{t.name}</span>
                <span className="mt-1 block text-sm text-gray-600">{t.text}</span>
              </Button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Your steps</h2>
        <Card className="space-y-3 p-4">
          <div className="flex flex-col items-start gap-2">
            <Pill tone="start">Ordered</Pill>
            {steps.map((s, i) => (
              <React.Fragment key={i}>
                <ArrowDown className="ms-4 h-4 w-4 text-gray-400" aria-hidden />
                <div className="w-full rounded-lg border border-border p-3">
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <label className="text-sm">
                      <span className="mb-1 block text-gray-600">Step name</span>
                      <Input
                        value={s.state}
                        maxLength={30}
                        placeholder="Cooking"
                        onChange={(e) => setStep(i, { state: e.target.value })}
                      />
                    </label>
                    <label className="text-sm">
                      <span className="mb-1 block text-gray-600">Button on the kitchen screen</span>
                      <Input
                        value={s.action}
                        maxLength={30}
                        placeholder="Start cooking"
                        onChange={(e) => setStep(i, { action: e.target.value })}
                      />
                    </label>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${s.state || 'step'}`}
                      className="self-end"
                      onClick={() => setSteps((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-600">
                    <span>Who taps it:</span>
                    <SegmentedControl<Who>
                      size="sm"
                      aria-label="Who taps it"
                      value={s.who}
                      onValueChange={(who) => setStep(i, { who })}
                      options={[
                        { value: 'kitchen', label: 'Kitchen' },
                        { value: 'manager', label: 'Manager or head chef' },
                      ]}
                    />
                  </div>
                </div>
              </React.Fragment>
            ))}
            {steps.length < MAX_STEPS && (
              <Button
                variant="outline"
                size="sm"
                className="ms-1"
                onClick={() => setSteps((prev) => [...prev, { state: '', action: '', who: 'kitchen' }])}
              >
                <Plus className="me-1 h-4 w-4" /> Add a kitchen step
              </Button>
            )}
            <ArrowDown className="ms-4 h-4 w-4 text-gray-400" aria-hidden />
            <Pill tone="end">Ready</Pill>
            {flow.track_delivery ? (
              <>
                <ArrowDown className="ms-4 h-4 w-4 text-gray-400" aria-hidden />
                <Pill tone="end">Served (the waiter taps it)</Pill>
              </>
            ) : null}
          </div>
          <p className="text-sm text-gray-500">
            Ordered and Ready are always there. Ready may skip a kitchen step nobody tapped, but never a manager&apos;s step.
          </p>
          {changed && (
            <div className="flex gap-2">
              <Button onClick={saveSteps} disabled={busy}>
                Save steps
              </Button>
              <Button variant="outline" onClick={() => setSteps(flow.steps)} disabled={busy}>
                Undo changes
              </Button>
            </div>
          )}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">At the table</h2>
        <Card className="divide-y divide-border p-0">
          {SWITCHES.map((s) => (
            <div key={s.key} className="flex items-center gap-4 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p id={`wf-${s.key}`} className="font-medium text-gray-900">
                  {s.label}
                </p>
                <p className="text-sm text-gray-500">{s.hint}</p>
              </div>
              <Switch
                aria-labelledby={`wf-${s.key}`}
                checked={!!flow[s.key]}
                disabled={busy}
                onCheckedChange={(v) => void save({ steps: JSON.stringify(flow.steps), ...switches, [s.key]: v ? 1 : 0 })}
              />
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
            <div className="w-full min-w-0 sm:w-auto sm:flex-1">
              <label htmlFor="wf-recall" className="font-medium text-gray-900">
                Recall time (minutes)
              </label>
              <p className="text-sm text-gray-500">
                How long after Ready a cook can bring a ticket back to the board. A paid or cancelled bill cannot be recalled.
              </p>
            </div>
            <Input
              id="wf-recall"
              type="number"
              inputMode="numeric"
              min={RECALL_MIN}
              max={RECALL_MAX}
              value={recall}
              onChange={(e) => setRecall(e.target.value)}
              className="w-24"
            />
            <Button variant="outline" disabled={busy || !recallChanged} onClick={() => void saveRecall()}>
              Save
            </Button>
          </div>
        </Card>
      </section>

      <p className="text-sm text-gray-500">
        Now: {flow.template}. Trevo keeps these steps as the Frappe Workflow{' '}
        <b>{flow.workflow ?? 'Trevo Kitchen Flow'}</b> on the kitchen ticket, so Frappe checks who may take each step and keeps
        every change in the ticket&apos;s history. New steps apply to the next tickets.
      </p>
    </div>
  );
};

export default WorkflowPage;
