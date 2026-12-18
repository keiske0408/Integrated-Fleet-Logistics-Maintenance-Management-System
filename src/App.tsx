import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth, LoginPage } from '@/features/auth';
import { RolesProvider, useRoles, type Permission } from '@/features/roles';
import { ThemeProvider } from '@/features/theme';
import { ReferenceDataProvider } from '@/features/maintenance';
import { ActivityLogProvider, useActivityLog } from '@/features/activity';
import { SidebarLayout, PAGE_ROUTES } from '@/components/layout';
import type { VehicleItem } from '@/features/fleet';
import type { PurchaseRequisitionItem, RepairWorkOrderItem } from '@/features/procurement';
import type { TSRFFormData } from '@/features/logistics';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { apiFetch, apiFetchAllPages } from '@/lib/api';
import { failureMessage, readApiError, sendJson } from '@/lib/apiWrite';
import { Button } from '@/components/ui/button';
import type { IncidentReportInput } from '@/features/fleet/IncidentReportModal';
import { formatPeso } from '@/lib/format';

// ─── Lazy-loaded Route Components (code-splitting) ────────────────────────────

const DashboardOverview = React.lazy(() =>
  import('@/features/dashboard/DashboardOverview').then((m) => ({ default: m.DashboardOverview })),
);
const ReportsPage = React.lazy(() =>
  import('@/features/reports/ReportsPage').then((module) => ({ default: module.ReportsPage })),
);
const UserManagementPage = React.lazy(() =>
  import('@/features/auth/UserManagementPage').then((m) => ({ default: m.UserManagementPage })),
);
const RolesManagementPage = React.lazy(() =>
  import('@/features/roles/RolesManagementPage').then((m) => ({ default: m.RolesManagementPage })),
);
const ThemeEditorPage = React.lazy(() =>
  import('@/features/theme/ThemeEditorPage').then((m) => ({ default: m.ThemeEditorPage })),
);
const ReferenceDataPage = React.lazy(() =>
  import('@/features/maintenance/ReferenceDataPage').then((m) => ({
    default: m.ReferenceDataPage,
  })),
);
const ActivityLogPage = React.lazy(() =>
  import('@/features/activity/ActivityLogPage').then((m) => ({ default: m.ActivityLogPage })),
);
const FormBuilderPage = React.lazy(() =>
  import('@/features/form-builder/FormBuilderPage').then((m) => ({ default: m.FormBuilderPage })),
);
const FormSubmissionPage = React.lazy(() =>
  import('@/features/form-builder/FormSubmissionPage').then((module) => ({
    default: module.FormSubmissionPage,
  })),
);
const PublishedTsrfForm = React.lazy(() =>
  import('@/features/form-builder/PublishedTsrfForm').then((m) => ({
    default: m.PublishedTsrfForm,
  })),
);
const VehicleRegistryTable = React.lazy(() =>
  import('@/features/fleet/VehicleRegistryTable').then((m) => ({
    default: m.VehicleRegistryTable,
  })),
);
const IncidentReportModal = React.lazy(() =>
  import('@/features/fleet/IncidentReportModal').then((m) => ({ default: m.IncidentReportModal })),
);
const PRGatingDashboard = React.lazy(() =>
  import('@/features/procurement/PRGatingDashboard').then((m) => ({
    default: m.PRGatingDashboard,
  })),
);
const DriverQuickLogPage = React.lazy(() =>
  import('@/features/driver/DriverQuickLogPage').then((m) => ({
    default: m.DriverQuickLogPage,
  })),
);
const AnalyticsPage = React.lazy(() =>
  import('@/features/analytics/AnalyticsPage').then((m) => ({
    default: m.AnalyticsPage,
  })),
);

// ─── Route Loading Fallback ───────────────────────────────────────────────────

function RouteLoadingFallback() {
  return (
    <div className="flex items-center justify-center h-full min-h-[200px]">
      <div className="flex flex-col items-center gap-3 animate-fade-in">
        <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    </div>
  );
}

// ─── Guarded Route ────────────────────────────────────────────────────────────

