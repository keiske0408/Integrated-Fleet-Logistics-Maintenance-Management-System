import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { formatFieldOptions, parseFieldOptions } from '../fieldConfiguration';
import type { FormOption } from '../fieldConfiguration';
import { withoutVisibilityEffects } from '../rules';
import type { ConditionalNode, FieldRule, RuleOperator, VisibilityCondition } from '../rules';
import type { FormField } from '../types';

export function FieldOptionsEditor({
  options,
  onChange,
}: {
  options: FormOption[];
  onChange: (options: FormOption[]) => void;
}) {
  const formatted = formatFieldOptions(options);
  const [draft, setDraft] = useState({ text: formatted, formatted });
  const text = draft.formatted === formatted ? draft.text : formatted;

  return (
    <div>
      <label htmlFor="field-options" className="mb-1 block text-xs font-semibold">
        Options (one per line)
      </label>
      <textarea
        id="field-options"
        rows={5}
        value={text}
        onChange={(event) => {
          const nextText = event.target.value;
          const nextOptions = parseFieldOptions(nextText);
          const nextFormatted = formatFieldOptions(nextOptions);
          setDraft({ text: nextText, formatted: nextFormatted });
          if (nextFormatted !== formatted) onChange(nextOptions);
        }}
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
        placeholder="Option 1&#10;Option 2&#10;Option 3"
        aria-describedby="field-options-help"
      />
      <p id="field-options-help" className="mt-1 text-[10px] text-muted-foreground">
        Enter one option per line. Use value:Label for a separate saved value and display label.
      </p>
    </div>
  );
}

