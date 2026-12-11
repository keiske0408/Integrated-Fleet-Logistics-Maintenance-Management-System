import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  FolderKanban,
  PanelLeft,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useActivityLog } from '@/features/activity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { parsePinBudgetCsv, serializePinBudgetCsv } from './pinBudgetCsv';
import {
  BUDGET_TYPE_PRESETS,
  FORMS_PRESETS,
  GL_CATEGORY_PRESETS,
  UOM_PRESETS,
  type PinBudgetItem,
  type PinBudgetItemFormData,
  type PinFormData,
  type PinStatus,
  type ProjectPin,
} from './pinTypes';
import {
  calculateBudgetItemTotal,
  calculateDraftItemsTotal,
  calculatePinTotalBudget,
  emptyBudgetItemForm,
  formatCurrency,
  suggestNextBudgetId,
} from './pinUtils';

interface PinManagementPanelProps {
  onPinCountChange?: (count: number) => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

type PinFieldErrors = Partial<
  Record<'projectName' | 'pinNumber' | 'pendingDraft' | 'form', string>
>;
type BudgetItemFieldErrors = Partial<
  Record<'budgetType' | 'budgetId' | 'description' | 'quantity' | 'noOfDays' | 'form', string>
>;

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400 mt-1">
      {message}
    </p>
  );
}

function inputErrorClass(error?: string): string {
  return error ? 'border-red-500 focus-visible:ring-red-500' : '';
}

function validateBudgetItemFields(
  item: PinBudgetItemFormData,
  existingBudgetIds: string[],
): BudgetItemFieldErrors {
  const errors: BudgetItemFieldErrors = {};
  const budgetType = item.budgetType.trim();
  const budgetId = item.budgetId.trim();
  const description = item.description.trim();

  if (!budgetType) {
    errors.budgetType = 'Budget Type is required.';
  }
  if (!budgetId) {
    errors.budgetId = 'Budget ID is required.';
  } else if (existingBudgetIds.some((id) => id.trim().toLowerCase() === budgetId.toLowerCase())) {
    errors.budgetId = `Budget ID "${budgetId}" is already added to this PIN.`;
  }
  if (!description) {
    errors.description = 'Items / Description is required.';
  }
  if (!Number.isFinite(item.quantity) || item.quantity < 0) {
    errors.quantity = 'Quantity must be 0 or greater.';
  }
  if (!Number.isFinite(item.noOfDays) || item.noOfDays < 0) {
    errors.noOfDays = 'No. of Days must be 0 or greater.';
  }
  return errors;
}

function StatusBadge({ status }: { status: PinStatus }) {
  const active = status === 'active';
  return (
    <Badge
      variant={active ? 'default' : 'secondary'}
      className={
        active
          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold'
          : 'bg-muted text-muted-foreground border border-border'
      }
    >
      {active ? '● Active' : '○ Inactive'}
    </Badge>
  );
}