const ProtectedRoute = React.memo(function ProtectedRoute({
  permission,
  children,
}: {
  permission: Permission;
  children: React.ReactNode;
}) {
  const { hasPermission } = useAuth();

  if (!hasPermission(permission)) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-4xl mb-3">🚫</p>
          <h2 className="text-lg font-bold text-foreground mb-1">Access Restricted</h2>
          <p className="text-muted-foreground text-sm">
            You don't have permission to view this module.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
});

// ─── Role Sync Bridge ─────────────────────────────────────────────────────────

function RoleSyncBridge({ children }: { children: React.ReactNode }) {
  const { roles } = useRoles();
  const { setRoleDefinitions } = useAuth();
  useEffect(() => {
    setRoleDefinitions(roles);
  }, [roles]);
  return <>{children}</>;
}

// ─── Server write helpers ─────────────────────────────────────────────────────

type LoadState = { status: 'loading' | 'ready' | 'error'; message?: string };

function DataLoadNotice({
  state,
  what,
  onRetry,
}: {
  state: LoadState;
  what: string;
  onRetry: () => void;
}) {
  if (state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading {what}…
      </p>
    );
  }
  if (state.status === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
      >
        <span>
          Couldn't load {what}: {state.message} The list below may be incomplete.
        </span>
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  return null;
}

// ─── Fleet Page ───────────────────────────────────────────────────────────────

const FleetPage = React.memo(function FleetPage({
  vehicles,
  loadState,
  onRetryLoad,
  onLogMileage,
  onSchedulePms,
  onRequestRepair,
  incidentModalOpen,
  selectedIncidentVehicle,
  reporterName,
  onIncidentClose,
  onIncidentSubmit,
}: {
  vehicles: VehicleItem[];
  loadState: LoadState;
  onRetryLoad: () => void;
  onLogMileage: (id: string, km: number) => Promise<boolean>;
  onSchedulePms: (v: VehicleItem) => void;
  onRequestRepair: (v: VehicleItem) => void;
  incidentModalOpen: boolean;
  selectedIncidentVehicle: VehicleItem | null;
  reporterName: string;
  onIncidentClose: () => void;
  onIncidentSubmit: (data: IncidentReportInput) => Promise<boolean>;
}) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Fleet & KM Monitoring</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Track vehicles, log mileage, and manage PMS schedules.
        </p>
      </div>
      <DataLoadNotice state={loadState} what="vehicles" onRetry={onRetryLoad} />
      <Suspense fallback={<RouteLoadingFallback />}>
        <VehicleRegistryTable
          vehicles={vehicles}
          onLogMileage={onLogMileage}
          onSchedulePms={onSchedulePms}
          onRequestRepair={onRequestRepair}
        />
        {selectedIncidentVehicle && (
          <IncidentReportModal
            key={selectedIncidentVehicle.id}
            open={incidentModalOpen}
            onClose={onIncidentClose}
            vehiclePlate={selectedIncidentVehicle.plateNumber}
            reporterName={reporterName}
            onSubmit={onIncidentSubmit}
          />
        )}
      </Suspense>
    </div>
  );
});

// ─── Procurement Page ─────────────────────────────────────────────────────────

const ProcurementPage = React.memo(function ProcurementPage({
  prs,
  workOrders,
  loadState,
  onRetryLoad,
  onApprovePr,
  onUnlockWorkOrder,
  onUpdateFulfillment,
  onCreatePr,
}: {
  prs: PurchaseRequisitionItem[];
  workOrders: RepairWorkOrderItem[];
  loadState: LoadState;
  onRetryLoad: () => void;
  onApprovePr: (id: string) => void;
  onUnlockWorkOrder: (woId: string, prId: string) => void;
  onUpdateFulfillment: (
    woId: string,
    status: 'in_maintenance' | 'work_completed' | 'vehicle_operational',
  ) => void;
  onCreatePr: (dept: string, purpose: string, amount: number) => Promise<boolean>;
}) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">PR Gatekeeper & Procurement</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Manage purchase requisitions and work order approvals.
        </p>
      </div>
      <DataLoadNotice
        state={loadState}
        what="purchase requisitions and work orders"
        onRetry={onRetryLoad}
      />
      <Suspense fallback={<RouteLoadingFallback />}>
        <PRGatingDashboard
          prs={prs}
          workOrders={workOrders}
          onApprovePr={onApprovePr}
          onUnlockWorkOrder={onUnlockWorkOrder}
          onUpdateFulfillment={onUpdateFulfillment}
          onCreatePr={onCreatePr}
        />
      </Suspense>
    </div>
  );
});

