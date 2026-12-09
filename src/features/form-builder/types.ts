export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'time'
  | 'select'
  | 'lookup'
  | 'entity_lookup'
  | 'checkbox'
  | 'notice'
  | 'repeater';

export interface FormField {
  id: string;
  key: string;
  type: FieldType;
  label: string;
  section: string;
  required?: boolean;
  placeholder?: string;
  defaultValue?: FormValue;
  options?: Array<{ value: string; label: string }>;
  dataSource?:
    | { kind: 'lov'; listCode: string }
    | { kind: 'entity'; entity: 'vehicles'; valueField: 'id'; labelField: 'plateNumber' }
    | { kind: 'entity'; entity: 'drivers'; valueField: 'id'; labelField: 'name' };
  content?: string;
  width?: 'full' | 'half';
  rules?: import('./rules').FieldRule[];
  visibility?: import('./rules').VisibilityCondition;
  rowFields?: FormField[];
  minRows?: number;
  maxRows?: number;
  meta?: { reportable?: boolean; pii?: boolean };
}

export interface FormSection {
  id: string;
  title: string;
  description?: string;
  rules?: Array<Pick<import('./rules').FieldRule, 'when' | 'show'>>;
  visibility?: import('./rules').VisibilityCondition;
  fields: FormField[];
}

export interface FormDefinition {
  key: string;
  name: string;
  version: number;
  versionName?: string;
  status: 'draft' | 'published' | 'archived';
  sections: FormSection[];
}

export type SystemStatusCategory =
  | 'draft'
  | 'in_review'
  | 'returned'
  | 'approved'
  | 'in_progress'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export type StageFieldPermission = 'edit' | 'read' | 'hidden';

export interface WorkflowStage {
  id: string;
  label: string;
  statusCategory: SystemStatusCategory;
  fieldPermissions?: Record<string, Record<string, StageFieldPermission>>;
}

export interface WorkflowTransition {
  from: string;
  to: string;
  roles: string[];
  requiredFields?: string[];
  reasonRequired?: boolean;
  action?: string;
}

export interface FormWorkflow {
  initialStage: string;
  stages: WorkflowStage[];
  transitions: WorkflowTransition[];
  cutoff: {
    time: string;
    timezone: string;
    latePolicy: 'flag' | 'flag_and_exception_approval';
    exceptionStage?: string;
  };
}

export type FormValue = string | number | boolean | FormValues[] | undefined;
export type FormValues = Record<string, FormValue>;

export interface FormDirectoryItem {
  id: string;
  key: string;
  name: string;
  createdAt?: string;
  updatedAt?: string;
  versionCount: number;
  publishedVersion: number | null;
  publishedVersionName: string | null;
  hasDraft: boolean;
  latestVersion: number;
}
