// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormDefinition, FormWorkflow } from '../src/features/form-builder/types';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  notify: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'user-1' } }),
}));
vi.mock('@/features/lov', () => ({
  useLov: () => ({
    lists: [
      { id: 'list-entities', code: 'ENTITIES', name: 'Entities' },
      { id: 'list-vendors', code: 'VENDORS', name: 'Vendors' },
    ],
    getActiveItems: (listCode: string) => {
      if (listCode === 'ENTITIES') {
        return [
          { id: 'e1', code: 'GVE', label: 'GVE' },
          { id: 'e2', code: 'GVI', label: 'GVI' },
          { id: 'e3', code: 'HULMA', label: 'HULMA' },
        ];
      }
      if (listCode === 'VENDORS') {
        return [
          {
            id: 'v1',
            code: 'VND-001',
            label: 'Hulma Manila',
            attrs: { rate_card: 18500 },
          },
        ];
      }
      return [];
    },
  }),
}));
vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ success: mocks.notify, warning: mocks.notify, error: mocks.notify }),
}));

import {
  applyCalculatedFields,
  computeCalculatedFieldValue,
} from '../src/features/form-builder/calculations';
import { FormRenderer } from '../src/features/form-builder/FormRenderer';
import {
  validateFormDefinition,
  validateFormWorkflow,
} from '../src/features/form-builder/validation';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('dynamic form & workflow capabilities', () => {
  it('computes sum, multiply, and subtract formulas safely', () => {
    expect(
      computeCalculatedFieldValue('sum', ['a', 'b', 'c'], { a: 1200, b: '350.5', c: null }),
    ).toBe(1550.5);
    expect(computeCalculatedFieldValue('multiply', ['qty', 'rate'], { qty: 3, rate: 2500 })).toBe(
      7500,
    );
    expect(
      computeCalculatedFieldValue('subtract', ['budget', 'spent'], { budget: 10000, spent: 2750 }),
    ).toBe(7250);
  });

  it('validates radio LOV/custom choices, signature, calculation, autoFillFrom, and executive_approver workflow', () => {
    const definition: FormDefinition = {
      key: 'tsrf-dynamic',
      name: 'Dynamic TSRF',
      version: 1,
      status: 'draft',
      sections: [
        {
          id: 'req',
          title: 'Requestor Details',
          columnSpan: 'half',
          styleVariant: 'default',
          fields: [
            {
              id: 'entity',
              key: 'entity',
              type: 'radio',
              label: 'Entity',
              section: 'req',
              choiceLayout: 'horizontal',
              dataSource: { kind: 'lov', listCode: 'ENTITIES' },
            },
            {
              id: 'vendor',
              key: 'vendor',
              type: 'lookup',
              label: 'Vendor',
              section: 'req',
              dataSource: { kind: 'lov', listCode: 'VENDORS' },
            },
            {
              id: 'rateCard',
              key: 'rateCard',
              type: 'number',
              label: 'Rate Card',
              section: 'req',
              autoFillFrom: { sourceField: 'vendor', attributeKey: 'rate_card' },
            },
          ],
        },
        {
          id: 'fleet',
          title: 'Plotting Details',
          columnSpan: 'half',
          styleVariant: 'shaded',
          badgeText: 'To be filled up by FLEET',
          fields: [
            { id: 'diesel', key: 'diesel', type: 'number', label: 'Diesel/Gas', section: 'fleet' },
            { id: 'meal', key: 'meal', type: 'number', label: 'Meal', section: 'fleet' },
            {
              id: 'estimatedBudget',
              key: 'estimatedBudget',
              type: 'number',
              label: 'Estimated Budget',
              section: 'fleet',
              calculation: { operation: 'sum', sourceFields: ['diesel', 'meal'] },
            },
            {
              id: 'sig',
              key: 'sig',
              type: 'signature',
              label: 'Signature',
              section: 'fleet',
            },
          ],
        },
      ],
    };

    expect(validateFormDefinition(definition, new Set(['ENTITIES', 'VENDORS']))).toEqual([]);

    const computed = applyCalculatedFields(definition, { diesel: 1500, meal: 600 });
    expect(computed.estimatedBudget).toBe(2100);

    const workflow: FormWorkflow = {
      initialStage: 'draft',
      stages: [
        { id: 'draft', label: 'Draft', statusCategory: 'draft', isInitial: true },
        {
          id: 'ce',
          label: 'CE Approval',
          statusCategory: 'in_review',
          approverScope: 'specific_user',
          assignedUserId: 'user-ce-1',
        },
        { id: 'approved', label: 'Approved', statusCategory: 'approved', isTerminal: true },
      ],
      transitions: [
        {
          id: 'to-ce',
          from: 'draft',
          to: 'ce',
          label: 'Send to CE',
          roles: ['department_requester'],
          notifyByEmail: true,
          notifyTargets: ['stage_assignees', 'requester'],
        },
        {
          id: 'ce-approve',
          from: 'ce',
          to: 'approved',
          label: 'Approve',
          roles: ['executive_approver'],
        },
      ],
      cutoff: { time: '12:00', timezone: 'Asia/Manila', latePolicy: 'flag' },
    };

    const allFields = definition.sections.flatMap((section) => section.fields);
    expect(validateFormWorkflow(workflow, allFields, ['req', 'fleet'])).toEqual([]);
  });

  it('renders radio choices, shaded section badges, auto-filled attributes, and live calculations in FormRenderer', () => {
    const definition: FormDefinition = {
      key: 'tsrf-render',
      name: 'TSRF Render Test',
      version: 1,
      status: 'published',
      sections: [
        {
          id: 'req',
          title: 'Request Details',
          columnSpan: 'half',
          styleVariant: 'default',
          fields: [
            {
              id: 'entity',
              key: 'entity',
              type: 'radio',
              label: 'Entity',
              section: 'req',
              choiceLayout: 'horizontal',
              dataSource: { kind: 'lov', listCode: 'ENTITIES' },
            },
            {
              id: 'vendor',
              key: 'vendor',
              type: 'lookup',
              label: 'Vendor ID',
              section: 'req',
              dataSource: { kind: 'lov', listCode: 'VENDORS' },
            },
            {
              id: 'rateCard',
              key: 'rateCard',
              type: 'number',
              label: 'Rate Card',
              section: 'req',
              autoFillFrom: { sourceField: 'vendor', attributeKey: 'rate_card' },
            },
          ],
        },
        {
          id: 'fleet',
          title: 'Fleet Section',
          columnSpan: 'half',
          styleVariant: 'shaded',
          badgeText: 'To be filled up by FLEET',
          fields: [
            { id: 'diesel', key: 'diesel', type: 'number', label: 'Diesel/Gas', section: 'fleet' },
            { id: 'meal', key: 'meal', type: 'number', label: 'Meal', section: 'fleet' },
            {
              id: 'estimatedBudget',
              key: 'estimatedBudget',
              type: 'number',
              label: 'Estimated Budget',
              section: 'fleet',
              calculation: { operation: 'sum', sourceFields: ['diesel', 'meal'] },
            },
          ],
        },
      ],
    };

    render(<FormRenderer definition={definition} validationOnly />);

    expect(screen.getByText('To be filled up by FLEET')).toBeTruthy();
    expect(screen.getByText('GVE')).toBeTruthy();
    expect(screen.getByText('GVI')).toBeTruthy();
    expect(screen.getByText('HULMA')).toBeTruthy();

    const vendorSelect = screen.getByLabelText('Vendor ID') as HTMLSelectElement;
    fireEvent.change(vendorSelect, { target: { value: 'VND-001' } });
    const rateCardInput = screen.getByLabelText('Rate Card') as HTMLInputElement;
    expect(rateCardInput.value).toBe('18500');

    const dieselInput = screen.getByLabelText('Diesel/Gas') as HTMLInputElement;
    const mealInput = screen.getByLabelText('Meal') as HTMLInputElement;
    const totalInput = screen.getByLabelText(/Estimated Budget/) as HTMLInputElement;

    fireEvent.change(dieselInput, { target: { value: '1200' } });
    fireEvent.change(mealInput, { target: { value: '450' } });
    expect(totalInput.value).toBe('1650');
    expect(totalInput.disabled).toBe(true);
  });
});