// ─── TSRF Page ────────────────────────────────────────────────────────────────

const TsrfPage = React.memo(function TsrfPage({
  onSubmit,
}: {
  onSubmit: (data: TSRFFormData) => void;
}) {
  return (
    <div className="animate-fade-in">
      <Suspense fallback={<RouteLoadingFallback />}>
        <PublishedTsrfForm onSubmit={onSubmit} />
      </Suspense>
    </div>
  );
});

// ─── Inner App ────────────────────────────────────────────────────────────────

function InnerApp() {
  const { isAuthenticated, isLoading, currentUser, hasPermission } = useAuth();
  const { addLog } = useActivityLog();
  const { success: toastSuccess, error: toastError } = useToast();

  // The server is the only source of truth: nothing is shown until it answers,
  // and a failed write never changes local state.
  const [vehicles, setVehicles] = useState<VehicleItem[]>([]);
  const [prs, setPrs] = useState<PurchaseRequisitionItem[]>([]);
  const [workOrders, setWorkOrders] = useState<RepairWorkOrderItem[]>([]);
  const [vehicleLoad, setVehicleLoad] = useState<LoadState>({ status: 'loading' });
  const [procurementLoad, setProcurementLoad] = useState<LoadState>({ status: 'loading' });
  const [incidentModalOpen, setIncidentModalOpen] = useState(false);
  const [selectedIncidentVehicle, setSelectedIncidentVehicle] = useState<VehicleItem | null>(null);
  // A work order created for an incident report whose report failed to save; reused on retry.
  const [incidentWorkOrder, setIncidentWorkOrder] = useState<RepairWorkOrderItem | null>(null);

  const userName = currentUser?.name || 'System';
  const canViewFleet = isAuthenticated && hasPermission('view:fleet');
  const canViewProcurement = isAuthenticated && hasPermission('view:procurement');

  const reportFailure = useCallback(
    (action: string, err: unknown) => toastError(`${action}: ${failureMessage(err)}`),
    [toastError],
  );

  // ── Database Data Synchronization (TICKET-101 & TICKET-102) ───────────────
  const loadVehicles = useCallback(async () => {
    try {
      const res = await apiFetch('/api/vehicles');
      if (!res.ok) throw new Error(await readApiError(res, 'The server refused the request'));
      const data: unknown = await res.json();
      if (!Array.isArray(data)) throw new Error('The server sent an unexpected response.');
      setVehicles(data as VehicleItem[]);
      setVehicleLoad({ status: 'ready' });
    } catch (err) {
      setVehicleLoad({ status: 'error', message: failureMessage(err) });
    }
  }, []);

  const loadProcurement = useCallback(async () => {
    try {
      const [prData, woData] = await Promise.all([
        apiFetchAllPages<PurchaseRequisitionItem>('/api/procurement/pr'),
        apiFetchAllPages<RepairWorkOrderItem>('/api/procurement/orders'),
      ]);
      setPrs(prData);
      setWorkOrders(woData);
      setProcurementLoad({ status: 'ready' });
    } catch (err) {
      setProcurementLoad({ status: 'error', message: failureMessage(err) });
    }
  }, []);

  const retryVehicles = useCallback(() => {
    setVehicleLoad({ status: 'loading' });
    void loadVehicles();
  }, [loadVehicles]);

  const retryProcurement = useCallback(() => {
    setProcurementLoad({ status: 'loading' });
    void loadProcurement();
  }, [loadProcurement]);

  useEffect(() => {
    if (canViewFleet) void loadVehicles();
  }, [canViewFleet, loadVehicles]);

  useEffect(() => {
    if (canViewProcurement) void loadProcurement();
  }, [canViewProcurement, loadProcurement]);

  // ── Memoized notification count ───────────────────────────────────────────
  const notifications = useMemo(
    () =>
      vehicles.filter((v) => v.computedPmsStatus === 'pms_due').length +
      prs.filter((p) => p.status === 'pending').length,
    [vehicles, prs],
  );

  // ── Server-confirmed writes: success is reported only after the server accepts ──

  const handleLogMileage = useCallback(
    async (vehicleId: string, newKm: number) => {
      let updated: VehicleItem;
      try {
        updated = await sendJson<VehicleItem>(
          `/api/vehicles/${encodeURIComponent(vehicleId)}/mileage`,
          'POST',
          { endingKm: newKm },
          'Odometer update failed',
        );
      } catch (err) {
        reportFailure('Odometer not updated', err);
        return false;
      }
      setVehicles((prev) => prev.map((v) => (v.id === vehicleId ? { ...v, ...updated } : v)));
      const isDue = updated.status === 'pms_due';
      addLog({
        module: 'Fleet',
        action: 'Updated',
        subject: `Vehicle ${updated.plateNumber || vehicleId}`,
        description: `Odometer updated to ${newKm.toLocaleString()} KM.${isDue ? ' PMS now due.' : ''}`,
        severity: isDue ? 'warning' : 'info',
        user: userName,
        metadata: { previous_km: updated.currentKm, new_km: newKm },
      });
      toastSuccess(`Odometer updated to ${newKm.toLocaleString()} KM.`);
      return true;
    },
    [addLog, userName, toastSuccess, reportFailure],
  );

  const handleSchedulePms = useCallback(
    async (vehicle: VehicleItem) => {
      try {
        await sendJson(
          '/api/maintenance/pms/schedule',
          'POST',
          {
            vehicleId: vehicle.id,
            pmsKm: vehicle.currentKm,
            notes: `Scheduled PMS order for ${vehicle.plateNumber}`,
          },
          'PMS scheduling failed',
        );
      } catch (err) {
        reportFailure(`PMS not scheduled for ${vehicle.plateNumber}`, err);
        return;
      }
      addLog({
        module: 'PMS',
        action: 'Dispatched',
        subject: `Vehicle ${vehicle.plateNumber}`,
        description: `PMS service order dispatched at ${vehicle.currentKm.toLocaleString()} KM.`,
        severity: 'success',
        user: userName,
      });
      toastSuccess(`PMS service order drafted for ${vehicle.plateNumber}.`);
    },
    [addLog, userName, toastSuccess, reportFailure],
  );

  const handleRequestRepair = useCallback(
    async (vehicle: VehicleItem) => {
      const isOverdue =
        vehicle.status === 'pms_due' ||
        vehicle.currentKm >= vehicle.lastPmsKm + vehicle.pmsIntervalKm;
      if (isOverdue) {
        setSelectedIncidentVehicle(vehicle);
        setIncidentModalOpen(true);
        return;
      }
      let order: RepairWorkOrderItem;
      try {
        ({ order } = await sendJson<{ order: RepairWorkOrderItem }>(
          '/api/maintenance/repair',
          'POST',
          { vehicleId: vehicle.id, description: 'Scheduled preventative overhaul' },
          'Work order creation failed',
        ));
      } catch (err) {
        reportFailure(`Work order not created for ${vehicle.plateNumber}`, err);
        return;
      }
      setWorkOrders((prev) => [{ ...order, vehiclePlate: vehicle.plateNumber }, ...prev]);
      void loadVehicles();
      addLog({
        module: 'Work Order',
        action: 'Created',
        subject: order.workOrderNumber,
        description: `Work order created for ${vehicle.plateNumber}: ${order.description}`,
        severity: 'info',
        user: userName,
      });
      toastSuccess(`Work order ${order.workOrderNumber} created.`);
    },
    [addLog, userName, toastSuccess, reportFailure, loadVehicles],
  );

  /**
   * Overdue-PMS repair: create the work order, then file the incident report
   * against it. The reporter is the signed-in user (the server records it).
   * If the report fails, the created work order is kept and reused on retry.
   */
  const handleIncidentSubmit = useCallback(
    async (data: IncidentReportInput) => {
      const vehicle = selectedIncidentVehicle;
      if (!vehicle) return false;

      let order =
        incidentWorkOrder && incidentWorkOrder.vehicleId === vehicle.id ? incidentWorkOrder : null;
      if (!order) {
        try {
          ({ order } = await sendJson<{ order: RepairWorkOrderItem }>(
            '/api/maintenance/repair',
            'POST',
            {
              vehicleId: vehicle.id,
              description: `Repair after overdue PMS: ${data.reason}`.slice(0, 500),
            },
            'Work order creation failed',
          ));
        } catch (err) {
          reportFailure('Work order not created', err);
          return false;
        }
        const created = { ...order, vehiclePlate: vehicle.plateNumber };
        setIncidentWorkOrder(created);
        setWorkOrders((prev) => [created, ...prev]);
      }

      try {
        await sendJson(
          '/api/maintenance/incident-report',
          'POST',
          {
            vehicleId: vehicle.id,
            repairWorkOrderId: order.id,
            incidentDate: data.incidentDate,
            reason: data.reason,
            damagesDescription: data.damagesDescription,
            preventativeAction: data.preventativeAction || undefined,
          },
          'Incident report failed',
        );
      } catch (err) {
        toastError(
          `Work order ${order.workOrderNumber} was created, but the incident report was not saved: ${failureMessage(err)} The work order stays locked until the report is filed — correct the form and submit again.`,
        );
        return false;
      }

      const orderId = order.id;
      setWorkOrders((prev) =>
        prev.map((w) => (w.id === orderId ? { ...w, incidentReportFiled: true } : w)),
      );
      setIncidentWorkOrder(null);
      setIncidentModalOpen(false);
      void loadVehicles();
      addLog({
        module: 'Incident Report',
        action: 'Submitted',
        subject: `Vehicle ${vehicle.plateNumber}`,
        description: `Incident report filed for ${order.workOrderNumber}: ${data.reason}`,
        severity: 'error',
        user: userName,
      });
      toastSuccess(`Incident report filed. Work order ${order.workOrderNumber} created.`);
      return true;
    },
    [
      selectedIncidentVehicle,
      incidentWorkOrder,
      addLog,
      userName,
      toastSuccess,
      toastError,
      reportFailure,
      loadVehicles,
    ],
  );

  const handleIncidentClose = useCallback(() => setIncidentModalOpen(false), []);

  const handleApprovePr = useCallback(
    async (prId: string) => {
      let updated: PurchaseRequisitionItem;
      try {
        updated = await sendJson<PurchaseRequisitionItem>(
          `/api/procurement/pr/${encodeURIComponent(prId)}/approve`,
          'PATCH',
          { approverName: userName },
          'Approval failed',
        );
      } catch (err) {
        reportFailure('PR not approved', err);
        return;
      }
      setPrs((prev) => prev.map((p) => (p.id === prId ? { ...p, ...updated } : p)));
      addLog({
        module: 'Purchase Requisition',
        action: 'Approved',
        subject: updated.prNumber || prId,
        description: `PR approved by ${userName}. Amount: ${formatPeso(updated.amount)}.`,
        severity: 'success',
        user: userName,
      });
      toastSuccess(updated.prNumber ? `PR ${updated.prNumber} approved.` : 'PR approved.');
    },
    [addLog, userName, toastSuccess, reportFailure],
  );

  const handleUnlockWorkOrder = useCallback(
    async (workOrderId: string, prId: string) => {
      let order: Partial<RepairWorkOrderItem> | undefined;
      try {
        ({ order } = await sendJson<{ order?: Partial<RepairWorkOrderItem> }>(
          `/api/maintenance/work-order/${encodeURIComponent(workOrderId)}/unlock`,
          'POST',
          { prId },
          'Unlock failed',
        ));
      } catch (err) {
        reportFailure('Work order not unlocked', err);
        return;
      }
      setWorkOrders((prevWos) =>
        prevWos.map((wo) => (wo.id === workOrderId ? { ...wo, ...order } : wo)),
      );
      addLog({
        module: 'Work Order',
        action: 'Approved',
        subject: order?.workOrderNumber || workOrderId,
        description: `Work order unlocked after PR was confirmed approved.`,
        severity: 'success',
        user: userName,
      });
      toastSuccess('Work order unlocked.');
    },
    [addLog, userName, toastSuccess, reportFailure],
  );

  const handleUpdateFulfillment = useCallback(
    async (
      workOrderId: string,
      status: 'in_maintenance' | 'work_completed' | 'vehicle_operational',
    ) => {
      let updated: RepairWorkOrderItem;
      try {
        updated = await sendJson<RepairWorkOrderItem>(
          `/api/procurement/orders/${encodeURIComponent(workOrderId)}/status`,
          'PATCH',
          { status },
          'Fulfillment update failed',
        );
      } catch (err) {
        reportFailure('Work order not updated', err);
        return;
      }
      setWorkOrders((prevWos) =>
        prevWos.map((w) => (w.id === workOrderId ? { ...w, ...updated } : w)),
      );
      if (status === 'vehicle_operational') {
        void loadVehicles();
        toastSuccess('Vehicle restored to operational.');
      } else {
        toastSuccess('Fulfillment updated.');
      }
      addLog({
        module: 'Work Order',
        action: 'Updated',
        subject: updated.workOrderNumber || workOrderId,
        description: `Fulfillment status updated to "${status.replace(/_/g, ' ')}".`,
        severity: 'info',
        user: userName,
      });
    },
    [addLog, userName, toastSuccess, reportFailure, loadVehicles],
  );

  const handleCreatePr = useCallback(
    async (department: string, purpose: string, amount: number) => {
      let created: PurchaseRequisitionItem;
      try {
        created = await sendJson<PurchaseRequisitionItem>(
          '/api/procurement/pr',
          'POST',
          { department, purpose, amount },
          'PR creation failed',
        );
      } catch (err) {
        reportFailure('PR not created', err);
        return false;
      }
      setPrs((prev) => [created, ...prev]);
      addLog({
        module: 'Purchase Requisition',
        action: 'Created',
        subject: created.prNumber,
        description: `PR created by ${department}: ${purpose}. Amount: ${formatPeso(amount)}.`,
        severity: 'info',
        user: userName,
      });
      toastSuccess(`PR ${created.prNumber} created.`);
      return true;
    },
    [addLog, userName, toastSuccess, reportFailure],
  );

  const handleTsrfSubmit = useCallback(
    (data: TSRFFormData) => {
      addLog({
        module: 'TSRF',
        action: 'Submitted',
        subject: `TSRF - ${data.projectName}`,
        description: `TSRF submitted by ${currentUser?.department || 'Unknown Dept'} for "${data.projectName}" with ${data.stops.length} stops.`,
        severity: 'info',
        user: userName,
      });
      toastSuccess(`TSRF created for "${data.projectName}" with ${data.stops.length} stops.`);
    },
    [addLog, userName, currentUser?.department, toastSuccess],
  );

  if (isLoading) return <div className="min-h-screen bg-background" />;
  if (!isAuthenticated) return <LoginPage />;

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {/* Layout route — SidebarLayout wraps all child routes via <Outlet> */}
        <Route element={<SidebarLayout notifications={notifications} />}>
          {/* Default redirect */}
          <Route
            index
            element={
              <Navigate
                to={
                  currentUser?.landingPage ??
                  (currentUser?.role === 'auditor' ? PAGE_ROUTES.reports : PAGE_ROUTES.dashboard)
                }
                replace
              />
            }
          />

          {/* Dashboard */}
          <Route
            path={PAGE_ROUTES.dashboard}
            element={
              <ProtectedRoute permission="view:dashboard">
                <DashboardOverview />
              </ProtectedRoute>
            }
          />

          {/* Driver Quick-Log (PWA) */}
          <Route
            path={PAGE_ROUTES.driver}
            element={
              <ProtectedRoute permission="view:fleet">
                <DriverQuickLogPage />
              </ProtectedRoute>
            }
          />

          {/* Fleet */}
          <Route
            path={PAGE_ROUTES.fleet}
            element={
              <ProtectedRoute permission="view:fleet">
                <FleetPage
                  vehicles={vehicles}
                  loadState={vehicleLoad}
                  onRetryLoad={retryVehicles}
                  reporterName={userName}
                  onLogMileage={handleLogMileage}
                  onSchedulePms={handleSchedulePms}
                  onRequestRepair={handleRequestRepair}
                  incidentModalOpen={incidentModalOpen}
                  selectedIncidentVehicle={selectedIncidentVehicle}
                  onIncidentClose={handleIncidentClose}
                  onIncidentSubmit={handleIncidentSubmit}
                />
              </ProtectedRoute>
            }
          />

          {/* Fleet TCO & Cost-per-Kilometer Analytics (TICKET-113) */}
          <Route
            path={PAGE_ROUTES.analytics}
            element={
              <ProtectedRoute permission="view:analytics">
                <AnalyticsPage />
              </ProtectedRoute>
            }
          />

          {/* Procurement */}
          <Route
            path={PAGE_ROUTES.procurement}
            element={
              <ProtectedRoute permission="view:procurement">
                <ProcurementPage
                  prs={prs}
                  workOrders={workOrders}
                  loadState={procurementLoad}
                  onRetryLoad={retryProcurement}
                  onApprovePr={handleApprovePr}
                  onUnlockWorkOrder={handleUnlockWorkOrder}
                  onUpdateFulfillment={handleUpdateFulfillment}
                  onCreatePr={handleCreatePr}
                />
              </ProtectedRoute>
            }
          />

          {/* TSRF */}
          <Route
            path="/forms/:formKey/submissions"
            element={
              <ProtectedRoute permission="view:tsrf">
                <FormSubmissionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/forms/:formKey/submissions/:id"
            element={
              <ProtectedRoute permission="view:tsrf">
                <FormSubmissionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={PAGE_ROUTES.tsrf}
            element={
              <ProtectedRoute permission="view:tsrf">
                <TsrfPage onSubmit={handleTsrfSubmit} />
              </ProtectedRoute>
            }
          />
          <Route
            path={`${PAGE_ROUTES.tsrf}/:id`}
            element={
              <ProtectedRoute permission="view:tsrf">
                <TsrfPage onSubmit={handleTsrfSubmit} />
              </ProtectedRoute>
            }
          />

          {/* Users */}
          <Route
            path={PAGE_ROUTES.users}
            element={
              <ProtectedRoute permission="view:users">
                <UserManagementPage />
              </ProtectedRoute>
            }
          />

          {/* Roles */}
          <Route
            path={PAGE_ROUTES.roles}
            element={
              <ProtectedRoute permission="view:roles">
                <RolesManagementPage />
              </ProtectedRoute>
            }
          />

          {/* Reference Data */}
          <Route
            path={PAGE_ROUTES.maintenance_ref}
            element={
              <ProtectedRoute permission="view:maintenance_ref">
                <ReferenceDataPage />
              </ProtectedRoute>
            }
          />

          {/* Activity History */}
          <Route
            path={PAGE_ROUTES.history}
            element={
              <ProtectedRoute permission="view:audit">
                <ActivityLogPage />
              </ProtectedRoute>
            }
          />

          {/* Theme Editor */}
          <Route
            path={PAGE_ROUTES.theme_editor}
            element={
              <ProtectedRoute permission="view:theme">
                <ThemeEditorPage />
              </ProtectedRoute>
            }
          />

          {/* Form Builder */}
          <Route
            path={`${PAGE_ROUTES.form_builder}/*`}
            element={
              <ProtectedRoute permission="view:forms">
                <FormBuilderPage />
              </ProtectedRoute>
            }
          />

          {/* Reports */}
          <Route
            path={PAGE_ROUTES.reports}
            element={
              <ProtectedRoute permission="view:reports">
                <ReportsPage />
              </ProtectedRoute>
            }
          />

          {/* Catch-all → redirect to dashboard */}
          <Route
            path="*"
            element={
              <Navigate
                to={
                  currentUser?.landingPage ??
                  (currentUser?.role === 'auditor' ? PAGE_ROUTES.reports : PAGE_ROUTES.dashboard)
                }
                replace
              />
            }
          />
        </Route>
      </Routes>
    </Suspense>
  );
}

// ─── Root App ─────────────────────────────────────────────────────────────────

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <RolesProvider>
          <AuthProvider>
            <ActivityLogProvider>
              <ReferenceDataProvider>
                <RoleSyncBridge>
                  <InnerApp />
                </RoleSyncBridge>
              </ReferenceDataProvider>
            </ActivityLogProvider>
          </AuthProvider>
        </RolesProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
