import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api';
import type {
  LovList,
  LovAttribute,
  LovItem,
  LovListFormData,
  LovItemFormData,
  LovItemStatus,
} from './types';

async function lovRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/lov${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Reference data request failed.');
  return result as T;
}

// ─── Seed Data: Lists ─────────────────────────────────────────────────────────

const SEED_LISTS: LovList[] = [
  {
    id: 'lov-l1',
    code: 'DEPARTMENTS',
    name: 'Departments',
    description: 'Organizational departments',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l2',
    code: 'VEHICLE_TYPES',
    name: 'Vehicle Types',
    description: 'Fleet vehicle categories and types',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l3',
    code: 'MAINTENANCE_CATEGORIES',
    name: 'Maintenance',
    description: 'Maintenance service categories',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l4',
    code: 'VENDORS',
    name: 'Vendors',
    description: 'Service providers and repair shops',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l5',
    code: 'ENTITIES',
    name: 'Entities',
    description: 'Organization entities for TSRF letterheads',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l6',
    code: 'WORKFLOW_STATUSES',
    name: 'Workflow Statuses',
    description: 'Statuses shown to users across workflow stages',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l7',
    code: 'BUDGET_TYPES',
    name: 'Budget Types',
    description: 'Budget classification types for Project PIN line items',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l8',
    code: 'UOM',
    name: 'Units of Measure',
    description: 'Units of measure for Project PIN budget items',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l9',
    code: 'BUDGET_FORMS',
    name: 'Budget Forms',
    description: 'Form codes linked to Project PIN budget items',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l10',
    code: 'GL_ACCOUNTS',
    name: 'GL Accounts',
    description: 'General Ledger numbers and categories for Project PIN budgets',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
  {
    id: 'lov-l11',
    code: 'LINE_ITEMS',
    name: 'Line Items',
    description: 'Reusable combined line item templates for Project PINs',
    isSystem: true,
    supportsHierarchy: false,
    status: 'active',
  },
];

// ─── Seed Data: Attributes ────────────────────────────────────────────────────

const SEED_ATTRIBUTES: LovAttribute[] = [
  // Departments
  {
    id: 'lov-a1',
    listCode: 'DEPARTMENTS',
    key: 'head',
    label: 'Department Head',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 0,
    options: [],
  },
  // Vehicle Types
  {
    id: 'lov-a2',
    listCode: 'VEHICLE_TYPES',
    key: 'category',
    label: 'Category',
    type: 'select',
    required: true,
    showInGrid: true,
    sortOrder: 0,
    options: ['light', 'medium', 'heavy', 'special'],
  },
  {
    id: 'lov-a3',
    listCode: 'VEHICLE_TYPES',
    key: 'pms_interval_km',
    label: 'PMS Interval (km)',
    type: 'number',
    required: true,
    showInGrid: true,
    sortOrder: 1,
    options: [],
  },
  // Maintenance Categories
  {
    id: 'lov-a4',
    listCode: 'MAINTENANCE_CATEGORIES',
    key: 'description',
    label: 'Description',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 0,
    options: [],
  },
  // Vendors
  {
    id: 'lov-a5',
    listCode: 'VENDORS',
    key: 'contact_person',
    label: 'Contact Person',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 0,
    options: [],
  },
  {
    id: 'lov-a6',
    listCode: 'VENDORS',
    key: 'phone',
    label: 'Phone',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 1,
    options: [],
  },
  {
    id: 'lov-a7',
    listCode: 'VENDORS',
    key: 'specialization',
    label: 'Specialization',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 2,
    options: [],
  },
  // Workflow Statuses
  {
    id: 'lov-a8',
    listCode: 'WORKFLOW_STATUSES',
    key: 'color',
    label: 'Badge Color',
    type: 'select',
    required: false,
    showInGrid: true,
    sortOrder: 0,
    options: [
      'slate',
      'blue',
      'amber',
      'emerald',
      'violet',
      'green',
      'red',
      'zinc',
      'orange',
      'purple',
      'rose',
      'teal',
      'indigo',
    ],
  },
  // Line Items
  {
    id: 'lov-a9',
    listCode: 'LINE_ITEMS',
    key: 'budget_type',
    label: 'Budget Type',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 0,
    options: [],
  },
  {
    id: 'lov-a10',
    listCode: 'LINE_ITEMS',
    key: 'uom',
    label: 'UOM',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 1,
    options: [],
  },
  {
    id: 'lov-a11',
    listCode: 'LINE_ITEMS',
    key: 'unit_cost',
    label: 'Default Unit Cost',
    type: 'number',
    required: false,
    showInGrid: true,
    sortOrder: 2,
    options: [],
  },
  {
    id: 'lov-a12',
    listCode: 'LINE_ITEMS',
    key: 'gl_number',
    label: 'GL Number',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 3,
    options: [],
  },
  {
    id: 'lov-a13',
    listCode: 'LINE_ITEMS',
    key: 'gl_category',
    label: 'GL Category',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 4,
    options: [],
  },
  {
    id: 'lov-a14',
    listCode: 'LINE_ITEMS',
    key: 'forms',
    label: 'FORMS',
    type: 'text',
    required: false,
    showInGrid: true,
    sortOrder: 5,
    options: [],
  },
  {
    id: 'lov-a15',
    listCode: 'LINE_ITEMS',
    key: 'remarks',
    label: 'Remarks',
    type: 'text',
    required: false,
    showInGrid: false,
    sortOrder: 6,
    options: [],
  },
];

// ─── Seed Data: Items ─────────────────────────────────────────────────────────

const SEED_ITEMS: LovItem[] = [
  // Departments
  {
    id: 'lov-d1',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'FLEET',
    label: 'Fleet Operations',
    sortOrder: 0,
    status: 'active',
    attrs: { head: 'Marco Reyes' },
  },
  {
    id: 'lov-d2',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'LOG',
    label: 'Logistics & Dispatch',
    sortOrder: 1,
    status: 'active',
    attrs: { head: 'Roberto Santos' },
  },
  {
    id: 'lov-d3',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'FIN',
    label: 'Finance & Accounting',
    sortOrder: 2,
    status: 'active',
    attrs: { head: 'Sandra Cruz' },
  },
  {
    id: 'lov-d4',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'PROC',
    label: 'Procurement',
    sortOrder: 3,
    status: 'active',
    attrs: { head: 'Jose Lim' },
  },
  {
    id: 'lov-d5',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'HR',
    label: 'Human Resources',
    sortOrder: 4,
    status: 'active',
    attrs: { head: 'Ana Santos' },
  },
  {
    id: 'lov-d6',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'IT',
    label: 'Information Technology',
    sortOrder: 5,
    status: 'active',
    attrs: { head: 'Bryan Tan' },
  },
  {
    id: 'lov-d7',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'ADMIN',
    label: 'Administration',
    sortOrder: 6,
    status: 'active',
    attrs: { head: 'Maria Garcia' },
  },
  {
    id: 'lov-d8',
    listCode: 'DEPARTMENTS',
    parentId: null,
    code: 'OPS',
    label: 'Field Operations',
    sortOrder: 7,
    status: 'active',
    attrs: { head: 'Carlos Villanueva' },
  },

  // Vehicle Types
  {
    id: 'lov-vt1',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'VAN',
    label: 'Commuter Van',
    sortOrder: 0,
    status: 'active',
    attrs: { category: 'light', pms_interval_km: 5000 },
  },
  {
    id: 'lov-vt2',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'PICKUP',
    label: 'Pickup Truck',
    sortOrder: 1,
    status: 'active',
    attrs: { category: 'light', pms_interval_km: 5000 },
  },
  {
    id: 'lov-vt3',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'ELF',
    label: 'Isuzu Elf (4-Wheeler)',
    sortOrder: 2,
    status: 'active',
    attrs: { category: 'medium', pms_interval_km: 5000 },
  },
  {
    id: 'lov-vt4',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'TRUCK6W',
    label: '6-Wheeler Truck',
    sortOrder: 3,
    status: 'active',
    attrs: { category: 'heavy', pms_interval_km: 5000 },
  },
  {
    id: 'lov-vt5',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'TRUCK10W',
    label: '10-Wheeler Truck',
    sortOrder: 4,
    status: 'active',
    attrs: { category: 'heavy', pms_interval_km: 5000 },
  },
  {
    id: 'lov-vt6',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'TRAILER',
    label: 'Trailer / Articulated',
    sortOrder: 5,
    status: 'active',
    attrs: { category: 'heavy', pms_interval_km: 10000 },
  },
  {
    id: 'lov-vt7',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'CRANE',
    label: 'Crane / Heavy Equipment',
    sortOrder: 6,
    status: 'active',
    attrs: { category: 'special', pms_interval_km: 250 },
  },
  {
    id: 'lov-vt8',
    listCode: 'VEHICLE_TYPES',
    parentId: null,
    code: 'FORKLIFT',
    label: 'Forklift',
    sortOrder: 7,
    status: 'active',
    attrs: { category: 'special', pms_interval_km: 250 },
  },

  // Maintenance Categories
  {
    id: 'lov-mc1',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'PMS',
    label: 'Preventive Maintenance Service',
    sortOrder: 0,
    status: 'active',
    attrs: { description: 'Scheduled 5,000 KM oil change, filter replacement' },
  },
  {
    id: 'lov-mc2',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'BRAKE',
    label: 'Brake System Repair',
    sortOrder: 1,
    status: 'active',
    attrs: { description: 'Brake pad/disc replacement, hydraulic system' },
  },
  {
    id: 'lov-mc3',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'ENGINE',
    label: 'Engine Overhaul',
    sortOrder: 2,
    status: 'active',
    attrs: { description: 'Major engine repair and component replacement' },
  },
  {
    id: 'lov-mc4',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'TIRES',
    label: 'Tire Replacement',
    sortOrder: 3,
    status: 'active',
    attrs: { description: 'Tire replacement and rotation service' },
  },
  {
    id: 'lov-mc5',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'ELECTRIC',
    label: 'Electrical System',
    sortOrder: 4,
    status: 'active',
    attrs: { description: 'Battery, alternator, wiring, lights repair' },
  },
  {
    id: 'lov-mc6',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'BODY',
    label: 'Body & Collision Repair',
    sortOrder: 5,
    status: 'active',
    attrs: { description: 'Dent removal, painting, structural repair' },
  },
  {
    id: 'lov-mc7',
    listCode: 'MAINTENANCE_CATEGORIES',
    parentId: null,
    code: 'AIRCON',
    label: 'Air Conditioning',
    sortOrder: 6,
    status: 'active',
    attrs: { description: 'A/C compressor, refrigerant, blower repair' },
  },

  // Vendors
  {
    id: 'lov-ven1',
    listCode: 'VENDORS',
    parentId: null,
    code: 'PRO_AUTO',
    label: 'Pro Auto Service Center',
    sortOrder: 0,
    status: 'active',
    attrs: {
      contact_person: 'Arturo Dela Vega',
      phone: '09171234567',
      specialization: 'General PMS & Engine',
    },
  },
  {
    id: 'lov-ven2',
    listCode: 'VENDORS',
    parentId: null,
    code: 'SPEEDY_BRAKE',
    label: 'Speedy Brake & Tire Shop',
    sortOrder: 1,
    status: 'active',
    attrs: {
      contact_person: 'Leo Maravilla',
      phone: '09281234567',
      specialization: 'Brakes & Tires',
    },
  },
  {
    id: 'lov-ven3',
    listCode: 'VENDORS',
    parentId: null,
    code: 'HULMA_WORKSHOP',
    label: 'Hulma In-House Workshop',
    sortOrder: 2,
    status: 'active',
    attrs: { contact_person: 'Fleet Team', phone: 'Internal', specialization: 'All categories' },
  },
  {
    id: 'lov-ent1',
    listCode: 'ENTITIES',
    parentId: null,
    code: 'GVE',
    label: 'GVE',
    sortOrder: 0,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-ent3',
    listCode: 'ENTITIES',
    parentId: null,
    code: 'GVI',
    label: 'GVI',
    sortOrder: 1,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-ent2',
    listCode: 'ENTITIES',
    parentId: null,
    code: 'HULMA',
    label: 'HULMA',
    sortOrder: 2,
    status: 'active',
    attrs: {},
  },
  // Workflow Statuses
  {
    id: 'lov-ws1',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'draft',
    label: 'Draft',
    sortOrder: 0,
    status: 'active',
    attrs: { color: 'slate' },
  },
  {
    id: 'lov-ws2',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'in_review',
    label: 'In Review',
    sortOrder: 1,
    status: 'active',
    attrs: { color: 'blue' },
  },
  {
    id: 'lov-ws3',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'returned',
    label: 'Returned',
    sortOrder: 2,
    status: 'active',
    attrs: { color: 'amber' },
  },
  {
    id: 'lov-ws4',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'approved',
    label: 'Approved',
    sortOrder: 3,
    status: 'active',
    attrs: { color: 'emerald' },
  },
  {
    id: 'lov-ws5',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'in_progress',
    label: 'In Progress',
    sortOrder: 4,
    status: 'active',
    attrs: { color: 'violet' },
  },
  {
    id: 'lov-ws6',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'completed',
    label: 'Completed',
    sortOrder: 5,
    status: 'active',
    attrs: { color: 'green' },
  },
  {
    id: 'lov-ws7',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'rejected',
    label: 'Rejected',
    sortOrder: 6,
    status: 'active',
    attrs: { color: 'red' },
  },
  {
    id: 'lov-ws8',
    listCode: 'WORKFLOW_STATUSES',
    parentId: null,
    code: 'cancelled',
    label: 'Cancelled',
    sortOrder: 7,
    status: 'active',
    attrs: { color: 'zinc' },
  },

  // Budget Types
  {
    id: 'lov-bt1',
    listCode: 'BUDGET_TYPES',
    parentId: null,
    code: 'INITIAL_BUDGET',
    label: 'Initial Budget',
    sortOrder: 0,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bt2',
    listCode: 'BUDGET_TYPES',
    parentId: null,
    code: 'BUDGET_ADDITION',
    label: 'Budget Addition',
    sortOrder: 1,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bt3',
    listCode: 'BUDGET_TYPES',
    parentId: null,
    code: 'COST_REALLOCATION',
    label: 'Cost Reallocation',
    sortOrder: 2,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bt4',
    listCode: 'BUDGET_TYPES',
    parentId: null,
    code: 'SCOPE_CHANGE',
    label: 'Scope Change',
    sortOrder: 3,
    status: 'active',
    attrs: {},
  },

  // Units of Measure
  {
    id: 'lov-uom1',
    listCode: 'UOM',
    parentId: null,
    code: 'unit',
    label: 'unit',
    sortOrder: 0,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom2',
    listCode: 'UOM',
    parentId: null,
    code: 'pax',
    label: 'pax',
    sortOrder: 1,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom3',
    listCode: 'UOM',
    parentId: null,
    code: 'lot',
    label: 'lot',
    sortOrder: 2,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom4',
    listCode: 'UOM',
    parentId: null,
    code: 'pc',
    label: 'pc',
    sortOrder: 3,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom5',
    listCode: 'UOM',
    parentId: null,
    code: 'gal',
    label: 'gal',
    sortOrder: 4,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom6',
    listCode: 'UOM',
    parentId: null,
    code: 'meter',
    label: 'meter',
    sortOrder: 5,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom7',
    listCode: 'UOM',
    parentId: null,
    code: 'set',
    label: 'set',
    sortOrder: 6,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom8',
    listCode: 'UOM',
    parentId: null,
    code: 'trip',
    label: 'trip',
    sortOrder: 7,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-uom9',
    listCode: 'UOM',
    parentId: null,
    code: 'day',
    label: 'day',
    sortOrder: 8,
    status: 'active',
    attrs: {},
  },

  // Budget Forms
  {
    id: 'lov-bf1',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'TSRF',
    label: 'TSRF',
    sortOrder: 0,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bf2',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'MRF',
    label: 'MRF',
    sortOrder: 1,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bf3',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'RFCA',
    label: 'RFCA',
    sortOrder: 2,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bf4',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'ADMN',
    label: 'ADMN',
    sortOrder: 3,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bf5',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'PR/MWF',
    label: 'PR/MWF',
    sortOrder: 4,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bf6',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'PR',
    label: 'PR',
    sortOrder: 5,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-bf7',
    listCode: 'BUDGET_FORMS',
    parentId: null,
    code: 'TAF',
    label: 'TAF',
    sortOrder: 6,
    status: 'active',
    attrs: {},
  },

  // GL Accounts (code = GL Number, label = GL Category)
  {
    id: 'lov-gl1',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '501010',
    label: 'Salaries and Wages',
    sortOrder: 0,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl2',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '502010',
    label: 'Utilities',
    sortOrder: 1,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl3',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '503010',
    label: 'Miscellaneous',
    sortOrder: 2,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl4',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '504010',
    label: 'Rentals',
    sortOrder: 3,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl5',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '505010',
    label: 'Supplies & Materials',
    sortOrder: 4,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl6',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '506010',
    label: 'Local Warehouses & Other Related Exp',
    sortOrder: 5,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl7',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '507010',
    label: 'Meals',
    sortOrder: 6,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl8',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '508010',
    label: 'Transportation/Travel/Delivery Expense',
    sortOrder: 7,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl9',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '509010',
    label: 'Production Materials',
    sortOrder: 8,
    status: 'active',
    attrs: {},
  },
  {
    id: 'lov-gl10',
    listCode: 'GL_ACCOUNTS',
    parentId: null,
    code: '510010',
    label: 'Subcon Services',
    sortOrder: 9,
    status: 'active',
    attrs: {},
  },

  // Line Items
  {
    id: 'lov-li1',
    listCode: 'LINE_ITEMS',
    parentId: null,
    code: 'VEHICLE_COMMUTER_VAN',
    label: 'Vehicle - Commuter Van',
    sortOrder: 0,
    status: 'active',
    attrs: {
      budget_type: 'Initial Budget',
      uom: 'unit',
      unit_cost: 3500,
      gl_number: '504010',
      gl_category: 'Rentals',
      forms: 'TSRF',
      remarks: '',
    },
  },
  {
    id: 'lov-li2',
    listCode: 'LINE_ITEMS',
    parentId: null,
    code: 'FUEL_ALLOWANCE',
    label: 'Fuel Allowance',
    sortOrder: 1,
    status: 'active',
    attrs: {
      budget_type: 'Initial Budget',
      uom: 'lot',
      unit_cost: 2000,
      gl_number: '508010',
      gl_category: 'Transportation/Travel/Delivery Expense',
      forms: 'TSRF',
      remarks: '',
    },
  },
  {
    id: 'lov-li3',
    listCode: 'LINE_ITEMS',
    parentId: null,
    code: 'DRIVER_MEAL_ALLOWANCE',
    label: 'Driver Meal Allowance',
    sortOrder: 2,
    status: 'active',
    attrs: {
      budget_type: 'Initial Budget',
      uom: 'pax',
      unit_cost: 350,
      gl_number: '507010',
      gl_category: 'Meals',
      forms: 'RFCA',
      remarks: '',
    },
  },
];

// ─── Context ──────────────────────────────────────────────────────────────────

interface LovContextValue {
  lists: LovList[];
  syncError: string | null;
  apiAvailable: boolean;
  getList: (code: string) => LovList | undefined;
  getAttributes: (listCode: string) => LovAttribute[];
  getItems: (listCode: string) => LovItem[];
  getActiveItems: (listCode: string) => LovItem[];

  addList: (data: LovListFormData) => Promise<void>;
  updateList: (id: string, updates: Partial<LovList>) => Promise<void>;
  deleteList: (id: string) => Promise<void>;

  addAttribute: (listCode: string, attr: Omit<LovAttribute, 'id' | 'listCode'>) => Promise<void>;
  updateAttribute: (id: string, updates: Partial<LovAttribute>) => Promise<void>;
  deleteAttribute: (id: string) => Promise<void>;

  addItem: (listCode: string, data: LovItemFormData) => Promise<void>;
  importItems: (
    listCode: string,
    items: Array<Pick<LovItem, 'code' | 'label' | 'status' | 'attrs'>>,
  ) => Promise<boolean>;
  updateItem: (id: string, updates: Partial<LovItemFormData>) => Promise<void>;
  deactivateItem: (id: string) => Promise<void>;
  deleteItem: (id: string, permanent?: boolean) => Promise<void>;
}

const LovContext = createContext<LovContextValue | null>(null);

export function LovProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAuth();
  const [lists, setLists] = useState<LovList[]>(SEED_LISTS);
  const [attributes, setAttributes] = useState<LovAttribute[]>(SEED_ATTRIBUTES);
  const [items, setItems] = useState<LovItem[]>(SEED_ITEMS);
  const [apiAvailable, setApiAvailable] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentUser) {
      setApiAvailable(false);
      setSyncError(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const serverLists = await lovRequest<Array<LovList>>('/lists');
        const collections = await Promise.all(
          serverLists.map(async (list) => {
            const [metadata, serverItems] = await Promise.all([
              lovRequest<
                LovList & {
                  attributes: Array<Omit<LovAttribute, 'listCode'> & { options: string[] }>;
                }
              >(`/lists/${encodeURIComponent(list.code)}`),
              lovRequest<Array<Omit<LovItem, 'listCode'> & { attrs: LovItem['attrs'] }>>(
                `/lists/${encodeURIComponent(list.code)}/items`,
              ),
            ]);
            return {
              list: metadata,
              attributes: metadata.attributes.map((attribute) => ({
                ...attribute,
                listCode: list.code,
              })),
              items: serverItems.map((item) => ({ ...item, listCode: list.code })),
            };
          }),
        );
        if (cancelled) return;
        setLists(
          collections.map(({ list }) => ({
            id: list.id,
            code: list.code,
            name: list.name,
            description: list.description,
            isSystem: list.isSystem,
            supportsHierarchy: list.supportsHierarchy,
            status: list.status,
            source: list.source,
          })),
        );
        setAttributes(collections.flatMap(({ attributes: listAttributes }) => listAttributes));
        setItems(collections.flatMap(({ items: listItems }) => listItems));
        setApiAvailable(true);
        setSyncError(null);
      } catch (error) {
        if (!cancelled) {
          setApiAvailable(false);
          setSyncError(
            error instanceof Error
              ? error.message
              : 'Reference data API unavailable; using local seed data.',
          );
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const getList = useCallback((code: string) => lists.find((l) => l.code === code), [lists]);

  const getAttributes = useCallback(
    (listCode: string) =>
      attributes.filter((a) => a.listCode === listCode).sort((a, b) => a.sortOrder - b.sortOrder),
    [attributes],
  );

  const getItems = useCallback(
    (listCode: string) =>
      items.filter((i) => i.listCode === listCode).sort((a, b) => a.sortOrder - b.sortOrder),
    [items],
  );

  const getActiveItems = useCallback(
    (listCode: string) => {
      const now = Date.now();
      return getItems(listCode).filter((item) => {
        if (item.status !== 'active') return false;
        const startsAt = item.effectiveFrom
          ? Date.parse(item.effectiveFrom)
          : Number.NEGATIVE_INFINITY;
        const endsAt = item.effectiveTo ? Date.parse(item.effectiveTo) : Number.POSITIVE_INFINITY;
        return startsAt <= now && endsAt >= now;
      });
    },
    [getItems],
  );

  const request = useCallback(
    async <T,>(path: string, method: string, body?: unknown): Promise<T | null> => {
      try {
        return await lovRequest<T>(path, {
          method,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Reference data request failed.';
        setSyncError(message);
        return null;
      }
    },
    [],
  );

  // ── List CRUD ─────────────────────────────────────────────────────────────

  const addList = useCallback(
    async (data: LovListFormData) => {
      if (apiAvailable) {
        const list = await request<LovList>('/lists', 'POST', data);
        if (!list) return;
        setLists((prev) => [...prev, list]);
        setSyncError(null);
        return;
      }
      const newList: LovList = {
        id: `lov-l-${Date.now()}`,
        code: data.code,
        name: data.name,
        description: data.description,
        isSystem: false,
        supportsHierarchy: data.supportsHierarchy,
        status: 'active',
      };
      setLists((prev) => [...prev, newList]);
    },
    [apiAvailable, request],
  );

  const updateList = useCallback(
    async (id: string, updates: Partial<LovList>) => {
      if (apiAvailable) {
        const list = await request<LovList>(`/lists/${encodeURIComponent(id)}`, 'PUT', updates);
        if (!list) return;
        setLists((prev) => prev.map((current) => (current.id === id ? list : current)));
        setSyncError(null);
        return;
      }
      setLists((prev) => prev.map((l) => (l.id === id ? { ...l, ...updates } : l)));
    },
    [apiAvailable, request],
  );

  const deleteList = useCallback(
    async (id: string) => {
      const listToDelete = lists.find((l) => l.id === id);
      if (apiAvailable) {
        const res = await request(`/lists/${encodeURIComponent(id)}`, 'DELETE');
        if (!res) return;
      }
      setLists((prev) => prev.filter((l) => l.id !== id));
      if (listToDelete) {
        setAttributes((prev) => prev.filter((a) => a.listCode !== listToDelete.code));
        setItems((prev) => prev.filter((i) => i.listCode !== listToDelete.code));
      }
      setSyncError(null);
    },
    [apiAvailable, lists, request],
  );

  // ── Attribute CRUD ────────────────────────────────────────────────────────

  const addAttribute = useCallback(
    async (listCode: string, attr: Omit<LovAttribute, 'id' | 'listCode'>) => {
      if (apiAvailable) {
        const saved = await request<Omit<LovAttribute, 'listCode'>>(
          `/lists/${encodeURIComponent(listCode)}/attributes`,
          'POST',
          attr,
        );
        if (!saved) return;
        setAttributes((prev) => [...prev, { ...saved, listCode }]);
        setSyncError(null);
        return;
      }
      const newAttr: LovAttribute = {
        ...attr,
        id: `lov-a-${Date.now()}`,
        listCode,
      };
      setAttributes((prev) => [...prev, newAttr]);
    },
    [apiAvailable, request],
  );

  const updateAttribute = useCallback(
    async (id: string, updates: Partial<LovAttribute>) => {
      if (apiAvailable) {
        const saved = await request<Omit<LovAttribute, 'listCode'>>(
          `/attributes/${encodeURIComponent(id)}`,
          'PUT',
          updates,
        );
        if (!saved) return;
        setAttributes((prev) =>
          prev.map((attribute) =>
            attribute.id === id ? { ...saved, listCode: attribute.listCode } : attribute,
          ),
        );
        setSyncError(null);
        return;
      }
      setAttributes((prev) => prev.map((a) => (a.id === id ? { ...a, ...updates } : a)));
    },
    [apiAvailable, request],
  );

  const deleteAttribute = useCallback(
    async (id: string) => {
      if (apiAvailable && !(await request(`/attributes/${encodeURIComponent(id)}`, 'DELETE')))
        return;
      setAttributes((prev) => prev.filter((a) => a.id !== id));
      setSyncError(null);
    },
    [apiAvailable, request],
  );

  // ── Item CRUD ─────────────────────────────────────────────────────────────

  const addItem = useCallback(
    async (listCode: string, data: LovItemFormData) => {
      if (apiAvailable) {
        const saved = await request<Omit<LovItem, 'listCode'>>(
          `/lists/${encodeURIComponent(listCode)}/items`,
          'POST',
          data,
        );
        if (!saved) return;
        setItems((prev) => [...prev, { ...saved, listCode }]);
        setSyncError(null);
        return;
      }
      const newItem: LovItem = {
        id: `lov-i-${Date.now()}`,
        listCode,
        parentId: null,
        code: data.code,
        label: data.label,
        sortOrder: 0,
        status: data.status,
        attrs: data.attrs,
        approvalUserId: data.approvalUserId ?? null,
      };
      setItems((prev) => [...prev, newItem]);
    },
    [apiAvailable, request],
  );

  const importItems = useCallback(
    async (
      listCode: string,
      items: Array<Pick<LovItem, 'code' | 'label' | 'status' | 'attrs'>>,
    ) => {
      if (!apiAvailable) {
        setSyncError('CSV import requires the reference data API to be available.');
        return false;
      }
      const result = await request<{
        items: Array<Omit<LovItem, 'listCode'>>;
      }>(`/lists/${encodeURIComponent(listCode)}/items/import`, 'POST', { items });
      if (!result) return false;

      setItems((previous) => {
        const importedByCode = new Map(result.items.map((item) => [item.code, item]));
        const existingCodes = new Set<string>();
        const updated = previous.map((item) => {
          if (item.listCode !== listCode || !importedByCode.has(item.code)) return item;
          existingCodes.add(item.code);
          return { ...importedByCode.get(item.code)!, listCode };
        });
        return [
          ...updated,
          ...result.items
            .filter((item) => !existingCodes.has(item.code))
            .map((item) => ({ ...item, listCode })),
        ];
      });
      setSyncError(null);
      return true;
    },
    [apiAvailable, request],
  );

  const updateItem = useCallback(
    async (id: string, updates: Partial<LovItemFormData>) => {
      if (apiAvailable) {
        const saved = await request<Omit<LovItem, 'listCode'>>(
          `/items/${encodeURIComponent(id)}`,
          'PUT',
          updates,
        );
        if (!saved) return;
        const existing = items.find((item) => item.id === id);
        setItems((prev) =>
          prev.map((item) =>
            item.id === id ? { ...saved, listCode: existing?.listCode ?? item.listCode } : item,
          ),
        );
        setSyncError(null);
        return;
      }
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          return {
            ...item,
            ...(updates.code !== undefined && { code: updates.code }),
            ...(updates.label !== undefined && { label: updates.label }),
            ...(updates.status !== undefined && { status: updates.status }),
            ...(updates.attrs !== undefined && { attrs: updates.attrs }),
            ...(updates.approvalUserId !== undefined && { approvalUserId: updates.approvalUserId }),
          };
        }),
      );
    },
    [apiAvailable, items, request],
  );

  const deactivateItem = useCallback(
    async (id: string) => {
      if (apiAvailable) {
        if (!(await request(`/items/${encodeURIComponent(id)}`, 'DELETE'))) return;
        setItems((prev) =>
          prev.map((item) => (item.id === id ? { ...item, status: 'inactive' } : item)),
        );
        setSyncError(null);
        return;
      }
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'inactive' as LovItemStatus } : item,
        ),
      );
    },
    [apiAvailable, request],
  );

  const deleteItem = useCallback(
    async (id: string, permanent: boolean = true) => {
      if (apiAvailable) {
        const url = permanent
          ? `/items/${encodeURIComponent(id)}?permanent=true`
          : `/items/${encodeURIComponent(id)}`;
        if (!(await request(url, 'DELETE'))) return;
        if (permanent) {
          setItems((prev) => prev.filter((item) => item.id !== id));
        } else {
          setItems((prev) =>
            prev.map((item) => (item.id === id ? { ...item, status: 'inactive' } : item)),
          );
        }
        setSyncError(null);
        return;
      }
      if (permanent) {
        setItems((prev) => prev.filter((item) => item.id !== id));
      } else {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, status: 'inactive' as LovItemStatus } : item,
          ),
        );
      }
    },
    [apiAvailable, request],
  );

  return (
    <LovContext.Provider
      value={{
        lists,
        syncError,
        apiAvailable,
        getList,
        getAttributes,
        getItems,
        getActiveItems,
        addList,
        updateList,
        deleteList,
        addAttribute,
        updateAttribute,
        deleteAttribute,
        addItem,
        importItems,
        updateItem,
        deactivateItem,
        deleteItem,
      }}
    >
      {children}
    </LovContext.Provider>
  );
}

export function useLov(): LovContextValue {
  const ctx = useContext(LovContext);
  if (!ctx) throw new Error('useLov must be used inside LovProvider');
  return ctx;
}

export function useOptionalLov(): LovContextValue | null {
  return useContext(LovContext);
}
