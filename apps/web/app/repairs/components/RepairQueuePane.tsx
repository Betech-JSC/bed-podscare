'use client';

import React, { useState, useMemo } from 'react';
import {
  Button,
  StatusTag,
  PaginationBar,
  EmptyState,
  TableSkeleton,
  ErrorFallback,
  Icon,
  sanitizeInputLive,
} from '@podscare/ui';
import type { RepairOrder, OrderDateFilter } from '@podscare/types';
import { normalizeStatusCode, canCompleteTechnicalRepair } from '../fsm';
import { groupOrdersForDisplay } from '../utils/orderBatchGrouping';

export interface RepairQueuePaneProps {
  orderTypeFilter: 'all' | 'in_store' | 'cod' | 'warranty' | 'special_parts';
  setOrderTypeFilter: (val: 'all' | 'in_store' | 'cod' | 'warranty' | 'special_parts') => void;
  orderCounts: {
    total: number;
    inStore: number;
    cod: number;
    warranty: number;
    specialParts: number;
  };
  dateType: 'created_at' | 'completed_at';
  setDateType: (val: 'created_at' | 'completed_at') => void;
  selectedDate: string;
  setSelectedDate: (val: string) => void;
  dateFilter: OrderDateFilter;
  setDateFilter: (val: OrderDateFilter) => void;
  role?: string;
  currentUserRole?: string;
  statusFilter: string;
  setStatusFilter: (val: string) => void;
  statusOptions: { value: string; label: string }[];
  statusReconciliationCounts: {
    allCount: number;
    openCount: number;
    inWorkshopCount: number;
    waitingPickupCount: number;
    completedCount: number;
  };
  search: string;
  setSearch: (val: string) => void;
  branch: string;
  branchId: string | number;
  branches: any[];
  setBranch: (name: string, id: string | number) => void;
  isRepairsLoading: boolean;
  isError: boolean;
  refetch: () => void;
  filteredOrders: RepairOrder[];
  page?: number;
  setPage?: (page: number) => void;
  perPage?: number | 'all';
  setPerPage?: (perPage: number | 'all') => void;
  total?: number;
  currentPage?: number;
  lastPage?: number;
  from?: number | null;
  to?: number | null;
  serverPaginated?: boolean;
  isTechRole: boolean;
  isFulfillingSpecialPart: boolean;
  isGroupingOrders?: boolean;
  onGroupOrders?: (selectedOrders: RepairOrder[], shouldPrint: boolean) => Promise<boolean>;
  onSelectOrder: (order: RepairOrder) => void;
  onOpenIntakeModal: () => void;
  onOpenTechComplete: (order: RepairOrder) => void;
  onOpenCheckout: (order: RepairOrder) => void;
  onResumeOrder: (order: RepairOrder) => void;
  onFulfillSpecialPart: (order: RepairOrder) => void;
  moneyFormatted: (n: number) => string;
}

const DATE_PRESETS = [
  { id: 'today', label: 'Hôm nay', testId: 'date-filter-today' },
  { id: 'yesterday', label: 'Hôm qua', testId: 'date-filter-yesterday' },
  { id: '7_days', label: '7 ngày', testId: 'date-filter-7_days' },
  { id: '30_days', label: '30 ngày', testId: 'date-filter-30_days' },
  { id: 'all', label: 'Toàn bộ', testId: 'date-filter-all' },
] as const;

