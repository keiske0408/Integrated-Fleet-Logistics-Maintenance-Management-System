import React, { useEffect, useState } from 'react';
import { useLov } from '@/features/lov';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { applyCalculatedFields, computeCalculatedFieldValue } from './calculations';
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Package,
  Send,
  Plus,
  Trash2,
  FileText,
  Info,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { fieldRegistry } from './registry';
import { evaluateFormState, getNodeState } from './rules';
import type { FormEvaluation, StagePermissions } from './rules';
import type { FormDefinition, FormField, FormValues } from './types';
import type { PinBudgetItem, ProjectPin } from '@/features/maintenance/pinTypes';
import { formatCurrency } from '@/features/maintenance/pinUtils';
import { RepeaterTable } from './components/RepeaterTable';
import { FormLayoutShell } from './components/FormLayoutShell';
import { FormReviewSummary } from './components/FormReviewSummary';
import {
  buildFormSteps,
  errorsByStep,
  isSectionRenderable,
  resolveLayout,
  resolveRepeaterDisplay,
} from './layout';
import type { FormStep } from './layout';
import type { FormSection } from './types';

const SECTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'intake-notice': Clock,
  'trip-details': Calendar,
  route: MapPin,
  passengers: Users,
  cargo: Package,
};

interface FormRendererOptions {
  submitDisabled?: boolean;
  onValuesChange?: (values: FormValues) => void;
  definition: FormDefinition;
  initialValues?: FormValues;
  submitLabel?: string;
  fieldAccess?: StagePermissions;
  submitChangedFieldsOnly?: boolean;
}

type FormRendererProps = FormRendererOptions &
  (
    | { validationOnly: true; onSubmit?: never }
    | { validationOnly?: false; onSubmit: (values: FormValues) => void | Promise<void> }
  );

function getInitialValues(definition: FormDefinition, initialValues: FormValues): FormValues {
  return getInitialFieldValues(
    definition.sections.flatMap((section) => section.fields),
    initialValues,
  );
}

function getInitialFieldValues(fields: FormField[], initialValues: FormValues): FormValues {
  return fields.reduce<FormValues>(
    (values, field) => {
      if (field.type !== 'notice' && field.type !== 'heading')
        values[field.key] =
          initialValues[field.key] ??
          field.defaultValue ??
          (field.type === 'checkbox' ? false : undefined);
      const rows = values[field.key];
      if (field.type === 'repeater' && Array.isArray(rows))
        values[field.key] = rows.map((row) => getInitialFieldValues(field.rowFields ?? [], row));
      return values;
    },
    { ...initialValues },
  );
}

function flattenFields(fields: FormField[]): FormField[] {
  return fields.flatMap((field) => [field, ...flattenFields(field.rowFields ?? [])]);
}

function valuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function visibleFormValues(
  fields: FormField[],
  values: FormValues,
  ruleValues: FormValues = values,
): FormValues {
  const result: FormValues = {};
  fields.forEach((field) => {
    if (
      field.type === 'notice' ||
      field.type === 'heading' ||
      !getNodeState(field, ruleValues).visible ||
      !Object.prototype.hasOwnProperty.call(values, field.key)
    )
      return;
    const value = values[field.key];
    result[field.key] =
      field.type === 'repeater' && Array.isArray(value)
        ? value.map((row) =>
            visibleFormValues(field.rowFields ?? [], row, { ...ruleValues, ...row }),
          )
        : value;
  });
  return result;
}

export function collectEditableFormChanges(
  fields: FormField[],
  initialValues: FormValues,
  values: FormValues,
  fieldAccess: StagePermissions,
  prefix = '',
  ruleValues: FormValues = values,
  evaluation?: FormEvaluation,
  valuePrefix = '',
): FormValues {
  const changes: FormValues = {};
  fields.forEach((field) => {
    if (
      !getNodeState(field, ruleValues).visible ||
      field.type === 'notice' ||
      field.type === 'heading'
    )
      return;
    const path = prefix ? `${prefix}.${field.key}` : field.key;
    const evaluated = evaluation?.fields[`${valuePrefix}${field.key}`];
    if (evaluated && (!evaluated.visible || (field.type !== 'repeater' && !evaluated.enabled)))
      return;
    if (!Object.prototype.hasOwnProperty.call(values, field.key)) return;
    const initialValue = initialValues[field.key];
    const value = values[field.key];
    if (field.type === 'repeater') {
      const initialRows = Array.isArray(initialValue) ? initialValue : [];
      const rows = Array.isArray(value) ? value : [];
      if (initialRows.length !== rows.length) {
        if (fieldAccess[path] === 'edit' && !valuesEqual(initialRows, rows))
          changes[field.key] = rows.map((row) =>
            visibleFormValues(field.rowFields ?? [], row, { ...ruleValues, ...row }),
          );
        return;
      }
      const rowChanges = rows.map((row, index) => {
        const initialRow = initialRows[index];
        const rowValues =
          typeof row === 'object' && row !== null && !Array.isArray(row) ? (row as FormValues) : {};
        const initialRowValues =
          typeof initialRow === 'object' && initialRow !== null && !Array.isArray(initialRow)
            ? (initialRow as FormValues)
            : {};
        return collectEditableFormChanges(
          field.rowFields ?? [],
          initialRowValues,
          rowValues,
          fieldAccess,
          path,
          { ...ruleValues, ...rowValues },
          evaluation,
          `${valuePrefix}${field.key}[${index}].`,
        );
      });
      if (rowChanges.some((row) => Object.keys(row).length > 0)) changes[field.key] = rowChanges;
      return;
    }
    if (
      fieldAccess[path] === 'edit' &&
      Object.prototype.hasOwnProperty.call(values, field.key) &&
      !valuesEqual(initialValue, value)
    ) {
      changes[field.key] = value;
    }
  });
  return changes;
}

