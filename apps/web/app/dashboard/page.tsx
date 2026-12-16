'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  useToast,
  formatVND as sharedFormatVND,
  resolveOrderStatus,
} from '@podscare/ui';
import { AppShell } from '../components/AppShell';
import { IntakeWizardModal } from '../components/IntakeWizardModal';
import { TechOrderDetailModal } from '../components/TechOrderDetailModal';
import { CheckoutHandoverModal } from '../components/CheckoutHandoverModal';
import { AdminDashboardView } from './components/AdminDashboardView';
import { CskhDashboardView } from './components/CskhDashboardView';
import { TechDashboardView } from './components/TechDashboardView';
import { RevenueDrilldownModal } from './components/RevenueDrilldownModal';
import { fetchAndDownloadRevenueExcelReport } from './utils/revenueExcelExport';
import { usePodsCare } from '../providers';
import { useShift } from '../providers/ShiftProvider';
import { useDebounce } from '../hooks/useDebounce';
import type { RepairOrder, RevenueOrderBreakdownItem } from '@podscare/types';
import { kpiService, repairService } from '@podscare/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSilentPrint } from '../components/print';

const formatDateInGmt7 = (date: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { role, currentUser, updateOrder, branchId, branch, invalidateOrders } = usePodsCare();
  const { refreshShift } = useShift();

  const [intakeModalOpen, setIntakeModalOpen] = useState(false);
  const [initialIntakeType, setInitialIntakeType] = useState<'in_store' | 'cod' | 'warranty'>('in_store');
  const [cskhPendingModalOpen, setCskhPendingModalOpen] = useState(false);
  const [period, setPeriod] = useState<'7_days' | '14_days' | '30_days'>('14_days');

  const todayStr = React.useMemo(() => formatDateInGmt7(new Date()), []);
  const yesterdayStr = React.useMemo(() => {
    const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return formatDateInGmt7(d);
  }, []);
  const sevenDaysAgoStr = React.useMemo(() => {
    const d = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
    return formatDateInGmt7(d);
  }, []);
  const monthStartStr = React.useMemo(() => {
    const parts = todayStr.split('-');
    return parts.length === 3 ? `${parts[0]}-${parts[1]}-01` : todayStr;
  }, [todayStr]);

  const [activePreset, setActivePreset] = useState<'today' | 'yesterday' | '7_days' | '30_days' | 'custom'>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => formatDateInGmt7(new Date()));
  const [fromDate, setFromDate] = useState<string>(() => formatDateInGmt7(new Date()));
  const [toDate, setToDate] = useState<string>(() => formatDateInGmt7(new Date()));

  const handleDateRangeChange = React.useCallback(
    (nextFromRaw: string, nextToRaw: string) => {
      const cleanFrom = (nextFromRaw || todayStr).trim();
      const cleanTo = (nextToRaw || cleanFrom || todayStr).trim();
      const [normFrom, normTo] =
        cleanFrom <= cleanTo ? [cleanFrom, cleanTo] : [cleanTo, cleanFrom];

      setFromDate(normFrom);
      setToDate(normTo);
      setSelectedDate(normTo);

      if (normFrom === normTo && normFrom === todayStr) {
        setActivePreset('today');
      } else if (normFrom === normTo && normFrom === yesterdayStr) {
        setActivePreset('yesterday');
      } else if (normFrom === sevenDaysAgoStr && normTo === todayStr) {
        setActivePreset('7_days');
      } else if (normFrom === monthStartStr && normTo === todayStr) {
        setActivePreset('30_days');
      } else {
        setActivePreset('custom');
      }
    },
    [todayStr, yesterdayStr, sevenDaysAgoStr, monthStartStr]
  );

  const handleSingleDateChange = React.useCallback(
    (val: string) => {
      handleDateRangeChange(val, val);
    },
    [handleDateRangeChange]
  );

  // Technician Workspace State
  const [techTab, setTechTab] = useState<'my_orders' | 'available' | 'completed'>('my_orders');
  const [selectedTechOrder, setSelectedTechOrder] = useState<RepairOrder | null>(null);
  const [techModalOpen, setTechModalOpen] = useState(false);
  const [isTechSubmitting, setIsTechSubmitting] = useState(false);
  const [isLoadingTechOrderDetail, setIsLoadingTechOrderDetail] = useState(false);
  const { printReceipt, isPrinting: isSilentPrinting } = useSilentPrint();

  // Checkout Handover Modal State
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [checkoutOrder, setCheckoutOrder] = useState<RepairOrder | null>(null);

  // Customer Revenue & Debt Drill-Down Modal State
  const [drilldownModalOpen, setDrilldownModalOpen] = useState(false);
  const [drilldownPeriod, setDrilldownPeriod] = useState<'month' | 'day'>('month');
  const [drilldownFilter, setDrilldownFilter] = useState<'all' | 'collected' | 'uncollected'>('all');
  const [drilldownSearch, setDrilldownSearch] = useState('');
  const debouncedDrilldownSearch = useDebounce(drilldownSearch, 300);
  const [drilldownPage, setDrilldownPage] = useState<number>(1);
  const [drilldownPerPage, setDrilldownPerPage] = useState<number | 'all'>(15);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [drilldownSortKey, setDrilldownSortKey] = useState<
    'customer' | 'order' | 'total' | 'collected' | 'uncollected'
  >('uncollected');
  const [drilldownSortDir, setDrilldownSortDir] = useState<'asc' | 'desc'>('desc');

  React.useEffect(() => {
    setDrilldownPage(1);
  }, [
    drilldownPeriod,
    drilldownFilter,
    debouncedDrilldownSearch,
    drilldownSortKey,
    drilldownSortDir,
    fromDate,
    toDate,
    branchId,
  ]);

  const handleOpenDrilldownModal = (
    targetPeriod: 'month' | 'day',
    targetFilter: 'all' | 'collected' | 'uncollected'
  ) => {
    setDrilldownPeriod(targetPeriod);
    setDrilldownFilter(targetFilter);
    setDrilldownSearch('');
    setDrilldownPage(1);
    setDrilldownModalOpen(true);
  };

  const handleDrilldownSort = (
    key: 'customer' | 'order' | 'total' | 'collected' | 'uncollected'
  ) => {
    if (drilldownSortKey === key) {
      setDrilldownSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setDrilldownSortKey(key);
      setDrilldownSortDir(key === 'customer' || key === 'order' ? 'asc' : 'desc');
    }
  };

  // Đấu nối KPI Dashboard API (Single Source of Truth)
  const {
    data: kpiData,
    isLoading: isLoadingKpi,
    isFetching: isFetchingKpi,
  } = useQuery({
    queryKey: ['kpi-dashboard', branchId, period, selectedDate, fromDate, toDate],
    queryFn: async () => {
      const res = await kpiService.getDashboardKpi({
        branch_id: branchId && branchId !== 'all' ? branchId : undefined,
        period,
        date: selectedDate,
        from_date: fromDate,
        to_date: toDate,
      });
      return res?.data || res;
    },
  });

  const isKpiLoading = isLoadingKpi || isFetchingKpi;

  const moneyFormatted = (n: number) => (n ? sharedFormatVND(n) : '—');
  const formatVND = (n?: number | string | null) => sharedFormatVND(n);

  const isCskhRole = role === 'cskh';
  const isTechRole = role === 'tech' || (role as string) === 'technician';
  const isAdminRole = !isCskhRole && !isTechRole;
  const currentUserId = currentUser?.id ? Number(currentUser.id) : null;

  const mapRawDashboardOrder = React.useCallback((o: any): RepairOrder => {
    const mappedStatus = resolveOrderStatus(o.status);
    const mappedChecks = Array.isArray(o.intake_checklists)
      ? o.intake_checklists.map((c: any) => ({
          label: c.item_name || c.item_label || c.label || c.item_key || '',
          status:
            c.status === 'pass' || c.status === 'passed' || c.status === 'good' || c.status === 'ok' || c.status === 'Hoạt động'
              ? ('Hoạt động' as const)
              : c.status === 'fail' || c.status === 'failed' || c.status === 'broken' || c.status === 'error' || c.status === 'Lỗi'
              ? ('Lỗi' as const)
              : ('Không kiểm tra' as const),
        }))
      : [];
    const mappedPhotos = Array.isArray(o.intake_photos)
      ? o.intake_photos.map((p: any) => ({
          name: p.photo_type || p.name || 'Ảnh thiết bị',
          url: p.photo_url || p.file_path || p.url,
        }))
      : [];
    const paidSum = Array.isArray(o.payments)
      ? o.payments
          .filter((p: any) => p?.status === 'paid' || p?.status === 'completed')
          .reduce((sum: number, p: any) => sum + (Number(p?.amount) || 0), 0)
      : Number(o.paid_amount ?? o.paidAmount ?? 0) || 0;

    return {
      id: o.order_code || String(o.id),
      order_type: o.order_type || o.orderType || 'in_store',
      orderType: o.order_type || o.orderType || 'in_store',
      name: o.customer?.name || 'Khách lẻ',
      phone: o.customer?.phone || '',
      deviceCategory: o.device_model?.category || 'AirPods',
      device: o.device_model?.name || 'AirPods',
      device_model_id: o.device_model_id || o.device_model?.id || null,
      serial: o.serial_number || 'Chưa cập nhật',
      issue: o.issue_description || 'Kiểm tra',
      status: mappedStatus.label,
      statusType: mappedStatus.type,
      price: Number(o.total_price) || Number(o.estimated_price) || 0,
      total_price: Number(o.total_price) || Number(o.estimated_price) || 0,
      paid_amount: paidSum,
      tech: o.technician?.name || 'Chưa phân công',
      technicianId: o.technician_id ?? o.technician?.id ?? null,
      technician_id: o.technician_id ?? o.technician?.id ?? null,
      date: o.created_at
        ? new Intl.DateTimeFormat('vi-VN').format(new Date(o.created_at))
        : 'Hôm nay',
      createdAt: o.created_at,
      branch: o.branch?.name || branch || 'Chi nhánh FIXO',
      branchId: o.branch_id || o.branch?.id || 1,
      branchName: o.branch?.name || branch || 'Chi nhánh FIXO',
      accessories: o.accessories,
      appearance: o.appearance_notes,
      testNote: o.test_note || o.testNote || '',
      test_note: o.test_note || o.testNote || '',
      repairNote: o.repair_note,
      partsUsed: o.parts_used_summary,
      parts_needed: o.parts_needed,
      partsNeeded: o.parts_needed,
      special_parts_needed: o.special_parts_needed,
      specialPartsNeeded: o.special_parts_needed,
      special_parts_status: o.special_parts_status,
      specialPartsStatus: o.special_parts_status,
      additional_services: Array.isArray(o.additional_services) ? o.additional_services : [],
      additionalServices: Array.isArray(o.additional_services) ? o.additional_services : [],
      warranty_terms_days: o.warranty_terms_days,
      warranty_months: o.warranty_months,
      checks: mappedChecks,
      photos: mappedPhotos,
    };
  }, [branch]);

  const branchQueryParam = branchId && branchId !== 'all' ? branchId : undefined;

  // Role-gated lightweight order queries (per_page=15, slim payload — không phụ thuộc usePodsCare().orders)
  const { data: adminRecentData } = useQuery({
    queryKey: ['dashboard-admin-recent', branchId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        page: 1,
        per_page: 15,
        date_filter: 'all',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isAdminRole,
    staleTime: 30 * 1000,
  });

  const { data: adminUnfinishedData } = useQuery({
    queryKey: ['dashboard-admin-unfinished', branchId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        statuses: 'in_repair,waiting_parts,assigned,rework_needed',
        page: 1,
        per_page: 15,
        date_filter: 'all',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isAdminRole,
    staleTime: 30 * 1000,
  });

  const { data: cskhReadyData } = useQuery({
    queryKey: ['dashboard-cskh-ready', branchId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        statuses: 'ready_for_return,waiting_pickup',
        page: 1,
        per_page: 15,
        date_filter: 'all',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isCskhRole,
    staleTime: 30 * 1000,
  });

  const { data: cskhOpenData } = useQuery({
    queryKey: ['dashboard-cskh-open', branchId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        status: 'open',
        page: 1,
        per_page: 15,
        date_filter: 'all',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isCskhRole,
    staleTime: 30 * 1000,
  });

  const { data: techActiveData } = useQuery({
    queryKey: ['dashboard-tech-active', branchId, currentUserId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        statuses: 'assigned,in_repair,waiting_parts,rework_needed',
        technician_id: currentUserId || undefined,
        page: 1,
        per_page: 15,
        date_filter: '7_days',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isTechRole,
    staleTime: 30 * 1000,
  });

  const { data: techAvailableData } = useQuery({
    queryKey: ['dashboard-tech-available', branchId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        statuses: 'waiting_tech,received,inspecting',
        technician_id: 'unassigned',
        page: 1,
        per_page: 15,
        date_filter: '7_days',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isTechRole,
    staleTime: 30 * 1000,
  });

  const { data: techCompletedData } = useQuery({
    queryKey: ['dashboard-tech-completed', branchId, currentUserId],
    queryFn: async () => {
      const res = await repairService.getRepairs({
        statuses: 'ready_for_return,waiting_qc,waiting_pickup,completed',
        technician_id: currentUserId || undefined,
        page: 1,
        per_page: 15,
        date_filter: 'today',
        branch_id: branchQueryParam,
      });
      return res?.data || res;
    },
    enabled: isTechRole,
    staleTime: 30 * 1000,
  });

  const invalidateDashboardQueries = React.useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['kpi-dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['kpi-orders-breakdown'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-admin-recent'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-admin-unfinished'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-cskh-ready'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-cskh-open'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-tech-active'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-tech-available'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-tech-completed'] });
  }, [queryClient]);

  const branchOrders: RepairOrder[] = React.useMemo(() => {
    const raw = adminRecentData?.data;
    return Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
  }, [adminRecentData, mapRawDashboardOrder]);

  const unfinishedTechOrders: RepairOrder[] = React.useMemo(() => {
    const raw = adminUnfinishedData?.data;
    return Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
  }, [adminUnfinishedData, mapRawDashboardOrder]);
  const unfinishedTechOrdersTotal = Number(
    adminUnfinishedData?.total ?? unfinishedTechOrders.length
  );

  // CSKH Ready-for-Return & Pending calculations (server-backed)
  const cskhReadyOrders: RepairOrder[] = React.useMemo(() => {
    const raw = cskhReadyData?.data;
    return Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
  }, [cskhReadyData, mapRawDashboardOrder]);
  const cskhReadyTotal = Number(cskhReadyData?.total ?? cskhReadyOrders.length);

  const cskhPendingOrders: RepairOrder[] = React.useMemo(() => {
    const raw = cskhOpenData?.data;
    const list = Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
    const priority: Record<string, number> = {
      'Sẵn sàng trả': 1,
      'Chờ khách nhận': 1,
      'Cần sửa lại': 2,
      'Chờ QC': 3,
      'Chờ kỹ thuật': 4,
      'Đã nhận đơn': 5,
      'Đang sửa': 6,
    };
    return [...list].sort((a, b) => (priority[a.status] || 9) - (priority[b.status] || 9));
  }, [cskhOpenData, mapRawDashboardOrder]);
  const cskhPendingTotal = Number(cskhOpenData?.total ?? cskhPendingOrders.length);
  const cskhBranchOrdersTotal = Number(
    cskhOpenData?.summary?.all_count ?? kpiData?.total_orders ?? cskhPendingTotal
  );
  const cskhHandedOverCount = Number(
    cskhOpenData?.summary?.completed_count ?? kpiData?.completed_orders ?? 0
  );

  // Tech Queue calculations (server-backed)
  const techActiveOrders: RepairOrder[] = React.useMemo(() => {
    const raw = techActiveData?.data;
    return Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
  }, [techActiveData, mapRawDashboardOrder]);

  const techAvailableOrders: RepairOrder[] = React.useMemo(() => {
    const raw = techAvailableData?.data;
    return Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
  }, [techAvailableData, mapRawDashboardOrder]);

  const techCompletedOrders: RepairOrder[] = React.useMemo(() => {
    const raw = techCompletedData?.data;
    return Array.isArray(raw) ? raw.map(mapRawDashboardOrder) : [];
  }, [techCompletedData, mapRawDashboardOrder]);

  const formatWorkshopDuration = (createdAtStr?: string) => {
    if (!createdAtStr) return '—';
    try {
      const created = new Date(createdAtStr);
      if (isNaN(created.getTime())) return createdAtStr;
      const diffMs = Math.max(0, Date.now() - created.getTime());
      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      const days = Math.floor(hours / 24);
      const remHours = hours % 24;
      if (days > 0) return `${days} ngày ${remHours > 0 ? `${remHours}h` : ''}`.trim();
      if (hours > 0) return `${hours} giờ`;
      const mins = Math.max(1, Math.floor(diffMs / (1000 * 60)));
      return `${mins} phút`;
    } catch {
      return '—';
    }
  };

  const handleOpenOrderDetail = async (orderCode: string, orderId?: number) => {
    const localPool = [
      ...branchOrders,
      ...unfinishedTechOrders,
      ...cskhReadyOrders,
      ...cskhPendingOrders,
      ...techActiveOrders,
      ...techAvailableOrders,
      ...techCompletedOrders,
    ];
    const found = localPool.find(
      (o) =>
        String(o.id) === String(orderCode) ||
        (orderId !== undefined && String(o.id) === String(orderId)) ||
        (o as any).order_code === orderCode ||
        (o as any).orderCode === orderCode
    );
    if (found) {
      const enriched: RepairOrder = {
        ...found,
        checks: found.checks || [],
        photos: found.photos || [],
        accessories: found.accessories,
        appearance: found.appearance,
        testNote: found.testNote || found.test_note || '',
        parts_needed: found.parts_needed || found.partsNeeded,
        special_parts_needed: found.special_parts_needed || found.specialPartsNeeded,
        special_parts_status: found.special_parts_status || found.specialPartsStatus,
        additional_services: found.additional_services || found.additionalServices || [],
        order_type: found.order_type || found.orderType || 'in_store',
        warranty_terms_days: found.warranty_terms_days,
        warranty_months: found.warranty_months,
      };
      setSelectedTechOrder(enriched);
      setTechModalOpen(true);

      if ((!enriched.checks || enriched.checks.length === 0) && (!enriched.photos || enriched.photos.length === 0)) {
        try {
          const detailRes = await repairService.getRepairById(orderId ?? found.id);
          const raw = detailRes?.data || detailRes;
          if (raw && (raw.order_code || raw.id)) {
            const fullMapped = mapRawDashboardOrder(raw);
            setSelectedTechOrder((prev) =>
              prev && prev.id === enriched.id
                ? {
                    ...prev,
                    ...fullMapped,
                  }
                : prev
            );
          }
        } catch {
          // ignore fallback error
        }
      }
      return;
    }

    // Lazy-fetch trực tiếp từ GET /api/v1/orders/{id} để mở modal ngay trên /dashboard
    try {
      const lookupId = orderId !== undefined ? orderId : orderCode;
      const detailRes = await repairService.getRepairById(lookupId);
      const raw = detailRes?.data || detailRes;
      if (raw && (raw.order_code || raw.id)) {
        setSelectedTechOrder(mapRawDashboardOrder(raw));
        setTechModalOpen(true);
        return;
      }
    } catch {
      // fallback redirect below
    }
    router.push(`/repairs?search=${encodeURIComponent(orderCode)}`);
  };

  const handleOpenCheckout = (item: any) => {
    const found = branchOrders.find(
      (o) =>
        String(o.id) === String(item.order_code) ||
        String(o.id) === String(item.id) ||
        (o as any).order_code === item.order_code ||
        (o as any).orderCode === item.order_code
    );
    const targetOrder: RepairOrder = (found || {
      id: String(item.order_code || item.id),
      name: item.customer_name || 'Khách hàng',
      phone: item.customer_phone || '',
      device: item.device_name || item.device_model || 'Thiết bị',
      issue: item.issue_description || 'Sửa chữa',
      status: item.status || 'Chờ khách nhận',
      statusType: 'ready',
      price: Number(item.total_price) || 0,
      total_price: Number(item.total_price) || 0,
      paid_amount: Number(item.collected_amount) || 0,
      tech: item.technician_name || 'Chưa phân công',
      date: new Date().toISOString(),
      branch: branch || 'Chi nhánh',
      branchId: branchId || undefined,
    }) as any;

    setCheckoutOrder(targetOrder);
    setCheckoutModalOpen(true);
  };

  const handleOpenTechModal = React.useCallback(
    async (order: RepairOrder) => {
      if (isLoadingTechOrderDetail) return;
      setIsLoadingTechOrderDetail(true);
      try {
        const res = await repairService.getRepairById(order.id);
        const raw = res?.data || res;
        if (raw && (raw.order_code || raw.id)) {
          setSelectedTechOrder({
            ...order,
            ...mapRawDashboardOrder(raw),
          });
          setTechModalOpen(true);
        } else {
          toast(`Không thể tải đầy đủ chi tiết đơn ${order.id}. Vui lòng thử lại.`, 'error');
        }
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message ||
          err?.message ||
          `Không thể tải chi tiết đơn ${order.id}. Vui lòng thử lại.`;
        toast(errMsg, 'error');
      } finally {
        setIsLoadingTechOrderDetail(false);
      }
    },
    [isLoadingTechOrderDetail, mapRawDashboardOrder, toast]
  );

  const handlePrintRoutingSlip = async (order: RepairOrder) => {
    toast(`Đang gửi lệnh in tem khay K80 cho đơn ${order.id}...`, 'info');
    await printReceipt(order, 'k80', true);
  };

  const handleGrabTechOrder = async (order: RepairOrder) => {
    if (isTechSubmitting) return;
    setIsTechSubmitting(true);
    try {
      await repairService.transition(order.id, {
        transition: 'in_repair',
        status: 'Đang sửa',
        technician_id: currentUser?.id,
      });
      if (invalidateOrders) await invalidateOrders();
      invalidateDashboardQueries();
      toast(`Bạn đã nhận đơn ${order.id} vào bàn sửa chữa!`, 'success');
      setTechTab('my_orders');
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể nhận đơn sửa chữa.';
      toast(errMsg, 'error');
    } finally {
      setIsTechSubmitting(false);
    }
  };

  const handlePauseWaitingParts = async (order: RepairOrder) => {
    try {
      await repairService.transition(order.id, { transition: 'waiting_parts', status: 'Chờ linh kiện' });
      if (invalidateOrders) await invalidateOrders();
      invalidateDashboardQueries();
      toast(`Đã tạm dừng đơn ${order.id} chờ linh kiện`, 'info');
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể tạm dừng chờ linh kiện.';
      toast(errMsg, 'error');
    }
  };

  const handleResumeRepair = async (order: RepairOrder) => {
    try {
      await repairService.transition(order.id, { transition: 'in_repair', status: 'Đang sửa' });
      if (invalidateOrders) await invalidateOrders();
      invalidateDashboardQueries();
      toast(`Đã tiếp tục sửa chữa đơn ${order.id}`, 'success');
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không thể tiếp tục sửa chữa.';
      toast(errMsg, 'error');
    }
  };

  // Statistics for Dashboard Cards
  const activeOrdersCount =
    kpiData?.operational_summary?.active_orders ?? kpiData?.active_orders ?? 0;
  const todayOrdersCount = kpiData?.intake_today ?? 0;
  const completedCount = kpiData?.completed_orders ?? 0;
  const inspectingCount = kpiData?.workload_by_status?.inspecting ?? 0;
  const waitingApprovalCount = kpiData?.workload_by_status?.waiting_approval ?? 0;
  const repairingCount = kpiData?.workload_by_status?.in_repair ?? 0;
  const readyCount = kpiData?.workload_by_status?.ready_for_return ?? 0;
  const reconciliation = kpiData?.period_reconciliation ?? kpiData?.reconciliation;

  const waitingPickupCount =
    kpiData?.operational_summary?.waiting_pickup_orders ??
    kpiData?.reconciliation?.ready_for_pickup_count ??
    0;
  const activeOrdersTotal =
    kpiData?.operational_summary?.active_orders ?? activeOrdersCount;
  const inWorkshopCount =
    kpiData?.reconciliation?.in_workshop_count ??
    Math.max(0, activeOrdersTotal - waitingPickupCount);

  const selectedMonthLabel = React.useMemo(() => {
    const parts = (selectedDate || todayStr).split('-');
    if (parts.length >= 2) {
      return `Tháng ${Number(parts[1])}/${parts[0]}`;
    }
    return `Tháng ${new Date().getMonth() + 1}/${new Date().getFullYear()}`;
  }, [selectedDate, todayStr]);

  const formatDateDisplayVi = React.useCallback((dateStr: string) => {
    const parts = (dateStr || '').split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
  }, []);

  const selectedDateDisplay = React.useMemo(() => {
    const effectiveFrom = fromDate || selectedDate || todayStr;
    const effectiveTo = toDate || selectedDate || todayStr;
    if (effectiveFrom !== effectiveTo) {
      return `${formatDateDisplayVi(effectiveFrom)} - ${formatDateDisplayVi(effectiveTo)}`;
    }
    return formatDateDisplayVi(effectiveFrom);
  }, [fromDate, toDate, selectedDate, todayStr, formatDateDisplayVi]);

  // Wave 3 slim /kpi/dashboard: đọc trực tiếp top-level data.* (không phụ thuộc data.summary hay *_orders_breakdown)
  const monthlyTotalRevenue = Number(
    kpiData?.monthly_total_revenue ?? kpiData?.monthly_revenue ?? 0
  );
  const monthlyCollectedAmount = Number(kpiData?.monthly_collected_amount ?? 0);
  const monthlyUncollectedAmount = Number(kpiData?.monthly_uncollected_amount ?? 0);
  const monthlyOrdersCount = Number(
    kpiData?.monthly_finished_orders_count ?? kpiData?.monthly_completed_orders ?? 0
  );
  const monthlyCompletedCount = Number(
    kpiData?.monthly_completed_orders_count ?? kpiData?.monthly_completed_orders ?? 0
  );
  const monthlyUncollectedCount = Number(kpiData?.monthly_uncollected_orders_count ?? 0);

  const selectedDateTotalRevenue = Number(
    kpiData?.selected_date_total_revenue ?? kpiData?.selected_date_revenue ?? 0
  );
  const selectedDateCollectedAmount = Number(kpiData?.selected_date_collected_amount ?? 0);
  const selectedDateUncollectedAmount = Number(kpiData?.selected_date_uncollected_amount ?? 0);
  const selectedDateOrdersCount = Number(
    kpiData?.selected_date_finished_orders_count ?? kpiData?.selected_date_completed_orders ?? 0
  );
  const selectedDateCompletedCount = Number(
    kpiData?.selected_date_completed_orders_count ?? kpiData?.selected_date_completed_orders ?? 0
  );
  const selectedDateUncollectedCount = Number(kpiData?.selected_date_uncollected_orders_count ?? 0);

  // Lazy-fetch phân trang server-side GET /api/v1/kpi/orders-breakdown?per_page=15 khi mở RevenueDrilldownModal
  const {
    data: breakdownPageData,
    isLoading: isBreakdownLoading,
    isFetching: isBreakdownFetching,
  } = useQuery({
    queryKey: [
      'kpi-orders-breakdown',
      branchId,
      drilldownPeriod,
      selectedDate,
      fromDate,
      toDate,
      drilldownFilter,
      debouncedDrilldownSearch,
      drilldownSortKey,
      drilldownSortDir,
      drilldownPage,
      drilldownPerPage,
    ],
    queryFn: async () => {
      const res = await kpiService.getOrdersBreakdown({
        period: drilldownPeriod,
        date: selectedDate,
        from_date: drilldownPeriod === 'month' ? monthStartStr : fromDate,
        to_date: drilldownPeriod === 'month' ? todayStr : toDate,
        branch_id: branchId && branchId !== 'all' ? branchId : undefined,
        bucket: drilldownFilter,
        q: debouncedDrilldownSearch.trim() || undefined,
        sort_by: drilldownSortKey,
        sort_dir: drilldownSortDir,
        page: drilldownPerPage === 'all' ? 1 : drilldownPage,
        per_page: drilldownPerPage,
        all: drilldownPerPage === 'all' ? true : undefined,
      });
      return res?.data || res;
    },
    enabled: drilldownModalOpen,
  });

  const breakdownItems: RevenueOrderBreakdownItem[] = React.useMemo(() => {
    const raw = breakdownPageData?.data;
    return Array.isArray(raw) ? raw : [];
  }, [breakdownPageData]);

  const breakdownSummary = breakdownPageData?.summary;
  const breakdownTotal = Number(breakdownPageData?.total ?? breakdownItems.length) || 0;
  const breakdownLastPage =
    drilldownPerPage === 'all'
      ? 1
      : Math.max(
          1,
          Number(
            breakdownPageData?.last_page ??
              Math.ceil(breakdownTotal / Math.max(1, Number(drilldownPerPage) || 15))
          )
        );
  const breakdownCurrentPage =
    drilldownPerPage === 'all'
      ? 1
      : Math.min(Math.max(1, Number(breakdownPageData?.current_page ?? drilldownPage)), breakdownLastPage);
  const breakdownFrom =
    breakdownTotal === 0
      ? 0
      : Number(
          breakdownPageData?.from ??
            (drilldownPerPage === 'all'
              ? 1
              : (breakdownCurrentPage - 1) * (Number(drilldownPerPage) || 15) + 1)
        );
  const breakdownTo =
    breakdownTotal === 0
      ? 0
      : Number(
          breakdownPageData?.to ??
            (drilldownPerPage === 'all'
              ? breakdownTotal
              : Math.min(breakdownTotal, breakdownCurrentPage * (Number(drilldownPerPage) || 15)))
        );

  const periodTotal =
    breakdownSummary?.total_revenue !== undefined
      ? Number(breakdownSummary.total_revenue)
      : drilldownPeriod === 'month'
      ? monthlyTotalRevenue
      : selectedDateTotalRevenue;
  const periodCollected =
    breakdownSummary?.collected_amount !== undefined
      ? Number(breakdownSummary.collected_amount)
      : drilldownPeriod === 'month'
      ? monthlyCollectedAmount
      : selectedDateCollectedAmount;
  const periodUncollected =
    breakdownSummary?.uncollected_amount !== undefined
      ? Number(breakdownSummary.uncollected_amount)
      : drilldownPeriod === 'month'
      ? monthlyUncollectedAmount
      : selectedDateUncollectedAmount;
  const periodOrdersCount =
    breakdownSummary?.orders_count !== undefined
      ? Number(breakdownSummary.orders_count)
      : drilldownPeriod === 'month'
      ? monthlyOrdersCount
      : selectedDateOrdersCount;
  const periodCompletedCount =
    breakdownSummary?.completed_orders_count !== undefined
      ? Number(breakdownSummary.completed_orders_count)
      : drilldownPeriod === 'month'
      ? monthlyCompletedCount
      : selectedDateCompletedCount;
  const periodUncollectedCount =
    breakdownSummary?.uncollected_orders_count !== undefined
      ? Number(breakdownSummary.uncollected_orders_count)
      : drilldownPeriod === 'month'
      ? monthlyUncollectedCount
      : selectedDateUncollectedCount;

  const periodCashAmount = Number(breakdownSummary?.cash_amount ?? 0);
  const periodTransferAmount = Number(breakdownSummary?.transfer_amount ?? 0);

  const handleExportRevenueExcel = React.useCallback(
    async (exportScope: 'day' | 'month' | 'modal' = 'day') => {
      if (isExportingExcel) return;
      const isMonthScope =
        exportScope === 'month' || (exportScope === 'modal' && drilldownPeriod === 'month');
      const periodLabel = isMonthScope ? selectedMonthLabel : selectedDateDisplay;

      setIsExportingExcel(true);
      try {
        const exported = await fetchAndDownloadRevenueExcelReport({
          periodLabel,
          fromDate: isMonthScope ? monthStartStr : fromDate,
          toDate: isMonthScope ? todayStr : toDate,
          branchName: branch || currentUser?.branch,
          queryParams: {
            period: isMonthScope ? 'month' : 'day',
            date: selectedDate,
            from_date: isMonthScope ? monthStartStr : fromDate,
            to_date: isMonthScope ? todayStr : toDate,
            branch_id: branchId && branchId !== 'all' ? branchId : undefined,
            bucket: exportScope === 'modal' ? drilldownFilter : 'all',
            q: exportScope === 'modal' ? debouncedDrilldownSearch.trim() || undefined : undefined,
            sort_by: exportScope === 'modal' ? drilldownSortKey : 'created_at',
            sort_dir: exportScope === 'modal' ? drilldownSortDir : 'desc',
          },
        });

        toast(
          `Đã xuất file Excel (${exported.rowCount} đơn sửa chữa)`,
          'success'
        );
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message || err?.message || 'Không thể tải dữ liệu xuất Excel.';
        toast(errMsg, 'error');
      } finally {
        setIsExportingExcel(false);
      }
    },
    [
      isExportingExcel,
      drilldownPeriod,
      drilldownFilter,
      debouncedDrilldownSearch,
      drilldownSortKey,
      drilldownSortDir,
      selectedMonthLabel,
      selectedDateDisplay,
      selectedDate,
      monthStartStr,
      todayStr,
      fromDate,
      toDate,
      branchId,
      branch,
      currentUser?.branch,
      toast,
    ]
  );

  // Drilldown route shortcuts: router.push('/repairs?status=waiting_pickup'), router.push('/repairs?status=waiting_parts'), router.push('/repairs?filter=overdue')

  return (
    <AppShell crumbName={role === 'admin' ? 'Tổng quan' : role === 'cskh' ? 'Bàn CSKH' : 'Kỹ thuật'}>
      {role === 'cskh' ? (
        <CskhDashboardView
          currentUser={currentUser}
          todayOrdersCount={todayOrdersCount}
          branchOrdersCount={cskhBranchOrdersTotal}
          branchOrders={cskhPendingOrders}
          handedOverCount={cskhHandedOverCount}
          cskhReadyOrders={cskhReadyOrders}
          cskhReadyTotal={cskhReadyTotal}
          repairingCount={repairingCount}
          cskhPendingOrders={cskhPendingOrders}
          cskhPendingTotal={cskhPendingTotal}
          cskhPendingModalOpen={cskhPendingModalOpen}
          setCskhPendingModalOpen={setCskhPendingModalOpen}
          onOpenWarrantyIntake={() => {
            setInitialIntakeType('warranty');
            setIntakeModalOpen(true);
          }}
          onOpenRegularIntake={() => {
            setInitialIntakeType('in_store');
            setIntakeModalOpen(true);
          }}
          onOpenCheckout={(o) => {
            setCheckoutOrder(o);
            setCheckoutModalOpen(true);
          }}
          onNavigateToRepairs={() => router.push('/repairs')}
          moneyFormatted={moneyFormatted}
        />
      ) : role === 'tech' || (role as string) === 'technician' ? (
        <TechDashboardView
          branchId={branchId}
          branch={branch}
          currentUser={currentUser}
          techTab={techTab}
          setTechTab={setTechTab}
          techActiveOrders={techActiveOrders}
          techAvailableOrders={techAvailableOrders}
          techCompletedOrders={techCompletedOrders}
          isSilentPrinting={isSilentPrinting}
          isTechSubmitting={isTechSubmitting || isLoadingTechOrderDetail}
          onNavigateToTech={() => router.push('/tech')}
          onPrintRoutingSlip={handlePrintRoutingSlip}
          onResumeRepair={handleResumeRepair}
          onPauseWaitingParts={handlePauseWaitingParts}
          onOpenTechModal={handleOpenTechModal}
          onGrabTechOrder={handleGrabTechOrder}
        />
      ) : (
        <AdminDashboardView
          role={role}
          currentUser={currentUser}
          branch={branch}
          branchId={branchId}
          selectedDate={selectedDate}
          setSelectedDate={handleSingleDateChange}
          fromDate={fromDate}
          toDate={toDate}
          onDateRangeChange={handleDateRangeChange}
          todayStr={todayStr}
          yesterdayStr={yesterdayStr}
          sevenDaysAgoStr={sevenDaysAgoStr}
          monthStartStr={monthStartStr}
          activePreset={activePreset}
          setActivePreset={setActivePreset}
          period={period}
          setPeriod={setPeriod}
          isKpiLoading={isKpiLoading}
          kpiData={kpiData}
          monthlyTotalRevenue={monthlyTotalRevenue}
          monthlyCollectedAmount={monthlyCollectedAmount}
          monthlyCompletedCount={monthlyCompletedCount}
          monthlyUncollectedAmount={monthlyUncollectedAmount}
          monthlyUncollectedCount={monthlyUncollectedCount}
          selectedMonthLabel={selectedMonthLabel}
          selectedDateTotalRevenue={selectedDateTotalRevenue}
          selectedDateCollectedAmount={selectedDateCollectedAmount}
          selectedDateCompletedCount={selectedDateCompletedCount}
          selectedDateUncollectedAmount={selectedDateUncollectedAmount}
          selectedDateUncollectedCount={selectedDateUncollectedCount}
          selectedDateDisplay={selectedDateDisplay}
          activeOrdersCount={activeOrdersCount}
          todayOrdersCount={todayOrdersCount}
          repairingCount={repairingCount}
          readyCount={readyCount}
          inspectingCount={inspectingCount}
          waitingApprovalCount={waitingApprovalCount}
          activeOrdersTotal={activeOrdersTotal}
          inWorkshopCount={inWorkshopCount}
          waitingPickupCount={waitingPickupCount}
          completedCount={completedCount}
          reconciliation={reconciliation}
          branchOrders={branchOrders}
          unfinishedTechOrders={unfinishedTechOrders}
          unfinishedTechOrdersTotal={unfinishedTechOrdersTotal}
          onExportReport={() => handleExportRevenueExcel('day')}
          onOpenWarrantyIntake={() => {
            setInitialIntakeType('warranty');
            setIntakeModalOpen(true);
          }}
          onOpenRegularIntake={() => {
            setInitialIntakeType('in_store');
            setIntakeModalOpen(true);
          }}
          onOpenDrilldownModal={handleOpenDrilldownModal}
          onOpenOrderDetail={handleOpenOrderDetail}
          onOpenCheckout={handleOpenCheckout}
          onNavigate={(path) => router.push(path)}
          formatVND={formatVND}
          moneyFormatted={moneyFormatted}
          formatWorkshopDuration={formatWorkshopDuration}
        />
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
            invalidateDashboardQueries();
          }}
        />
      )}

      {/* Technician Order Detail & Inspection Modal */}
      {techModalOpen && (
        <TechOrderDetailModal
          isOpen={techModalOpen}
          onClose={() => {
            setTechModalOpen(false);
            setSelectedTechOrder(null);
          }}
          order={selectedTechOrder}
          currentUser={currentUser}
          invalidateOrders={invalidateOrders}
          updateOrder={updateOrder}
          onCompleteSuccess={(updated) => {
            if (updateOrder) updateOrder(updated);
            invalidateDashboardQueries();
            setTechTab('completed');
          }}
          onGrabSuccess={(claimed) => {
            if (updateOrder) updateOrder(claimed);
            invalidateDashboardQueries();
            setTechTab('my_orders');
          }}
        />
      )}

      {/* Checkout Handover Modal */}
      {checkoutOrder && (
        <CheckoutHandoverModal
          isOpen={checkoutModalOpen}
          order={checkoutOrder}
          onClose={() => {
            setCheckoutModalOpen(false);
            setCheckoutOrder(null);
          }}
          onSuccess={(updatedOrder) => {
            if (updateOrder) updateOrder(updatedOrder);
            if (invalidateOrders) invalidateOrders();
            invalidateDashboardQueries();
            refreshShift().catch(() => {});
            setCheckoutModalOpen(false);
            setCheckoutOrder(null);
            toast('Đã thanh toán và bàn giao thiết bị thành công!');
          }}
        />
      )}

      {/* Customer Revenue & Debt Drill-Down Modal */}
      {drilldownModalOpen && (
        <RevenueDrilldownModal
          isOpen={drilldownModalOpen}
          onClose={() => setDrilldownModalOpen(false)}
          drilldownPeriod={drilldownPeriod}
          setDrilldownPeriod={setDrilldownPeriod}
          selectedMonthLabel={selectedMonthLabel}
          selectedDateDisplay={selectedDateDisplay}
          fromDate={fromDate}
          toDate={toDate}
          onDateRangeChange={handleDateRangeChange}
          onExportExcel={() => handleExportRevenueExcel('modal')}
          isExportingExcel={isExportingExcel}
          isKpiLoading={isKpiLoading}
          isBreakdownLoading={isBreakdownLoading || isBreakdownFetching}
          periodTotal={periodTotal}
          periodCollected={periodCollected}
          periodUncollected={periodUncollected}
          periodOrdersCount={periodOrdersCount}
          periodCompletedCount={periodCompletedCount}
          periodUncollectedCount={periodUncollectedCount}
          periodCashAmount={periodCashAmount}
          periodTransferAmount={periodTransferAmount}
          drilldownFilter={drilldownFilter}
          setDrilldownFilter={setDrilldownFilter}
          drilldownSearch={drilldownSearch}
          setDrilldownSearch={setDrilldownSearch}
          drilldownSortKey={drilldownSortKey}
          drilldownSortDir={drilldownSortDir}
          onDrilldownSort={handleDrilldownSort}
          activeDrilldownRawItems={breakdownItems}
          filteredAndSortedDrilldownItems={breakdownItems}
          page={breakdownCurrentPage}
          lastPage={breakdownLastPage}
          total={breakdownTotal}
          from={breakdownFrom}
          to={breakdownTo}
          perPage={drilldownPerPage}
          onPageChange={setDrilldownPage}
          onPerPageChange={(nextPerPage) => {
            setDrilldownPerPage(nextPerPage);
            setDrilldownPage(1);
          }}
          onOpenOrderDetail={handleOpenOrderDetail}
          onOpenCheckout={handleOpenCheckout}
          onNavigateToCustomer={(query) =>
            router.push(`/customers?q=${encodeURIComponent(query)}`)
          }
          formatVND={formatVND}
        />
      )}
    </AppShell>
  );
}