export const RepairQueuePane: React.FC<RepairQueuePaneProps> = ({
  orderTypeFilter,
  setOrderTypeFilter,
  orderCounts,
  dateType,
  setDateType,
  selectedDate,
  setSelectedDate,
  dateFilter,
  setDateFilter,
  role,
  currentUserRole,
  statusFilter,
  setStatusFilter,
  statusOptions,
  statusReconciliationCounts,
  search,
  setSearch,
  branch,
  branchId,
  branches,
  setBranch,
  isRepairsLoading,
  isError,
  refetch,
  filteredOrders,
  page: externalPage,
  setPage: externalSetPage,
  perPage: externalPerPage,
  setPerPage: externalSetPerPage,
  total: externalTotal,
  currentPage: externalCurrentPage,
  lastPage: externalLastPage,
  from: externalFrom,
  to: externalTo,
  serverPaginated = false,
  isTechRole,
  isFulfillingSpecialPart,
  isGroupingOrders = false,
  onGroupOrders,
  onSelectOrder,
  onOpenIntakeModal,
  onOpenTechComplete,
  onOpenCheckout,
  onResumeOrder,
  onFulfillSpecialPart,
  moneyFormatted,
}) => {
  const [internalPage, setInternalPage] = useState<number>(1);
  const [internalPerPage, setInternalPerPage] = useState<number | 'all'>(15);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  const groupedRows = useMemo(() => groupOrdersForDisplay(filteredOrders), [filteredOrders]);

  const page = externalPage ?? internalPage;
  const setPage = externalSetPage ?? setInternalPage;
  const perPage = externalPerPage ?? internalPerPage;
  const setPerPage = externalSetPerPage ?? setInternalPerPage;

  const total = externalTotal ?? groupedRows.length;
  const lastPage = useMemo(() => {
    if (externalLastPage !== undefined) return externalLastPage;
    if (perPage === 'all') return 1;
    const size = Math.max(1, Number(perPage) || 15);
    return Math.max(1, Math.ceil(total / size));
  }, [externalLastPage, perPage, total]);

  const currentPage = useMemo(() => {
    if (externalCurrentPage !== undefined) return externalCurrentPage;
    if (perPage === 'all') return 1;
    return Math.min(Math.max(1, page), lastPage);
  }, [externalCurrentPage, perPage, page, lastPage]);

  const from = useMemo(() => {
    if (externalFrom !== undefined) return externalFrom;
    if (total === 0) return 0;
    if (perPage === 'all') return 1;
    const size = Math.max(1, Number(perPage) || 15);
    return (currentPage - 1) * size + 1;
  }, [externalFrom, total, perPage, currentPage]);

  const to = useMemo(() => {
    if (externalTo !== undefined) return externalTo;
    if (total === 0) return 0;
    if (perPage === 'all') return total;
    const size = Math.max(1, Number(perPage) || 15);
    return Math.min(total, currentPage * size);
  }, [externalTo, total, perPage, currentPage]);

  const pageOffset = useMemo(() => {
    if (perPage === 'all') return 0;
    const size = Math.max(1, Number(perPage) || 15);
    return Math.max(0, (currentPage - 1) * size);
  }, [perPage, currentPage]);

  const paginatedRows = useMemo(() => {
    if (serverPaginated || perPage === 'all') return groupedRows;
    const size = Math.max(1, Number(perPage) || 15);
    return groupedRows.slice(pageOffset, pageOffset + size);
  }, [groupedRows, serverPaginated, perPage, pageOffset]);

  const selectedRows = useMemo(
    () => groupedRows.filter((row) => selectedRowKeys.includes(row.rowKey)),
    [groupedRows, selectedRowKeys]
  );
  const selectedOrdersForGroup = useMemo(
    () => selectedRows.flatMap((row) => row.orders),
    [selectedRows]
  );

  const toggleRowSelection = (rowKey: string) => {
    setSelectedRowKeys((prev) =>
      prev.includes(rowKey) ? prev.filter((k) => k !== rowKey) : [...prev, rowKey]
    );
  };

  const handleGroupAction = async (shouldPrint: boolean) => {
    if (!onGroupOrders || selectedOrdersForGroup.length < 2 || isGroupingOrders) return;
    const ok = await onGroupOrders(selectedOrdersForGroup, shouldPrint);
    if (ok) {
      setSelectedRowKeys([]);
    }
  };

  const activeMobileFilterCount = useMemo(() => {
    let count = 0;
    if (statusFilter) count++;
    if (selectedDate) count++;
    if (dateType === 'completed_at') count++;
    if (role === 'admin' && String(branchId || 'all') !== 'all') count++;
    return count;
  }, [statusFilter, selectedDate, dateType, role, branchId]);

  const openOrdersTooltip = `Đơn đang mở (${statusReconciliationCounts.openCount}: ${statusReconciliationCounts.inWorkshopCount} trong xưởng · ${statusReconciliationCounts.waitingPickupCount} chờ nhận)`;

  const renderOrderTypeBadge = (o: RepairOrder) => {
    if (o.order_type === 'warranty' || o.orderType === 'warranty') {
      return (
        <span
          data-testid="badge-order-type-warranty"
          className="inline-flex items-center text-[10px] font-bold text-[#176b51] bg-[#e9f4ef] px-1.5 py-0.5 rounded border border-[#cde4d8] whitespace-nowrap"
        >
          Bảo hành
        </span>
      );
    }
    if (o.order_type === 'cod' || o.orderType === 'cod') {
      return (
        <span
          data-testid="badge-order-type-cod"
          className="inline-flex items-center text-[10px] font-bold text-[#b77a21] bg-[#faf1df] px-1.5 py-0.5 rounded border border-[#f2deba] whitespace-nowrap"
        >
          Đơn COD
        </span>
      );
    }
    return (
      <span
        data-testid="badge-order-type-in-store"
        className="inline-flex items-center text-[10px] font-bold text-[#176b51] bg-[#e9f4ef] px-1.5 py-0.5 rounded border border-[#cde4d8] whitespace-nowrap"
      >
        Tại quầy
      </span>
    );
  };

  const renderPartsBadge = (item: RepairOrder, isMobile = false) => {
    const maxWClass = isMobile ? 'max-w-full' : 'max-w-full';
    if (item.special_parts_status === 'pending' || item.specialPartsStatus === 'pending') {
      return (
        <div
          data-testid={
            isMobile
              ? `mobile-badge-special-part-pending-${item.id}`
              : `badge-special-part-pending-${item.id}`
          }
          className={`inline-flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-50 px-1.5 py-0.5 rounded border border-red-300 ${maxWClass} truncate`}
          title={`Linh kiện cần mua ngoài: ${
            item.special_parts_needed || item.specialPartsNeeded || 'Chưa cập nhật'
          }`}
        >
          <Icon name="bell" size={11} className="text-red-600 flex-none" />
          <span className="truncate">
            Mua ngoài: {item.special_parts_needed || item.specialPartsNeeded || 'Cần tìm mua'}
          </span>
        </div>
      );
    }
    if (item.special_parts_status === 'purchased' || item.specialPartsStatus === 'purchased') {
      return (
        <div
          data-testid={
            isMobile
              ? `mobile-badge-special-part-purchased-${item.id}`
              : `badge-special-part-purchased-${item.id}`
          }
          className={`inline-flex items-center gap-1 text-[10px] font-bold text-[#176b51] bg-[#e9f4ef] px-1.5 py-0.5 rounded border border-[#cde4d8] ${maxWClass} truncate`}
          title="Quầy đã mua xong linh kiện"
        >
          <Icon name="check" size={11} className="text-[#176b51] flex-none" />
          <span className="truncate">Đã mua LK</span>
        </div>
      );
    }
    if (
      item.parts_needed ||
      item.partsNeeded ||
      normalizeStatusCode(item.status) === 'waiting_parts'
    ) {
      return (
        <div
          className={`inline-flex items-center gap-1 text-[10px] font-semibold text-[#b77a21] bg-[#faf1df] px-1.5 py-0.5 rounded border border-[#f2deba] ${maxWClass} truncate`}
          title={`Linh kiện yêu cầu: ${item.parts_needed || item.partsNeeded || 'Chưa cập nhật'}`}
        >
          <Icon name="package" size={11} className="flex-none" />
          <span className="truncate">
            Cần: {item.parts_needed || item.partsNeeded || 'Chờ linh kiện'}
          </span>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-white rounded-[12px] border border-[#e9eeeb] p-3.5 sm:p-4 shadow-card">
      {/* ==================== DESKTOP FILTER BAR (2 Grouped Rows, Unified h-9) ==================== */}
      <div className="hidden md:block space-y-2.5 mb-3">
        {/* Row 1: Order-Type Pills + Date Type / Picker / Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#e9eeeb]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="tab-filter-all"
              onClick={() => setOrderTypeFilter('all')}
              className={`h-9 px-3 rounded-[8px] text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                orderTypeFilter === 'all'
                  ? 'bg-[#176b51] text-white shadow-sm'
                  : 'bg-[#f6f8f6] text-[#4a5c54] hover:bg-[#e9f4ef]'
              }`}
            >
              <span>Tất cả</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums ${
                  orderTypeFilter === 'all' ? 'bg-white/25 text-white' : 'bg-[#e9eeeb] text-[#17231f]'
                } ${isRepairsLoading ? 'animate-pulse opacity-60' : ''}`}
              >
                {orderCounts.total}
              </span>
            </button>
            <button
              type="button"
              data-testid="tab-filter-in-store"
              onClick={() => setOrderTypeFilter('in_store')}
              className={`h-9 px-3 rounded-[8px] text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                orderTypeFilter === 'in_store'
                  ? 'bg-[#176b51] text-white shadow-sm'
                  : 'bg-[#f6f8f6] text-[#4a5c54] hover:bg-[#e9f4ef]'
              }`}
            >
              <span>Tại cửa hàng</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums ${
                  orderTypeFilter === 'in_store' ? 'bg-white/25 text-white' : 'bg-[#e9eeeb] text-[#17231f]'
                } ${isRepairsLoading ? 'animate-pulse opacity-60' : ''}`}
              >
                {orderCounts.inStore}
              </span>
            </button>
            <button
              type="button"
              data-testid="tab-filter-cod"
              title="Đơn COD (Khách tỉnh)"
              onClick={() => setOrderTypeFilter('cod')}
              className={`h-9 px-3 rounded-[8px] text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                orderTypeFilter === 'cod'
                  ? 'bg-[#b77a21] text-white shadow-sm'
                  : 'bg-[#faf1df] text-[#b77a21] hover:bg-[#f2deba]'
              }`}
            >
              <span>Đơn COD</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums ${
                  orderTypeFilter === 'cod' ? 'bg-white/25 text-white' : 'bg-[#f2deba] text-[#78350f]'
                } ${isRepairsLoading ? 'animate-pulse opacity-60' : ''}`}
              >
                {orderCounts.cod}
              </span>
            </button>
            <button
              type="button"
              data-testid="tab-filter-warranty"
              onClick={() => setOrderTypeFilter('warranty')}
              className={`h-9 px-3 rounded-[8px] text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                orderTypeFilter === 'warranty'
                  ? 'bg-[#176b51] text-white shadow-sm'
                  : 'bg-[#e9f4ef] text-[#176b51] hover:bg-[#cde4d8]'
              }`}
            >
              <span>Đơn bảo hành</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums ${
                  orderTypeFilter === 'warranty' ? 'bg-white/25 text-white' : 'bg-[#cde4d8] text-[#176b51]'
                } ${isRepairsLoading ? 'animate-pulse opacity-60' : ''}`}
              >
                {orderCounts.warranty}
              </span>
            </button>
            <button
              type="button"
              data-testid="tab-filter-special-parts"
              onClick={() => setOrderTypeFilter('special_parts')}
              className={`h-9 px-3 rounded-[8px] text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                orderTypeFilter === 'special_parts'
                  ? 'bg-red-600 text-white shadow-sm'
                  : 'bg-red-50 text-red-700 border border-red-300 font-bold hover:bg-red-100'
              }`}
            >
              <Icon name="bell" size={13} />
              <span>Cần mua ngoài</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums ${
                  orderTypeFilter === 'special_parts'
                    ? 'bg-white/25 text-white'
                    : 'bg-red-100 text-red-700 border border-red-300 font-bold'
                } ${isRepairsLoading ? 'animate-pulse opacity-60' : ''}`}
              >
                {orderCounts.specialParts}
              </span>
            </button>
          </div>

          {/* Date Type Toggle + Date Picker + 5 Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center h-9 p-0.5 bg-[#f6f8f6] rounded-[8px] border border-[#e9eeeb]">
              <button
                type="button"
                data-testid="date-type-created"
                title="Lọc theo ngày tiếp nhận"
                onClick={() => setDateType('created_at')}
                className={`h-7 px-2 rounded-[6px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  dateType === 'created_at'
                    ? 'bg-white text-[#176b51] shadow-card'
                    : 'text-[#81908a] hover:text-[#17231f]'
                }`}
              >
                Tiếp nhận
              </button>
              <button
                type="button"
                data-testid="date-type-completed"
                title="Lọc theo ngày hoàn tất"
                onClick={() => setDateType('completed_at')}
                className={`h-7 px-2 rounded-[6px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  dateType === 'completed_at'
                    ? 'bg-white text-[#176b51] shadow-card'
                    : 'text-[#81908a] hover:text-[#17231f]'
                }`}
              >
                Hoàn tất
              </button>
            </div>

            <div className="inline-flex items-center gap-1">
              <input
                type="date"
                data-testid="date-picker-input"
                aria-label="Chọn ngày lọc"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-9 px-2 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#17231f] outline-none focus:border-[#176b51] w-[128px]"
              />
              {selectedDate && (
                <button
                  type="button"
                  data-testid="clear-date-picker-btn"
                  title="Xóa lọc ngày"
                  onClick={() => setSelectedDate('')}
                  className="h-9 px-2 rounded-[8px] text-xs text-[#81908a] hover:text-[#bc5b52] hover:bg-[#fbeaea] font-bold cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>

            <div className="inline-flex items-center h-9 p-0.5 bg-[#f6f8f6] rounded-[8px] border border-[#e9eeeb] gap-0.5">
              {DATE_PRESETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={item.testId}
                  onClick={() => {
                    setSelectedDate('');
                    setDateFilter(item.id);
                  }}
                  className={`h-7 px-2 rounded-[6px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                    !selectedDate && dateFilter === item.id
                      ? 'bg-[#176b51] text-white shadow-card'
                      : 'text-[#4a5c54] hover:bg-[#e9f4ef]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Row 2: Shortened Status Reconciliation Pills + Search + Status Select + Branch Select + Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="admin-repairs-status-reconciliation-bar"
            className="flex flex-wrap items-center gap-1"
          >
            <button
              type="button"
              data-testid="status-pill-all"
              title="Tất cả trạng thái"
              onClick={() => setStatusFilter('')}
              className={`h-9 px-2 min-[1380px]:px-2.5 rounded-[8px] text-[11px] min-[1380px]:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                !statusFilter
                  ? 'bg-[#176b51] text-white shadow-card'
                  : 'bg-[#f6f8f6] text-[#4a5c54] hover:bg-[#e9f4ef]'
              }`}
            >
              Tất cả ({statusReconciliationCounts.allCount})
            </button>
            <button
              type="button"
              data-testid="status-pill-open"
              title={openOrdersTooltip}
              onClick={() => setStatusFilter('Đơn đang mở')}
              className={`h-9 px-2 min-[1380px]:px-2.5 rounded-[8px] text-[11px] min-[1380px]:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === 'Đơn đang mở'
                  ? 'bg-[#176b51] text-white shadow-card'
                  : 'bg-[#e9f4ef] text-[#176b51] border border-[#cde4d8] hover:bg-[#d8ede1]'
              }`}
            >
              Đang mở ({statusReconciliationCounts.openCount})
            </button>
            <button
              type="button"
              data-testid="status-pill-in-workshop"
              title="Đang sửa trong xưởng"
              onClick={() => setStatusFilter('Đang sửa trong xưởng')}
              className={`h-9 px-2 min-[1380px]:px-2.5 rounded-[8px] text-[11px] min-[1380px]:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === 'Đang sửa trong xưởng'
                  ? 'bg-[#176b51] text-white shadow-card'
                  : 'bg-[#f6f8f6] text-[#4a5c54] hover:bg-[#e9f4ef]'
              }`}
            >
              Trong xưởng ({statusReconciliationCounts.inWorkshopCount})
            </button>
            <button
              type="button"
              data-testid="status-pill-waiting-pickup"
              title="Chờ khách nhận"
              onClick={() => setStatusFilter('Chờ khách nhận')}
              className={`h-9 px-2 min-[1380px]:px-2.5 rounded-[8px] text-[11px] min-[1380px]:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === 'Chờ khách nhận'
                  ? 'bg-[#176b51] text-white shadow-card'
                  : 'bg-[#f6f8f6] text-[#4a5c54] hover:bg-[#e9f4ef]'
              }`}
            >
              Chờ nhận ({statusReconciliationCounts.waitingPickupCount})
            </button>
            <button
              type="button"
              data-testid="status-pill-completed"
              title="Hoàn tất"
              onClick={() => setStatusFilter('Hoàn tất')}
              className={`h-9 px-2 min-[1380px]:px-2.5 rounded-[8px] text-[11px] min-[1380px]:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === 'Hoàn tất'
                  ? 'bg-[#176b51] text-white shadow-card'
                  : 'bg-[#f6f8f6] text-[#4a5c54] hover:bg-[#e9f4ef]'
              }`}
            >
              Hoàn tất ({statusReconciliationCounts.completedCount})
            </button>
          </div>

          {/* Unified h-9 Search + Granular Status Select + Branch Select + Refresh (stays coherent when wrapping) */}
          <div className="flex flex-wrap items-center gap-1.5 w-full min-[1380px]:w-auto min-[1380px]:flex-1 min-w-0">
            <div className="relative flex-1 min-w-[160px]">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#91a098] pointer-events-none">
                <Icon name="search" size={15} />
              </span>
              <input
                type="text"
                data-testid="repairs-search-input"
                value={search}
                onChange={(e) => setSearch(sanitizeInputLive(e.target.value))}
                placeholder="Tìm mã đơn, SĐT, tên, thiết bị..."
                className="w-full h-9 pl-8 pr-3 border border-[#d6dfda] rounded-[8px] text-xs text-[#17231f] bg-white outline-none focus:border-[#176b51] focus:ring-2 focus:ring-[#176b51]/10 transition-all placeholder:text-[#9aa59f]"
              />
            </div>

            <select
              data-testid="repairs-status-select"
              aria-label="Lọc chi tiết trạng thái"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 border border-[#d6dfda] rounded-[8px] px-2 text-xs text-[#4a5c54] bg-white font-medium outline-none focus:border-[#176b51] cursor-pointer w-[134px] min-[1380px]:w-[144px] flex-none"
            >
              <option value="">Tất cả trạng thái</option>
              {statusOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {role === 'admin' ? (
              <select
                data-testid="repairs-branch-select"
                aria-label="Chọn chi nhánh"
                value={String(branchId || 'all')}
                onChange={(e) => {
                  const b = branches.find((item) => String(item.id) === e.target.value);
                  if (b) setBranch(b.name, b.id);
                }}
                className="h-9 border border-[#d6dfda] rounded-[8px] px-2 text-xs text-[#17231f] bg-[#f6f8f6] font-medium outline-none focus:border-[#176b51] cursor-pointer w-[134px] min-[1380px]:w-[144px] flex-none"
              >
                <option value="all">Tất cả chi nhánh</option>
                {branches
                  .filter((b) => b.id !== 'all')
                  .map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name} ({b.code})
                    </option>
                  ))}
              </select>
            ) : (
              <div className="h-9 border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#176b51] bg-[#e9f4ef] font-semibold inline-flex items-center gap-1.5 cursor-default select-none pointer-events-none max-w-[144px] flex-none">
                <Icon name="building" size={13} className="text-[#176b51] flex-none" />
                <span className="truncate">{branch}</span>
              </div>
            )}

            <Button
              variant="secondary"
              size="md"
              icon="refresh"
              disabled={isRepairsLoading}
              onClick={() => refetch()}
              className="!h-9 !px-2.5 !text-xs whitespace-nowrap flex-none"
            >
              {isRepairsLoading ? 'Đang tải...' : 'Làm mới'}
            </Button>
          </div>
        </div>
      </div>

      {/* ==================== MOBILE COMPACT FILTER BAR + COLLAPSIBLE DRAWER (<md) ==================== */}
      <div className="md:hidden space-y-2 mb-3">
        {/* Mobile Row 1: Search + Bộ lọc toggle + Refresh */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#91a098] pointer-events-none">
              <Icon name="search" size={15} />
            </span>
            <input
              type="text"
              data-testid="mobile-repairs-search-input"
              value={search}
              onChange={(e) => setSearch(sanitizeInputLive(e.target.value))}
              placeholder="Tìm mã đơn, SĐT, tên..."
              className="w-full h-9 pl-8 pr-2.5 border border-[#d6dfda] rounded-[8px] text-xs text-[#17231f] bg-white outline-none focus:border-[#176b51] placeholder:text-[#9aa59f]"
            />
          </div>

          <button
            type="button"
            data-testid="mobile-filters-toggle-btn"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className={`h-9 px-2.5 rounded-[8px] border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              mobileFiltersOpen || activeMobileFilterCount > 0
                ? 'bg-[#e9f4ef] text-[#176b51] border-[#b8d9cb]'
                : 'bg-[#f6f8f6] text-[#4a5c54] border-[#d6dfda]'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              width={14}
              height={14}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-none"
              aria-hidden="true"
            >
              <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
            </svg>
            <span>Bộ lọc</span>
            {activeMobileFilterCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#176b51] text-white text-[10px] font-mono inline-flex items-center justify-center">
                {activeMobileFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-label="Làm mới danh sách"
            disabled={isRepairsLoading}
            onClick={() => refetch()}
            className="h-9 w-9 rounded-[8px] border border-[#d6dfda] bg-white text-[#4a5c54] inline-flex items-center justify-center flex-none cursor-pointer disabled:opacity-50"
          >
            <Icon name="refresh" size={15} className={isRepairsLoading ? 'animate-spin' : ''} />
          </button>
        </div>

        {/* Mobile Row 2: Horizontal-scroll primary Order-Type pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
          {(
            [
              { key: 'all', label: 'Tất cả', count: orderCounts.total, activeCls: 'bg-[#176b51] text-white', idleCls: 'bg-[#f6f8f6] text-[#4a5c54]' },
              { key: 'in_store', label: 'Tại quầy', count: orderCounts.inStore, activeCls: 'bg-[#176b51] text-white', idleCls: 'bg-[#f6f8f6] text-[#4a5c54]' },
              { key: 'cod', label: 'Đơn COD', count: orderCounts.cod, activeCls: 'bg-[#b77a21] text-white', idleCls: 'bg-[#faf1df] text-[#b77a21]' },
              { key: 'warranty', label: 'Bảo hành', count: orderCounts.warranty, activeCls: 'bg-[#176b51] text-white', idleCls: 'bg-[#e9f4ef] text-[#176b51]' },
              { key: 'special_parts', label: 'Mua ngoài', count: orderCounts.specialParts, activeCls: 'bg-red-600 text-white', idleCls: 'bg-red-50 text-red-700 border border-red-300' },
            ] as const
          ).map((tab) => {
            const active = orderTypeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setOrderTypeFilter(tab.key)}
                className={`h-8 px-2.5 rounded-[8px] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap flex-none cursor-pointer ${
                  active ? tab.activeCls : tab.idleCls
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono tabular-nums ${
                    active ? 'bg-white/25 text-white' : 'bg-black/5 text-current'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Mobile Collapsible Advanced Filters Panel */}
        {mobileFiltersOpen && (
          <div
            data-testid="mobile-filters-panel"
            className="p-3 rounded-[10px] bg-[#f8faf9] border border-[#dce6e0] space-y-2.5"
          >
            {/* Status reconciliation quick pills */}
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#81908a] uppercase tracking-wider">
                Trạng thái nhanh
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { value: '', label: `Tất cả (${statusReconciliationCounts.allCount})` },
                  { value: 'Đơn đang mở', label: `Đang mở (${statusReconciliationCounts.openCount})` },
                  { value: 'Đang sửa trong xưởng', label: `Trong xưởng (${statusReconciliationCounts.inWorkshopCount})` },
                  { value: 'Chờ khách nhận', label: `Chờ nhận (${statusReconciliationCounts.waitingPickupCount})` },
                  { value: 'Hoàn tất', label: `Hoàn tất (${statusReconciliationCounts.completedCount})` },
                ].map((pill) => (
                  <button
                    key={pill.value || 'all'}
                    type="button"
                    onClick={() => setStatusFilter(pill.value)}
                    className={`h-8 px-2.5 rounded-[7px] text-xs font-bold cursor-pointer ${
                      statusFilter === pill.value
                        ? 'bg-[#176b51] text-white'
                        : 'bg-white text-[#4a5c54] border border-[#dce6e0]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Granular status + Branch */}
            <div className="grid grid-cols-1 gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 w-full border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#4a5c54] bg-white font-medium outline-none focus:border-[#176b51]"
              >
                <option value="">Tất cả trạng thái</option>
                {statusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              {role === 'admin' ? (
                <select
                  value={String(branchId || 'all')}
                  onChange={(e) => {
                    const b = branches.find((item) => String(item.id) === e.target.value);
                    if (b) setBranch(b.name, b.id);
                  }}
                  className="h-9 w-full border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#17231f] bg-white font-medium outline-none focus:border-[#176b51]"
                >
                  <option value="all">Tất cả chi nhánh</option>
                  {branches
                    .filter((b) => b.id !== 'all')
                    .map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                </select>
              ) : (
                <div className="h-9 border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#176b51] bg-[#e9f4ef] font-semibold flex items-center gap-1.5">
                  <Icon name="building" size={14} className="text-[#176b51]" />
                  <span>{branch}</span>
                </div>
              )}
            </div>

            {/* Date Type + Date Picker + Presets */}
            <div className="space-y-2 pt-1 border-t border-[#e5ede8]">
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center h-8 p-0.5 bg-white rounded-[8px] border border-[#dce6e0]">
                  <button
                    type="button"
                    onClick={() => setDateType('created_at')}
                    className={`h-7 px-2 rounded-[6px] text-[11px] font-bold cursor-pointer ${
                      dateType === 'created_at' ? 'bg-[#176b51] text-white' : 'text-[#81908a]'
                    }`}
                  >
                    Tiếp nhận
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateType('completed_at')}
                    className={`h-7 px-2 rounded-[6px] text-[11px] font-bold cursor-pointer ${
                      dateType === 'completed_at' ? 'bg-[#176b51] text-white' : 'text-[#81908a]'
                    }`}
                  >
                    Hoàn tất
                  </button>
                </div>

                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="h-8 flex-1 min-w-0 px-2 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#17231f]"
                />
                {selectedDate && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate('')}
                    className="h-8 px-2 text-xs text-[#bc5b52] font-bold cursor-pointer"
                  >
                    Xóa
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {DATE_PRESETS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedDate('');
                      setDateFilter(item.id);
                    }}
                    className={`h-7 px-2.5 rounded-[7px] text-xs font-bold cursor-pointer ${
                      !selectedDate && dateFilter === item.id
                        ? 'bg-[#176b51] text-white'
                        : 'bg-white text-[#4a5c54] border border-[#dce6e0]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4-Layer Resilient UI States */}
      {isError ? (
        <ErrorFallback onRetry={() => refetch()} />
      ) : isRepairsLoading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          title={`Không tìm thấy đơn sửa chữa nào tại ${
            branchId === 'all' ? 'toàn bộ chi nhánh' : branch
          }`}
          description={
            role === 'admin'
              ? 'Thử thay đổi bộ lọc tìm kiếm hoặc chuyển sang chi nhánh khác để kiểm tra.'
              : 'Không có đơn sửa chữa nào trong danh mục hoặc tìm kiếm hiện tại.'
          }
          actionLabel={
            role === 'admin' && branchId !== 'all'
              ? 'Xem tất cả chi nhánh'
              : 'Tạo phiếu tiếp nhận mới'
          }
          onAction={() => {
            if (role === 'admin' && branchId !== 'all') {
              setBranch('Tất cả chi nhánh', 'all');
            } else {
              onOpenIntakeModal();
            }
          }}
        />
      ) : (
        <div className="space-y-3">
          {!isTechRole && selectedRows.length > 0 && (
            <div
              data-testid="batch-group-action-bar"
              className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-[10px] bg-[#e9f4ef] border border-[#cde4d8]"
            >
              <div className="flex items-center gap-2 text-xs text-[#17231f]">
                <Icon name="package" size={16} className="text-[#176b51] flex-none" />
                <span>
                  Đã chọn <strong className="font-mono text-[#176b51]">{selectedRows.length}</strong> dòng{' '}
                  ({selectedOrdersForGroup.length} thiết bị)
                </span>
                {selectedRows.length < 2 && (
                  <span className="text-[#81908a] hidden sm:inline">
                    · Chọn thêm ít nhất 1 dòng cùng khách hàng để gộp nhóm
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedRowKeys([])}
                  disabled={isGroupingOrders}
                >
                  Bỏ chọn
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="batch-group-only-btn"
                  disabled={selectedRows.length < 2 || isGroupingOrders}
                  onClick={() => handleGroupAction(false)}
                >
                  {isGroupingOrders ? 'Đang gộp...' : 'Gộp thành 1 nhóm'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  icon="printer"
                  data-testid="batch-group-and-print-btn"
                  disabled={selectedRows.length < 2 || isGroupingOrders}
                  onClick={() => handleGroupAction(true)}
                >
                  {isGroupingOrders ? 'Đang xử lý...' : 'Gộp nhóm & In phiếu'}
                </Button>
              </div>
            </div>
          )}

          {/* ==================== DESKTOP TABLE VIEW (md+, Zero Horizontal Overflow) ==================== */}
          <div className="hidden md:block w-full overflow-x-auto">
            <table className="w-full table-fixed text-left border-collapse">
              <thead>
                <tr
                  className={`border-y border-[#e9eeeb] bg-[#f6f8f6] text-[11px] font-bold text-[#81908a] uppercase tracking-wider h-9 ${
                    !isTechRole
                      ? '[&>th:nth-child(7)]:w-[92px] min-[1380px]:[&>th:nth-child(7)]:w-[98px] [&>th:nth-child(7)]:!px-2'
                      : ''
                  }`}
                >
                  {!isTechRole && (
                    <th className="w-[34px] px-1.5 py-2 text-center" title="Chọn gộp nhóm">
                      <span className="sr-only">Chọn</span>
                    </th>
                  )}
                  <th className="hidden min-[1380px]:table-cell w-[42px] px-2 py-2 text-center">
                    STT
                  </th>
                  <th className="w-[104px] min-[1380px]:w-[110px] px-2">Mã đơn</th>
                  <th className="w-[114px] min-[1380px]:w-[128px] px-2">Khách hàng</th>
                  <th className="px-2">Thiết bị & lỗi</th>
                  <th className="w-[114px] min-[1380px]:w-[122px] px-2">Trạng thái</th>
                  {!isTechRole && <th className="px-4">Chi phí</th>}
                  <th className="w-[70px] min-[1380px]:w-[78px] px-2" title="Kỹ thuật viên">
                    KTV
                  </th>
                  <th className="w-[84px] min-[1380px]:w-[92px] px-2" title="Ngày nhận & Chi nhánh">
                    Ngày & Kho
                  </th>
                  <th className="w-[120px] min-[1380px]:w-[136px] px-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eeeb] text-[13px] text-[#17231f]">
                {paginatedRows.map((row, idx) => {
                  const o = row.primaryOrder;
                  const isRowSelected = selectedRowKeys.includes(row.rowKey);
                  const techActionOrder =
                    row.orders.find((sub) =>
                      canCompleteTechnicalRepair(sub.status, role || currentUserRole)
                    ) || null;
                  const checkoutActionOrder =
                    row.orders.find((sub) =>
                      ['ready_for_return', 'waiting_pickup', 'in_repair', 'waiting_qc'].includes(
                        normalizeStatusCode(sub.status)
                      )
                    ) || null;
                  const allCompleted = row.orders.every(
                    (sub) => normalizeStatusCode(sub.status) === 'completed'
                  );
                  const waitingPartsOrder =
                    row.orders.find((sub) => normalizeStatusCode(sub.status) === 'waiting_parts') ||
                    null;
                  const specialPartPendingOrder =
                    row.orders.find(
                      (sub) =>
                        sub.special_parts_status === 'pending' ||
                        sub.specialPartsStatus === 'pending'
                    ) || null;
                  const uniqueTechs = Array.from(
                    new Set(row.orders.map((sub) => sub.tech).filter(Boolean))
                  );
                  const techDisplay =
                    row.isBatch && uniqueTechs.length > 1 ? uniqueTechs.join(', ') : o.tech;

                  return (
                    <tr
                      key={row.rowKey}
                      data-testid={row.isBatch ? `batch-row-${row.batchCode}` : `order-row-${o.id}`}
                      onClick={() => onSelectOrder(o)}
                      className={`hover:bg-[#f6f8f6] cursor-pointer transition-colors ${
                        isRowSelected ? 'bg-[#f4faf7]' : ''
                      }`}
                    >
                      {!isTechRole && (
                        <td
                          className="px-1.5 py-2.5 text-center align-top"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            data-testid={`select-order-checkbox-${o.id}`}
                            aria-label={`Chọn đơn ${o.id}`}
                            checked={isRowSelected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleRowSelection(row.rowKey)}
                            className="w-4 h-4 rounded border-[#b8d0c5] text-[#176b51] focus:ring-[#176b51] cursor-pointer mt-0.5"
                          />
                        </td>
                      )}
                      <td
                        data-testid="order-row-stt"
                        className="hidden min-[1380px]:table-cell px-2 py-2.5 text-center text-xs font-semibold text-[#81908a] font-mono tabular-nums align-top"
                      >
                        {pageOffset > 0
                          ? groupedRows.length - (pageOffset + idx)
                          : groupedRows.length - idx}
                      </td>
                      <td className="px-2 py-2.5 align-top">
                        {row.isBatch ? (
                          <div className="space-y-1">
                            <span
                              data-testid={`batch-code-badge-${row.batchCode}`}
                              className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-[#176b51] bg-[#e9f4ef] px-1 py-0.5 rounded border border-[#cde4d8] max-w-full truncate"
                              title={`${row.batchCode} · ${row.orders.length} máy`}
                            >
                              {row.batchCode} · {row.orders.length}m
                            </span>
                            <div className="space-y-0.5">
                              {row.orders.map((sub) => (
                                <div
                                  key={sub.id}
                                  className="font-mono font-bold text-[11px] text-[#176b51] truncate"
                                  title={sub.id}
                                >
                                  {sub.id}
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div
                            className="font-mono font-bold text-xs text-[#176b51] truncate"
                            title={o.id}
                          >
                            {o.id}
                          </div>
                        )}
                        <div className="mt-1">{renderOrderTypeBadge(o)}</div>
                      </td>
                      <td className="px-2 py-2.5 align-top">
                        <div className="min-w-0">
                          <b
                            className="block text-[#17231f] font-semibold text-[13px] truncate leading-snug"
                            title={o.name}
                          >
                            {o.name}
                          </b>
                          <small className="block text-[#81908a] text-[11px] font-mono tabular-nums truncate mt-0.5">
                            {o.phone}
                          </small>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 align-top">
                        {row.isBatch ? (
                          <div className="space-y-1">
                            {row.orders.map((sub, subIdx) => (
                              <div key={sub.id} className="leading-snug min-w-0">
                                <span
                                  className="font-semibold text-[#17231f] text-xs block truncate"
                                  title={sub.device}
                                >
                                  [{subIdx + 1}] {sub.device}
                                </span>
                                <small
                                  className="text-[#81908a] text-[11px] block line-clamp-1"
                                  title={sub.issue}
                                >
                                  {sub.issue}
                                </small>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="min-w-0 leading-snug">
                            <span
                              className="font-semibold text-[#17231f] text-[13px] block truncate"
                              title={o.device}
                            >
                              {o.device}
                            </span>
                            <small
                              className="text-[#81908a] text-xs block line-clamp-2 mt-0.5"
                              title={o.issue}
                            >
                              {o.issue}
                            </small>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5 align-top">
                        {row.isBatch ? (
                          <div className="space-y-1">
                            {row.orders.map((sub, subIdx) => (
                              <div key={sub.id} className="space-y-0.5">
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span className="text-[10px] font-mono font-bold text-[#81908a]">
                                    [{subIdx + 1}]
                                  </span>
                                  <StatusTag label={sub.status} type={sub.statusType} />
                                </div>
                                {renderPartsBadge(sub)}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <StatusTag label={o.status} type={o.statusType} />
                            {renderPartsBadge(o)}
                          </div>
                        )}
                      </td>
                      {!isTechRole && (
                        <td className="px-2 py-2.5 align-top font-semibold text-[#17231f] font-mono text-xs tabular-nums whitespace-nowrap">
                          {row.isBatch ? (
                            <div>
                              <div className="whitespace-nowrap">{moneyFormatted(row.totalPrice)}</div>
                              <span className="block text-[10px] font-sans font-medium text-[#81908a] whitespace-nowrap">
                                Tổng {row.orders.length} máy
                              </span>
                            </div>
                          ) : (
                            <span className="whitespace-nowrap">{moneyFormatted(o.price)}</span>
                          )}
                        </td>
                      )}
                      <td className="px-2 py-2.5 align-top text-[#4a5c54] text-xs">
                        <span className="block truncate" title={techDisplay || ''}>
                          {techDisplay}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 align-top text-[#81908a] text-xs">
                        <span className="block font-medium font-mono tabular-nums whitespace-nowrap text-[11px]">
                          {o.date}
                        </span>
                        <span
                          className="inline-block mt-0.5 text-[10px] font-mono font-bold text-[#176b51] bg-[#e9f4ef] px-1.5 py-0.5 rounded max-w-full truncate"
                          title={o.branchName || o.branch}
                        >
                          {o.branchName || o.branch}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {techActionOrder && (
                            <Button
                              variant="outline"
                              size="sm"
                              data-testid={`row-tech-complete-btn-${techActionOrder.id}`}
                              title="Hoàn thành sửa chữa"
                              aria-label="Hoàn thành sửa chữa"
                              className="!h-7 !px-2 !gap-1 !text-[11px] bg-[#e9f4ef] text-[#176b51] border-[#cde4d8] hover:bg-[#d8ede1] font-bold whitespace-nowrap cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenTechComplete(techActionOrder);
                              }}
                            >
                              <Icon name="check" size={11} />
                              <span>Hoàn thành</span>
                            </Button>
                          )}

                          {checkoutActionOrder ? (
                            <Button
                              variant="primary"
                              size="sm"
                              data-testid={`row-checkout-btn-${checkoutActionOrder.id}`}
                              title="Thu tiền & Trả máy"
                              aria-label="Thanh toán"
                              className="!h-7 !px-2 !gap-1 !text-[11px] bg-[#176b51] hover:bg-[#10583f] text-white font-bold shadow-card whitespace-nowrap cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenCheckout(checkoutActionOrder);
                              }}
                            >
                              <Icon name="payments" size={11} />
                              <span>Thu tiền</span>
                            </Button>
                          ) : allCompleted ? (
                            <span
                              data-testid={`row-paid-badge-${o.id}`}
                              className="text-[11px] font-semibold text-[#81908a] bg-[#f6f8f6] px-2 py-0.5 rounded border border-[#e9eeeb] whitespace-nowrap"
                            >
                              Đã thu
                            </span>
                          ) : null}

                          {waitingPartsOrder && (
                            <Button
                              variant="outline"
                              size="sm"
                              title="Đã có linh kiện"
                              aria-label="Đã có linh kiện"
                              className="!h-7 !px-2 !gap-1 !text-[11px] bg-[#e9f4ef] text-[#176b51] border-[#cde4d8] hover:bg-[#d8ede1] font-bold whitespace-nowrap cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (row.isBatch && waitingPartsOrder) {
                                  onResumeOrder(waitingPartsOrder);
                                } else {
                                  onResumeOrder(o);
                                }
                              }}
                            >
                              Có LK
                            </Button>
                          )}

                          {specialPartPendingOrder && (
                            <Button
                              variant="outline"
                              size="sm"
                              data-testid={`row-fulfill-special-part-btn-${specialPartPendingOrder.id}`}
                              title="Đã mua linh kiện"
                              aria-label="Đã mua linh kiện"
                              disabled={isFulfillingSpecialPart}
                              className="!h-7 !px-2 !gap-1 !text-[11px] bg-[#faf1df] text-[#b77a21] border-[#f2deba] hover:bg-[#f2deba] font-bold whitespace-nowrap cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFulfillSpecialPart(specialPartPendingOrder);
                              }}
                            >
                              Đã mua LK
                            </Button>
                          )}

                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`row-action-btn-${o.id}`}
                            title="Xem chi tiết đơn"
                            aria-label={`Chi tiết đơn ${o.id}`}
                            className="!h-7 !px-1.5 text-[#5c6e65]"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectOrder(o);
                            }}
                          >
                            ···
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ==================== MOBILE CARD VIEW (<md, 390×844 Zero Horizontal Overflow) ==================== */}
          <div className="md:hidden space-y-2.5" data-testid="mobile-repairs-card-list">
            {paginatedRows.map((row) => {
              const o = row.primaryOrder;
              const isRowSelected = selectedRowKeys.includes(row.rowKey);
              const techActionOrder =
                row.orders.find((sub) =>
                  canCompleteTechnicalRepair(sub.status, role || currentUserRole)
                ) || null;
              const checkoutActionOrder =
                row.orders.find((sub) =>
                  ['ready_for_return', 'waiting_pickup', 'in_repair', 'waiting_qc'].includes(
                    normalizeStatusCode(sub.status)
                  )
                ) || null;
              const allCompleted = row.orders.every(
                (sub) => normalizeStatusCode(sub.status) === 'completed'
              );
              const waitingPartsOrder =
                row.orders.find((sub) => normalizeStatusCode(sub.status) === 'waiting_parts') ||
                null;
              const specialPartPendingOrder =
                row.orders.find(
                  (sub) =>
                    sub.special_parts_status === 'pending' ||
                    sub.specialPartsStatus === 'pending'
                ) || null;

              return (
                <div
                  key={row.rowKey}
                  data-testid={
                    row.isBatch
                      ? `mobile-batch-card-${row.batchCode}`
                      : `mobile-order-card-${o.id}`
                  }
                  onClick={() => onSelectOrder(o)}
                  className={`rounded-[10px] border p-3 transition-colors cursor-pointer space-y-2 ${
                    isRowSelected
                      ? 'bg-[#f4faf7] border-[#9bc8b5]'
                      : 'bg-white border-[#e4ebe7] hover:border-[#cde4d8]'
                  }`}
                >
                  {/* Card Header: Checkbox + Order Code + Order Type + StatusTag */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {!isTechRole && (
                        <input
                          type="checkbox"
                          data-testid={`mobile-select-order-checkbox-${o.id}`}
                          aria-label={`Chọn đơn ${o.id}`}
                          checked={isRowSelected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleRowSelection(row.rowKey)}
                          className="w-4 h-4 rounded border-[#b8d0c5] text-[#176b51] focus:ring-[#176b51] cursor-pointer flex-none"
                        />
                      )}
                      <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-xs text-[#176b51]">
                          {row.isBatch ? `${row.batchCode} · ${row.orders.length} máy` : o.id}
                        </span>
                        {renderOrderTypeBadge(o)}
                      </div>
                    </div>
                    <div className="flex-none">
                      <StatusTag label={o.status} type={o.statusType} />
                    </div>
                  </div>

                  {/* Card Body: Customer + Device + Issue */}
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-sm text-[#17231f] truncate">
                        {o.name}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#81908a] flex-none">
                        {o.phone}
                      </span>
                    </div>

                    {row.isBatch ? (
                      <div className="space-y-1 bg-[#f8faf9] rounded-[6px] p-2 border border-[#eef3f0]">
                        {row.orders.map((sub, subIdx) => (
                          <div key={sub.id} className="text-xs leading-snug">
                            <span className="font-semibold text-[#17231f]">
                              [{subIdx + 1}] {sub.device}
                            </span>
                            <span className="text-[#64746d]"> — {sub.issue}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs leading-snug">
                        <span className="font-semibold text-[#17231f]">{o.device}</span>
                        <p className="text-[#64746d] line-clamp-2 m-0 mt-0.5">{o.issue}</p>
                      </div>
                    )}

                    {/* Parts / Special Parts Alerts */}
                    {row.isBatch
                      ? row.orders.map((sub) => (
                          <React.Fragment key={sub.id}>
                            {renderPartsBadge(sub, true)}
                          </React.Fragment>
                        ))
                      : renderPartsBadge(o, true)}
                  </div>

                  {/* Card Footer: Price & Meta + 1-Click Actions */}
                  <div className="pt-2 border-t border-[#eef3f0] flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      {!isTechRole && (
                        <div className="font-mono font-bold text-sm text-[#176b51] tabular-nums whitespace-nowrap">
                          {row.isBatch ? moneyFormatted(row.totalPrice) : moneyFormatted(o.price)}
                        </div>
                      )}
                      <div className="text-[11px] text-[#81908a] truncate">
                        <span className="font-mono tabular-nums">{o.date}</span>
                        {' · '}
                        <span>{o.branchName || o.branch}</span>
                        {o.tech ? ` · ${o.tech}` : ''}
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-end gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {techActionOrder && (
                        <Button
                          variant="outline"
                          size="sm"
                          data-testid={`mobile-row-tech-complete-btn-${techActionOrder.id}`}
                          className="!h-8 !px-2.5 !gap-1 !text-xs bg-[#e9f4ef] text-[#176b51] border-[#cde4d8] font-bold whitespace-nowrap"
                          onClick={() => onOpenTechComplete(techActionOrder)}
                        >
                          <Icon name="check" size={12} />
                          <span>Hoàn thành</span>
                        </Button>
                      )}

                      {checkoutActionOrder ? (
                        <Button
                          variant="primary"
                          size="sm"
                          data-testid={`mobile-row-checkout-btn-${checkoutActionOrder.id}`}
                          className="!h-8 !px-2.5 !gap-1 !text-xs bg-[#176b51] text-white font-bold whitespace-nowrap"
                          onClick={() => onOpenCheckout(checkoutActionOrder)}
                        >
                          <Icon name="payments" size={12} />
                          <span>Thu tiền</span>
                        </Button>
                      ) : allCompleted ? (
                        <span className="text-[11px] font-semibold text-[#81908a] bg-[#f6f8f6] px-2 py-1 rounded border border-[#e9eeeb] whitespace-nowrap">
                          Đã thu
                        </span>
                      ) : null}

                      {waitingPartsOrder && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="!h-8 !px-2.5 !text-xs bg-[#e9f4ef] text-[#176b51] border-[#cde4d8] font-bold whitespace-nowrap"
                          onClick={() => onResumeOrder(waitingPartsOrder)}
                        >
                          Có LK
                        </Button>
                      )}

                      {specialPartPendingOrder && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isFulfillingSpecialPart}
                          className="!h-8 !px-2.5 !text-xs bg-[#faf1df] text-[#b77a21] border-[#f2deba] font-bold whitespace-nowrap"
                          onClick={() => onFulfillSpecialPart(specialPartPendingOrder)}
                        >
                          Đã mua LK
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="sm"
                        data-testid={`mobile-row-action-btn-${o.id}`}
                        className="!h-8 !px-2 text-xs text-[#4a5c54]"
                        onClick={() => onSelectOrder(o)}
                      >
                        ···
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <PaginationBar
            testIdPrefix="repairs"
            currentPage={currentPage}
            lastPage={lastPage}
            total={total}
            from={from}
            to={to}
            perPage={perPage}
            onPageChange={(nextPage) => setPage(nextPage)}
            onPerPageChange={(nextPerPage) => {
              setPerPage(nextPerPage);
              setPage(1);
            }}
            itemLabel="đơn sửa chữa"
            isLoading={isRepairsLoading}
          />
        </div>
      )}
    </div>
  );
};