function resolveBudgetChargeAmount(
  field: FormField,
  item: PinBudgetItem,
  values: FormValues,
  allRootFields: FormField[],
): number {
  if (
    field.dataSource?.kind === 'entity' &&
    field.dataSource.entity === 'pin_budget_items' &&
    field.dataSource.costField
  ) {
    const costFieldKey = field.dataSource.costField.trim();
    const costFieldDef = allRootFields.find((candidate) => candidate.key === costFieldKey);
    const raw =
      costFieldDef?.type === 'number' && costFieldDef.calculation?.sourceFields?.length
        ? computeCalculatedFieldValue(
            costFieldDef.calculation.operation,
            costFieldDef.calculation.sourceFields,
            values,
          )
        : values[costFieldKey];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      return raw;
    }
    if (typeof raw === 'string' && raw.trim() !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return parsed;
      }
    }
  }
  return Math.max(0, Number.isFinite(item.unitCost) ? item.unitCost : 0);
}

function matchesPinBudgetItemFilters(
  item: PinBudgetItem,
  dataSource: Extract<NonNullable<FormField['dataSource']>, { entity: 'pin_budget_items' }>,
): boolean {
  const targetForm = dataSource.filterByForm?.trim().toUpperCase() ?? '';
  if (targetForm && item.forms.trim().toUpperCase() !== targetForm) {
    return false;
  }
  const targetGlCat = dataSource.filterByGlCategory?.trim().toLowerCase() ?? '';
  if (targetGlCat && item.glCategory.trim().toLowerCase() !== targetGlCat) {
    return false;
  }
  const targetKeyword = dataSource.filterByKeyword?.trim().toLowerCase() ?? '';
  if (targetKeyword && !item.description.toLowerCase().includes(targetKeyword)) {
    return false;
  }
  return true;
}

