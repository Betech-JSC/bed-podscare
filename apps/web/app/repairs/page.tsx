'use client';

import React, { useState, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Button,
  Modal,
  useToast,
  ConfirmModal,
  Icon,
  sanitizeInputLive,
  sanitizeSearchQuery,
  resolveOrderStatus,
  formatVND,
} from '@podscare/ui';
import { AppShell } from '../components/AppShell';
import { IntakeWizardModal } from '../components/IntakeWizardModal';
import { CheckoutHandoverModal } from '../components/CheckoutHandoverModal';
import { TechOrderDetailModal } from '../components/TechOrderDetailModal';
import { AdminEditOrderModal } from '../components/AdminEditOrderModal';
import { ConfirmDeleteOrderModal } from '../components/ConfirmDeleteOrderModal';
import { RefundModal } from '../components/RefundModal';
import { usePodsCare } from '../providers';
import { useDebounce } from '../hooks/useDebounce';
import type { RepairOrder, AdditionalServiceItem, OrderDateFilter } from '@podscare/types';
import { repairService, serviceService } from '@podscare/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  normalizeStatusCode,
  canCompleteTechnicalRepair,
  canReturnOrderWithInventoryRestock,
} from './fsm';
import { useSilentPrint, PrintButtonDropdown } from '../components/print';
import { RepairQueuePane } from './components/RepairQueuePane';
import { RepairCanvasPane } from './components/RepairCanvasPane';
import {
  validateOrdersForBatchGrouping,
} from './utils/orderBatchGrouping';
import {
  inferLinkedPartsFromOrderText,
  formatLinkedPartsSummary,
  extractWatchSizeFromText,
} from '../constants/commonIssueCatalog';

function RepairsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { orders, updateOrder, branch, branchId, setBranch, branches, role, currentUser, tenantBranding, invalidateOrders } =
    usePodsCare();

  const normalizeVndPrice = (raw: unknown): number => {
    const val = Number(raw) || 0;
    if (val <= 1) return 0;
    const rounded = Math.round(val);
    if (rounded >= 500 && rounded % 1000 !== 0) return Math.round(rounded / 1000) * 1000;
    return rounded;
  };

  const initialDate = searchParams.get('date') || '';
  const initialDateTypeParam = searchParams.get('date_type');
  const initialDateType =
    initialDateTypeParam === 'completed_at' || initialDateTypeParam === 'handed_over_at'
      ? 'completed_at'
      : 'created_at';
  const initialStatusParam = searchParams.get('status') || '';
  const initialFilterParam = searchParams.get('filter') || '';
  const initialOrderTypeParam = (searchParams.get('order_type') as any) || 'all';
  const initialBranchParam = searchParams.get('branch_id');
  const initialOrderIdParam = searchParams.get('id') || searchParams.get('order_id');
  const initialSearchParam = sanitizeInputLive(
    searchParams.get('search') || searchParams.get('q') || ''
  );

  const backendToStatusLabelMap: Record<string, string> = {
    open: 'Đơn đang mở',
    in_workshop: 'Đang sửa trong xưởng',
    overdue: 'Trễ thời hạn (>24h)',
    inspecting: 'Đang kiểm tra',
    waiting_tech: 'Chờ kỹ thuật',
    assigned: 'Đã nhận đơn',
    waiting_approval: 'Chờ khách duyệt',
    in_repair: 'Đang sửa',
    waiting_parts: 'Chờ linh kiện',
    waiting_qc: 'Chờ QC',
    qc_pending: 'Chờ QC',
    ready_for_return: 'Sẵn sàng trả',
    waiting_pickup: 'Chờ khách nhận',
    completed: 'Hoàn tất',
    rejected: 'Từ chối sửa',
    cancelled: 'Đã hủy',
  };

  const resolvedInitialStatus =
    initialStatusParam || (initialFilterParam === 'overdue' ? 'overdue' : initialFilterParam);

  const initialDfParam = searchParams.get('date_filter') as OrderDateFilter | null;
  const resolveDefaultDateFilter = React.useCallback((): OrderDateFilter => {
    const validDateFilters: OrderDateFilter[] = ['all', 'today', 'yesterday', '3_days', '7_days', '30_days'];
    if (initialDfParam && validDateFilters.includes(initialDfParam)) {
      return initialDfParam;
    }
    if (resolvedInitialStatus || initialSearchParam || initialOrderIdParam) {
      return 'all';
    }
    const effectiveRole = currentUser?.role || role;
    if (effectiveRole === 'admin' || effectiveRole === 'super_admin') {
      return '30_days';
    }
    return '7_days';
  }, [initialDfParam, resolvedInitialStatus, initialSearchParam, initialOrderIdParam, currentUser?.role, role]);

  const [dateFilter, setDateFilter] = useState<OrderDateFilter>(resolveDefaultDateFilter);
  const [hasUserChangedDateFilter, setHasUserChangedDateFilter] = useState<boolean>(false);
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [dateType, setDateType] = useState<'created_at' | 'completed_at'>(initialDateType);
  const [search, setSearch] = useState(initialSearchParam);
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState(
    backendToStatusLabelMap[resolvedInitialStatus] || resolvedInitialStatus
  );
  const [orderTypeFilter, setOrderTypeFilter] = useState<'all' | 'in_store' | 'cod' | 'warranty' | 'special_parts'>(
    ['all', 'in_store', 'cod', 'warranty', 'special_parts'].includes(initialOrderTypeParam)
      ? initialOrderTypeParam
      : 'all'
  );
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number | 'all'>(15);
  const [selectedOrder, setSelectedOrder] = useState<RepairOrder | null>(null);
  const [techCompleteOrder, setTechCompleteOrder] = useState<RepairOrder | null>(null);
  const [intakeModalOpen, setIntakeModalOpen] = useState(false);
  const [initialIntakeType, setInitialIntakeType] = useState<'in_store' | 'cod' | 'warranty'>('in_store');
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [adminEditModalOpen, setAdminEditModalOpen] = useState(false);
  const [adminDeleteModalOpen, setAdminDeleteModalOpen] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [returnOrderToConfirm, setReturnOrderToConfirm] = useState<RepairOrder | null>(null);
  const [returnOrderReason, setReturnOrderReason] = useState<string>('');
  const [isReturningOrder, setIsReturningOrder] = useState<boolean>(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isFulfillingSpecialPart, setIsFulfillingSpecialPart] = useState(false);
  const [isGroupingOrders, setIsGroupingOrders] = useState(false);
  const { printReceipt, currentFormat, isPrinting: isSilentPrinting } = useSilentPrint();

  // Additional services state (CSKH & Admin)
  const [showAddServiceForm, setShowAddServiceForm] = useState(false);
  const [newServiceName, setNewServiceName] = useState('');
  const [newServicePrice, setNewServicePrice] = useState<number | string>('');
  const [newServiceId, setNewServiceId] = useState<number | null>(null);
  const [newServiceNote, setNewServiceNote] = useState('');
  const [serviceError, setServiceError] = useState('');
  const [isSubmittingService, setIsSubmittingService] = useState(false);
  const [availableServices, setAvailableServices] = useState<any[]>([]);
  const [serviceToDelete, setServiceToDelete] = useState<AdditionalServiceItem | null>(null);
  const [isDeletingService, setIsDeletingService] = useState(false);

  // Inline edit COD shipping address (CSKH & Admin)
  const [isEditingShippingAddress, setIsEditingShippingAddress] = useState(false);
  const [shippingAddressInput, setShippingAddressInput] = useState('');
  const [isSavingShippingAddress, setIsSavingShippingAddress] = useState(false);

  // Đồng bộ URL query params
  React.useEffect(() => {
    const statusParam = searchParams.get('status') || '';
    const filterParam = searchParams.get('filter') || '';
    const rawStatus = statusParam || (filterParam === 'overdue' ? 'overdue' : filterParam);
    if (rawStatus) {
      setStatusFilter(backendToStatusLabelMap[rawStatus] || rawStatus);
    }
    const urlSearch = searchParams.get('search') ?? searchParams.get('q');
    if (urlSearch !== null) {
      setSearch(sanitizeInputLive(urlSearch));
    }
    const dfParam = searchParams.get('date_filter') as OrderDateFilter | null;
    const orderIdParam = searchParams.get('id') || searchParams.get('order_id');
    const validDateFilters: OrderDateFilter[] = ['all', 'today', 'yesterday', '3_days', '7_days', '30_days'];
    if (dfParam && validDateFilters.includes(dfParam)) {
      setDateFilter(dfParam);
    } else if (rawStatus || urlSearch || orderIdParam) {
      setDateFilter('all');
    } else if (!hasUserChangedDateFilter) {
      const effectiveRole = currentUser?.role || role;
      setDateFilter(effectiveRole === 'admin' || effectiveRole === 'super_admin' ? '30_days' : '7_days');
    }
  }, [searchParams, role, currentUser?.role, hasUserChangedDateFilter]);

  React.useEffect(() => {
    if (initialBranchParam && branches && branches.length > 0) {
      const b = branches.find((item) => String(item.id) === initialBranchParam);
      if (b) setBranch(b.name, b.id);
    }
    const intakeParam = searchParams.get('intake');
    if (intakeParam === 'warranty') {
      setInitialIntakeType('warranty');
      setIntakeModalOpen(true);
    }
  }, [initialBranchParam, branches, setBranch, searchParams]);

  const statusLabelToBackendParam = React.useCallback((label: string): { status?: string; statuses?: string } => {
    if (!label) return {};
    const map: Record<string, { status?: string; statuses?: string }> = {
      'Đơn đang mở': { status: 'open' },
      'Đang sửa trong xưởng': { status: 'in_workshop' },
      'Trễ thời hạn (>24h)': { status: 'overdue' },
      'Tiếp nhận mới': { statuses: 'received,inspecting' },
      'Đang kiểm tra': { statuses: 'received,inspecting' },
      'Chờ kỹ thuật': { status: 'waiting_tech' },
      'Đã nhận đơn': { status: 'assigned' },
      'Chờ khách duyệt': { status: 'waiting_approval' },
      'Đang sửa': { status: 'in_repair' },
      'Chờ linh kiện': { status: 'waiting_parts' },
      'Chờ QC': { status: 'waiting_qc' },
      'Sẵn sàng trả': { status: 'waiting_pickup' },
      'Chờ khách nhận': { status: 'waiting_pickup' },
      'Hoàn tất': { status: 'completed' },
      'Từ chối sửa': { status: 'rejected' },
      'Đã hủy': { status: 'cancelled' },
      'Hoàn tiền': { status: 'refunded' },
    };
    return map[label] || { status: label };
  }, []);

  const [cachedSummary, setCachedSummary] = useState<Record<string, any> | null>(null);

  const {
    data: apiOrdersData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: [
      'repairs',
      branchId,
      debouncedSearch,
      dateFilter,
      selectedDate,
      dateType,
      statusFilter,
      orderTypeFilter,
      page,
      perPage,
    ],
    queryFn: async () => {
      const params: Record<string, any> = {
        page: perPage === 'all' ? 1 : page,
        per_page: perPage,
      };
      if (perPage === 'all') {
        params.all = true;
      }
      const cleanSearch = sanitizeSearchQuery(debouncedSearch);
      if (selectedDate) {
        params.date = selectedDate;
      } else if (cleanSearch) {
        params.date_filter = 'all';
      } else {
        params.date_filter = dateFilter;
      }
      params.date_type = dateType;

      if (branchId && branchId !== 'all') {
        params.branch_id = branchId;
      }
      if (cleanSearch) {
        params.q = cleanSearch;
      }
      const statusParams = statusLabelToBackendParam(statusFilter);
      if (statusParams.statuses) {
        params.statuses = statusParams.statuses;
      } else if (statusParams.status) {
        params.status = statusParams.status;
      }
      if (orderTypeFilter && orderTypeFilter !== 'all') {
        params.order_type = orderTypeFilter;
      }
      const res = await repairService.getRepairs(params);
      return res?.data || res;
    },
  });

  React.useEffect(() => {
    if (apiOrdersData?.summary) {
      setCachedSummary(apiOrdersData.summary);
    }
  }, [apiOrdersData?.summary]);

  const isRepairsLoading = isLoading || isFetching;

  const mapRawOrder = React.useCallback(
    (o: any, includeBatch = true, fallbackOrder?: any): RepairOrder => {
      const rawStatus = o.status === 'qc_pending' ? 'waiting_qc' : o.status;
      const mappedStatus = resolveOrderStatus(rawStatus || o.status);
      const paidSum = Array.isArray(o.payments)
        ? o.payments
            .filter((p: any) => p?.status === 'paid')
            .reduce((sum: number, p: any) => sum + (Number(p?.amount) || 0), 0)
        : normalizeVndPrice(Number(o.paid_amount ?? o.paidAmount ?? 0) || 0);

      const mappedChecks = Array.isArray(o.intake_checklists)
        ? o.intake_checklists.map((c: any) => ({
            label: c.item_name || c.label || '',
            status:
              c.status === 'pass' ||
              c.status === 'passed' ||
              c.status === 'good' ||
              c.status === 'Hoạt động'
                ? ('Hoạt động' as const)
                : c.status === 'fail' || c.status === 'failed' || c.status === 'Lỗi'
                ? ('Lỗi' as const)
                : ('Không kiểm tra' as const),
          }))
        : Array.isArray(o.checks)
        ? o.checks
        : [];

      const rawBatch = includeBatch ? o.batch_orders || o.batchOrders : undefined;
      const mappedBatchOrders =
        Array.isArray(rawBatch) && rawBatch.length > 0
          ? rawBatch.map((bo: any) => mapRawOrder(bo, false, o))
          : undefined;

      const resolvedOrderType =
        o.order_type || o.orderType || fallbackOrder?.order_type || fallbackOrder?.orderType || 'in_store';
      const resolvedBranchName =
        o.branch?.name ||
        o.branchName ||
        (typeof o.branch === 'string' ? o.branch : undefined) ||
        fallbackOrder?.branch?.name ||
        fallbackOrder?.branchName ||
        (typeof fallbackOrder?.branch === 'string' ? fallbackOrder.branch : undefined) ||
        'Chi nhánh FIXO';
      const resolvedBranchId =
        o.branch_id || o.branch?.id || o.branchId || fallbackOrder?.branch_id || fallbackOrder?.branch?.id || fallbackOrder?.branchId || 1;
      const resolvedDate = (() => {
        const dateVal =
          dateType === 'completed_at'
            ? o.handed_over_at || o.updated_at || o.created_at
            : o.created_at;
        return dateVal
          ? new Intl.DateTimeFormat('vi-VN').format(new Date(dateVal))
          : o.date || fallbackOrder?.date || 'Hôm nay';
      })();
      const resolvedTestNote =
        o.test_note ||
        o.testNote ||
        (Array.isArray(o.intake_checklists)
          ? o.intake_checklists.find((c: any) => c.note)?.note
          : '') ||
        '';

      return {
        id: o.order_code || String(o.id),
        order_type: resolvedOrderType,
        orderType: resolvedOrderType,
        name: o.customer?.name || o.name || fallbackOrder?.customer?.name || fallbackOrder?.name || 'Khách lẻ',
        phone: o.customer?.phone || o.phone || fallbackOrder?.customer?.phone || fallbackOrder?.phone || '',
        deviceCategory: o.device_model?.category || o.deviceCategory || 'AirPods',
        device: o.device_model?.name || o.device || 'AirPods',
        serial: o.serial_number || o.serial || 'Chưa cập nhật',
        issue: o.issue_description || o.issue || 'Kiểm tra',
        status: mappedStatus.label,
        statusType: mappedStatus.type,
        price: normalizeVndPrice(Number(o.total_price) || Number(o.estimated_price) || Number(o.price) || 0),
        total_price: normalizeVndPrice(Number(o.total_price) || Number(o.price) || 0),
        paid_amount: paidSum,
        paidAmount: paidSum,
        payments: Array.isArray(o.payments) ? o.payments : [],
        initial_price: normalizeVndPrice(
          o.initial_price !== null && o.initial_price !== undefined
            ? Number(o.initial_price)
            : Number(o.total_price) || Number(o.price) || 0
        ),
        initialPrice: normalizeVndPrice(
          o.initial_price !== null && o.initial_price !== undefined
            ? Number(o.initial_price)
            : Number(o.total_price) || Number(o.price) || 0
        ),
        additional_services: Array.isArray(o.additional_services)
          ? o.additional_services
          : Array.isArray(o.additionalServices)
          ? o.additionalServices
          : [],
        additionalServices: Array.isArray(o.additional_services)
          ? o.additional_services
          : Array.isArray(o.additionalServices)
          ? o.additionalServices
          : [],
        device_model_id: o.device_model_id || o.device_model?.id || null,
        tech: o.technician?.name || o.tech || 'Chưa phân công',
        technicianId: o.technician_id ?? o.technician?.id ?? o.technicianId ?? null,
        technician_id: o.technician_id ?? o.technician?.id ?? o.technician_id ?? null,
        date: resolvedDate,
        branch: resolvedBranchName,
        branchId: resolvedBranchId,
        branchName: resolvedBranchName,
        accessories: o.accessories,
        appearance: o.appearance_notes || o.appearance,
        checks: mappedChecks,
        testNote: resolvedTestNote,
        test_note: resolvedTestNote,
        repairNote: o.repair_note || o.repairNote,
        partsUsed: o.parts_used_summary || o.partsUsed,
        parts_needed: o.parts_needed ?? o.partsNeeded,
        partsNeeded: o.parts_needed ?? o.partsNeeded,
        special_parts_needed: o.special_parts_needed ?? o.specialPartsNeeded,
        specialPartsNeeded: o.special_parts_needed ?? o.specialPartsNeeded,
        special_parts_status: o.special_parts_status ?? o.specialPartsStatus,
        specialPartsStatus: o.special_parts_status ?? o.specialPartsStatus,
        special_parts_requested_at: o.special_parts_requested_at ?? o.specialPartsRequestedAt,
        specialPartsRequestedAt: o.special_parts_requested_at ?? o.specialPartsRequestedAt,
        special_parts_fulfilled_at: o.special_parts_fulfilled_at ?? o.specialPartsFulfilledAt,
        specialPartsFulfilledAt: o.special_parts_fulfilled_at ?? o.specialPartsFulfilledAt,
        warranty_terms_days:
          o.warranty_terms_days ?? (o.warranty_months ? Number(o.warranty_months) * 30 : undefined),
        warranty_months:
          o.warranty_months ?? (o.warranty_terms_days ? Math.round(Number(o.warranty_terms_days) / 30) : undefined),
        paused_at: o.paused_at ?? o.pausedAt,
        pausedAt: o.paused_at ?? o.pausedAt,
        finalCheck: o.final_check_result || o.finalCheck,
        qcIssue: o.qc_note || o.qcIssue,
        acceptedAt: o.tech_accepted_at || o.acceptedAt,
        startedAt: o.repair_started_at || o.startedAt,
        completedAt: o.repair_completed_at || o.completedAt,
        customerApprovedAt: o.customer_approved_at || o.customerApprovedAt,
        createdAt: o.created_at || o.createdAt,
        createdBy:
          o.created_by_user?.name ||
          o.createdBy ||
          fallbackOrder?.created_by_user?.name ||
          fallbackOrder?.createdBy ||
          'FIXO',
        intake_batch_code: o.intake_batch_code || fallbackOrder?.intake_batch_code,
        batchOrders: mappedBatchOrders,
        shipping_address: o.shipping_address || o.shippingAddress || null,
        shippingAddress: o.shipping_address || o.shippingAddress || null,
        tenant: o.tenant || tenantBranding || currentUser?.tenant || fallbackOrder?.tenant || undefined,
      };
    },
    [dateType, tenantBranding, currentUser?.tenant]
  );

  const rawMappedOrders: RepairOrder[] = useMemo(() => {
    const raw = apiOrdersData?.data || apiOrdersData;
    const list = Array.isArray(raw) ? raw : [];

    return list.map((o: any) => mapRawOrder(o, true));
  }, [apiOrdersData, mapRawOrder]);

  const effectiveSummary = apiOrdersData?.summary || cachedSummary;

  const statusReconciliationCounts = useMemo(() => {
    const allCount = Number(effectiveSummary?.all_count ?? apiOrdersData?.total ?? rawMappedOrders.length) || 0;
    const openCount = Number(effectiveSummary?.open_count ?? 0) || 0;
    const inWorkshopCount = Number(effectiveSummary?.in_workshop_count ?? 0) || 0;
    const waitingPickupCount = Number(effectiveSummary?.waiting_pickup_count ?? 0) || 0;
    const completedCount = Number(effectiveSummary?.completed_count ?? 0) || 0;

    return {
      all: allCount,
      allCount,
      active: openCount,
      openCount,
      inWorkshop: inWorkshopCount,
      inWorkshopCount,
      waitingPickup: waitingPickupCount,
      waitingPickupCount,
      completed: completedCount,
      completedCount,
    };
  }, [effectiveSummary, apiOrdersData?.total, rawMappedOrders.length]);

  const orderCounts = useMemo(() => {
    return {
      total: Number(effectiveSummary?.total ?? apiOrdersData?.total ?? rawMappedOrders.length) || 0,
      inStore: Number(effectiveSummary?.in_store_count ?? 0) || 0,
      cod: Number(effectiveSummary?.cod_count ?? 0) || 0,
      warranty: Number(effectiveSummary?.warranty_count ?? 0) || 0,
      specialParts: Number(effectiveSummary?.special_parts_count ?? 0) || 0,
    };
  }, [effectiveSummary, apiOrdersData?.total, rawMappedOrders.length]);

  const filteredOrders: RepairOrder[] = rawMappedOrders;

  React.useEffect(() => {
    setPage(1);
  }, [orderTypeFilter, statusFilter, search, dateFilter, selectedDate, dateType, branchId]);

  const total = Number(apiOrdersData?.total ?? filteredOrders.length) || 0;
  const lastPage =
    perPage === 'all'
      ? 1
      : Math.max(1, Number(apiOrdersData?.last_page ?? Math.ceil(total / Math.max(1, Number(perPage) || 15))));
  const currentPage =
    perPage === 'all'
      ? 1
      : Math.min(Math.max(1, Number(apiOrdersData?.current_page ?? page)), lastPage);
  const from =
    total === 0
      ? 0
      : Number(apiOrdersData?.from ?? (perPage === 'all' ? 1 : (currentPage - 1) * (Number(perPage) || 15) + 1));
  const to =
    total === 0
      ? 0
      : Number(apiOrdersData?.to ?? (perPage === 'all' ? total : Math.min(total, currentPage * (Number(perPage) || 15))));

  React.useEffect(() => {
    const handleOperationalEvent = (e: any) => {
      const detail = e.detail;
      const evName = detail?.eventName || detail?.payload?.eventName || '';
      const pType = detail?.type || detail?.payload?.type || '';
      if (evName === 'order.waiting_parts' || pType === 'order_waiting_parts' || evName.startsWith('order.')) {
        refetch();
      }
    };
    window.addEventListener('podscare:operational_event', handleOperationalEvent);
    return () => {
      window.removeEventListener('podscare:operational_event', handleOperationalEvent);
    };
  }, [refetch]);

  // Lazy-fetch chi tiết đơn đầy đủ (GET /api/v1/orders/{id}) khi mở modal chi tiết / sửa / thanh toán / in
  const selectedOrderDetailId = selectedOrder?.id || null;
  const {
    data: selectedOrderDetail,
    isLoading: isLoadingSelectedOrderDetail,
    isFetching: isFetchingSelectedOrderDetail,
    isError: isSelectedOrderDetailError,
    refetch: refetchSelectedOrderDetail,
  } = useQuery({
    queryKey: ['order-detail', selectedOrderDetailId],
    queryFn: async () => {
      if (!selectedOrderDetailId) return null;
      const res = await repairService.getRepairById(selectedOrderDetailId);
      const o = res?.data || res;
      return o ? mapRawOrder(o, true) : null;
    },
    enabled: Boolean(selectedOrderDetailId),
    staleTime: 30 * 1000,
  });

  const isSelectedOrderHydrated = Boolean(
    selectedOrder &&
      selectedOrderDetail &&
      String(selectedOrderDetail.id) === String(selectedOrder.id)
  );

  const hydratedSelectedOrder = useMemo(() => {
    if (!selectedOrder) return null;
    if (selectedOrderDetail && String(selectedOrderDetail.id) === String(selectedOrder.id)) {
      return {
        ...selectedOrder,
        ...selectedOrderDetail,
        tenant:
          selectedOrderDetail.tenant ||
          selectedOrder.tenant ||
          tenantBranding ||
          currentUser?.tenant ||
          undefined,
      };
    }
    return selectedOrder;
  }, [selectedOrder, selectedOrderDetail, tenantBranding, currentUser?.tenant]);

  // Đồng bộ dữ liệu detail trả về từ GET /orders/{id} vào selectedOrder để Canvas, Modal và Print dùng đủ quan hệ
  React.useEffect(() => {
    if (selectedOrderDetail && selectedOrder && String(selectedOrderDetail.id) === String(selectedOrder.id)) {
      setSelectedOrder((prev) => {
        if (!prev || String(prev.id) !== String(selectedOrderDetail.id)) return prev;
        return {
          ...prev,
          ...selectedOrderDetail,
          tenant: selectedOrderDetail.tenant || prev.tenant || tenantBranding || currentUser?.tenant || undefined,
        };
      });
    }
  }, [selectedOrderDetail, tenantBranding, currentUser?.tenant]);

  // Lazy-fetch chi tiết đơn đầy đủ khi mở TechOrderDetailModal trực tiếp từ hàng bảng
  const techCompleteOrderId = techCompleteOrder?.id || null;
  const { data: techCompleteOrderDetail } = useQuery({
    queryKey: ['order-detail', techCompleteOrderId],
    queryFn: async () => {
      if (!techCompleteOrderId) return null;
      const res = await repairService.getRepairById(techCompleteOrderId);
      const o = res?.data || res;
      return o ? mapRawOrder(o, true) : null;
    },
    enabled: Boolean(techCompleteOrderId),
    staleTime: 30 * 1000,
  });

  const hydratedTechCompleteOrder = useMemo(() => {
    if (!techCompleteOrder) return null;
    if (techCompleteOrderDetail && String(techCompleteOrderDetail.id) === String(techCompleteOrder.id)) {
      return { ...techCompleteOrder, ...techCompleteOrderDetail };
    }
    return techCompleteOrder;
  }, [techCompleteOrder, techCompleteOrderDetail]);

  React.useEffect(() => {
    if (!initialOrderIdParam) return;
    const target = filteredOrders.find((o) => String(o.id) === String(initialOrderIdParam));
    if (target) {
      setSelectedOrder(target);
      return;
    }
    let active = true;
    repairService
      .getRepairById(initialOrderIdParam)
      .then((res) => {
        if (!active) return;
        const o = res?.data || res;
        if (o) setSelectedOrder(mapRawOrder(o, true));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialOrderIdParam, filteredOrders, mapRawOrder]);

  const handleResumeOrder = async (orderToResume: RepairOrder) => {
    try {
      setIsTransitioning(true);
      await repairService.transition(orderToResume.id, { transition: 'in_repair' });
      refetch();
      if (invalidateOrders) await invalidateOrders();
      toast(`Đã chuyển trạng thái: Tiếp tục sửa chữa. KTV đã nhận được thông báo.`, 'success');

      const updated: RepairOrder = {
        ...orderToResume,
        status: 'Đang sửa',
        statusType: 'progress',
        paused_at: null,
        pausedAt: null,
      };
      updateOrder(updated);
      if (selectedOrder && selectedOrder.id === orderToResume.id) {
        setSelectedOrder(updated);
      }
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể mở lại ca sửa.';
      toast(errMsg, 'error');
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleFulfillSpecialPart = async (orderToFulfill: RepairOrder) => {
    try {
      setIsFulfillingSpecialPart(true);
      await repairService.fulfillSpecialPart(orderToFulfill.id, true);
      toast(`Đã xác nhận mua linh kiện cho đơn ${orderToFulfill.id}! Đơn đã được chuyển về bàn sửa KTV.`, 'success');
      refetch();
      if (invalidateOrders) await invalidateOrders();

      const updated: RepairOrder = {
        ...orderToFulfill,
        status: 'Đang sửa',
        statusType: 'progress',
        special_parts_status: 'purchased',
        specialPartsStatus: 'purchased',
        special_parts_fulfilled_at: new Date().toISOString(),
        specialPartsFulfilledAt: new Date().toISOString(),
        paused_at: null,
        pausedAt: null,
      };
      updateOrder(updated);
      if (selectedOrder && selectedOrder.id === orderToFulfill.id) {
        setSelectedOrder(updated);
      }
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể xác nhận đã mua linh kiện.';
      toast(errMsg, 'error');
    } finally {
      setIsFulfillingSpecialPart(false);
    }
  };

  const selectedOrderBatchOrders = useMemo(() => {
    if (!selectedOrder) return undefined;
    if (selectedOrder.batchOrders && selectedOrder.batchOrders.length > 1) {
      return selectedOrder.batchOrders;
    }
    if (selectedOrder.intake_batch_code) {
      const allCandidateOrders =
        rawMappedOrders.length > 0
          ? rawMappedOrders
          : filteredOrders.length > 0
          ? filteredOrders
          : orders;
      const siblings = allCandidateOrders.filter(
        (o: RepairOrder) => o.intake_batch_code === selectedOrder.intake_batch_code
      );
      if (siblings.length > 1) return siblings;
    }
    return undefined;
  }, [selectedOrder, rawMappedOrders, filteredOrders, orders]);

  const handleGroupOrdersBatch = async (
    selectedOrdersToGroup: RepairOrder[],
    shouldPrint: boolean
  ): Promise<boolean> => {
    const validation = validateOrdersForBatchGrouping(selectedOrdersToGroup);
    if (!validation.valid) {
      toast(validation.reason || 'Không thể gộp nhóm các đơn đã chọn.', 'error');
      return false;
    }

    setIsGroupingOrders(true);
    try {
      const orderIds = selectedOrdersToGroup.map((o) => o.id);
      const res = await repairService.groupOrdersBatch(orderIds);
      const payload = res?.data || res;
      const rawUpdatedOrders = Array.isArray(payload?.orders)
        ? payload.orders
        : Array.isArray(payload)
        ? payload
        : null;
      const resolvedBatchCode =
        payload?.intake_batch_code ||
        (rawUpdatedOrders && rawUpdatedOrders[0]?.intake_batch_code) ||
        `IB26-${Date.now().toString().slice(-6)}`;

      const mergedOrdersBase: RepairOrder[] = rawUpdatedOrders
        ? rawUpdatedOrders.map((rawItem: any) => {
            const mapped = mapRawOrder(rawItem, false);
            const fallback = selectedOrdersToGroup.find((s) => s.id === mapped.id);
            return fallback
              ? {
                  ...fallback,
                  ...mapped,
                  checks: mapped.checks && mapped.checks.length > 0 ? mapped.checks : fallback.checks,
                  intake_batch_code: mapped.intake_batch_code || resolvedBatchCode,
                }
              : {
                  ...mapped,
                  intake_batch_code: mapped.intake_batch_code || resolvedBatchCode,
                };
          })
        : selectedOrdersToGroup.map((o) => ({
            ...o,
            intake_batch_code: resolvedBatchCode,
          }));

      const mergedOrders: RepairOrder[] = mergedOrdersBase.map((ord) => ({
        ...ord,
        batchOrders: mergedOrdersBase,
      }));

      for (const ord of mergedOrders) {
        updateOrder(ord);
      }
      if (selectedOrder) {
        const matchedSelected = mergedOrders.find((m) => m.id === selectedOrder.id);
        if (matchedSelected) {
          setSelectedOrder(matchedSelected);
        }
      }

      await refetch();
      if (invalidateOrders) await invalidateOrders();

      toast(`Đã gộp ${mergedOrders.length} thiết bị vào nhóm ${resolvedBatchCode}.`, 'success');

      if (shouldPrint && mergedOrders.length > 0) {
        toast(
          `Đang gửi lệnh in phiếu gộp ${mergedOrders.length} thiết bị (${currentFormat.toUpperCase()})...`,
          'info'
        );
        printReceipt(mergedOrders, currentFormat);
      }
      return true;
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.data?.message ||
        err?.message ||
        'Không thể gộp nhóm đơn hàng.';
      toast(errMsg, 'error');
      return false;
    } finally {
      setIsGroupingOrders(false);
    }
  };

  const moneyFormatted = (n: number) => (n ? formatVND(n) : '—');

  const isTechRole =
    role === 'tech' ||
    (role as string) === 'technician' ||
    currentUser?.role === 'tech' ||
    currentUser?.role === 'technician';

  const canManageAdditionalServices = ['cskh', 'admin', 'super_admin', 'inventory', 'qc', 'tech', 'technician'].includes(
    (role || currentUser?.role || 'cskh') as string
  );
  const canManageShippingAddress = ['cskh', 'admin', 'super_admin', 'inventory', 'qc', 'tech', 'technician'].includes(
    (role || currentUser?.role || 'cskh') as string
  );
  const canEditOrderComprehensive = ['admin', 'super_admin', 'cskh', 'inventory', 'qc', 'tech', 'technician'].includes(
    (role || currentUser?.role || 'cskh') as string
  );

  React.useEffect(() => {
    if (selectedOrder) {
      setShippingAddressInput(selectedOrder.shipping_address || (selectedOrder as any).shippingAddress || '');
      setIsEditingShippingAddress(false);
    }
  }, [selectedOrder]);

  const handleSaveShippingAddress = async () => {
    if (!selectedOrder) return;
    setIsSavingShippingAddress(true);
    try {
      const addressValue = shippingAddressInput.trim() || null;
      await repairService.updateOrder(selectedOrder.id, {
        shipping_address: addressValue,
      });

      const updated: RepairOrder = {
        ...selectedOrder,
        shipping_address: addressValue,
        shippingAddress: addressValue,
      };

      updateOrder(updated);
      setSelectedOrder(updated);
      setIsEditingShippingAddress(false);
      const isWarranty = selectedOrder.order_type === 'warranty' || (selectedOrder as any).orderType === 'warranty';
      toast(
        isWarranty
          ? 'Đã cập nhật địa chỉ gửi trả bảo hành thành công!'
          : 'Đã cập nhật địa chỉ giao hàng COD thành công!',
        'success'
      );
      refetch();
      if (invalidateOrders) invalidateOrders();
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể cập nhật địa chỉ giao hàng.';
      toast(errMsg, 'error');
    } finally {
      setIsSavingShippingAddress(false);
    }
  };

  const selectedOrderId = selectedOrder?.id;
  const selectedOrderDeviceModelId = (selectedOrder as any)?.device_model_id;

  React.useEffect(() => {
    let active = true;
    if (!selectedOrderId || !showAddServiceForm) return;
    serviceService
      .getServices({ device_model_id: selectedOrderDeviceModelId || undefined })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.data?.data)
          ? res.data.data
          : Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res)
          ? res
          : [];
        setAvailableServices(list);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedOrderId, selectedOrderDeviceModelId, showAddServiceForm]);

  const handleAddAdditionalService = async () => {
    if (!selectedOrder) return;

    if (!newServiceName.trim()) {
      setServiceError('Vui lòng chọn hoặc nhập tên dịch vụ bổ sung');
      return;
    }

    const priceNum = typeof newServicePrice === 'number' ? newServicePrice : Number(newServicePrice);
    if (!priceNum || isNaN(priceNum) || priceNum <= 0) {
      setServiceError('Đơn giá dịch vụ là bắt buộc và phải lớn hơn 0 VNĐ');
      return;
    }

    setServiceError('');
    setIsSubmittingService(true);

    try {
      const watchSize =
        extractWatchSizeFromText(selectedOrder.accessories) ||
        extractWatchSizeFromText(selectedOrder.issue);
      const inferredLinkedParts = inferLinkedPartsFromOrderText(
        newServiceName.trim(),
        selectedOrder.deviceCategory || selectedOrder.device,
        watchSize
      ).linkedParts;

      const res = await repairService.addAdditionalService(selectedOrder.id, {
        name: newServiceName.trim(),
        price: priceNum,
        service_id: newServiceId || undefined,
        note: newServiceNote.trim() || undefined,
        added_by_role: role || currentUser?.role || 'cskh',
        linked_parts: inferredLinkedParts.length > 0 ? inferredLinkedParts : undefined,
      });

      const updatedRaw = res?.data?.data || res?.data || res;
      toast(`Đã thêm dịch vụ "${newServiceName.trim()}" cho đơn ${selectedOrder.id}!`, 'success');

      const newAdditional = Array.isArray(updatedRaw.additional_services)
        ? updatedRaw.additional_services.map((s: any, idx: number, arr: any[]) =>
            idx === arr.length - 1 && (!s.linked_parts || s.linked_parts.length === 0)
              ? { ...s, linked_parts: inferredLinkedParts }
              : s
          )
        : [
            ...(selectedOrder.additional_services || []),
            {
              id: 'srv_' + Date.now(),
              name: newServiceName.trim(),
              price: priceNum,
              note: newServiceNote.trim() || null,
              created_at: new Date().toISOString(),
              created_by_name: 'CSKH',
              added_by_role: 'cskh',
              linked_parts: inferredLinkedParts,
            },
          ];

      const addedPartsSummary = formatLinkedPartsSummary(inferredLinkedParts, watchSize);
      const existingPartsNeeded = (selectedOrder.parts_needed || selectedOrder.partsNeeded || '').trim();
      const mergedPartsNeeded = [existingPartsNeeded, addedPartsSummary]
        .filter(Boolean)
        .filter((v, idx, a) => a.indexOf(v) === idx)
        .join(', ');

      const newTotalPrice = normalizeVndPrice(
        updatedRaw.total_price !== undefined
          ? Number(updatedRaw.total_price)
          : normalizeVndPrice(selectedOrder.initial_price ?? selectedOrder.price) +
              newAdditional.reduce((s: number, i: any) => s + (Number(i.price) || 0), 0)
      );

      const normalizedInitialPrice = normalizeVndPrice(
        updatedRaw.initial_price !== undefined
          ? Number(updatedRaw.initial_price)
          : selectedOrder.initial_price ?? selectedOrder.price
      );

      const updatedOrder: RepairOrder = {
        ...selectedOrder,
        price: newTotalPrice,
        total_price: newTotalPrice,
        initial_price: normalizedInitialPrice,
        initialPrice: normalizedInitialPrice,
        parts_needed: mergedPartsNeeded || selectedOrder.parts_needed,
        partsNeeded: mergedPartsNeeded || selectedOrder.partsNeeded,
        additional_services: newAdditional,
        additionalServices: newAdditional,
      };

      setSelectedOrder(updatedOrder);
      updateOrder(updatedOrder);
      if (invalidateOrders) await invalidateOrders();
      refetch();

      setNewServiceName('');
      setNewServicePrice('');
      setNewServiceId(null);
      setNewServiceNote('');
      setShowAddServiceForm(false);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể thêm dịch vụ bổ sung';
      setServiceError(errMsg);
      toast(errMsg, 'error');
    } finally {
      setIsSubmittingService(false);
    }
  };

  const handleDeleteAdditionalService = async () => {
    if (!selectedOrder || !serviceToDelete) return;

    setIsDeletingService(true);
    try {
      const res = await repairService.deleteAdditionalService(selectedOrder.id, serviceToDelete.id);
      const updatedRaw = res?.data?.data || res?.data || res;
      toast(`Đã hủy dịch vụ "${serviceToDelete.name}" thành công!`, 'success');

      const newAdditional = Array.isArray(updatedRaw.additional_services)
        ? updatedRaw.additional_services
        : (selectedOrder.additional_services || []).filter((s) => s.id !== serviceToDelete.id);

      const newTotalPrice = normalizeVndPrice(
        updatedRaw.total_price !== undefined
          ? Number(updatedRaw.total_price)
          : normalizeVndPrice(selectedOrder.initial_price ?? selectedOrder.price) +
              newAdditional.reduce((s: number, i: any) => s + (Number(i.price) || 0), 0)
      );

      const updatedOrder: RepairOrder = {
        ...selectedOrder,
        price: newTotalPrice,
        total_price: newTotalPrice,
        additional_services: newAdditional,
        additionalServices: newAdditional,
      };

      setSelectedOrder(updatedOrder);
      updateOrder(updatedOrder);
      if (invalidateOrders) await invalidateOrders();
      refetch();
      setServiceToDelete(null);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể xóa dịch vụ bổ sung';
      toast(errMsg, 'error');
    } finally {
      setIsDeletingService(false);
    }
  };

  const statusOptions = [
    { value: 'Đơn đang mở', label: 'Đơn đang mở' },
    { value: 'Đang sửa trong xưởng', label: 'Đang sửa trong xưởng' },
    { value: 'Chờ khách nhận', label: 'Chờ khách nhận' },
    { value: 'Trễ thời hạn (>24h)', label: 'Trễ thời hạn (>24h)' },
    { value: 'Tiếp nhận mới', label: 'Tiếp nhận mới' },
    { value: 'Chờ kỹ thuật', label: 'Chờ kỹ thuật' },
    { value: 'Đã nhận đơn', label: 'Đã nhận đơn' },
    { value: 'Đang kiểm tra', label: 'Đang kiểm tra' },
    { value: 'Đang sửa', label: 'Đang sửa' },
    { value: 'Chờ linh kiện', label: 'Chờ linh kiện' },
    { value: 'Chờ QC', label: 'Chờ QC' },
    { value: 'Sẵn sàng trả', label: 'Sẵn sàng trả' },
    { value: 'Hoàn tất', label: 'Hoàn tất' },
  ];

  const handleUpdateStatus = async (
    nextStatus: string,
    nextType: any,
    targetStatus?: string
  ) => {
    if (!selectedOrder || isTransitioning) return;

    const statusToTransitionMap: Record<string, string> = {
      'Đang sửa': 'in_repair',
      'Chờ QC': 'waiting_qc',
      'Sẵn sàng trả': 'ready_for_return',
      'Hoàn tất': 'completed',
      'Chờ kỹ thuật': 'waiting_tech',
      'Chờ khách duyệt': 'waiting_approval',
      'Chờ linh kiện': 'waiting_parts',
      'Khách từ chối': 'rejected',
      'Đã hủy': 'cancelled',
      'Chờ khách nhận': 'waiting_pickup',
      'Cần sửa lại': 'rework_needed',
    };
    const transitionKey =
      targetStatus || statusToTransitionMap[nextStatus] || normalizeStatusCode(nextStatus);

    // Chốt chặn Payment Gate trên UI: Nếu đơn có total_price > 0 và chưa thanh toán đủ,
    // mở CheckoutHandoverModal ("Thu tiền & Trả máy") thay vì gọi transition('completed') khô;
    // đơn 0 ₫ (bảo hành/miễn phí) hoặc đã thanh toán đủ vẫn hoàn tất bình thường.
    if (transitionKey === 'completed') {
      const orderTotal = normalizeVndPrice(selectedOrder.total_price ?? selectedOrder.price ?? 0);
      const discountAmt = normalizeVndPrice(selectedOrder.discount_amount ?? 0);
      const effectiveTotal = Math.max(0, orderTotal - discountAmt);
      const paidSum = Array.isArray(selectedOrder.payments)
        ? selectedOrder.payments
            .filter((p: any) => p?.status === 'paid')
            .reduce((s: number, p: any) => s + (Number(p?.amount) || 0), 0)
        : normalizeVndPrice(selectedOrder.paid_amount ?? selectedOrder.paidAmount ?? 0);

      if (effectiveTotal > 0 && paidSum < effectiveTotal) {
        setCheckoutModalOpen(true);
        return;
      }
    }

    setIsTransitioning(true);
    const previousOrder = { ...selectedOrder };
    const prevStatus = selectedOrder.status;
    const prevType = selectedOrder.statusType;

    const updated: RepairOrder = {
      ...selectedOrder,
      status: nextStatus,
      statusType: nextType,
    };
    updateOrder(updated);
    setSelectedOrder(updated);

    try {
      if (transitionKey) {
        await repairService.transition(selectedOrder.id, { transition: transitionKey });
        refetch();
        if (invalidateOrders) await invalidateOrders();
      }
      toast(`Đã cập nhật ${selectedOrder.id} sang: ${nextStatus}`, 'success');
    } catch (err: any) {
      const revertedOrder: RepairOrder = {
        ...previousOrder,
        status: prevStatus,
        statusType: prevType,
      };
      updateOrder(revertedOrder);
      setSelectedOrder(revertedOrder);

      const errMsg =
        err?.response?.data?.message ||
        err?.data?.message ||
        err?.message ||
        'Không thể chuyển trạng thái do vi phạm quy tắc quy trình FSM.';
      toast(errMsg, 'error');
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleConfirmReturnOrderWithRestock = async () => {
    if (!returnOrderToConfirm || isReturningOrder) return;
    setIsReturningOrder(true);
    try {
      const noteText =
        returnOrderReason.trim() || 'Hoàn trả đơn hàng - hoàn trả linh kiện về kho';
      await repairService.transition(returnOrderToConfirm.id, {
        transition: 'cancelled',
        status: 'cancelled',
        notes: noteText,
      });
      const updated: RepairOrder = {
        ...returnOrderToConfirm,
        status: 'Đã hủy',
        statusType: 'gray',
      };
      updateOrder(updated);
      if (selectedOrder && selectedOrder.id === returnOrderToConfirm.id) {
        setSelectedOrder(updated);
      }
      setReturnOrderToConfirm(null);
      setReturnOrderReason('');
      refetch();
      if (invalidateOrders) await invalidateOrders();
      toast(
        `Đã hoàn trả đơn hàng ${returnOrderToConfirm.id} & cộng trả lại linh kiện vào kho thành công!`,
        'success'
      );
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.data?.message ||
        err?.message ||
        'Không thể hoàn trả đơn hàng.';
      toast(errMsg, 'error');
    } finally {
      setIsReturningOrder(false);
    }
  };

  return (
    <AppShell crumbName="Đơn sửa chữa">
      <div className="space-y-4">
        {/* Page Heading */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[#81908a] uppercase tracking-[1.05px] mb-0.5 flex items-center gap-2">
              <span>OPERATIONS</span>
              <span className="w-1.5 h-1.5 rounded-full bg-[#176b51]" />
              <span className="text-[#176b51] font-bold truncate">
                {branchId === 'all' ? 'Toàn bộ chi nhánh' : branch}
              </span>
            </div>
            <h1 className="font-heading font-bold text-xl sm:text-2xl text-[#17231f] m-0 leading-tight">
              Quản lý đơn sửa chữa
            </h1>
            <p className="hidden sm:block text-xs text-[#81908a] mt-0.5 mb-0">
              Theo dõi toàn bộ vòng đời tiếp nhận, kiểm định và bàn giao theo từng chi nhánh.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto flex-none">
            <Button
              variant="outline"
              size="md"
              data-testid="repairs-warranty-intake-btn"
              onClick={() => {
                setInitialIntakeType('warranty');
                setIntakeModalOpen(true);
              }}
              className="h-9 px-2.5 sm:px-3.5 text-xs sm:text-sm bg-[#e9f4ef] text-[#176b51] border-[#cde4d8] hover:bg-[#d8ede1] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Icon name="shield" size={14} />
              <span>Tiếp nhận bảo hành</span>
            </Button>
            <Button
              variant="primary"
              size="md"
              icon="plus"
              data-testid="intake-main-btn"
              onClick={() => {
                setInitialIntakeType('in_store');
                setIntakeModalOpen(true);
              }}
              className="h-9 px-2.5 sm:px-3.5 text-xs sm:text-sm flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <span>Tiếp nhận thiết bị</span>
            </Button>
          </div>
        </div>

        {/* Master Queue & Table Pane */}
        <RepairQueuePane
          orderTypeFilter={orderTypeFilter}
          setOrderTypeFilter={(val) => {
            setOrderTypeFilter(val);
            setPage(1);
          }}
          orderCounts={orderCounts}
          dateType={dateType}
          setDateType={(val) => {
            setDateType(val);
            setPage(1);
          }}
          selectedDate={selectedDate}
          setSelectedDate={(val) => {
            setSelectedDate(val);
            setPage(1);
          }}
          dateFilter={dateFilter}
          setDateFilter={(val) => {
            setHasUserChangedDateFilter(true);
            setDateFilter(val);
            setPage(1);
          }}
          role={role}
          currentUserRole={currentUser?.role}
          statusFilter={statusFilter}
          setStatusFilter={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          statusOptions={statusOptions}
          statusReconciliationCounts={statusReconciliationCounts}
          search={search}
          setSearch={(val) => {
            setSearch(val);
            setPage(1);
          }}
          branch={branch}
          branchId={branchId}
          branches={branches}
          setBranch={(name, id) => {
            setBranch(name, id);
            setPage(1);
          }}
          isRepairsLoading={isRepairsLoading}
          isError={isError}
          refetch={refetch}
          filteredOrders={filteredOrders}
          page={currentPage}
          setPage={setPage}
          perPage={perPage}
          setPerPage={setPerPage}
          total={total}
          currentPage={currentPage}
          lastPage={lastPage}
          from={from}
          to={to}
          serverPaginated={true}
          isTechRole={isTechRole}
          isFulfillingSpecialPart={isFulfillingSpecialPart}
          isGroupingOrders={isGroupingOrders}
          onGroupOrders={handleGroupOrdersBatch}
          onSelectOrder={(order) => setSelectedOrder(order)}
          onOpenIntakeModal={() => setIntakeModalOpen(true)}
          onOpenTechComplete={(order) => setTechCompleteOrder(order)}
          onOpenCheckout={(order) => {
            setSelectedOrder(order);
            setCheckoutModalOpen(true);
          }}
          onResumeOrder={handleResumeOrder}
          onFulfillSpecialPart={handleFulfillSpecialPart}
          moneyFormatted={moneyFormatted}
        />
      </div>

      {/* Order Detail Modal (RepairCanvasPane) */}
      {selectedOrder && (
        <Modal
          isOpen={Boolean(selectedOrder)}
          onClose={() => setSelectedOrder(null)}
          maxWidth="lg"
          eyebrow={`REPAIR ORDER · ${selectedOrder.id}`}
          title={`${selectedOrder.device} · ${selectedOrder.name}`}
          subtitle={`Số điện thoại: ${selectedOrder.phone} · Ngày tiếp nhận: ${selectedOrder.date} · ${
            selectedOrder.order_type === 'warranty' || selectedOrder.orderType === 'warranty'
              ? 'Đơn tiếp nhận bảo hành'
              : selectedOrder.order_type === 'cod' || selectedOrder.orderType === 'cod'
              ? 'Đơn COD (Khách tỉnh)'
              : 'Đơn tại cửa hàng'
          }`}
          footer={
            <div className="flex flex-col gap-2 w-full">
              {/* Row 1: Utility actions (left) + Destructive / Refund actions (right) */}
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="flex flex-wrap items-center gap-1.5">
                  <PrintButtonDropdown
                    order={selectedOrder}
                    batchOrders={selectedOrderBatchOrders}
                    isPrinting={isSilentPrinting}
                    direction="up"
                    onPrint={(ordOrOrds, fmt) => {
                      if (Array.isArray(ordOrOrds)) {
                        toast(
                          `Đang gửi lệnh in phiếu gộp ${ordOrOrds.length} thiết bị (${fmt.toUpperCase()})...`,
                          'info'
                        );
                        printReceipt(ordOrOrds, fmt);
                      } else {
                        toast(`Đang gửi lệnh in phiếu ${ordOrOrds.id} (${fmt.toUpperCase()})...`, 'info');
                        printReceipt(ordOrOrds, fmt);
                      }
                    }}
                    variant="secondary"
                    size="sm"
                    buttonText="In phiếu tiếp nhận"
                  />

                  {canEditOrderComprehensive && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon="edit"
                      data-testid="admin-edit-order-btn"
                      onClick={() => setAdminEditModalOpen(true)}
                      className="!h-8 text-xs text-[#176b51] border-[#cde4d8] hover:bg-[#e9f4ef] font-bold whitespace-nowrap leading-none"
                    >
                      Sửa toàn diện
                    </Button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    title="Mở trang tra cứu"
                    onClick={() => router.push(`/track/${selectedOrder.id}`)}
                    className="!h-8 text-xs text-[#4a5c54] border-[#d6dfda] hover:bg-[#f6f8f6] font-semibold whitespace-nowrap leading-none"
                  >
                    Tra cứu ↗
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canReturnOrderWithInventoryRestock(selectedOrder.status) && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon="refresh"
                      data-testid="return-order-restock-btn"
                      title="Hoàn trả đơn hàng (Hoàn kho)"
                      disabled={isTransitioning || isReturningOrder}
                      onClick={() => {
                        setReturnOrderReason('');
                        setReturnOrderToConfirm(selectedOrder);
                      }}
                      className="!h-8 text-xs text-[#bc5b52] border-[#f5c2c2] hover:bg-[#fbeaea] font-bold whitespace-nowrap leading-none"
                    >
                      Hoàn trả đơn (Hoàn kho)
                    </Button>
                  )}

                  {['completed', 'ready_for_return', 'waiting_pickup'].includes(
                    normalizeStatusCode(selectedOrder.status)
                  ) &&
                    normalizeStatusCode(selectedOrder.status) !== 'refunded' &&
                    ['admin', 'super_admin', 'cashier', 'cskh'].includes(role || '') && (
                      <Button
                        variant="outline"
                        size="sm"
                        icon="payments"
                        data-testid="refund-order-btn"
                        onClick={() => setRefundModalOpen(true)}
                        className="!h-8 text-xs text-[#bc5b52] border-[#f5c2c2] hover:bg-[#fbeaea] font-bold whitespace-nowrap leading-none"
                      >
                        Hoàn tiền đơn
                      </Button>
                    )}

                  {(role === 'admin' || role === 'super_admin') && (
                    <Button
                      variant="danger"
                      size="sm"
                      icon="trash"
                      data-testid="admin-delete-order-btn"
                      onClick={() => setAdminDeleteModalOpen(true)}
                      className="!h-8 text-xs font-bold whitespace-nowrap leading-none"
                    >
                      Xóa đơn
                    </Button>
                  )}
                </div>
              </div>

              {/* Row 2: Primary Workflow CTAs + Close */}
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full pt-2 border-t border-[#e9eeeb]">
                <Button
                  variant="ghost"
                  size="md"
                  onClick={() => setSelectedOrder(null)}
                  className="text-xs sm:text-sm"
                >
                  Đóng
                </Button>

                <div className="flex flex-wrap items-center gap-2">
                  {canCompleteTechnicalRepair(selectedOrder.status, role || currentUser?.role) && (
                    <Button
                      variant="primary"
                      size="md"
                      icon="check"
                      data-testid="repairs-modal-tech-complete-btn"
                      onClick={() => setTechCompleteOrder(selectedOrder)}
                      className="bg-[#176b51] hover:bg-[#10583f] text-white font-bold text-xs sm:text-sm shadow-sm whitespace-nowrap"
                    >
                      Hoàn thành sửa chữa
                    </Button>
                  )}

                  {['ready_for_return', 'waiting_pickup', 'in_repair', 'waiting_qc'].includes(
                    normalizeStatusCode(selectedOrder.status)
                  ) && (
                    <Button
                      variant="primary"
                      size="md"
                      icon="payments"
                      data-testid="cskh-checkout-btn"
                      onClick={() => setCheckoutModalOpen(true)}
                      className="bg-[#176b51] hover:bg-[#10583f] text-white font-bold text-xs sm:text-sm shadow-sm whitespace-nowrap"
                    >
                      Thu tiền & Trả máy
                    </Button>
                  )}
                </div>
              </div>
            </div>
          }
        >
          <RepairCanvasPane
            order={selectedOrder}
            batchOrders={selectedOrderBatchOrders}
            onSelectOrder={(bo) => {
              const preservedBatch =
                bo.batchOrders && bo.batchOrders.length > 1
                  ? bo.batchOrders
                  : selectedOrderBatchOrders;
              setSelectedOrder(
                preservedBatch && preservedBatch.length > 1
                  ? {
                      ...bo,
                      intake_batch_code: bo.intake_batch_code || selectedOrder?.intake_batch_code,
                      batchOrders: preservedBatch,
                    }
                  : bo
              );
            }}
            role={role}
            isTechRole={isTechRole}
            canManageAdditionalServices={canManageAdditionalServices}
            canManageShippingAddress={canManageShippingAddress}
            isTransitioning={isTransitioning}
            isFulfillingSpecialPart={isFulfillingSpecialPart}
            onFulfillSpecialPart={handleFulfillSpecialPart}
            onResumeOrder={handleResumeOrder}
            onUpdateStatus={handleUpdateStatus}
            onQuickTechComplete={(order) => {
              setSelectedOrder(null);
              setTechCompleteOrder(order);
            }}
            onQuickCheckout={() => setCheckoutModalOpen(true)}
            onOpenQc={(orderId) => router.push(`/qc?id=${orderId}`)}
            onReturnOrder={(order) => {
              setReturnOrderReason('');
              setReturnOrderToConfirm(order);
            }}
            showAddServiceForm={showAddServiceForm}
            setShowAddServiceForm={setShowAddServiceForm}
            newServiceName={newServiceName}
            setNewServiceName={setNewServiceName}
            newServicePrice={newServicePrice}
            setNewServicePrice={setNewServicePrice}
            newServiceId={newServiceId}
            setNewServiceId={setNewServiceId}
            newServiceNote={newServiceNote}
            setNewServiceNote={setNewServiceNote}
            serviceError={serviceError}
            setServiceError={setServiceError}
            isSubmittingService={isSubmittingService}
            availableServices={availableServices}
            onAddAdditionalService={handleAddAdditionalService}
            onRequestDeleteService={setServiceToDelete}
            isEditingShippingAddress={isEditingShippingAddress}
            setIsEditingShippingAddress={setIsEditingShippingAddress}
            shippingAddressInput={shippingAddressInput}
            setShippingAddressInput={setShippingAddressInput}
            isSavingShippingAddress={isSavingShippingAddress}
            onSaveShippingAddress={handleSaveShippingAddress}
            moneyFormatted={moneyFormatted}
            normalizeVndPrice={normalizeVndPrice}
          />
        </Modal>
      )}

      {/* Intake Wizard Modal */}
      {intakeModalOpen && (
        <IntakeWizardModal
          isOpen={intakeModalOpen}
          initialIntakeType={initialIntakeType}
          defaultOrderType={initialIntakeType}
          onClose={() => setIntakeModalOpen(false)}
          onSuccess={() => {
            setIntakeModalOpen(false);
            refetch();
            if (invalidateOrders) invalidateOrders();
          }}
        />
      )}

      {/* CSKH Simplified Checkout Modal */}
      {checkoutModalOpen && selectedOrder && (
        <CheckoutHandoverModal
          isOpen={checkoutModalOpen}
          order={selectedOrder}
          onClose={() => setCheckoutModalOpen(false)}
          onSuccess={(updatedOrder) => {
            const mergedOrder: RepairOrder = {
              ...updatedOrder,
              tenant:
                updatedOrder.tenant ||
                selectedOrder?.tenant ||
                tenantBranding ||
                currentUser?.tenant ||
                undefined,
            };
            setCheckoutModalOpen(false);
            setSelectedOrder(mergedOrder);
            updateOrder(mergedOrder);
            queryClient.invalidateQueries({ queryKey: ['order-detail', mergedOrder.id] });
            refetch();
            if (invalidateOrders) invalidateOrders();
          }}
        />
      )}

      {/* Admin / Staff Edit Order Modal (Sửa toàn diện) */}
      {adminEditModalOpen && selectedOrder && canEditOrderComprehensive && (
        <AdminEditOrderModal
          isOpen={adminEditModalOpen}
          order={hydratedSelectedOrder || selectedOrder}
          isDetailLoading={
            !isSelectedOrderHydrated &&
            (isLoadingSelectedOrderDetail || isFetchingSelectedOrderDetail)
          }
          isDetailReady={isSelectedOrderHydrated}
          detailError={
            isSelectedOrderDetailError
              ? 'Không thể tải đầy đủ chi tiết đơn hàng. Vui lòng thử lại trước khi lưu.'
              : null
          }
          onRetryDetail={() => {
            void refetchSelectedOrderDetail();
          }}
          onClose={() => setAdminEditModalOpen(false)}
          onSuccess={(updatedOrder) => {
            const mergedOrder: RepairOrder = {
              ...updatedOrder,
              tenant:
                updatedOrder.tenant ||
                selectedOrder?.tenant ||
                tenantBranding ||
                currentUser?.tenant ||
                undefined,
            };
            setAdminEditModalOpen(false);
            setSelectedOrder(mergedOrder);
            updateOrder(mergedOrder);
            queryClient.invalidateQueries({ queryKey: ['order-detail', mergedOrder.id] });
            refetch();
            if (invalidateOrders) invalidateOrders();
          }}
        />
      )}

      {/* Confirm Modal Hoàn Trả Đơn Hàng (Hoàn Kho Linh Kiện) */}
      {returnOrderToConfirm && (
        <ConfirmModal
          isOpen={Boolean(returnOrderToConfirm)}
          onClose={() => {
            if (!isReturningOrder) setReturnOrderToConfirm(null);
          }}
          onConfirm={handleConfirmReturnOrderWithRestock}
          title="Xác nhận hoàn trả đơn hàng & hoàn kho linh kiện"
          description={
            <div data-testid="return-order-restock-confirm-modal" className="space-y-3 text-xs">
              <div>
                Bạn có chắc chắn muốn hoàn trả đơn hàng{' '}
                <strong className="text-[#17231f] font-mono">{returnOrderToConfirm.id}</strong> (
                {returnOrderToConfirm.device} · {returnOrderToConfirm.name})?
              </div>
              <div className="p-2.5 bg-[#fbeaea] border border-[#f5c2c2] rounded-[8px] text-[#bc5b52] font-semibold">
                Linh kiện đã xuất cho đơn này sẽ được cộng trả lại vào kho.
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#4a5c54] mb-1">
                  Lý do hoàn trả đơn hàng (tùy chọn):
                </label>
                <input
                  type="text"
                  data-testid="return-order-reason-input"
                  value={returnOrderReason}
                  onChange={(e) => setReturnOrderReason(e.target.value)}
                  placeholder="Nhập lý do khách không sửa nữa / hoàn trả đơn hàng..."
                  className="w-full h-9 px-3 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#17231f] outline-none focus:border-[#176b51]"
                />
              </div>
            </div>
          }
          confirmText="Xác nhận hoàn trả & hoàn kho"
          cancelText="Giữ lại đơn"
          variant="danger"
          loading={isReturningOrder}
        />
      )}

      {/* Admin Confirm Delete Order Modal */}
      {adminDeleteModalOpen && selectedOrder && (role === 'admin' || role === 'super_admin') && (
        <ConfirmDeleteOrderModal
          isOpen={adminDeleteModalOpen}
          order={selectedOrder}
          onClose={() => setAdminDeleteModalOpen(false)}
          onSuccess={() => {
            setAdminDeleteModalOpen(false);
            setSelectedOrder(null);
            refetch();
            if (invalidateOrders) invalidateOrders();
          }}
        />
      )}

      {/* Refund Order Modal */}
      {refundModalOpen && selectedOrder && (
        <RefundModal
          isOpen={refundModalOpen}
          onClose={() => setRefundModalOpen(false)}
          order={selectedOrder}
          onSuccess={async () => {
            setRefundModalOpen(false);
            setSelectedOrder(null);
            refetch();
            if (invalidateOrders) await invalidateOrders();
          }}
        />
      )}

      {/* Tech Order Detail / Complete Repair Modal */}
      {hydratedTechCompleteOrder && (
        <TechOrderDetailModal
          isOpen={Boolean(hydratedTechCompleteOrder)}
          order={hydratedTechCompleteOrder}
          onClose={() => setTechCompleteOrder(null)}
          onCompleteSuccess={() => {
            if (techCompleteOrder?.id) {
              queryClient.invalidateQueries({ queryKey: ['order-detail', techCompleteOrder.id] });
            }
            setTechCompleteOrder(null);
            refetch();
            if (invalidateOrders) invalidateOrders();
          }}
          currentUser={currentUser}
          invalidateOrders={invalidateOrders}
          updateOrder={updateOrder}
        />
      )}

      {/* Confirm Modal Xóa Dịch Vụ Bổ Sung */}
      {serviceToDelete && (
        <ConfirmModal
          isOpen={Boolean(serviceToDelete)}
          onClose={() => setServiceToDelete(null)}
          onConfirm={handleDeleteAdditionalService}
          title="Xác nhận hủy dịch vụ bổ sung"
          description={
            <div>
              Bạn có chắc chắn muốn hủy dịch vụ{' '}
              <strong className="text-[#17231f]">&ldquo;{serviceToDelete.name}&rdquo;</strong>?
              <div className="mt-2 p-2 bg-[#fbeaea] rounded text-xs text-[#bc5b52]">
                Số tiền <strong>{moneyFormatted(serviceToDelete.price)}</strong> sẽ tự động được trừ lại khỏi tổng thanh toán của đơn hàng.
              </div>
            </div>
          }
          confirmText="Xác nhận xóa"
          cancelText="Giữ lại"
          variant="danger"
          loading={isDeletingService}
        />
      )}
    </AppShell>
  );
}

export default function RepairsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-[#81908a]">Đang tải đơn sửa chữa...</div>}>
      <RepairsPageContent />
    </Suspense>
  );
}
