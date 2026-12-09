import React, { useEffect, useState } from 'react';
import { useLov } from '@/features/lov';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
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
  RefreshCw,
} from 'lucide-react';
import { fieldRegistry } from './registry';
import { getNodeState } from './rules';
import { validateFormValues } from './validation';
import type { FormDefinition, FormField, FormValues } from './types';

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
  fieldAccess?: Record<string, 'read' | 'edit'>;
  submitChangedFieldsOnly?: boolean;
}

type FormRendererProps = FormRendererOptions &
  (
    | { validationOnly: true; onSubmit?: never }
    | { validationOnly?: false; onSubmit: (values: FormValues) => void | Promise<void> }
  );

function getInitialValues(definition: FormDefinition, initialValues: FormValues): FormValues {
  return definition.sections
    .flatMap((section) => section.fields)
    .reduce<FormValues>(
      (values, field) => {
        if (field.type !== 'notice')
          values[field.key] =
            initialValues[field.key] ??
            field.defaultValue ??
            (field.type === 'checkbox' ? false : undefined);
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
  fieldAccess: Record<string, 'read' | 'edit'>,
  prefix = '',
  ruleValues: FormValues = values,
): FormValues {
  const changes: FormValues = {};
  fields.forEach((field) => {
    if (!getNodeState(field, ruleValues).visible || field.type === 'notice') return;
    const path = prefix ? `${prefix}.${field.key}` : field.key;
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

function Field({
  field,
  value,
  values,
  onChange,
  fieldAccess,
  path,
}: {
  field: FormField;
  value: FormValues[string];
  values: FormValues;
  onChange: (value: FormValues[string]) => void;
  fieldAccess?: Record<string, 'read' | 'edit'>;
  path: string;
}) {
  const renderer = fieldRegistry[field.type];
  const state = getNodeState(field, values);
  const canEditStructure = state.enabled && (fieldAccess ? fieldAccess[path] === 'edit' : true);
  if (!state.visible) return null;
  if (field.type === 'repeater') {
    const rows = Array.isArray(value) ? value : [];
    const rowFields = field.rowFields ?? [];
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
              onClick={() => onChange([...rows, {}])}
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
                    fieldAccess={fieldAccess}
                    path={`${path}.${rowField.key}`}
                    onChange={(nextValue) =>
                      onChange(
                        rows.map((currentRow, rowIndex) =>
                          rowIndex === index
                            ? { ...currentRow, [rowField.key]: nextValue }
                            : currentRow,
                        ),
                      )
                    }
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        {field.required && rows.length < (field.minRows ?? 1) && (
          <p className="text-xs text-destructive">Add at least {field.minRows ?? 1} row.</p>
        )}
      </div>
    );
  }
  return (
    <div className={field.width === 'full' || field.type === 'notice' ? 'col-span-full' : ''}>
      {field.type !== 'notice' && (
        <label
          htmlFor={field.key}
          className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          {field.label}
          {(field.required || state.required) && <span className="text-destructive ml-1">*</span>}
        </label>
      )}
      {renderer({
        field: { ...field, required: field.required || state.required },
        value,
        disabled: !state.enabled || (fieldAccess !== undefined && !canEditStructure),
        onChange,
      })}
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
  const [initialValuesSnapshot] = useState(() => getInitialValues(definition, initialValues));
  const [values, setValues] = useState<FormValues>(initialValuesSnapshot);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [validationTested, setValidationTested] = useState(false);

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
    if (!hasVehicleLookup && !hasDriverLookup) return;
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
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, definition, toastWarning]);

  const resolveFieldOptions = (field: FormField): FormField => {
    let resolvedField = field;
    if (field.dataSource?.kind === 'entity') {
      resolvedField = {
        ...field,
        options: field.dataSource.entity === 'drivers' ? driverOptions : vehicleOptions,
      };
    } else if (field.dataSource?.kind === 'lov' && field.type === 'lookup') {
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
  const updateValue = (key: string, value: FormValues[string]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setValidationTested(false);
    setValidationErrors([]);
  };

  const resolvedDefinition: FormDefinition = {
    ...definition,
    sections: definition.sections.map((section) => ({
      ...section,
      fields: section.fields.map(resolveFieldOptions),
    })),
  };

  const submitForm = async () => {
    if (submitting || submitDisabled) return;
    const errors = validateFormValues(resolvedDefinition, values);
    setValidationErrors(errors);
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
        .filter((section) => getNodeState(section, values).visible)
        .flatMap((section) => section.fields);
      const submittedValues = submitChangedFieldsOnly
        ? collectEditableFormChanges(
            visibleFields,
            initialValuesSnapshot,
            values,
            fieldAccess ?? {},
          )
        : visibleFormValues(visibleFields, values);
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

  return (
    <form
      noValidate={validationOnly}
      onSubmit={(event) => {
        event.preventDefault();
        void submitForm();
      }}
      className="w-full space-y-6"
    >
      {resolvedDefinition.sections.map((section) => {
        if (section.fields.length === 0 || !getNodeState(section, values).visible) return null;
        const SectionIcon = SECTION_ICONS[section.id] || FileText;
        const isNoticeOnly = section.fields.every((f) => f.type === 'notice');

        if (isNoticeOnly) {
          const visibleNotices = section.fields.filter(
            (field) => getNodeState(field, values).visible,
          );
          if (visibleNotices.length === 0) return null;
          return (
            <div
              key={section.id}
              className="rounded-2xl border border-primary/25 bg-primary/5 p-4 sm:p-5 flex items-start gap-3.5 shadow-xs"
            >
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0 mt-0.5">
                <Clock className="h-5 w-5" />
              </div>
              <div className="flex-1 space-y-1">
                <h4 className="text-sm font-bold text-foreground tracking-tight">
                  {section.title}
                </h4>
                {visibleNotices.map((field) => (
                  <p key={field.id} className="text-xs text-muted-foreground leading-relaxed">
                    {field.content}
                  </p>
                ))}
              </div>
            </div>
          );
        }

        return (
          <Card
            key={section.id}
            className="rounded-2xl border border-border/70 bg-card/80 backdrop-blur-xs shadow-xs hover:border-border transition-all overflow-hidden"
          >
            <CardHeader className="p-5 sm:p-6 pb-4 border-b border-border/40 bg-muted/20">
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
            </CardHeader>
            <CardContent className="p-5 sm:p-6 grid grid-cols-1 gap-5 md:grid-cols-2">
              {section.fields.map((field) => (
                <Field
                  key={field.id}
                  field={field}
                  value={values[field.key]}
                  values={values}
                  fieldAccess={fieldAccess}
                  path={field.key}
                  onChange={(value) => updateValue(field.key, value)}
                />
              ))}
            </CardContent>
          </Card>
        );
      })}

      {/* Action / Submit Bar */}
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
    </form>
  );
}
