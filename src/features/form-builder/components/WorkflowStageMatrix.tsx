import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Info,
  Mail,
  MessageSquareText,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/multi-select';
import { Select } from '@/components/ui/select';
import { WorkflowDiagramPreview } from '../WorkflowDiagramPreview';
import {
  isPlaceholderStageKey,
  renameStageReferences,
  slugifyStageKey,
  uniqueStageKey,
} from '../stageKeys';
import { roleDisplayLabel, useWorkflowRoleOptions } from '../useWorkflowRoleOptions';
import { WORKFLOW_ROLES, WORKFLOW_ROLE_LABELS } from '../workflowRoles';
import type { FormField, FormWorkflow, SystemStatusCategory, WorkflowNotifyTarget } from '../types';

export { WORKFLOW_ROLES, WORKFLOW_ROLE_LABELS };

const NOTIFY_TARGET_OPTIONS: Array<{ value: WorkflowNotifyTarget; label: string }> = [
  { value: 'requestor', label: 'Requestor' },
  { value: 'department_head', label: 'BU / Dept Head' },
  { value: 'target_stage_roles', label: 'Next Stage Role Queue' },
  { value: 'assigned_user', label: 'Designated Stage User' },
];

export const STATUS_CATEGORIES: SystemStatusCategory[] = [
  'draft',
  'in_review',
  'returned',
  'approved',
  'in_progress',
  'completed',
  'rejected',
  'cancelled',
];

const STATUS_STYLES: Record<SystemStatusCategory, string> = {
  draft: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  in_review: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  returned: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  approved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  in_progress: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  completed: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300',
  rejected: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  cancelled: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
};

const ROUTING_HELP: Record<string, string> = {
  any_in_role: 'Anyone holding a role allowed on this stage’s next steps can act.',
  department_head: 'Only the BU / Dept Head of the requester’s department can act.',
  specific_user: 'Only the person you pick below can act.',
};

const statusLabel = (status: string) =>
  status.replaceAll('_', ' ').replace(/^\w/, (char) => char.toUpperCase());

const StatusPill: React.FC<{ status: SystemStatusCategory }> = ({ status }) => (
  <span
    className={cn(
      'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
      STATUS_STYLES[status] ?? STATUS_STYLES.draft,
    )}
  >
    {statusLabel(status)}
  </span>
);

const KEY_HELP =
  'Internal ID saved on every submission. Reports, audit history and links use it. It is generated from the stage name, so you normally never need to change it.';

export interface WorkflowStageMatrixProps {
  workflow: FormWorkflow;
  fields: FormField[];
  updateWorkflow: (next: Partial<FormWorkflow>) => void;
  updateStage: (index: number, next: Partial<FormWorkflow['stages'][number]>) => void;
  updateTransition: (index: number, next: Partial<FormWorkflow['transitions'][number]>) => void;
}