export function ConditionalRulesEditor({
  id,
  rules,
  sources,
  onChange,
  section = false,
  conditionsOnly = false,
  visibilityEffects = true,
}: {
  id: string;
  rules: FieldRule[];
  sources: FormField[];
  onChange: (rules: FieldRule[]) => void;
  section?: boolean;
  conditionsOnly?: boolean;
  visibilityEffects?: boolean;
}) {
  const [draft, setDraft] = useState<{ id: string; formatted: string; text: string } | null>(null);
  const source = sources[0];
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold">
          {conditionsOnly
            ? 'Conditions'
            : visibilityEffects
              ? 'Legacy conditional rules'
              : 'Requiredness and editability'}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          disabled={!source}
          aria-label={conditionsOnly ? 'Add condition' : section ? 'Add section rule' : undefined}
          aria-describedby={!source ? `${id}-source-help` : undefined}
          onClick={() => {
            if (source)
              onChange([
                ...rules,
                {
                  when: { field: source.key, operator: 'exists' },
                  ...(!conditionsOnly && visibilityEffects ? { show: false } : {}),
                },
              ]);
          }}
        >
          <Plus className="h-3 w-3 mr-1" />
          {conditionsOnly ? 'Add condition' : 'Add Rule'}
        </Button>
      </div>
      {!source && (
        <p id={`${id}-source-help`} className="text-[10px] text-muted-foreground">
          {section
            ? 'Add an input field in another section to use as the condition.'
            : 'Add another input field first. A rule uses another field as its condition.'}
        </p>
      )}
      {rules.length > 0 && !conditionsOnly && visibilityEffects && (
        <p className="text-[10px] text-muted-foreground">
          {section ? 'Sections' : 'Fields'} are visible by default. These settings apply when the
          condition matches.
        </p>
      )}
      {rules.map((rule, index) => {
        const ruleId = `${id}-rule-${index}`;
        const valueId = `${ruleId}-${rule.when.operator}-${rule.when.field}`;
        const sourceField = sources.find((field) => field.key === rule.when.field);
        const multiple = ['in', 'not_in'].includes(rule.when.operator);
        const formatted = Array.isArray(rule.when.value)
          ? rule.when.value.join(', ')
          : String(rule.when.value ?? '');
        const text =
          draft?.id === valueId && draft.formatted === formatted ? draft.text : formatted;
        const invalidNumbers =
          sourceField?.type === 'number' &&
          multiple &&
          text
            .split(',')
            .some((item) => item.trim() !== '' && !Number.isFinite(Number(item.trim())));
        const update = (updates: Partial<FieldRule>) =>
          onChange(
            rules.map((item, itemIndex) => (itemIndex === index ? { ...item, ...updates } : item)),
          );
        return (
          <div
            key={ruleId}
            className="space-y-2.5 rounded-lg border border-border p-3 bg-muted/20 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor={`${ruleId}-field`}
                  className="mb-1 block text-[10px] font-semibold text-muted-foreground"
                >
                  When Field
                </label>
                <Select
                  id={`${ruleId}-field`}
                  className="h-7 text-xs"
                  value={rule.when.field}
                  onChange={(event) => {
                    const nextSource = sources.find((field) => field.key === event.target.value);
                    update({
                      when: {
                        field: event.target.value,
                        operator:
                          nextSource?.type === 'checkbox' && multiple
                            ? 'exists'
                            : rule.when.operator,
                      },
                    });
                  }}
                >
                  {!sourceField && (
                    <option value={rule.when.field}>Missing field: {rule.when.field}</option>
                  )}
                  {sources.map((field) => (
                    <option key={field.id} value={field.key}>
                      {field.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label
                  htmlFor={`${ruleId}-operator`}
                  className="mb-1 block text-[10px] font-semibold text-muted-foreground"
                >
                  Condition
                </label>
                <Select
                  id={`${ruleId}-operator`}
                  className="h-7 text-xs"
                  value={rule.when.operator}
                  onChange={(event) => {
                    const operator = event.target.value as RuleOperator;
                    const previous = rule.when.value;
                    const value = ['in', 'not_in'].includes(operator)
                      ? Array.isArray(previous)
                        ? previous
                        : typeof previous === 'string' || typeof previous === 'number'
                          ? [previous]
                          : []
                      : Array.isArray(previous)
                        ? previous[0]
                        : previous;
                    update({ when: { ...rule.when, operator, value } });
                  }}
                >
                  <option value="exists">Has a value</option>
                  <option value="eq">Equals</option>
                  <option value="neq">Does not equal</option>
                  {sourceField?.type !== 'checkbox' && <option value="in">Is one of</option>}
                  {sourceField?.type !== 'checkbox' && (
                    <option value="not_in">Is not one of</option>
                  )}
                </Select>
              </div>
            </div>
            {rule.when.operator !== 'exists' && (
              <div>
                <label
                  htmlFor={`${ruleId}-value`}
                  className="mb-1 block text-[10px] font-semibold text-muted-foreground"
                >
                  Match Value
                </label>
                {conditionsOnly && !multiple && (sourceField?.options?.length ?? 0) > 0 ? (
                  <Select
                    id={`${ruleId}-value`}
                    className="h-7 text-xs"
                    value={String(rule.when.value ?? '')}
                    onChange={(event) =>
                      update({ when: { ...rule.when, value: event.target.value } })
                    }
                  >
                    <option value="">Choose a value</option>
                    {rule.when.value !== undefined &&
                      !sourceField?.options?.some((option) => option.value === rule.when.value) && (
                        <option value={String(rule.when.value)}>
                          Unavailable value: {String(rule.when.value)}
                        </option>
                      )}
                    {sourceField?.options?.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label} ({option.value})
                      </option>
                    ))}
                  </Select>
                ) : sourceField?.type === 'checkbox' && !multiple ? (
                  <Select
                    id={`${ruleId}-value`}
                    className="h-7 text-xs"
                    value={typeof rule.when.value === 'boolean' ? String(rule.when.value) : ''}
                    onChange={(event) =>
                      update({
                        when: {
                          ...rule.when,
                          value:
                            event.target.value === '' ? undefined : event.target.value === 'true',
                        },
                      })
                    }
                  >
                    <option value="">Choose a value</option>
                    <option value="true">Checked</option>
                    <option value="false">Unchecked</option>
                  </Select>
                ) : (
                  <Input
                    id={`${ruleId}-value`}
                    className="h-7 text-xs"
                    type={sourceField?.type === 'number' && !multiple ? 'number' : 'text'}
                    value={text}
                    aria-invalid={Boolean(invalidNumbers)}
                    onChange={(event) => {
                      const nextText = event.target.value;
                      const parts = nextText
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean);
                      const numeric = sourceField?.type === 'number';
                      const invalid =
                        numeric &&
                        (multiple ? parts : [nextText].filter(Boolean)).some(
                          (item) => !Number.isFinite(Number(item)),
                        );
                      const value = multiple
                        ? numeric
                          ? parts.map((part) =>
                              Number.isFinite(Number(part)) ? Number(part) : part,
                            )
                          : parts
                        : numeric
                          ? nextText === ''
                            ? undefined
                            : Number(nextText)
                          : nextText;
                      const nextFormatted = Array.isArray(value)
                        ? value.join(', ')
                        : String(value ?? '');
                      setDraft({ id: valueId, formatted: nextFormatted, text: nextText });
                      if (invalid || JSON.stringify(value) !== JSON.stringify(rule.when.value))
                        update({ when: { ...rule.when, value } });
                    }}
                    placeholder={multiple ? 'value1, value2' : 'Enter value'}
                  />
                )}
                {invalidNumbers && (
                  <p className="mt-1 text-destructive">Enter numeric values separated by commas.</p>
                )}
                {sourceField?.type === 'select' && (
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Use the option's saved value, not its label.
                  </p>
                )}
              </div>
            )}
            {!conditionsOnly && (
              <div className="flex flex-col gap-1.5 pt-1">
                {visibilityEffects && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      className="rounded border-input text-primary"
                      checked={rule.show !== false}
                      onChange={(event) => update({ show: event.target.checked })}
                    />
                    Visible when matched
                  </label>
                )}
                {!section && (
                  <>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded border-input text-primary"
                        checked={rule.required ?? false}
                        onChange={(event) => update({ required: event.target.checked })}
                      />
                      Require when matched
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded border-input text-primary"
                        checked={rule.enabled !== false}
                        onChange={(event) => update({ enabled: event.target.checked })}
                      />
                      Editable when matched
                    </label>
                  </>
                )}
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive h-6 text-xs w-full justify-center hover:bg-destructive/10"
              onClick={() => onChange(rules.filter((_, itemIndex) => itemIndex !== index))}
            >
              {conditionsOnly ? 'Remove condition' : 'Remove Rule'}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export function VisibilityEditor({
  id,
  node,
  sources,
  onChange,
  section = false,
  inherited,
}: {
  id: string;
  node: ConditionalNode;
  sources: FormField[];
  onChange: (updates: ConditionalNode) => void;
  section?: boolean;
  inherited?: ConditionalNode;
}) {
  const [replacement, setReplacement] = useState<'always' | VisibilityCondition['mode']>(
    'show_when',
  );
  const visibility = node.visibility;
  const legacy = node.rules?.some((rule) => rule.show !== undefined) ?? false;
  const setMode = (mode: 'always' | VisibilityCondition['mode']) => {
    onChange({
      visibility:
        mode === 'always'
          ? undefined
          : {
              mode,
              match: node.visibility?.match ?? 'all',
              conditions:
                node.visibility?.conditions ??
                (legacy
                  ? node.rules?.filter((rule) => rule.show !== undefined).map((rule) => rule.when)
                  : undefined) ??
                (sources[0] ? [{ field: sources[0].key, operator: 'exists' }] : []),
            },
      rules: withoutVisibilityEffects(node.rules),
    });
  };
  const redundant =
    inherited?.visibility &&
    node.visibility &&
    JSON.stringify(inherited.visibility) === JSON.stringify(node.visibility);
  const legacyRedundant =
    !inherited?.visibility &&
    !node.visibility &&
    node.rules?.some((rule) => rule.show !== undefined) &&
    JSON.stringify(
      node.rules
        .filter((rule) => rule.show !== undefined)
        .map(({ when, show }) => ({ when, show })),
    ) ===
      JSON.stringify(
        inherited?.rules
          ?.filter((rule) => rule.show !== undefined)
          .map(({ when, show }) => ({ when, show })),
      );
  return (
    <div className="space-y-3">
      {!section && (
        <p className="text-xs text-muted-foreground">
          Fields inherit their section's visibility. Add field conditions only for additional
          restrictions.
        </p>
      )}
      {(redundant || legacyRedundant) && (
        <div className="rounded border border-border p-2 text-xs">
          This repeats the section's visibility condition.
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() =>
              onChange({ visibility: undefined, rules: withoutVisibilityEffects(node.rules) })
            }
          >
            Remove redundant field visibility
          </Button>
        </div>
      )}
      <label htmlFor={`${id}-visibility-mode`} className="block text-xs font-semibold">
        Visibility
      </label>
      <Select
        id={`${id}-visibility-mode`}
        value={legacy ? 'legacy' : (node.visibility?.mode ?? 'always')}
        onChange={(event) => {
          const mode = event.target.value;
          if (mode === 'always' || mode === 'show_when' || mode === 'hide_when') setMode(mode);
        }}
      >
        {legacy && <option value="legacy">Legacy rules (visible by default)</option>}
        <option value="always" disabled={legacy}>
          Always visible
        </option>
        <option value="show_when" disabled={legacy}>
          Show only when
        </option>
        <option value="hide_when" disabled={legacy}>
          Hide when
        </option>
      </Select>
      {legacy && (
        <div className="space-y-2 rounded border border-border p-3 text-xs">
          <p>
            Existing behavior is preserved. To change it, explicitly replace the visibility effects.
            Requiredness and editability effects are kept. Replacement conditions use All.
          </p>
          <label htmlFor={`${id}-replacement`}>Replace with</label>
          <Select
            id={`${id}-replacement`}
            value={replacement}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'always' || value === 'show_when' || value === 'hide_when')
                setReplacement(value);
            }}
          >
            <option value="show_when">Show only when conditions match; hide otherwise</option>
            <option value="hide_when">Hide when conditions match; show otherwise</option>
            <option value="always">Always visible (remove visibility effects)</option>
          </Select>
          <Button type="button" variant="outline" size="sm" onClick={() => setMode(replacement)}>
            Replace legacy visibility
          </Button>
        </div>
      )}
      {node.visibility && !legacy && (
        <>
          <label htmlFor={`${id}-visibility-match`} className="block text-xs font-semibold">
            Match conditions
          </label>
          <Select
            id={`${id}-visibility-match`}
            value={node.visibility.match}
            onChange={(event) => {
              if (visibility && (event.target.value === 'all' || event.target.value === 'any'))
                onChange({ visibility: { ...visibility, match: event.target.value } });
            }}
          >
            <option value="all">All conditions</option>
            <option value="any">Any condition</option>
          </Select>
          <p className="text-xs text-muted-foreground">
            {node.visibility.mode === 'show_when'
              ? 'Hidden unless the conditions match.'
              : 'Visible unless the conditions match.'}
          </p>
          <ConditionalRulesEditor
            id={`${id}-visibility`}
            rules={node.visibility.conditions.map((when) => ({ when }))}
            sources={sources}
            section={section}
            conditionsOnly
            onChange={(rules) => {
              if (visibility)
                onChange({
                  visibility: { ...visibility, conditions: rules.map((rule) => rule.when) },
                });
            }}
          />
        </>
      )}
      {(legacy || !section) && (
        <ConditionalRulesEditor
          id={`${id}-effects`}
          rules={node.rules ?? []}
          sources={sources}
          onChange={(rules) => onChange({ rules })}
          section={section}
          visibilityEffects={legacy}
        />
      )}
    </div>
  );
}