function Field({
  field,
  value,
  values,
  onChange,
  evaluation,
  path,
  activePins,
  allRootFields,
  hideLabel = false,
}: {
  field: FormField;
  value: FormValues[string];
  values: FormValues;
  onChange: (value: FormValues[string]) => void;
  evaluation: FormEvaluation;
  path: string;
  activePins: ProjectPin[];
  allRootFields: FormField[];
  hideLabel?: boolean;
}) {
  const renderer = fieldRegistry[field.type];
  const state = evaluation.fields[path];
  const canEditStructure = state.enabled;
  if (!state.visible) return null;
  if (field.type === 'repeater') {
    const rows = Array.isArray(value) ? value : [];
    const rowFields = field.rowFields ?? [];
    const updateCell = (index: number, key: string, nextValue: FormValues[string]) =>
      onChange(
        rows.map((currentRow, rowIndex) =>
          rowIndex === index ? { ...currentRow, [key]: nextValue } : currentRow,
        ),
      );
    if (resolveRepeaterDisplay(field) === 'table') {
      return (
        <RepeaterTable
          field={field}
          rows={rows}
          canEdit={canEditStructure}
          required={state.required}
          onAddRow={() => onChange([...rows, getInitialFieldValues(rowFields, {})])}
          onRemoveRow={(index) => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
          isColumnVisible={(rowField) =>
            rows.some((_, index) => evaluation.fields[`${path}[${index}].${rowField.key}`]?.visible)
          }
          isColumnRequired={(rowField) =>
            rows.some(
              (_, index) => evaluation.fields[`${path}[${index}].${rowField.key}`]?.required,
            ) || Boolean(rowField.required)
          }
          renderCell={(rowField, index) => (
            <Field
              field={rowField}
              value={rows[index][rowField.key]}
              values={{ ...values, ...rows[index] }}
              evaluation={evaluation}
              path={`${path}[${index}].${rowField.key}`}
              activePins={activePins}
              allRootFields={allRootFields}
              hideLabel
              onChange={(nextValue) => updateCell(index, rowField.key, nextValue)}
            />
          )}
        />
      );
    }
    return (
      <div className="col-span-full space-y-4 pt-2">
        <div className="flex items-center justify-between pb-1 border-b border-border/40">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-foreground">
              {field.label}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {rows.length} {rows.length === 1 ? 'entry recorded' : 'entries recorded'}
            </p>
          </div>
          {canEditStructure && rows.length < (field.maxRows ?? Number.POSITIVE_INFINITY) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange([...rows, getInitialFieldValues(rowFields, {})])}
              className="h-7 text-xs text-primary hover:text-primary gap-1"
            >
              <Plus className="h-3 w-3" />
              <span>Add {field.label.replace(/s$/, '')}</span>
            </Button>
          )}
        </div>
        <div className="space-y-3">
          {rows.map((row, index) => (
            <div
              key={index}
              className="rounded-xl border border-border/80 bg-background/50 p-4 space-y-3.5 transition-all hover:border-border"
            >
              <div className="flex items-center justify-between pb-2 border-b border-border/40">
                <span className="text-xs font-bold text-primary font-mono bg-primary/10 px-2 py-0.5 rounded-md">
                  #{index + 1}
                </span>
                {canEditStructure && (
                  <button
                    type="button"
                    className="p-1 rounded-md text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors flex items-center gap-1"
                    onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {rowFields.map((rowField) => (
                  <Field
                    key={`${rowField.id}-${index}`}
                    field={rowField}
                    value={row[rowField.key]}
                    values={{ ...values, ...row }}
                    evaluation={evaluation}
                    path={`${path}[${index}].${rowField.key}`}
                    activePins={activePins}
                    allRootFields={allRootFields}
                    onChange={(nextValue) => updateCell(index, rowField.key, nextValue)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        {state.required && rows.length < (field.minRows ?? 1) && (
          <p className="text-xs text-destructive">Add at least {field.minRows ?? 1} row.</p>
        )}
      </div>
    );
  }
  const selectedPin =
    field.dataSource?.kind === 'entity' &&
    field.dataSource.entity === 'pins' &&
    typeof value === 'string' &&
    value
      ? (activePins.find((pin) => pin.id === value) ?? null)
      : null;

  const selectedBudgetItem: (PinBudgetItem & { pinNumber?: string }) | null = (() => {
    if (
      field.dataSource?.kind !== 'entity' ||
      field.dataSource.entity !== 'pin_budget_items' ||
      typeof value !== 'string' ||
      !value
    ) {
      return null;
    }
    for (const pin of activePins) {
      const match = (pin.items ?? []).find((item) => item.id === value);
      if (match) return { ...match, pinNumber: pin.pinNumber };
    }
    return null;
  })();

  const missingDependsPin =
    field.dataSource?.kind === 'entity' &&
    field.dataSource.entity === 'pin_budget_items' &&
    Boolean(field.dataSource.dependsOnField) &&
    !values[field.dataSource.dependsOnField!];

  const isCalculated = field.type === 'number' && Boolean(field.calculation?.sourceFields?.length);
  const displayedValue = isCalculated
    ? computeCalculatedFieldValue(
        field.calculation!.operation,
        field.calculation!.sourceFields,
        values,
      )
    : value;
  // Repeater cells share a field key across rows; derive a unique DOM id from the value path.
  const domId = path === field.key ? field.key : path.replace(/[^A-Za-z0-9_-]/g, '_');

  return (
    <div
      className={
        field.width === 'full' || field.type === 'notice' || field.type === 'heading'
          ? 'col-span-full'
          : ''
      }
    >
      {field.type !== 'notice' && field.type !== 'heading' && (
        <label
          htmlFor={domId}
          className={
            hideLabel
              ? 'sr-only'
              : 'mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground'
          }
        >
          {field.label}
          {state.required && <span className="text-destructive ml-1">*</span>}
        </label>
      )}
      {renderer({
        field: { ...field, key: domId, required: state.required },
        value: displayedValue,
        disabled: !state.enabled || isCalculated,
        onChange,
      })}
      {isCalculated && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          Auto-calculated ({field.calculation!.operation}:{' '}
          {field.calculation!.sourceFields.join(', ')})
        </p>
      )}
      {missingDependsPin && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Select a Project PIN first to view available budget line items.
        </p>
      )}
      {selectedPin && (
        <div className="mt-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            <strong className="text-foreground">Project:</strong> {selectedPin.projectName}
          </span>
          <span>
            <strong className="text-foreground">Total Budget:</strong>{' '}
            <span className="font-mono font-semibold text-foreground">
              ₱{formatCurrency(selectedPin.totalBudget)}
            </span>
          </span>
          <span>
            <strong className="text-foreground">Remaining:</strong>{' '}
            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
              ₱{formatCurrency(selectedPin.remainingBudget ?? selectedPin.totalBudget)}
            </span>
          </span>
          {(selectedPin.pendingBudget ?? 0) > 0 && (
            <span>
              <strong className="text-foreground">Pending:</strong>{' '}
              <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                ₱{formatCurrency(selectedPin.pendingBudget ?? 0)}
              </span>
            </span>
          )}
        </div>
      )}
      {selectedBudgetItem &&
        (() => {
          const itemRemaining = selectedBudgetItem.remainingBudget ?? selectedBudgetItem.totalCost;
          const itemPending = selectedBudgetItem.pendingCost ?? 0;
          const requestedCharge = resolveBudgetChargeAmount(
            field,
            selectedBudgetItem,
            values,
            allRootFields,
          );
          const overBudgetPolicy =
            field.dataSource?.kind === 'entity' &&
            field.dataSource.entity === 'pin_budget_items' &&
            field.dataSource.overBudgetPolicy === 'block'
              ? 'block'
              : 'warn';
          const exceedsRemaining = requestedCharge > itemRemaining;

          return (
            <div className="mt-2 space-y-1.5">
              <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground space-y-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <strong className="text-foreground">Type:</strong>{' '}
                    {selectedBudgetItem.budgetType}
                  </span>
                  <span>
                    <strong className="text-foreground">Allocation:</strong>{' '}
                    <span className="font-mono">
                      {selectedBudgetItem.quantity} {selectedBudgetItem.uom || 'unit'} ×{' '}
                      {selectedBudgetItem.noOfDays}d × ₱
                      {formatCurrency(selectedBudgetItem.unitCost)} ={' '}
                      <strong className="text-foreground">
                        ₱{formatCurrency(selectedBudgetItem.totalCost)}
                      </strong>
                    </span>
                  </span>
                  <span>
                    <strong className="text-foreground">Remaining:</strong>{' '}
                    <strong
                      className={`font-mono ${
                        itemRemaining < 0
                          ? 'text-destructive'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      ₱{formatCurrency(itemRemaining)}
                    </strong>
                  </span>
                  {itemPending > 0 && (
                    <span>
                      <strong className="text-foreground">Pending:</strong>{' '}
                      <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                        ₱{formatCurrency(itemPending)}
                      </span>
                    </span>
                  )}
                  {(selectedBudgetItem.glNumber || selectedBudgetItem.glCategory) && (
                    <span>
                      <strong className="text-foreground">GL:</strong>{' '}
                      {[selectedBudgetItem.glNumber, selectedBudgetItem.glCategory]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-border/40">
                  <span>
                    <strong className="text-foreground">This Request Charge:</strong>{' '}
                    <strong className="font-mono text-primary">
                      ₱{formatCurrency(requestedCharge)}
                    </strong>{' '}
                    <span className="text-[10px]">(Pending until Approved / Completed)</span>
                  </span>
                  {selectedBudgetItem.remarks && (
                    <span className="text-[11px] text-muted-foreground">
                      <strong className="text-foreground">Remarks:</strong>{' '}
                      {selectedBudgetItem.remarks}
                    </span>
                  )}
                </div>
              </div>
              {exceedsRemaining && (
                <div
                  role="alert"
                  className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-medium ${
                    overBudgetPolicy === 'block'
                      ? 'border-destructive/40 bg-destructive/10 text-destructive'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {overBudgetPolicy === 'block' ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    Requested cost ₱{formatCurrency(requestedCharge)} exceeds remaining budget ₱
                    {formatCurrency(itemRemaining)}
                    {overBudgetPolicy === 'block'
                      ? ' — submission is blocked by over-budget policy.'
                      : ' — warning only (submission allowed).'}
                  </span>
                </div>
              )}
            </div>
          );
        })()}
    </div>
  );
}

let cachedVehicleOptions: Array<{ value: string; label: string }> | null = null;
let vehicleFetchPromise: Promise<Array<{ value: string; label: string }>> | null = null;
let cachedDriverOptions: Array<{ value: string; label: string }> | null = null;
let driverFetchPromise: Promise<Array<{ value: string; label: string }>> | null = null;

export function FormRenderer(props: FormRendererProps) {
  const {
    submitDisabled = false,
    onValuesChange,
    definition,
    initialValues = {},
    submitLabel = 'Submit Request',
    fieldAccess,
    submitChangedFieldsOnly = false,
    validationOnly = false,
  } = props;
  const { getActiveItems } = useLov();
  const { currentUser } = useAuth();
  const { error: toastError, warning: toastWarning } = useToast();
  const [vehicleOptions, setVehicleOptions] = useState<Array<{ value: string; label: string }>>(
    () => cachedVehicleOptions ?? [],
  );
  const [driverOptions, setDriverOptions] = useState<Array<{ value: string; label: string }>>(
    () => cachedDriverOptions ?? [],
  );
  const [activePins, setActivePins] = useState<ProjectPin[]>([]);
  const [initialValuesSnapshot] = useState(() =>
    applyCalculatedFields(definition, getInitialValues(definition, initialValues)),
  );
  const [values, setValues] = useState<FormValues>(initialValuesSnapshot);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [validationTested, setValidationTested] = useState(false);
  const [failedSubmitCount, setFailedSubmitCount] = useState(0);

  useEffect(() => {
    onValuesChange?.(values);
  }, [values, onValuesChange]);

  useEffect(() => {
    const fields = flattenFields(definition.sections.flatMap((section) => section.fields));
    const hasVehicleLookup = fields.some(
      (field) => field.dataSource?.kind === 'entity' && field.dataSource.entity === 'vehicles',
    );
    const hasDriverLookup = fields.some(
      (field) => field.dataSource?.kind === 'entity' && field.dataSource.entity === 'drivers',
    );
    const hasPinLookup = fields.some(
      (field) =>
        field.dataSource?.kind === 'entity' &&
        (field.dataSource.entity === 'pins' || field.dataSource.entity === 'pin_budget_items'),
    );
    if (!hasVehicleLookup && !hasDriverLookup && !hasPinLookup) return;
    let cancelled = false;
    if (hasVehicleLookup) {
      if (cachedVehicleOptions) {
        setVehicleOptions(cachedVehicleOptions);
      } else {
        if (!vehicleFetchPromise) {
          vehicleFetchPromise = apiFetch('/api/vehicles')
            .then(async (response) => {
              if (!response.ok) throw new Error('Unable to load fleet vehicles.');
              return response.json();
            })
            .then(
              (
                vehicles: Array<{ id: string; plateNumber: string; model: string; status: string }>,
              ) => {
                const options = vehicles
                  .filter((vehicle) => vehicle.status === 'active')
                  .map((vehicle) => ({
                    value: vehicle.id,
                    label: `${vehicle.plateNumber} · ${vehicle.model}`,
                  }));
                cachedVehicleOptions = options;
                return options;
              },
            )
            .finally(() => {
              vehicleFetchPromise = null;
            });
        }
        vehicleFetchPromise
          .then((opts) => {
            if (!cancelled) setVehicleOptions(opts);
          })
          .catch((error: unknown) => {
            if (!cancelled) {
              const message =
                error instanceof Error ? error.message : 'Unable to load fleet vehicles.';
              toastWarning(message);
            }
          });
      }
    }
    if (hasDriverLookup) {
      if (cachedDriverOptions) {
        setDriverOptions(cachedDriverOptions);
      } else {
        if (!driverFetchPromise) {
          driverFetchPromise = apiFetch('/api/users/drivers')
            .then(async (response) => {
              if (!response.ok) throw new Error('Unable to load active drivers.');
              return response.json();
            })
            .then((drivers: Array<{ id: string; name: string }>) => {
              const options = drivers.map((driver) => ({ value: driver.id, label: driver.name }));
              cachedDriverOptions = options;
              return options;
            })
            .finally(() => {
              driverFetchPromise = null;
            });
        }
        driverFetchPromise
          .then((opts) => {
            if (!cancelled) setDriverOptions(opts);
          })
          .catch(() => undefined);
      }
    }
    if (hasPinLookup) {
      apiFetch('/api/pins?status=active&includeItems=true')
        .then(async (response) => {
          if (!response.ok) return [];
          return response.json();
        })
        .then((pins: ProjectPin[]) => {
          if (!cancelled && Array.isArray(pins)) {
            setActivePins(pins);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, definition, toastWarning]);

  const resolveFieldOptions = (field: FormField): FormField => {
    let resolvedField = field;
    if (field.dataSource?.kind === 'entity') {
      if (field.dataSource.entity === 'drivers') {
        resolvedField = { ...field, options: driverOptions };
      } else if (field.dataSource.entity === 'vehicles') {
        resolvedField = { ...field, options: vehicleOptions };
      } else if (field.dataSource.entity === 'pins') {
        resolvedField = {
          ...field,
          options: activePins.map((pin) => ({
            value: pin.id,
            label: `${pin.pinNumber} — ${pin.projectName}`,
          })),
        };
      } else if (field.dataSource.entity === 'pin_budget_items') {
        const pinItemDataSource = field.dataSource;
        const { dependsOnField } = pinItemDataSource;
        const selectedPinId = dependsOnField ? String(values[dependsOnField] ?? '') : '';
        const sourcePins = dependsOnField
          ? selectedPinId
            ? activePins.filter((pin) => pin.id === selectedPinId)
            : []
          : activePins;
        const options = sourcePins.flatMap((pin) =>
          (pin.items ?? [])
            .filter((item) => matchesPinBudgetItemFilters(item, pinItemDataSource))
            .map((item) => ({
              value: item.id,
              label: `${item.budgetId} · ${item.description} (${item.quantity} ${item.uom || 'unit'} × ${item.noOfDays}d · Rem: ₱${formatCurrency(item.remainingBudget ?? item.totalCost)})`,
            })),
        );
        resolvedField = { ...field, options };
      }
    } else if (
      field.dataSource?.kind === 'lov' &&
      (field.type === 'lookup' || field.type === 'radio')
    ) {
      const options = getActiveItems(field.dataSource.listCode).map((item) => ({
        value: item.code,
        label: item.label,
      }));
      resolvedField = { ...field, options: options.length > 0 ? options : field.options };
    }
    if (field.rowFields)
      resolvedField = {
        ...resolvedField,
        rowFields: field.rowFields.map(resolveFieldOptions),
      };
    return resolvedField;
  };
  const resolvedDefinition: FormDefinition = {
    ...definition,
    sections: definition.sections.map((section) => ({
      ...section,
      fields: section.fields.map(resolveFieldOptions),
    })),
  };
  const evaluation = evaluateFormState(resolvedDefinition, values, fieldAccess);

  const updateValue = (key: string, value: FormValues[string]) => {
    const allRootFields = definition.sections.flatMap((section) => section.fields);
    const changedField = allRootFields.find((candidate) => candidate.key === key);

    setValues((current) => {
      const next: FormValues = { ...current, [key]: value };
      if (
        changedField?.dataSource?.kind === 'entity' &&
        changedField.dataSource.entity === 'pins'
      ) {
        const selectedPin =
          typeof value === 'string' && value
            ? (activePins.find((pin) => pin.id === value) ?? null)
            : null;
        const validItemIds = new Set((selectedPin?.items ?? []).map((item) => item.id));

        allRootFields.forEach((candidate) => {
          if (
            candidate.dataSource?.kind === 'entity' &&
            candidate.dataSource.entity === 'pin_budget_items' &&
            candidate.dataSource.dependsOnField === key
          ) {
            const currentItemId = next[candidate.key];
            if (
              typeof currentItemId === 'string' &&
              currentItemId &&
              !validItemIds.has(currentItemId)
            ) {
              next[candidate.key] = '';
            }
          }
        });

        const projectNameState = evaluation.fields.projectName;
        if (selectedPin && projectNameState?.visible && projectNameState.enabled) {
          next.projectName = selectedPin.projectName;
        }
      }

      // Dynamic autoFillFrom propagation for any lookup / entity_lookup field
      allRootFields.forEach((candidate) => {
        if (!candidate.autoFillFrom || candidate.autoFillFrom.sourceField !== key) return;
        const attrKey = candidate.autoFillFrom.attributeKey;
        if (!attrKey || !changedField?.dataSource) return;

        let resolvedRaw: unknown = undefined;
        if (changedField.dataSource.kind === 'lov') {
          const lovItem = getActiveItems(changedField.dataSource.listCode).find(
            (item) => item.code === String(value ?? ''),
          );
          if (lovItem) {
            resolvedRaw = attrKey === 'label' ? lovItem.label : lovItem.attrs[attrKey];
          }
        } else if (
          changedField.dataSource.kind === 'entity' &&
          changedField.dataSource.entity === 'pins'
        ) {
          const pin = activePins.find((p) => p.id === String(value ?? ''));
          if (pin) {
            resolvedRaw =
              attrKey === 'remainingBudget'
                ? (pin.remainingBudget ?? pin.totalBudget)
                : attrKey === 'pendingBudget'
                  ? (pin.pendingBudget ?? 0)
                  : (pin as unknown as Record<string, unknown>)[attrKey];
          }
        } else if (
          changedField.dataSource.kind === 'entity' &&
          changedField.dataSource.entity === 'pin_budget_items'
        ) {
          for (const pin of activePins) {
            const item = (pin.items ?? []).find((i) => i.id === String(value ?? ''));
            if (item) {
              resolvedRaw =
                attrKey === 'remainingBudget'
                  ? (item.remainingBudget ?? item.totalCost)
                  : attrKey === 'pendingCost'
                    ? (item.pendingCost ?? 0)
                    : (item as unknown as Record<string, unknown>)[attrKey];
              break;
            }
          }
        }

        if (resolvedRaw !== undefined && resolvedRaw !== null) {
          next[candidate.key] =
            candidate.type === 'number' ? Number(resolvedRaw) || 0 : String(resolvedRaw);
        }
      });

      return applyCalculatedFields(definition, next);
    });
    setValidationTested(false);
    setValidationErrors([]);
  };

  const allRootFields = definition.sections.flatMap((section) => section.fields);

  const submitForm = async () => {
    if (submitting || submitDisabled) return;
    const errors = evaluation.errors.map((error) => error.message);
    for (const field of allRootFields) {
      if (
        field.dataSource?.kind === 'entity' &&
        field.dataSource.entity === 'pin_budget_items' &&
        field.dataSource.overBudgetPolicy === 'block' &&
        evaluation.fields[field.key]?.visible
      ) {
        const selectedItemId =
          typeof values[field.key] === 'string' ? String(values[field.key]).trim() : '';
        if (!selectedItemId) continue;
        const budgetItem = activePins
          .flatMap((pin) => pin.items ?? [])
          .find((item) => item.id === selectedItemId);
        if (!budgetItem) continue;
        const itemRemaining = budgetItem.remainingBudget ?? budgetItem.totalCost;
        const requestedCharge = resolveBudgetChargeAmount(field, budgetItem, values, allRootFields);
        if (requestedCharge > itemRemaining) {
          errors.push(
            `Requested cost ₱${formatCurrency(requestedCharge)} exceeds remaining budget ₱${formatCurrency(itemRemaining)} for ${budgetItem.budgetId} (${budgetItem.description}).`,
          );
        }
      }
    }
    setValidationErrors(errors);
    if (errors.length > 0) setFailedSubmitCount((count) => count + 1);
    if (props.validationOnly) {
      setValidationTested(true);
      return;
    }
    if (errors.length > 0) {
      toastError(errors[0] || 'Please complete all required fields.');
      return;
    }
    setSubmitting(true);
    try {
      const visibleFields = definition.sections
        .filter((section) => evaluation.sections[section.id].visible)
        .flatMap((section) => section.fields);
      const submittedValues = submitChangedFieldsOnly
        ? collectEditableFormChanges(
            visibleFields,
            initialValuesSnapshot,
            evaluation.submissionValues,
            fieldAccess ?? {},
            '',
            values,
            evaluation,
          )
        : evaluation.submissionValues;
      await props.onSubmit(submittedValues);
      setValidationErrors([]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Submission failed.';
      setValidationErrors([message]);
      toastError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderSection = (section: FormSection): React.ReactNode => {
    if (!isSectionRenderable(section, evaluation)) return null;
    const SectionIcon = SECTION_ICONS[section.id] || FileText;
    const isNoticeOnly = section.fields.every((f) => f.type === 'notice');
    const colClass = section.columnSpan === 'half' ? 'lg:col-span-1' : 'col-span-full';

    if (isNoticeOnly) {
      const visibleNotices = section.fields.filter((field) => evaluation.fields[field.key].visible);
      if (visibleNotices.length === 0) return null;
      return (
        <div
          key={section.id}
          className={`${colClass} rounded-2xl border border-primary/25 bg-primary/5 p-4 sm:p-5 flex items-start gap-3.5 shadow-xs`}
        >
          <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0 mt-0.5">
            <Clock className="h-5 w-5" />
          </div>
          <div className="flex-1 space-y-1">
            <h4 className="text-sm font-bold text-foreground tracking-tight">{section.title}</h4>
            {visibleNotices.map((field) => (
              <p key={field.id} className="text-xs text-muted-foreground leading-relaxed">
                {field.content}
              </p>
            ))}
          </div>
        </div>
      );
    }

    const cardStyle =
      section.styleVariant === 'shaded'
        ? 'border-sky-500/35 bg-sky-500/[0.06] dark:bg-sky-500/[0.08]'
        : section.styleVariant === 'accent'
          ? 'border-primary/40 bg-primary/[0.04]'
          : 'border-border/70 bg-card/80';
    const headerStyle =
      section.styleVariant === 'shaded'
        ? 'border-sky-500/25 bg-sky-500/15'
        : 'border-border/40 bg-muted/20';

    return (
      <Card
        key={section.id}
        className={`${colClass} rounded-2xl border ${cardStyle} backdrop-blur-xs shadow-xs hover:border-border transition-all overflow-hidden`}
      >
        <CardHeader className={`p-5 sm:p-6 pb-4 border-b ${headerStyle}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
                <SectionIcon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div>
                <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                  {section.title}
                </CardTitle>
                {section.description && (
                  <CardDescription className="text-xs text-muted-foreground mt-0.5">
                    {section.description}
                  </CardDescription>
                )}
              </div>
            </div>
            {section.badgeText && (
              <Badge
                variant="outline"
                className="shrink-0 bg-background/70 text-[10px] font-semibold uppercase tracking-wider"
              >
                {section.badgeText}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-5 sm:p-6 grid grid-cols-1 gap-5 md:grid-cols-2">
          {section.fields.map((field) => (
            <Field
              key={field.id}
              field={field}
              value={values[field.key]}
              values={values}
              evaluation={evaluation}
              path={field.key}
              activePins={activePins}
              allRootFields={allRootFields}
              onChange={(value) => updateValue(field.key, value)}
            />
          ))}
        </CardContent>
      </Card>
    );
  };

  const footer = (
    <div className="sticky bottom-4 z-20 flex flex-col sm:flex-row items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border border-border/80 bg-card/95 backdrop-blur-md shadow-lg transition-all">
      <div className="flex items-center gap-3 w-full sm:w-auto">
        <div
          className={`p-2.5 rounded-xl shrink-0 ${
            validationErrors.length > 0
              ? 'bg-destructive/15 text-destructive'
              : 'bg-primary/10 text-primary'
          }`}
        >
          {validationErrors.length > 0 ? (
            <AlertCircle className="h-5 w-5" />
          ) : (
            <Info className="h-5 w-5" />
          )}
        </div>
        <div className="space-y-0.5 text-xs" role={validationOnly ? 'status' : undefined}>
          {validationErrors.length > 0 ? (
            <>
              <p className="font-semibold text-destructive">
                {validationErrors.length === 1
                  ? '1 field needs attention'
                  : `${validationErrors.length} fields need attention`}
              </p>
              <p className="text-muted-foreground">{validationErrors[0]}</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-foreground">
                {validationOnly
                  ? validationTested
                    ? 'Validation passed'
                    : 'Form preview'
                  : 'Ready to submit'}
              </p>
              <p className="text-muted-foreground">
                {validationOnly
                  ? 'Test visible fields without creating a submission. Server checks still apply to real submissions.'
                  : 'Review your answers before submitting.'}
              </p>
            </>
          )}
        </div>
      </div>
      <Button
        type="submit"
        disabled={submitting || submitDisabled}
        className="w-full sm:w-auto h-11 px-7 font-bold text-xs sm:text-sm shadow-md hover:shadow-lg gap-2 rounded-xl transition-all active:scale-[0.98] shrink-0"
      >
        {submitting ? (
          <>
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span>Submitting Request...</span>
          </>
        ) : (
          <>
            <Send className="h-4 w-4" />
            <span>{validationOnly ? 'Test validation' : submitLabel}</span>
          </>
        )}
      </Button>
    </div>
  );

  const layout = resolveLayout(resolvedDefinition);
  const steps =
    layout.mode === 'single_page' ? [] : buildFormSteps(resolvedDefinition.sections, evaluation);
  const stepErrors = errorsByStep(steps, evaluation.errors);

  const renderStep = (step: FormStep) => (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {step.sections.map((section) => (
        <React.Fragment key={section.id}>{renderSection(section)}</React.Fragment>
      ))}
    </div>
  );

  const renderReview = (reviewSteps: FormStep[], goToStep: (index: number) => void) => (
    <FormReviewSummary
      steps={reviewSteps}
      values={values}
      evaluation={evaluation}
      onEditStep={goToStep}
    />
  );

  return (
    <form
      noValidate={validationOnly}
      onSubmit={(event) => {
        event.preventDefault();
        void submitForm();
      }}
      className="w-full space-y-6"
    >
      {layout.mode === 'single_page' ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {resolvedDefinition.sections.map((section) => (
              <React.Fragment key={section.id}>{renderSection(section)}</React.Fragment>
            ))}
          </div>
          {footer}
        </>
      ) : (
        <FormLayoutShell
          layout={layout}
          steps={steps}
          stepErrors={stepErrors}
          renderStep={renderStep}
          renderReview={renderReview}
          footer={footer}
          failedSubmitCount={failedSubmitCount}
          onStepBlocked={(message) => toastError(message)}
        />
      )}

      {validationOnly && (
        <details className="rounded-lg border border-border p-4">
          <summary className="cursor-pointer font-semibold text-sm">Live evaluation trace</summary>
          <p className="mt-2 text-xs text-muted-foreground">
            Stage access is the ceiling. Parent visibility is inherited. No answer values are shown.
          </p>
          <div className="mt-3 space-y-3" aria-label="Evaluation trace" aria-live="polite">
            {[
              ...Object.entries(evaluation.sections).map(([id, state]) => ({
                key: `section:${id}`,
                label: `Section: ${id}`,
                state,
              })),
              ...Object.entries(evaluation.fields).map(([key, state]) => ({
                key,
                label: key,
                state,
              })),
            ].map(({ key, label, state }) => (
              <div key={key} className="text-xs border-b border-border pb-2">
                <p className="font-semibold">
                  {label}: {state.visible ? (state.enabled ? 'Editable' : 'Read-Only') : 'Hidden'}
                  {state.required ? ', Required' : ''}
                </p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {state.trace.map((trace, index) => (
                    <li key={index}>
                      {trace.layer}: {trace.message}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      )}
    </form>
  );
}