function BudgetDatalists() {
  return (
    <>
      <datalist id="pin-budget-type-options">
        {BUDGET_TYPE_PRESETS.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      <datalist id="pin-uom-options">
        {UOM_PRESETS.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      <datalist id="pin-gl-category-options">
        {GL_CATEGORY_PRESETS.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      <datalist id="pin-forms-options">
        {FORMS_PRESETS.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
    </>
  );
}

export function PinManagementPanel({
  onPinCountChange,
  sidebarCollapsed,
  onToggleSidebar,
}: PinManagementPanelProps) {
  const { addLog } = useActivityLog();
  const { success: toastSuccess, error: toastError } = useToast();

  const [pins, setPins] = useState<ProjectPin[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  // Directory filters & pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PinStatus>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [confirmDeletePinId, setConfirmDeletePinId] = useState<string | null>(null);

  // Detail BOQ filters & pagination
  const [itemSearch, setItemSearch] = useState('');
  const [formsFilter, setFormsFilter] = useState<string>('ALL');
  const [budgetTypeFilter, setBudgetTypeFilter] = useState<string>('ALL');
  const [boqPage, setBoqPage] = useState(1);
  const [boqPerPage, setBoqPerPage] = useState(25);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);

  // CSV Import/Export
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<Array<{ row: number; message: string }>>([]);

  // PIN Create / Edit Modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [savingPin, setSavingPin] = useState(false);
  const [pinForm, setPinForm] = useState<PinFormData>({
    pinNumber: '',
    projectName: '',
    poNumber: '',
    projectDuration: '',
    status: 'active',
    items: [],
  });
  const [draftItem, setDraftItem] = useState<PinBudgetItemFormData>(() => emptyBudgetItemForm([]));
  const [draftBudgetIdTouched, setDraftBudgetIdTouched] = useState(false);
  const [pinErrors, setPinErrors] = useState<PinFieldErrors>({});
  const [draftItemErrors, setDraftItemErrors] = useState<BudgetItemFieldErrors>({});

  // Single Item Add / Edit Modal (in BOQ Detail View)
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [itemForm, setItemForm] = useState<PinBudgetItemFormData>(() => emptyBudgetItemForm([]));
  const [itemBudgetIdTouched, setItemBudgetIdTouched] = useState(false);
  const [itemErrors, setItemErrors] = useState<BudgetItemFieldErrors>({});

  // Delete confirmation modal for PIN
  const [pinToDelete, setPinToDelete] = useState<ProjectPin | null>(null);
  const [deletingPin, setDeletingPin] = useState(false);

  const loadPins = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiFetch('/api/pins?includeItems=true');
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? 'Failed to load Project PINs.');
      }
      const loaded = Array.isArray(result) ? (result as ProjectPin[]) : [];
      setPins(loaded);
      onPinCountChange?.(loaded.length);
      setSyncError(null);
    } catch (error) {
      setSyncError(
        error instanceof Error ? error.message : 'Unable to load Project PINs from server.',
      );
    } finally {
      setLoading(false);
    }
  }, [onPinCountChange]);

  useEffect(() => {
    void loadPins();
  }, [loadPins]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter]);

  useEffect(() => {
    setBoqPage(1);
  }, [selectedPinId, itemSearch, formsFilter, budgetTypeFilter]);

  const selectedPin = useMemo(
    () => pins.find((pin) => pin.id === selectedPinId) ?? null,
    [pins, selectedPinId],
  );

  const activePinCount = useMemo(
    () => pins.filter((pin) => pin.status === 'active').length,
    [pins],
  );

  const combinedActiveBudget = useMemo(
    () =>
      calculatePinTotalBudget(
        pins
          .filter((pin) => pin.status === 'active')
          .map((pin) => ({ totalCost: pin.totalBudget })),
      ),
    [pins],
  );

  // ── Directory Filtering & Pagination ──────────────────────────────────────

  const filteredPins = useMemo(() => {
    return pins.filter((pin) => {
      if (statusFilter !== 'all' && pin.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        pin.pinNumber.toLowerCase().includes(q) ||
        pin.projectName.toLowerCase().includes(q) ||
        pin.poNumber.toLowerCase().includes(q) ||
        pin.projectDuration.toLowerCase().includes(q)
      );
    });
  }, [pins, search, statusFilter]);

  const safePinPage = Math.min(
    Math.max(1, currentPage),
    Math.max(1, Math.ceil(filteredPins.length / itemsPerPage)),
  );
  const paginatedPins = useMemo(() => {
    const start = (safePinPage - 1) * itemsPerPage;
    return filteredPins.slice(start, start + itemsPerPage);
  }, [filteredPins, safePinPage, itemsPerPage]);

  // ── BOQ Detail Filtering & Pagination ─────────────────────────────────────

  const selectedPinItems = useMemo(() => selectedPin?.items ?? [], [selectedPin]);

  const availableForms = useMemo(() => {
    const set = new Set<string>();
    selectedPinItems.forEach((item) => {
      const code = item.forms.trim().toUpperCase();
      if (code) set.add(code);
    });
    return Array.from(set).sort();
  }, [selectedPinItems]);

  const availableBudgetTypes = useMemo(() => {
    const set = new Set<string>();
    selectedPinItems.forEach((item) => {
      if (item.budgetType.trim()) set.add(item.budgetType.trim());
    });
    return Array.from(set).sort();
  }, [selectedPinItems]);

  const filteredBoqItems = useMemo(() => {
    return selectedPinItems.filter((item) => {
      if (formsFilter !== 'ALL' && item.forms.trim().toUpperCase() !== formsFilter) {
        return false;
      }
      if (budgetTypeFilter !== 'ALL' && item.budgetType.trim() !== budgetTypeFilter) {
        return false;
      }
      if (!itemSearch.trim()) return true;
      const q = itemSearch.trim().toLowerCase();
      return (
        item.budgetId.toLowerCase().includes(q) ||
        item.budgetType.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.remarks.toLowerCase().includes(q) ||
        item.glNumber.toLowerCase().includes(q) ||
        item.glCategory.toLowerCase().includes(q) ||
        item.forms.toLowerCase().includes(q)
      );
    });
  }, [selectedPinItems, formsFilter, budgetTypeFilter, itemSearch]);

  const filteredBoqSubtotal = useMemo(
    () => calculatePinTotalBudget(filteredBoqItems),
    [filteredBoqItems],
  );

  const tsrfSubtotal = useMemo(
    () =>
      calculatePinTotalBudget(
        selectedPinItems.filter((item) => item.forms.trim().toUpperCase() === 'TSRF'),
      ),
    [selectedPinItems],
  );

  const safeBoqPage = Math.min(
    Math.max(1, boqPage),
    Math.max(1, Math.ceil(filteredBoqItems.length / boqPerPage)),
  );
  const paginatedBoqItems = useMemo(() => {
    const start = (safeBoqPage - 1) * boqPerPage;
    return filteredBoqItems.slice(start, start + boqPerPage);
  }, [filteredBoqItems, safeBoqPage, boqPerPage]);

  // ── PIN Create / Edit Modal Handlers ──────────────────────────────────────

  const openCreatePin = () => {
    setEditingPinId(null);
    setPinForm({
      pinNumber: '',
      projectName: '',
      poNumber: '',
      projectDuration: '',
      status: 'active',
      items: [],
    });
    setDraftItem(emptyBudgetItemForm([]));
    setDraftBudgetIdTouched(false);
    setPinErrors({});
    setDraftItemErrors({});
    setPinModalOpen(true);
  };

  const openEditPin = (pin: ProjectPin) => {
    const existingItems: PinBudgetItemFormData[] = (pin.items ?? []).map((item) => ({
      budgetId: item.budgetId,
      budgetType: item.budgetType,
      description: item.description,
      quantity: item.quantity,
      uom: item.uom,
      noOfDays: item.noOfDays,
      unitCost: item.unitCost,
      remarks: item.remarks,
      glNumber: item.glNumber,
      glCategory: item.glCategory,
      forms: item.forms,
    }));
    setEditingPinId(pin.id);
    setPinForm({
      pinNumber: pin.pinNumber,
      projectName: pin.projectName,
      poNumber: pin.poNumber,
      projectDuration: pin.projectDuration,
      status: pin.status,
      items: existingItems,
    });
    setDraftItem(emptyBudgetItemForm(existingItems.map((i) => i.budgetId)));
    setDraftBudgetIdTouched(false);
    setPinErrors({});
    setDraftItemErrors({});
    setPinModalOpen(true);
  };

  const addDraftLineItem = () => {
    const errors = validateBudgetItemFields(
      draftItem,
      pinForm.items.map((item) => item.budgetId),
    );
    if (Object.keys(errors).length > 0) {
      setDraftItemErrors(errors);
      return;
    }

    const budgetId = draftItem.budgetId.trim();
    const budgetType = draftItem.budgetType.trim();
    const description = draftItem.description.trim();

    const nextItems = [...pinForm.items, { ...draftItem, budgetId, budgetType, description }];
    setPinForm((prev) => ({ ...prev, items: nextItems }));
    setDraftItem(
      emptyBudgetItemForm(
        nextItems.map((i) => i.budgetId),
        budgetType,
      ),
    );
    setDraftBudgetIdTouched(false);
    setDraftItemErrors({});
    setPinErrors((prev) => ({ ...prev, pendingDraft: undefined }));
  };

  const updateDraftRowNumber = (
    index: number,
    field: 'quantity' | 'noOfDays' | 'unitCost',
    value: number,
  ) => {
    const safeValue = Number.isFinite(value) ? value : 0;
    if ((field === 'quantity' || field === 'noOfDays') && safeValue < 0) return;
    setPinForm((prev) => ({
      ...prev,
      items: prev.items.map((item, idx) =>
        idx === index ? { ...item, [field]: safeValue } : item,
      ),
    }));
  };

  const removeDraftRow = (index: number) => {
    setPinForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index),
    }));
  };

  const draftTotalBudget = useMemo(() => calculateDraftItemsTotal(pinForm.items), [pinForm.items]);

  const handleSavePin = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: PinFieldErrors = {};
    if (!pinForm.projectName.trim()) {
      nextErrors.projectName = 'Project Name is required.';
    }
    if (!pinForm.pinNumber.trim()) {
      nextErrors.pinNumber = 'Pin Number is required.';
    }
    if (draftItem.description.trim()) {
      nextErrors.pendingDraft =
        'Click "+ Add Item to PIN" to include your pending line item, or clear Items / Description.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setPinErrors(nextErrors);
      return;
    }

    setPinErrors({});
    setSavingPin(true);
    try {
      const endpoint = editingPinId ? `/api/pins/${encodeURIComponent(editingPinId)}` : '/api/pins';
      const method = editingPinId ? 'PUT' : 'POST';
      const response = await apiFetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pinForm),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? 'Failed to save Project PIN.');
      }

      const savedPin = result as ProjectPin;
      setPins((prev) => {
        const next = editingPinId
          ? prev.map((p) => (p.id === savedPin.id ? savedPin : p))
          : [savedPin, ...prev];
        onPinCountChange?.(next.length);
        return next;
      });
      addLog({
        module: 'Reference Data',
        action: editingPinId ? 'Updated' : 'Created',
        subject: `PIN: ${savedPin.pinNumber}`,
        description: `${editingPinId ? 'Updated' : 'Created'} Project PIN ${savedPin.pinNumber} (${savedPin.projectName}) with Total Budget ₱${formatCurrency(savedPin.totalBudget)}.`,
        severity: 'success',
        user: 'Admin',
      });
      toastSuccess(
        editingPinId
          ? `PIN "${savedPin.pinNumber}" updated.`
          : `PIN "${savedPin.pinNumber}" created.`,
      );
      setPinModalOpen(false);
      if (!editingPinId) {
        setSelectedPinId(savedPin.id);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save Project PIN.';
      if (/unique|already exists|pin number/i.test(message)) {
        setPinErrors({ pinNumber: message });
      } else {
        setPinErrors({ form: message });
      }
    } finally {
      setSavingPin(false);
    }
  };

  const handleDeletePin = async (pin: ProjectPin, permanent = true) => {
    setDeletingPin(true);
    try {
      const response = await apiFetch(
        `/api/pins/${encodeURIComponent(pin.id)}${permanent ? '?permanent=true' : ''}`,
        { method: 'DELETE' },
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? 'Failed to delete Project PIN.');
      }

      setPins((prev) => {
        const next = permanent
          ? prev.filter((p) => p.id !== pin.id)
          : prev.map((p) => (p.id === pin.id ? (result as ProjectPin) : p));
        onPinCountChange?.(next.length);
        return next;
      });
      if (selectedPinId === pin.id && permanent) {
        setSelectedPinId(null);
      }
      setConfirmDeletePinId(null);
      setPinToDelete(null);
      toastSuccess(`PIN "${pin.pinNumber}" deleted.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Unable to delete Project PIN.');
    } finally {
      setDeletingPin(false);
    }
  };

  // ── Single Budget Item Modal Handlers ─────────────────────────────────────

  const openAddBudgetItem = () => {
    if (!selectedPin) return;
    const existingIds = (selectedPin.items ?? []).map((i) => i.budgetId);
    setEditingItemId(null);
    setItemForm(emptyBudgetItemForm(existingIds));
    setItemBudgetIdTouched(false);
    setItemErrors({});
    setItemModalOpen(true);
  };

  const openEditBudgetItem = (item: PinBudgetItem) => {
    setEditingItemId(item.id);
    setItemForm({
      budgetId: item.budgetId,
      budgetType: item.budgetType,
      description: item.description,
      quantity: item.quantity,
      uom: item.uom,
      noOfDays: item.noOfDays,
      unitCost: item.unitCost,
      remarks: item.remarks,
      glNumber: item.glNumber,
      glCategory: item.glCategory,
      forms: item.forms,
    });
    setItemBudgetIdTouched(true);
    setItemErrors({});
    setItemModalOpen(true);
  };

  const handleSaveBudgetItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPin) return;
    const otherBudgetIds = (selectedPin.items ?? [])
      .filter((item) => item.id !== editingItemId)
      .map((item) => item.budgetId);
    const errors = validateBudgetItemFields(itemForm, otherBudgetIds);
    if (Object.keys(errors).length > 0) {
      setItemErrors(errors);
      return;
    }

    setItemErrors({});
    setSavingItem(true);
    try {
      const endpoint = editingItemId
        ? `/api/pins/${encodeURIComponent(selectedPin.id)}/items/${encodeURIComponent(editingItemId)}`
        : `/api/pins/${encodeURIComponent(selectedPin.id)}/items`;
      const method = editingItemId ? 'PUT' : 'POST';
      const response = await apiFetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(itemForm),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? 'Failed to save budget item.');
      }

      const { item: savedItem, totalBudget } = result as {
        item: PinBudgetItem;
        totalBudget: number;
      };
      setPins((prev) =>
        prev.map((pin) => {
          if (pin.id !== selectedPin.id) return pin;
          const currentItems = pin.items ?? [];
          const nextItems = editingItemId
            ? currentItems.map((i) => (i.id === savedItem.id ? savedItem : i))
            : [...currentItems, savedItem];
          return {
            ...pin,
            items: nextItems,
            totalBudget,
            itemCount: nextItems.length,
            tsrfItemCount: nextItems.filter((i) => i.forms.trim().toUpperCase() === 'TSRF').length,
          };
        }),
      );
      toastSuccess(
        editingItemId
          ? `Budget item "${savedItem.budgetId}" updated.`
          : `Budget item "${savedItem.budgetId}" added.`,
      );
      setItemModalOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save budget item.';
      if (/unique|already exists|budget id/i.test(message)) {
        setItemErrors({ budgetId: message });
      } else {
        setItemErrors({ form: message });
      }
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteBudgetItem = async (item: PinBudgetItem) => {
    if (!selectedPin) return;
    try {
      const response = await apiFetch(
        `/api/pins/${encodeURIComponent(selectedPin.id)}/items/${encodeURIComponent(item.id)}`,
        { method: 'DELETE' },
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? 'Failed to delete budget item.');
      }
      const { totalBudget } = result as { id: string; totalBudget: number };
      setPins((prev) =>
        prev.map((pin) => {
          if (pin.id !== selectedPin.id) return pin;
          const nextItems = (pin.items ?? []).filter((i) => i.id !== item.id);
          return {
            ...pin,
            items: nextItems,
            totalBudget,
            itemCount: nextItems.length,
            tsrfItemCount: nextItems.filter((i) => i.forms.trim().toUpperCase() === 'TSRF').length,
          };
        }),
      );
      setConfirmDeleteItemId(null);
      toastSuccess(`Budget item "${item.budgetId}" removed.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Unable to delete budget item.');
    }
  };

  // ── CSV Export / Import Handlers ──────────────────────────────────────────

  const exportPinBoqCsv = () => {
    if (!selectedPin) return;
    const csv = serializePinBudgetCsv(filteredBoqItems);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${selectedPin.pinNumber.replace(/[^a-z0-9_-]+/gi, '_')}_boq.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toastSuccess('Exported PIN budget items to CSV.');
  };

  const importPinBoqCsv = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || !selectedPin) return;

    setIsImporting(true);
    setImportErrors([]);
    try {
      const parsed = parsePinBudgetCsv(await file.text());
      if (parsed.errors.length > 0) {
        setImportErrors(parsed.errors);
        toastError(`CSV import found ${parsed.errors.length} error(s). No items were imported.`);
        return;
      }

      const response = await apiFetch(
        `/api/pins/${encodeURIComponent(selectedPin.id)}/items/import`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: parsed.rows }),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? 'CSV import failed.');
      }

      const { items: nextItems, totalBudget } = result as {
        imported: number;
        items: PinBudgetItem[];
        totalBudget: number;
      };
      setPins((prev) =>
        prev.map((pin) =>
          pin.id === selectedPin.id
            ? {
                ...pin,
                items: nextItems,
                totalBudget,
                itemCount: nextItems.length,
                tsrfItemCount: nextItems.filter((i) => i.forms.trim().toUpperCase() === 'TSRF')
                  .length,
              }
            : pin,
        ),
      );
      toastSuccess(`Imported ${parsed.rows.length} budget item(s).`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Unable to import CSV.');
    } finally {
      setIsImporting(false);
    }
  };

  // Live preview of Total Cost & new PIN Total Budget inside Single Item Modal
  const itemModalLineTotal = calculateBudgetItemTotal(
    itemForm.quantity,
    itemForm.noOfDays,
    itemForm.unitCost,
  );
  const itemModalProjectedPinTotal = useMemo(() => {
    if (!selectedPin) return itemModalLineTotal;
    const otherItems = (selectedPin.items ?? []).filter((i) => i.id !== editingItemId);
    return calculatePinTotalBudget([...otherItems, { totalCost: itemModalLineTotal }]);
  }, [selectedPin, editingItemId, itemModalLineTotal]);

  const draftLineTotal = calculateBudgetItemTotal(
    draftItem.quantity,
    draftItem.noOfDays,
    draftItem.unitCost,
  );

  // ── Render: BOQ Detail Workspace ──────────────────────────────────────────

  if (selectedPin) {
    return (
      <div className="space-y-4">
        <BudgetDatalists />

        {syncError && (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {syncError}
          </p>
        )}

        {importErrors.length > 0 && (
          <section
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            <p>CSV import was not applied. Fix these rows and try again:</p>
            <ul className="mt-1 list-inside list-disc">
              {importErrors.slice(0, 10).map((err, index) => (
                <li key={`${err.row}-${index}`}>
                  Row {err.row}: {err.message}
                </li>
              ))}
            </ul>
            {importErrors.length > 10 && <p>And {importErrors.length - 10} more error(s).</p>}
          </section>
        )}

        {/* Project Details Header Card */}
        <div className="p-4 rounded-2xl border border-border/70 bg-card/60 backdrop-blur-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={onToggleSidebar}
                className="hidden lg:flex p-1.5 h-8 w-8 text-muted-foreground hover:text-foreground"
                title={sidebarCollapsed ? 'Show catalog sidebar' : 'Hide catalog sidebar'}
              >
                {sidebarCollapsed ? (
                  <PanelLeft className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedPinId(null);
                  setImportErrors([]);
                  setItemSearch('');
                  setFormsFilter('ALL');
                  setBudgetTypeFilter('ALL');
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Project PINs
              </Button>
              <StatusBadge status={selectedPin.status} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openEditPin(selectedPin)}
                className="h-8 gap-1.5 text-xs"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit PIN Details
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={exportPinBoqCsv}
                className="h-8 gap-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={importPinBoqCsv}
                aria-label="Import PIN budget items CSV"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => csvInputRef.current?.click()}
                disabled={isImporting}
                className="h-8 gap-1.5 text-xs"
              >
                <Upload className="h-3.5 w-3.5" />
                {isImporting ? 'Importing...' : 'Import CSV'}
              </Button>
              <Button size="sm" onClick={openAddBudgetItem} className="h-8 gap-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Budget Item
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 pt-1">
            <div className="xl:col-span-2 rounded-xl border border-border/60 bg-background/60 p-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Project Name
              </span>
              <p className="text-sm font-bold text-foreground mt-0.5 break-words">
                {selectedPin.projectName}
              </p>
              <p className="text-xs font-mono text-primary mt-1">{selectedPin.pinNumber}</p>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/60 p-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                PO Number & Duration
              </span>
              <p className="text-xs font-medium text-foreground mt-1">
                PO: <span className="font-mono">{selectedPin.poNumber || '—'}</span>
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Duration: {selectedPin.projectDuration || '—'}
              </p>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/60 p-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                TSRF Budget Allocation
              </span>
              <p className="text-base font-bold font-mono text-foreground mt-0.5">
                ₱{formatCurrency(tsrfSubtotal)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {selectedPin.tsrfItemCount} TSRF line item
                {selectedPin.tsrfItemCount === 1 ? '' : 's'}
              </p>
            </div>

            <div className="rounded-xl border border-primary/40 bg-primary/10 p-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                Total Budget (Auto)
              </span>
              <p className="text-lg font-extrabold font-mono text-foreground mt-0.5">
                ₱{formatCurrency(selectedPin.totalBudget)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {selectedPinItems.length} line item{selectedPinItems.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>
        </div>

        {/* BOQ Filter Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search Budget ID, description, GL, remarks..."
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                className="pl-8 h-9 text-xs"
              />
              {itemSearch && (
                <button
                  type="button"
                  onClick={() => setItemSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-muted/40 border border-border/50">
              <button
                type="button"
                onClick={() => setFormsFilter('ALL')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  formsFilter === 'ALL'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All Forms
              </button>
              <button
                type="button"
                onClick={() => setFormsFilter('TSRF')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  formsFilter === 'TSRF'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                TSRF ({selectedPin.tsrfItemCount})
              </button>
              {availableForms
                .filter((f) => f !== 'TSRF')
                .map((formCode) => (
                  <button
                    key={formCode}
                    type="button"
                    onClick={() => setFormsFilter(formCode)}
                    className={`px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                      formsFilter === formCode
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {formCode}
                  </button>
                ))}
            </div>

            <select
              value={budgetTypeFilter}
              onChange={(e) => setBudgetTypeFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground focus:ring-1 focus:ring-primary"
            >
              <option value="ALL">All Budget Types</option>
              {availableBudgetTypes.map((bt) => (
                <option key={bt} value={bt}>
                  {bt}
                </option>
              ))}
            </select>
          </div>

          <span className="text-xs text-muted-foreground">
            Showing <strong>{filteredBoqItems.length}</strong> of {selectedPinItems.length} items
          </span>
        </div>

        {/* 12-Column BOQ Table */}
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full caption-bottom text-xs">
              <thead className="bg-muted/50 border-b border-border">
                <tr>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    Budget ID
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    Budget Type
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider min-w-[200px]">
                    Items/Description
                  </th>
                  <th className="h-9 px-3 text-right font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    Quantity
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    UOM
                  </th>
                  <th className="h-9 px-3 text-right font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    No. of Days
                  </th>
                  <th className="h-9 px-3 text-right font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    Unit Cost
                  </th>
                  <th className="h-9 px-3 text-right font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    Total Cost
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider min-w-[160px]">
                    Remarks
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    GL Number
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider min-w-[160px]">
                    GL Category
                  </th>
                  <th className="h-9 px-3 text-left font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    FORMS
                  </th>
                  <th className="h-9 px-3 text-right font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredBoqItems.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="text-center text-muted-foreground py-10 text-sm">
                      No budget items match your filter. Click &ldquo;Add Budget Item&rdquo; or
                      import a CSV.
                    </td>
                  </tr>
                ) : (
                  paginatedBoqItems.map((item) => {
                    const isNegative = item.totalCost < 0 || item.unitCost < 0;
                    const isTsrf = item.forms.trim().toUpperCase() === 'TSRF';
                    return (
                      <tr
                        key={item.id}
                        className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors"
                      >
                        <td className="px-3 py-2.5 font-mono font-semibold text-foreground whitespace-nowrap">
                          {item.budgetId}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                          {item.budgetType}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-foreground">
                          {item.description}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-foreground">
                          {item.quantity}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                          {item.uom || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-foreground">
                          {item.noOfDays}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono whitespace-nowrap ${
                            item.unitCost < 0
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-foreground'
                          }`}
                        >
                          {formatCurrency(item.unitCost)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                            isNegative ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'
                          }`}
                        >
                          {formatCurrency(item.totalCost)}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{item.remarks || '—'}</td>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                          {item.glNumber || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {item.glCategory || '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {item.forms ? (
                            <Badge
                              variant={isTsrf ? 'default' : 'outline'}
                              className={
                                isTsrf
                                  ? 'bg-primary/15 text-primary border border-primary/30 font-mono text-[10px]'
                                  : 'font-mono text-[10px]'
                              }
                            >
                              {item.forms}
                            </Badge>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditBudgetItem(item)}
                              className="p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                              title="Edit budget item"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {confirmDeleteItemId === item.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteBudgetItem(item)}
                                  className="p-1.5 rounded-md text-destructive hover:bg-destructive/10 transition-colors"
                                  title="Confirm delete"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteItemId(null)}
                                  className="p-1.5 rounded-md text-muted-foreground hover:bg-accent transition-colors"
                                  title="Cancel"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteItemId(item.id)}
                                className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                                title="Delete budget item"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {selectedPinItems.length > 0 && (
                <tfoot className="bg-muted/40 border-t border-border font-semibold">
                  {(formsFilter !== 'ALL' || budgetTypeFilter !== 'ALL' || itemSearch.trim()) && (
                    <tr>
                      <td colSpan={7} className="px-3 py-2 text-right text-muted-foreground">
                        Filtered Subtotal:
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-foreground whitespace-nowrap">
                        ₱{formatCurrency(filteredBoqSubtotal)}
                      </td>
                      <td colSpan={5} />
                    </tr>
                  )}
                  <tr>
                    <td colSpan={7} className="px-3 py-2.5 text-right text-foreground">
                      Total PIN Budget:
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-sm font-extrabold text-primary whitespace-nowrap">
                      ₱{formatCurrency(selectedPin.totalBudget)}
                    </td>
                    <td colSpan={5} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="border-t border-border px-3 py-1 bg-card/60">
            <Pagination
              currentPage={safeBoqPage}
              totalItems={filteredBoqItems.length}
              itemsPerPage={boqPerPage}
              onPageChange={setBoqPage}
              onItemsPerPageChange={(size) => {
                setBoqPerPage(size);
                setBoqPage(1);
              }}
              itemsPerPageOptions={[10, 25, 50, 100]}
            />
          </div>
        </div>

        {/* Single Budget Item Add/Edit Modal */}
        <Dialog
          open={itemModalOpen}
          onOpenChange={(isOpen) => !isOpen && !savingItem && setItemModalOpen(false)}
          className="max-w-2xl"
          showCloseButton={false}
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-bold text-foreground">
                {editingItemId ? 'Edit Budget Line Item' : 'Add Budget Line Item'}
              </h3>
              <p className="text-xs text-muted-foreground">
                PIN: <span className="font-mono font-semibold">{selectedPin.pinNumber}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form noValidate onSubmit={handleSaveBudgetItem} className="space-y-4">
            {itemErrors.form && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {itemErrors.form}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="item-budget-type">
                  Budget Type <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="item-budget-type"
                  list="pin-budget-type-options"
                  value={itemForm.budgetType}
                  aria-invalid={Boolean(itemErrors.budgetType)}
                  className={inputErrorClass(itemErrors.budgetType)}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setItemErrors((prev) => ({ ...prev, budgetType: undefined, form: undefined }));
                    setItemForm((prev) => ({
                      ...prev,
                      budgetType: nextType,
                      ...(!editingItemId && !itemBudgetIdTouched
                        ? {
                            budgetId: suggestNextBudgetId(
                              (selectedPin.items ?? []).map((i) => i.budgetId),
                              nextType,
                            ),
                          }
                        : {}),
                    }));
                  }}
                  placeholder="Initial Budget"
                  required
                />
                <FieldError message={itemErrors.budgetType} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-budget-id">
                  Budget ID <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="item-budget-id"
                  value={itemForm.budgetId}
                  aria-invalid={Boolean(itemErrors.budgetId)}
                  className={inputErrorClass(itemErrors.budgetId)}
                  onChange={(e) => {
                    setItemBudgetIdTouched(true);
                    setItemErrors((prev) => ({ ...prev, budgetId: undefined, form: undefined }));
                    setItemForm((prev) => ({ ...prev, budgetId: e.target.value }));
                  }}
                  placeholder="BUDGET01"
                  required
                />
                <FieldError message={itemErrors.budgetId} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-description">
                Items / Description <span className="text-red-500">*</span>
              </Label>
              <Input
                id="item-description"
                value={itemForm.description}
                aria-invalid={Boolean(itemErrors.description)}
                className={inputErrorClass(itemErrors.description)}
                onChange={(e) => {
                  setItemErrors((prev) => ({ ...prev, description: undefined, form: undefined }));
                  setItemForm((prev) => ({ ...prev, description: e.target.value }));
                }}
                placeholder="e.g. Vehicle - Commuter Van"
                required
              />
              <FieldError message={itemErrors.description} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="item-quantity">
                  Quantity <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="item-quantity"
                  type="number"
                  step="any"
                  min={0}
                  value={itemForm.quantity}
                  aria-invalid={Boolean(itemErrors.quantity)}
                  className={inputErrorClass(itemErrors.quantity)}
                  onChange={(e) => {
                    setItemErrors((prev) => ({ ...prev, quantity: undefined, form: undefined }));
                    setItemForm((prev) => ({
                      ...prev,
                      quantity: Number(e.target.value || 0),
                    }));
                  }}
                  required
                />
                <FieldError message={itemErrors.quantity} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-uom">UOM</Label>
                <Input
                  id="item-uom"
                  list="pin-uom-options"
                  value={itemForm.uom}
                  onChange={(e) => setItemForm((prev) => ({ ...prev, uom: e.target.value }))}
                  placeholder="unit / pax / lot"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-days">
                  No. of Days <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="item-days"
                  type="number"
                  step="any"
                  min={0}
                  value={itemForm.noOfDays}
                  aria-invalid={Boolean(itemErrors.noOfDays)}
                  className={inputErrorClass(itemErrors.noOfDays)}
                  onChange={(e) => {
                    setItemErrors((prev) => ({ ...prev, noOfDays: undefined, form: undefined }));
                    setItemForm((prev) => ({
                      ...prev,
                      noOfDays: Number(e.target.value || 0),
                    }));
                  }}
                  required
                />
                <FieldError message={itemErrors.noOfDays} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-unit-cost">
                  Unit Cost <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="item-unit-cost"
                  type="number"
                  step="any"
                  value={itemForm.unitCost}
                  onChange={(e) =>
                    setItemForm((prev) => ({
                      ...prev,
                      unitCost: Number(e.target.value || 0),
                    }))
                  }
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="item-gl-number">GL Number</Label>
                <Input
                  id="item-gl-number"
                  value={itemForm.glNumber}
                  onChange={(e) => setItemForm((prev) => ({ ...prev, glNumber: e.target.value }))}
                  placeholder="e.g. 504010"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-gl-category">GL Category</Label>
                <Input
                  id="item-gl-category"
                  list="pin-gl-category-options"
                  value={itemForm.glCategory}
                  onChange={(e) => setItemForm((prev) => ({ ...prev, glCategory: e.target.value }))}
                  placeholder="e.g. Rentals"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-forms">FORMS</Label>
                <Input
                  id="item-forms"
                  list="pin-forms-options"
                  value={itemForm.forms}
                  onChange={(e) => setItemForm((prev) => ({ ...prev, forms: e.target.value }))}
                  placeholder="e.g. TSRF"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-remarks">Remarks</Label>
              <Input
                id="item-remarks"
                value={itemForm.remarks}
                onChange={(e) => setItemForm((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="Optional notes or reallocation reference"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Item Total Cost (Qty × Days × Unit Cost)
                </p>
                <p className="text-base font-bold font-mono text-foreground mt-0.5">
                  ₱{formatCurrency(itemModalLineTotal)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  Projected PIN Total Budget
                </p>
                <p className="text-base font-extrabold font-mono text-primary mt-0.5">
                  ₱{formatCurrency(itemModalProjectedPinTotal)}
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-3 border-t border-border/50 [&>button]:w-full [&>button]:sm:w-auto [&>button]:flex-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setItemModalOpen(false)}
                disabled={savingItem}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingItem}>
                {savingItem ? 'Saving...' : editingItemId ? 'Save Budget Item' : 'Add Budget Item'}
              </Button>
            </div>
          </form>
        </Dialog>

        {/* Edit PIN Modal (reused from directory) */}
        <PinCreateEditDialog
          open={pinModalOpen}
          editingPinId={editingPinId}
          savingPin={savingPin}
          pinForm={pinForm}
          setPinForm={setPinForm}
          pinErrors={pinErrors}
          setPinErrors={setPinErrors}
          draftItem={draftItem}
          setDraftItem={setDraftItem}
          draftItemErrors={draftItemErrors}
          setDraftItemErrors={setDraftItemErrors}
          draftBudgetIdTouched={draftBudgetIdTouched}
          setDraftBudgetIdTouched={setDraftBudgetIdTouched}
          draftLineTotal={draftLineTotal}
          draftTotalBudget={draftTotalBudget}
          onAddDraftLineItem={addDraftLineItem}
          onUpdateDraftRowNumber={updateDraftRowNumber}
          onRemoveDraftRow={removeDraftRow}
          onClose={() => setPinModalOpen(false)}
          onSubmit={handleSavePin}
        />
      </div>
    );
  }

  // ── Render: PIN Directory View ────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <BudgetDatalists />

      {syncError && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {syncError}
        </p>
      )}

      {/* Overview Header Card */}
      <div className="p-4 rounded-2xl border border-border/70 bg-card/60 backdrop-blur-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={onToggleSidebar}
              className="hidden lg:flex p-1.5 h-8 w-8 text-muted-foreground hover:text-foreground"
              title={
                sidebarCollapsed ? 'Show catalog sidebar' : 'Hide catalog sidebar for wider view'
              }
            >
              {sidebarCollapsed ? (
                <PanelLeft className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </Button>
            <div className="flex items-center gap-2.5">
              <FolderKanban className="h-5 w-5 text-primary" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">Project PINs</h2>
                  <Badge
                    variant="outline"
                    className="font-mono text-[10px] uppercase px-1.5 py-0.5"
                  >
                    PROJECT_PINS
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Create Project PINs with BOQ budget items; Total Budget updates automatically from
                  line item quantities and unit costs.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto text-xs">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted/50 border border-border/50">
              <span className="text-muted-foreground">Total:</span>
              <span className="font-bold text-foreground">{pins.length}</span>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span className="font-semibold">{activePinCount} Active</span>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 text-primary">
              <span className="font-semibold font-mono">
                ₱{formatCurrency(combinedActiveBudget)}
              </span>
            </div>
            <Button id="btn-create-pin" size="sm" onClick={openCreatePin} className="gap-1.5 h-8">
              <Plus className="h-3.5 w-3.5" />
              <span>Create PIN</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Directory Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              id="pin-search"
              placeholder="Search PIN number, project name, PO number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-9 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | PinStatus)}
            className="h-9 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>

        <span className="text-xs text-muted-foreground">
          Showing <strong>{filteredPins.length}</strong> of {pins.length} PINs
        </span>
      </div>

      {/* PIN Directory Table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full caption-bottom text-sm">
            <thead className="bg-muted/40 border-b border-border">
              <tr>
                <th className="h-10 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Pin Number
                </th>
                <th className="h-10 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Project Name
                </th>
                <th className="h-10 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  PO Number
                </th>
                <th className="h-10 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Project Duration
                </th>
                <th className="h-10 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Budget Items
                </th>
                <th className="h-10 px-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Total Budget
                </th>
                <th className="h-10 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Status
                </th>
                <th className="h-10 px-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="text-center text-muted-foreground py-10 text-sm">
                    Loading Project PINs...
                  </td>
                </tr>
              ) : filteredPins.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center text-muted-foreground py-10 text-sm">
                    No Project PINs found. Click &ldquo;Create PIN&rdquo; to add one.
                  </td>
                </tr>
              ) : (
                paginatedPins.map((pin) => (
                  <tr
                    key={pin.id}
                    className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors cursor-pointer"
                    onClick={() => setSelectedPinId(pin.id)}
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-primary whitespace-nowrap">
                      {pin.pinNumber}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">{pin.projectName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {pin.poNumber || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {pin.projectDuration || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-foreground">{pin.itemCount}</span>
                        {pin.tsrfItemCount > 0 && (
                          <Badge
                            variant="outline"
                            className="bg-primary/10 text-primary border-primary/30 text-[10px] font-mono px-1.5 py-0"
                          >
                            {pin.tsrfItemCount} TSRF
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-foreground whitespace-nowrap">
                      ₱{formatCurrency(pin.totalBudget)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={pin.status} />
                    </td>
                    <td
                      className="px-4 py-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedPinId(pin.id)}
                          className="h-7 px-2 text-xs"
                        >
                          Manage BOQ
                        </Button>
                        <button
                          type="button"
                          onClick={() => openEditPin(pin)}
                          className="p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                          title="Edit PIN"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeletePinId === pin.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setPinToDelete(pin)}
                              className="p-1.5 rounded-md text-destructive hover:bg-destructive/10 transition-colors"
                              title="Confirm delete"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePinId(null)}
                              className="p-1.5 rounded-md text-muted-foreground hover:bg-accent transition-colors"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePinId(pin.id)}
                            className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                            title="Delete PIN"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-border px-3 py-1 bg-card/60">
          <Pagination
            currentPage={safePinPage}
            totalItems={filteredPins.length}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={(size) => {
              setItemsPerPage(size);
              setCurrentPage(1);
            }}
            itemsPerPageOptions={[10, 25, 50, 100]}
          />
        </div>
      </div>

      {/* Create / Edit PIN Modal */}
      <PinCreateEditDialog
        open={pinModalOpen}
        editingPinId={editingPinId}
        savingPin={savingPin}
        pinForm={pinForm}
        setPinForm={setPinForm}
        pinErrors={pinErrors}
        setPinErrors={setPinErrors}
        draftItem={draftItem}
        setDraftItem={setDraftItem}
        draftItemErrors={draftItemErrors}
        setDraftItemErrors={setDraftItemErrors}
        draftBudgetIdTouched={draftBudgetIdTouched}
        setDraftBudgetIdTouched={setDraftBudgetIdTouched}
        draftLineTotal={draftLineTotal}
        draftTotalBudget={draftTotalBudget}
        onAddDraftLineItem={addDraftLineItem}
        onUpdateDraftRowNumber={updateDraftRowNumber}
        onRemoveDraftRow={removeDraftRow}
        onClose={() => setPinModalOpen(false)}
        onSubmit={handleSavePin}
      />

      {/* Delete PIN Confirmation */}
      <ConfirmDialog
        open={Boolean(pinToDelete)}
        onOpenChange={(isOpen) => !isOpen && !deletingPin && setPinToDelete(null)}
        onCancel={() => setPinToDelete(null)}
        onConfirm={() => {
          if (pinToDelete) void handleDeletePin(pinToDelete, true);
        }}
        variant="destructive"
        icon={Trash2}
        title="Delete Project PIN"
        confirmText={deletingPin ? 'Deleting...' : 'Delete PIN'}
        cancelText="Cancel"
        isLoading={deletingPin}
      >
        <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-foreground space-y-1.5">
          <p className="font-semibold text-destructive">
            Are you sure you want to permanently delete this PIN?
          </p>
          <p className="text-muted-foreground">
            PIN <strong className="font-mono text-foreground">{pinToDelete?.pinNumber}</strong> (
            {pinToDelete?.projectName}) and all{' '}
            <strong className="text-foreground">{pinToDelete?.itemCount ?? 0}</strong> budget line
            items will be removed.
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}

interface PinCreateEditDialogProps {
  open: boolean;
  editingPinId: string | null;
  savingPin: boolean;
  pinForm: PinFormData;
  setPinForm: React.Dispatch<React.SetStateAction<PinFormData>>;
  pinErrors: PinFieldErrors;
  setPinErrors: React.Dispatch<React.SetStateAction<PinFieldErrors>>;
  draftItem: PinBudgetItemFormData;
  setDraftItem: React.Dispatch<React.SetStateAction<PinBudgetItemFormData>>;
  draftItemErrors: BudgetItemFieldErrors;
  setDraftItemErrors: React.Dispatch<React.SetStateAction<BudgetItemFieldErrors>>;
  draftBudgetIdTouched: boolean;
  setDraftBudgetIdTouched: React.Dispatch<React.SetStateAction<boolean>>;
  draftLineTotal: number;
  draftTotalBudget: number;
  onAddDraftLineItem: () => void;
  onUpdateDraftRowNumber: (
    index: number,
    field: 'quantity' | 'noOfDays' | 'unitCost',
    value: number,
  ) => void;
  onRemoveDraftRow: (index: number) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent) => void;
}

function PinCreateEditDialog({
  open,
  editingPinId,
  savingPin,
  pinForm,
  setPinForm,
  pinErrors,
  setPinErrors,
  draftItem,
  setDraftItem,
  draftItemErrors,
  setDraftItemErrors,
  draftBudgetIdTouched,
  setDraftBudgetIdTouched,
  draftLineTotal,
  draftTotalBudget,
  onAddDraftLineItem,
  onUpdateDraftRowNumber,
  onRemoveDraftRow,
  onClose,
  onSubmit,
}: PinCreateEditDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => !isOpen && !savingPin && onClose()}
      className="max-w-5xl"
      showCloseButton={false}
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-lg font-bold text-foreground">
            {editingPinId ? 'Edit Project PIN & Budget Items' : 'Create Project PIN'}
          </h3>
          <p className="text-xs text-muted-foreground">
            Enter Project Details and add budget items; Total Budget calculates automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <form noValidate onSubmit={onSubmit} className="space-y-5">
        {pinErrors.form && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400"
          >
            {pinErrors.form}
          </div>
        )}

        {/* Project Details Section */}
        <div className="rounded-xl border border-border/70 bg-muted/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Project Details
            </h4>
            <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                Total Budget:
              </span>
              <span className="text-sm font-extrabold font-mono text-foreground">
                ₱{formatCurrency(draftTotalBudget)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
              <Label htmlFor="pin-project-name">
                Project Name <span className="text-red-500">*</span>
              </Label>
              <Input
                id="pin-project-name"
                value={pinForm.projectName}
                aria-invalid={Boolean(pinErrors.projectName)}
                className={inputErrorClass(pinErrors.projectName)}
                onChange={(e) => {
                  setPinErrors((prev) => ({ ...prev, projectName: undefined, form: undefined }));
                  setPinForm((prev) => ({ ...prev, projectName: e.target.value }));
                }}
                placeholder="e.g. 2026 PMFTC BA Deployment - MB TTKD Festival 2026"
                required
              />
              <FieldError message={pinErrors.projectName} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pin-number">
                Pin Number <span className="text-red-500">*</span>
              </Label>
              <Input
                id="pin-number"
                value={pinForm.pinNumber}
                aria-invalid={Boolean(pinErrors.pinNumber)}
                className={`font-mono ${inputErrorClass(pinErrors.pinNumber)}`}
                onChange={(e) => {
                  setPinErrors((prev) => ({ ...prev, pinNumber: undefined, form: undefined }));
                  setPinForm((prev) => ({ ...prev, pinNumber: e.target.value }));
                }}
                placeholder="e.g. 2100.PMFT.BH08.RG05.2610-020"
                required
              />
              <FieldError message={pinErrors.pinNumber} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pin-po-number">PO Number</Label>
              <Input
                id="pin-po-number"
                value={pinForm.poNumber}
                onChange={(e) => setPinForm((prev) => ({ ...prev, poNumber: e.target.value }))}
                placeholder="Optional PO Number"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pin-duration">Project Duration</Label>
              <Input
                id="pin-duration"
                value={pinForm.projectDuration}
                onChange={(e) =>
                  setPinForm((prev) => ({ ...prev, projectDuration: e.target.value }))
                }
                placeholder="e.g. Oct 15 - Oct 17, 2026"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pin-status">Status</Label>
              <Select
                id="pin-status"
                value={pinForm.status}
                onChange={(e) =>
                  setPinForm((prev) => ({ ...prev, status: e.target.value as PinStatus }))
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
          </div>
        </div>

        {/* Inline Add Budget Item Builder */}
        <div className="rounded-xl border border-border/70 bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Add Budget Item to PIN
            </h4>
            <span className="text-xs text-muted-foreground">
              Total Cost = Quantity × No. of Days × Unit Cost
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="draft-budget-type" className="text-xs">
                Budget Type <span className="text-red-500">*</span>
              </Label>
              <Input
                id="draft-budget-type"
                list="pin-budget-type-options"
                value={draftItem.budgetType}
                aria-invalid={Boolean(draftItemErrors.budgetType)}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setDraftItemErrors((prev) => ({ ...prev, budgetType: undefined }));
                  setDraftItem((prev) => ({
                    ...prev,
                    budgetType: nextType,
                    ...(!draftBudgetIdTouched
                      ? {
                          budgetId: suggestNextBudgetId(
                            pinForm.items.map((i) => i.budgetId),
                            nextType,
                          ),
                        }
                      : {}),
                  }));
                }}
                placeholder="Initial Budget"
                className={`h-8 text-xs ${inputErrorClass(draftItemErrors.budgetType)}`}
              />
              <FieldError message={draftItemErrors.budgetType} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-budget-id" className="text-xs">
                Budget ID <span className="text-red-500">*</span>
              </Label>
              <Input
                id="draft-budget-id"
                value={draftItem.budgetId}
                aria-invalid={Boolean(draftItemErrors.budgetId)}
                onChange={(e) => {
                  setDraftBudgetIdTouched(true);
                  setDraftItemErrors((prev) => ({ ...prev, budgetId: undefined }));
                  setDraftItem((prev) => ({ ...prev, budgetId: e.target.value }));
                }}
                placeholder="BUDGET01"
                className={`h-8 text-xs font-mono ${inputErrorClass(draftItemErrors.budgetId)}`}
              />
              <FieldError message={draftItemErrors.budgetId} />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="draft-description" className="text-xs">
                Items / Description <span className="text-red-500">*</span>
              </Label>
              <Input
                id="draft-description"
                value={draftItem.description}
                aria-invalid={Boolean(draftItemErrors.description || pinErrors.pendingDraft)}
                onChange={(e) => {
                  setDraftItemErrors((prev) => ({ ...prev, description: undefined }));
                  setPinErrors((prev) => ({ ...prev, pendingDraft: undefined }));
                  setDraftItem((prev) => ({ ...prev, description: e.target.value }));
                }}
                placeholder="e.g. Vehicle - Commuter Van"
                className={`h-8 text-xs ${inputErrorClass(draftItemErrors.description || pinErrors.pendingDraft)}`}
              />
              <FieldError message={draftItemErrors.description || pinErrors.pendingDraft} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-quantity" className="text-xs">
                Quantity <span className="text-red-500">*</span>
              </Label>
              <Input
                id="draft-quantity"
                type="number"
                step="any"
                min={0}
                value={draftItem.quantity}
                aria-invalid={Boolean(draftItemErrors.quantity)}
                onChange={(e) => {
                  setDraftItemErrors((prev) => ({ ...prev, quantity: undefined }));
                  setDraftItem((prev) => ({ ...prev, quantity: Number(e.target.value || 0) }));
                }}
                className={`h-8 text-xs font-mono ${inputErrorClass(draftItemErrors.quantity)}`}
              />
              <FieldError message={draftItemErrors.quantity} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-uom" className="text-xs">
                UOM
              </Label>
              <Input
                id="draft-uom"
                list="pin-uom-options"
                value={draftItem.uom}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, uom: e.target.value }))}
                placeholder="unit / pax / lot"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-days" className="text-xs">
                No. of Days <span className="text-red-500">*</span>
              </Label>
              <Input
                id="draft-days"
                type="number"
                step="any"
                min={0}
                value={draftItem.noOfDays}
                aria-invalid={Boolean(draftItemErrors.noOfDays)}
                onChange={(e) => {
                  setDraftItemErrors((prev) => ({ ...prev, noOfDays: undefined }));
                  setDraftItem((prev) => ({ ...prev, noOfDays: Number(e.target.value || 0) }));
                }}
                className={`h-8 text-xs font-mono ${inputErrorClass(draftItemErrors.noOfDays)}`}
              />
              <FieldError message={draftItemErrors.noOfDays} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-unit-cost" className="text-xs">
                Unit Cost <span className="text-red-500">*</span>
              </Label>
              <Input
                id="draft-unit-cost"
                type="number"
                step="any"
                value={draftItem.unitCost}
                onChange={(e) =>
                  setDraftItem((prev) => ({ ...prev, unitCost: Number(e.target.value || 0) }))
                }
                className="h-8 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-gl-number" className="text-xs">
                GL Number
              </Label>
              <Input
                id="draft-gl-number"
                value={draftItem.glNumber}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, glNumber: e.target.value }))}
                placeholder="504010"
                className="h-8 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-gl-category" className="text-xs">
                GL Category
              </Label>
              <Input
                id="draft-gl-category"
                list="pin-gl-category-options"
                value={draftItem.glCategory}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, glCategory: e.target.value }))}
                placeholder="Rentals"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-forms" className="text-xs">
                FORMS
              </Label>
              <Input
                id="draft-forms"
                list="pin-forms-options"
                value={draftItem.forms}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, forms: e.target.value }))}
                placeholder="TSRF"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="draft-remarks" className="text-xs">
                Remarks
              </Label>
              <Input
                id="draft-remarks"
                value={draftItem.remarks}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="Optional remarks"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground">
              Line Total Cost:{' '}
              <strong className="font-mono text-foreground">
                ₱{formatCurrency(draftLineTotal)}
              </strong>
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onAddDraftLineItem}
              className="h-8 gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Item to PIN
            </Button>
          </div>
        </div>

        {/* Added Items List Preview */}
        {pinForm.items.length > 0 && (
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border sticky top-0">
                  <tr>
                    <th className="px-2.5 py-2 text-left font-semibold text-muted-foreground">
                      Budget ID
                    </th>
                    <th className="px-2.5 py-2 text-left font-semibold text-muted-foreground">
                      Type
                    </th>
                    <th className="px-2.5 py-2 text-left font-semibold text-muted-foreground">
                      Description
                    </th>
                    <th className="px-2.5 py-2 text-right font-semibold text-muted-foreground">
                      Qty
                    </th>
                    <th className="px-2.5 py-2 text-left font-semibold text-muted-foreground">
                      UOM
                    </th>
                    <th className="px-2.5 py-2 text-right font-semibold text-muted-foreground">
                      Days
                    </th>
                    <th className="px-2.5 py-2 text-right font-semibold text-muted-foreground">
                      Unit Cost
                    </th>
                    <th className="px-2.5 py-2 text-right font-semibold text-muted-foreground">
                      Total Cost
                    </th>
                    <th className="px-2.5 py-2 text-left font-semibold text-muted-foreground">
                      FORMS
                    </th>
                    <th className="px-2.5 py-2 text-right font-semibold text-muted-foreground">
                      Remove
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pinForm.items.map((item, idx) => {
                    const rowTotal = calculateBudgetItemTotal(
                      item.quantity,
                      item.noOfDays,
                      item.unitCost,
                    );
                    return (
                      <tr
                        key={`${item.budgetId}-${idx}`}
                        className="border-b border-border last:border-0"
                      >
                        <td className="px-2.5 py-1.5 font-mono font-semibold">{item.budgetId}</td>
                        <td className="px-2.5 py-1.5 text-muted-foreground">{item.budgetType}</td>
                        <td className="px-2.5 py-1.5 font-medium">{item.description}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          <Input
                            type="number"
                            step="any"
                            min={0}
                            value={item.quantity}
                            onChange={(e) =>
                              onUpdateDraftRowNumber(idx, 'quantity', Number(e.target.value || 0))
                            }
                            className="h-7 w-20 text-right font-mono text-xs ml-auto"
                          />
                        </td>
                        <td className="px-2.5 py-1.5 text-muted-foreground">{item.uom || '—'}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          <Input
                            type="number"
                            step="any"
                            min={0}
                            value={item.noOfDays}
                            onChange={(e) =>
                              onUpdateDraftRowNumber(idx, 'noOfDays', Number(e.target.value || 0))
                            }
                            className="h-7 w-16 text-right font-mono text-xs ml-auto"
                          />
                        </td>
                        <td className="px-2.5 py-1.5 text-right">
                          <Input
                            type="number"
                            step="any"
                            value={item.unitCost}
                            onChange={(e) =>
                              onUpdateDraftRowNumber(idx, 'unitCost', Number(e.target.value || 0))
                            }
                            className="h-7 w-28 text-right font-mono text-xs ml-auto"
                          />
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono font-semibold whitespace-nowrap">
                          {formatCurrency(rowTotal)}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono">{item.forms || '—'}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => onRemoveDraftRow(idx)}
                            className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            title="Remove line item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-3 border-t border-border/50 [&>button]:w-full [&>button]:sm:w-auto [&>button]:flex-1">
          <Button type="button" variant="outline" onClick={onClose} disabled={savingPin}>
            Cancel
          </Button>
          <Button type="submit" disabled={savingPin}>
            {savingPin ? 'Saving PIN...' : editingPinId ? 'Save PIN Changes' : 'Create PIN'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