export const WorkflowStageMatrix: React.FC<WorkflowStageMatrixProps> = React.memo(
  ({ workflow, fields, updateWorkflow, updateStage, updateTransition }) => {
    const [usersList, setUsersList] = useState<
      Array<{ id: string; name: string; email: string; role: string }>
    >([]);
    const { options: baseRoleOptions } = useWorkflowRoleOptions();
    /** Stage keys created in this session that should keep following their label. */
    const autoKeyIds = useRef(new Set<string>());
    const [keyEditor, setKeyEditor] = useState<{
      index: number;
      value: string;
      error?: string;
    } | null>(null);

    useEffect(() => {
      let cancelled = false;
      apiFetch('/api/users')
        .then(async (response) => {
          if (!response.ok) return [];
          return response.json();
        })
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) {
            setUsersList(
              rows.filter((u: { status?: string }) => !u.status || u.status === 'active'),
            );
          }
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, []);

    /** Keeps roles already saved on transitions visible even if they no longer exist. */
    const roleOptions = useMemo<MultiSelectOption[]>(() => {
      const known = new Set(baseRoleOptions.map((option) => option.value));
      const legacy = Array.from(
        new Set(workflow.transitions.flatMap((transition) => transition.roles)),
      )
        .filter((role) => !known.has(role))
        .map((role) => ({
          value: role,
          label: roleDisplayLabel(role),
          group: 'Not found in system',
          description: 'Saved on this workflow but not a current system role',
        }));
      return [...baseRoleOptions, ...legacy];
    }, [baseRoleOptions, workflow.transitions]);

    const fieldOptions = useMemo<MultiSelectOption[]>(
      () =>
        fields
          .filter((field) => field.type !== 'notice')
          .map((field) => ({ value: field.key, label: field.label || field.key })),
      [fields],
    );

    const stageLabel = (id: string) =>
      workflow.stages.find((stage) => stage.id === id)?.label || id;

    const renameStageLabel = (index: number, label: string) => {
      const stage = workflow.stages[index];
      const isAuto = autoKeyIds.current.has(stage.id) || isPlaceholderStageKey(stage.id);
      if (!isAuto) {
        updateStage(index, { label });
        return;
      }
      const nextId = uniqueStageKey(
        label,
        workflow.stages.filter((_, i) => i !== index).map((item) => item.id),
      );
      autoKeyIds.current.delete(stage.id);
      autoKeyIds.current.add(nextId);
      const patch = renameStageReferences(workflow, stage.id, nextId);
      updateWorkflow({
        ...patch,
        stages: patch.stages.map((item, i) => (i === index ? { ...item, label } : item)),
      });
    };

    const saveKeyEditor = () => {
      if (!keyEditor) return;
      const stage = workflow.stages[keyEditor.index];
      const nextId = slugifyStageKey(keyEditor.value);
      if (!nextId) {
        setKeyEditor({ ...keyEditor, error: 'Use letters, numbers or underscores.' });
        return;
      }
      if (nextId !== stage.id && workflow.stages.some((item) => item.id === nextId)) {
        setKeyEditor({ ...keyEditor, error: `Another stage already uses “${nextId}”.` });
        return;
      }
      if (nextId !== stage.id) {
        autoKeyIds.current.delete(stage.id);
        updateWorkflow(renameStageReferences(workflow, stage.id, nextId));
      }
      setKeyEditor(null);
    };

    const removeStage = (index: number) => {
      const stage = workflow.stages[index];
      const remaining = workflow.stages.filter((_, stageIndex) => stageIndex !== index);
      autoKeyIds.current.delete(stage.id);
      setKeyEditor(null);
      updateWorkflow({
        stages: remaining,
        initialStage: workflow.initialStage === stage.id ? remaining[0].id : workflow.initialStage,
        transitions: workflow.transitions.filter(
          (item) => item.from !== stage.id && item.to !== stage.id,
        ),
        cutoff:
          workflow.cutoff.exceptionStage === stage.id
            ? { ...workflow.cutoff, exceptionStage: remaining[0].id }
            : workflow.cutoff,
      });
    };

    return (
      <div className="space-y-6 animate-fade-in">
        {/* Workflow Approval Flow Diagram Preview */}
        <WorkflowDiagramPreview
          workflow={workflow}
          fields={fields}
          onSelectStage={(stageId) => {
            const el = document.getElementById(`stage-label-${stageId}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el?.focus();
          }}
        />

        <div className="grid gap-6 xl:grid-cols-2">
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-base">Stages</CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    The steps a request moves through, in order
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const id = uniqueStageKey(
                      'New Stage',
                      workflow.stages.map((stage) => stage.id),
                    );
                    autoKeyIds.current.add(id);
                    updateWorkflow({
                      stages: [
                        ...workflow.stages,
                        { id, label: 'New Stage', statusCategory: 'in_review' },
                      ],
                    });
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add Stage
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label
                    htmlFor="workflow-initial-stage"
                    className="mb-1 block text-xs font-semibold"
                  >
                    Starting stage
                  </label>
                  <Select
                    id="workflow-initial-stage"
                    value={workflow.initialStage}
                    onChange={(event) => updateWorkflow({ initialStage: event.target.value })}
                  >
                    {workflow.stages.map((stage) => (
                      <option key={stage.id} value={stage.id}>
                        {stage.label}
                      </option>
                    ))}
                  </Select>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Where a request lands right after it is submitted.
                  </p>
                </div>
                <ol className="space-y-3">
                  {workflow.stages.map((stage, index) => {
                    const isEditingKey = keyEditor?.index === index;
                    const scope = stage.approverScope ?? 'any_in_role';
                    return (
                      // Index key keeps focus while typing a name that also renames the key.
                      <li
                        key={index}
                        id={`stage-card-${stage.id}`}
                        className="rounded-lg border border-border bg-card transition-all"
                      >
                        <div className="flex items-center gap-2.5 border-b border-border/60 px-3 py-2">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                            {index + 1}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                            {stage.label || 'Untitled stage'}
                          </span>
                          {workflow.initialStage === stage.id && (
                            <span className="rounded-full border border-primary/40 px-2 py-0.5 text-[11px] font-medium text-primary">
                              Start
                            </span>
                          )}
                          <StatusPill status={stage.statusCategory} />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={
                              workflow.stages.length <= 1
                                ? 'A workflow needs at least one stage'
                                : 'Remove stage'
                            }
                            aria-label={`Remove stage ${stage.label}`}
                            className="h-7 w-7 text-destructive hover:bg-destructive/10"
                            disabled={workflow.stages.length <= 1}
                            onClick={() => removeStage(index)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>

                        <div className="space-y-3 p-3">
                          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_170px]">
                            <div>
                              <label
                                htmlFor={`stage-label-${stage.id}`}
                                className="mb-1 block text-xs font-semibold"
                              >
                                Stage name
                              </label>
                              <Input
                                id={`stage-label-${stage.id}`}
                                value={stage.label}
                                placeholder="e.g. Finance Review"
                                onChange={(event) => renameStageLabel(index, event.target.value)}
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`stage-category-${stage.id}`}
                                className="mb-1 block text-xs font-semibold"
                              >
                                Status shown to users
                              </label>
                              <Select
                                id={`stage-category-${stage.id}`}
                                value={stage.statusCategory}
                                onChange={(event) =>
                                  updateStage(index, {
                                    statusCategory: event.target.value as SystemStatusCategory,
                                  })
                                }
                              >
                                {STATUS_CATEGORIES.map((status) => (
                                  <option key={status} value={status}>
                                    {statusLabel(status)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor={`stage-scope-${stage.id}`}
                              className="mb-1 flex items-center gap-1 text-xs font-semibold"
                            >
                              <UserCheck className="h-3.5 w-3.5 text-muted-foreground" />
                              Who handles this stage?
                            </label>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Select
                                id={`stage-scope-${stage.id}`}
                                value={scope}
                                onChange={(event) =>
                                  updateStage(index, {
                                    approverScope: event.target.value as
                                      'any_in_role' | 'department_head' | 'specific_user',
                                    ...(event.target.value !== 'specific_user'
                                      ? { assignedUserId: undefined }
                                      : {}),
                                  })
                                }
                                className="h-8 text-xs"
                              >
                                <option value="any_in_role">Any user with an allowed role</option>
                                <option value="department_head">
                                  Requester&apos;s BU / Dept Head
                                </option>
                                <option value="specific_user">A specific person</option>
                              </Select>
                              {scope === 'specific_user' && (
                                <Select
                                  id={`stage-assignee-${stage.id}`}
                                  aria-label="Designated stage user"
                                  value={stage.assignedUserId ?? ''}
                                  onChange={(event) =>
                                    updateStage(index, { assignedUserId: event.target.value })
                                  }
                                  className={cn(
                                    'h-8 text-xs',
                                    !stage.assignedUserId && 'border-destructive',
                                  )}
                                >
                                  <option value="">Select a person…</option>
                                  {usersList.map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {u.name} ({u.email})
                                    </option>
                                  ))}
                                </Select>
                              )}
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {ROUTING_HELP[scope]}
                            </p>
                          </div>

                          <div className="border-t border-border/40 pt-2">
                            {isEditingKey ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center gap-2">
                                  <Input
                                    autoFocus
                                    aria-label="Stage key"
                                    value={keyEditor.value}
                                    onChange={(event) =>
                                      setKeyEditor({ index, value: event.target.value })
                                    }
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter') {
                                        event.preventDefault();
                                        saveKeyEditor();
                                      } else if (event.key === 'Escape') setKeyEditor(null);
                                    }}
                                    className="h-7 font-mono text-xs"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-7"
                                    onClick={saveKeyEditor}
                                  >
                                    Save
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7"
                                    onClick={() => setKeyEditor(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                                {keyEditor.error ? (
                                  <p className="text-[11px] text-destructive">{keyEditor.error}</p>
                                ) : (
                                  <p className="flex items-start gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                                    <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                                    Changing this affects reports, audit wording and links for new
                                    submissions. Existing submissions keep their old key.
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                <span
                                  title={KEY_HELP}
                                  className="inline-flex cursor-help items-center gap-1"
                                >
                                  <Info className="h-3 w-3" aria-hidden />
                                  <span className="sr-only">{KEY_HELP}</span>
                                  System key
                                </span>
                                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80">
                                  {stage.id}
                                </code>
                                <button
                                  type="button"
                                  className="ml-auto font-medium text-primary/80 hover:text-primary hover:underline"
                                  onClick={() => setKeyEditor({ index, value: stage.id })}
                                >
                                  Edit key
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Daily Cut-off Policy</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Set same-day dispatch cutoff requirements
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="cutoff-time" className="mb-1 block text-xs font-semibold">
                      Cut-off time
                    </label>
                    <Input
                      id="cutoff-time"
                      type="time"
                      value={workflow.cutoff.time}
                      onChange={(event) =>
                        updateWorkflow({
                          cutoff: { ...workflow.cutoff, time: event.target.value },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="cutoff-timezone" className="mb-1 block text-xs font-semibold">
                      Timezone
                    </label>
                    <Input
                      id="cutoff-timezone"
                      value={workflow.cutoff.timezone}
                      onChange={(event) =>
                        updateWorkflow({
                          cutoff: { ...workflow.cutoff, timezone: event.target.value },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="cutoff-policy" className="mb-1 block text-xs font-semibold">
                      Late policy
                    </label>
                    <Select
                      id="cutoff-policy"
                      value={workflow.cutoff.latePolicy}
                      onChange={(event) =>
                        updateWorkflow({
                          cutoff: {
                            ...workflow.cutoff,
                            latePolicy: event.target.value as FormWorkflow['cutoff']['latePolicy'],
                          },
                        })
                      }
                    >
                      <option value="flag">Flag late</option>
                      <option value="flag_and_exception_approval">
                        Flag and require exception approval
                      </option>
                    </Select>
                  </div>
                </div>
                {workflow.cutoff.latePolicy === 'flag_and_exception_approval' && (
                  <div>
                    <label
                      htmlFor="cutoff-exception-stage"
                      className="mb-1 block text-xs font-semibold"
                    >
                      Exception review stage
                    </label>
                    <Select
                      id="cutoff-exception-stage"
                      value={workflow.cutoff.exceptionStage ?? ''}
                      onChange={(event) =>
                        updateWorkflow({
                          cutoff: { ...workflow.cutoff, exceptionStage: event.target.value },
                        })
                      }
                    >
                      {workflow.stages.map((stage) => (
                        <option key={stage.id} value={stage.id}>
                          {stage.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-base">Transitions</CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Who can move a request from one stage to the next
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={workflow.stages.length < 2}
                  onClick={() =>
                    updateWorkflow({
                      transitions: [
                        ...workflow.transitions,
                        { from: workflow.stages[0].id, to: workflow.stages[1].id, roles: [] },
                      ],
                    })
                  }
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add Transition
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {workflow.transitions.length === 0 && (
                  <p className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    No transitions yet. Add one to let requests move between stages.
                  </p>
                )}
                {workflow.transitions.map((transition, index) => {
                  const target = workflow.stages.find((stage) => stage.id === transition.to);
                  const noRoles = transition.roles.length === 0;
                  const loops = transition.from === transition.to;
                  return (
                    <div key={index} className="rounded-lg border border-border bg-card">
                      <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
                        <span className="truncate text-sm font-semibold">
                          {stageLabel(transition.from)}
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="truncate text-sm font-semibold">
                          {stageLabel(transition.to)}
                        </span>
                        {target && <StatusPill status={target.statusCategory} />}
                        <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
                          {transition.notifyByEmail && (
                            <Mail className="h-3.5 w-3.5" aria-label="Sends email" />
                          )}
                          {transition.reasonRequired && (
                            <MessageSquareText
                              className="h-3.5 w-3.5"
                              aria-label="Reason required"
                            />
                          )}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title="Remove transition"
                          aria-label={`Remove transition ${stageLabel(transition.from)} to ${stageLabel(transition.to)}`}
                          className="h-7 w-7 text-destructive hover:bg-destructive/10"
                          onClick={() =>
                            updateWorkflow({
                              transitions: workflow.transitions.filter(
                                (_, transitionIndex) => transitionIndex !== index,
                              ),
                            })
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="space-y-3 p-3">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                          <div>
                            <label
                              htmlFor={`transition-from-${index}`}
                              className="mb-1 block text-xs font-semibold"
                            >
                              From
                            </label>
                            <Select
                              id={`transition-from-${index}`}
                              value={transition.from}
                              onChange={(event) =>
                                updateTransition(index, { from: event.target.value })
                              }
                            >
                              {workflow.stages.map((stage) => (
                                <option key={stage.id} value={stage.id}>
                                  {stage.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <ArrowRight
                            className="mb-2.5 h-4 w-4 text-muted-foreground"
                            aria-hidden
                          />
                          <div>
                            <label
                              htmlFor={`transition-to-${index}`}
                              className="mb-1 block text-xs font-semibold"
                            >
                              To
                            </label>
                            <Select
                              id={`transition-to-${index}`}
                              value={transition.to}
                              onChange={(event) =>
                                updateTransition(index, { to: event.target.value })
                              }
                            >
                              {workflow.stages.map((stage) => (
                                <option key={stage.id} value={stage.id}>
                                  {stage.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </div>
                        {loops && (
                          <p className="text-[11px] text-destructive">
                            From and To must be different stages.
                          </p>
                        )}

                        <div>
                          <label
                            htmlFor={`transition-roles-${index}`}
                            className="mb-1 block text-xs font-semibold"
                          >
                            Who can do this?
                          </label>
                          <MultiSelect
                            id={`transition-roles-${index}`}
                            value={transition.roles}
                            onChange={(roles) => updateTransition(index, { roles })}
                            options={roleOptions}
                            placeholder="Select roles…"
                            searchPlaceholder="Search roles…"
                            invalid={noRoles}
                            aria-describedby={`transition-roles-help-${index}`}
                          />
                          <p
                            id={`transition-roles-help-${index}`}
                            className={cn(
                              'mt-1 text-[11px]',
                              noRoles ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {noRoles
                              ? 'Pick at least one role. Otherwise nobody can perform this step.'
                              : 'Pick a role group to include every role in it, or a specific role for just that role.'}
                          </p>
                        </div>

                        <div>
                          <label
                            htmlFor={`transition-required-${index}`}
                            className="mb-1 block text-xs font-semibold"
                          >
                            Fields that must be filled first
                          </label>
                          <MultiSelect
                            id={`transition-required-${index}`}
                            value={transition.requiredFields ?? []}
                            onChange={(requiredFields) =>
                              updateTransition(index, { requiredFields })
                            }
                            options={fieldOptions}
                            placeholder="None, can proceed anytime"
                            searchPlaceholder="Search fields…"
                            emptyText="No fields match"
                          />
                        </div>

                        <div className="space-y-2 rounded-md bg-muted/40 p-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Options
                          </p>
                          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              className="rounded border-input text-primary"
                              checked={transition.notifyByEmail ?? false}
                              onChange={(event) =>
                                updateTransition(index, {
                                  notifyByEmail: event.target.checked,
                                  ...(event.target.checked && !transition.notifyTargets?.length
                                    ? { notifyTargets: ['requestor', 'target_stage_roles'] }
                                    : {}),
                                })
                              }
                            />
                            <Mail className="h-3.5 w-3.5 text-primary" />
                            Send email notification
                          </label>
                          {transition.notifyByEmail && (
                            <div className="pl-5 space-y-2">
                              <div className="flex flex-wrap gap-x-3 gap-y-1">
                                {NOTIFY_TARGET_OPTIONS.map((opt) => {
                                  const selectedTargets = transition.notifyTargets ?? [];
                                  return (
                                    <label
                                      key={opt.value}
                                      className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                                    >
                                      <input
                                        type="checkbox"
                                        className="rounded border-input text-primary"
                                        checked={selectedTargets.includes(opt.value)}
                                        onChange={(event) =>
                                          updateTransition(index, {
                                            notifyTargets: event.target.checked
                                              ? [...selectedTargets, opt.value]
                                              : selectedTargets.filter(
                                                  (item) => item !== opt.value,
                                                ),
                                          })
                                        }
                                      />
                                      {opt.label}
                                    </label>
                                  );
                                })}
                              </div>
                              <Input
                                aria-label="Email subject template"
                                value={transition.emailSubjectTemplate ?? ''}
                                onChange={(event) =>
                                  updateTransition(index, {
                                    emailSubjectTemplate: event.target.value,
                                  })
                                }
                                placeholder="[Fleet Hub] {{formName}} {{submissionNumber}} — {{toStage}}"
                                className="h-7 text-[11px]"
                              />
                            </div>
                          )}
                          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              className="rounded border-input text-primary"
                              checked={transition.reasonRequired ?? false}
                              onChange={(event) =>
                                updateTransition(index, { reasonRequired: event.target.checked })
                              }
                            />
                            <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                            Ask for a reason / justification
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    );
  },
);

WorkflowStageMatrix.displayName = 'WorkflowStageMatrix';
