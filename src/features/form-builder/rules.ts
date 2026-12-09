import type { FormValues } from './types';

export type RuleOperator = 'eq' | 'neq' | 'in' | 'not_in' | 'exists';

export interface RuleCondition {
  field: string;
  operator: RuleOperator;
  value?: string | number | boolean | Array<string | number>;
}

export interface FieldRule {
  when: RuleCondition;
  show?: boolean;
  required?: boolean;
  enabled?: boolean;
}

export interface VisibilityCondition {
  mode: 'show_when' | 'hide_when';
  match: 'all' | 'any';
  conditions: RuleCondition[];
}

export interface ConditionalNode {
  rules?: FieldRule[];
  visibility?: VisibilityCondition;
}

export function evaluateCondition(condition: RuleCondition, values: FormValues): boolean {
  const actual = values[condition.field];
  switch (condition.operator) {
    case 'eq':
      return actual === condition.value;
    case 'neq':
      return actual !== condition.value;
    case 'in':
      return Array.isArray(condition.value) && condition.value.includes(actual as string | number);
    case 'not_in':
      return Array.isArray(condition.value) && !condition.value.includes(actual as string | number);
    case 'exists':
      return actual !== undefined && actual !== '' && actual !== null;
  }
}

export function getFieldState(rules: FieldRule[] = [], values: FormValues) {
  return rules.reduce(
    (state, rule) => {
      if (!evaluateCondition(rule.when, values)) return state;
      return {
        visible: rule.show ?? state.visible,
        required: rule.required ?? state.required,
        enabled: rule.enabled ?? state.enabled,
      };
    },
    { visible: true, required: false, enabled: true },
  );
}

export function getNodeState(node: ConditionalNode, values: FormValues) {
  const state = getFieldState(node.rules, values);
  if (!node.visibility) return state;
  const { mode, match, conditions } = node.visibility;
  const matches =
    conditions.length > 0 &&
    (match === 'all'
      ? conditions.every((condition) => evaluateCondition(condition, values))
      : conditions.some((condition) => evaluateCondition(condition, values)));
  return { ...state, visible: mode === 'show_when' ? matches : !matches };
}

export function withoutVisibilityEffects(rules: FieldRule[] = []): FieldRule[] {
  return rules.flatMap((rule) => {
    if (rule.required === undefined && rule.enabled === undefined) return [];
    const remaining = { ...rule };
    delete remaining.show;
    return [remaining];
  });
}
