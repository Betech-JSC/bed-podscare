'use client';

import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  Button,
  Icon,
  TableSkeleton,
  useToast,
  resolveOrderStatus,
} from '@podscare/ui';
import { AppShell } from '../components/AppShell';
import { usePodsCare } from '../providers';
import {
  inventoryService,
  cashbookService,
  repairService,
  defaultHttpClient,
} from '@podscare/api-client';
import type { RepairOrder } from '@podscare/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { StockTab } from './components/StockTab';
import { ReceiptsTab } from './components/ReceiptsTab';
import { SuppliersTab } from './components/SuppliersTab';
import { MovementsTab } from './components/MovementsTab';
import {
  exportDailyExportedPartsExcel,
  getTodayDateStringInGmt7,
  formatSelectedDateVi,
} from './utils/dailyExportedPartsExcel';
import { exportPartsUsageExcel } from '../dashboard/utils/partsUsageExcelExport';
import {
  inferLinkedPartsFromOrderText,
  formatLinkedPartsSummary,
} from '../constants/commonIssueCatalog';

type InventoryTabKey = 'stock' | 'receipts' | 'suppliers' | 'movements';

const VALID_TABS: InventoryTabKey[] = ['stock', 'receipts', 'suppliers', 'movements'];

interface RecentRepairPartDeductionItem {
  id: string;
  orderCode: string;
  deviceName: string;
  issueText: string;
  partSku: string;
  partName: string;
  quantity: number;
  unit: string;
  createdTime: string;
}

function InventoryMasterView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const {
    orders,
    branch,
    branchId,
    setBranch,
    branches,
    ensureBranches,
    role,
    currentUser,
  } = usePodsCare();
  const { toast } = useToast();

  // P0-2: Bảo đảm danh sách chi nhánh luôn được nạp cho dropdown StockTab / MovementsTab
  useEffect(() => {
    void ensureBranches();
  }, [ensureBranches]);

  // Ngày xuất báo cáo nguyên liệu xuất kho (mặc định Hôm nay theo giờ Việt Nam)
  const [selectedExportDate, setSelectedExportDate] = useState<string>(() =>
    getTodayDateStringInGmt7()
  );
  const [isExportingDailyParts, setIsExportingDailyParts] = useState<boolean>(false);
  const [isExportingOrderParts, setIsExportingOrderParts] = useState<boolean>(false);
  const [exportDetailsExpanded, setExportDetailsExpanded] = useState<boolean>(false);

  // Wave 1: Dùng GET /api/v1/inventory/daily-summary thay cho 2× all=true (transactions + repairs)
  const { data: dailySummaryData } = useQuery({
    queryKey: ['inventory-daily-summary', branchId, selectedExportDate],
    queryFn: async () => {
      const res: any = await defaultHttpClient.get('/api/v1/inventory/daily-summary', {
        params: {
          date: selectedExportDate,
          ...(branchId && branchId !== 'all' ? { branch_id: Number(branchId) } : {}),
        },
      });
      return res?.data || res;
    },
  });

  // Tổng hợp các lượt xuất linh kiện trong ngày từ endpoint /inventory/daily-summary
  const repairExportStats = useMemo(() => {
    const rawRecent = Array.isArray(dailySummaryData?.recent_deductions)
      ? dailySummaryData.recent_deductions
      : [];

    const recentDeductions: RecentRepairPartDeductionItem[] = rawRecent
      .slice(0, 6)
      .map((item: any, idx: number) => ({
        id: String(item?.id ?? `tx-${item?.transaction_id ?? idx}`),
        orderCode: String(item?.order_code || 'Đơn sửa chữa'),
        deviceName: String(item?.device_name || 'Thiết bị'),
        issueText: String(item?.issue_text || 'Thay thế linh kiện theo lỗi'),
        partSku: String(item?.part_sku || `SKU-${item?.part_id || idx + 1}`),
        partName: String(item?.part_name || `Linh kiện #${item?.part_id || idx + 1}`),
        quantity: Math.max(1, Math.abs(Number(item?.quantity) || 1)),
        unit: String(item?.unit || 'Cái'),
        createdTime: item?.created_at
          ? new Date(item.created_at).toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
            })
          : formatSelectedDateVi(selectedExportDate),
      }));

    return {
      exportRepairCount: Number(dailySummaryData?.export_repair_count ?? recentDeductions.length) || 0,
      totalDeductedQty: Number(dailySummaryData?.total_deducted_qty ?? 0) || 0,
      orderCount: Number(dailySummaryData?.order_count ?? 0) || 0,
      recentDeductions,
    };
  }, [dailySummaryData, selectedExportDate]);

  const handleExportDailyParts = useCallback(
    async (targetDate?: string, overrideBranchId?: string | number) => {
      const dateToUse = (targetDate || selectedExportDate || getTodayDateStringInGmt7()).trim();
      const effectiveBranch =
        overrideBranchId !== undefined ? overrideBranchId : branchId;

      setIsExportingDailyParts(true);
      try {
        const res = await inventoryService.getTransactions({
          branch_id:
            effectiveBranch && effectiveBranch !== 'all'
              ? Number(effectiveBranch)
              : undefined,
          from_date: dateToUse,
          to_date: dateToUse,
          per_page: 'all',
          all: true,
        } as any);

        const rawData = res?.data;
        const txList = Array.isArray(rawData)
          ? rawData
          : Array.isArray(rawData?.data)
          ? rawData.data
          : Array.isArray(res)
          ? res
          : [];

        const branchLabel =
          !effectiveBranch || effectiveBranch === 'all'
            ? 'Toàn bộ chi nhánh'
            : branches.find((b) => String(b.id) === String(effectiveBranch))?.name ||
              branch ||
              'FIXO';

        const exported = exportDailyExportedPartsExcel({
          transactions: txList,
          selectedDate: dateToUse,
          branchLabel,
          fileNamePrefix: 'Bao_Cao_Xuat_Kho_Linh_Kien',
        });

        toast(
          `Đã xuất file ${exported.fileName} (${exported.distinctSkuCount} mã nguyên liệu · Xuất: ${exported.totalExportedQuantity} · Hoàn: ${exported.totalReturnedQuantity} · Thực xuất: ${exported.totalNetExportedQuantity})!`,
          'success'
        );
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message ||
          err?.message ||
          'Không thể xuất báo cáo nguyên liệu xuất kho trong ngày.';
        toast(errMsg, 'error');
      } finally {
        setIsExportingDailyParts(false);
      }
    },
    [selectedExportDate, branchId, branches, branch, toast]
  );

  // Xuất Excel Linh Kiện Trừ Theo Đơn Sửa Chữa (.xls) ngay tại Kho & Mua hàng
  const handleExportOrderPartsUsage = useCallback(
    async (targetDate?: string) => {
      const dateToUse = (targetDate || selectedExportDate || getTodayDateStringInGmt7()).trim();
      setIsExportingOrderParts(true);
      try {
        let ordersToExport: RepairOrder[] = Array.isArray(orders) ? orders : [];

        // Chỉ gọi API all=true khi người dùng bấm nút Xuất Excel (opt-in export)
        try {
          const res = await repairService.getRepairs({
            branch_id: branchId && branchId !== 'all' ? Number(branchId) : undefined,
            date: dateToUse,
            per_page: 'all',
            all: true,
            include: 'full',
          } as any);
          const raw = res?.data?.data || res?.data || res;
          if (Array.isArray(raw) && raw.length > 0) {
            ordersToExport = raw.map((o: any) => {
              const mappedStatus = resolveOrderStatus(o.status);
              const fallbackParts = formatLinkedPartsSummary(
                inferLinkedPartsFromOrderText(
                  o.issue_description || o.issue,
                  o.device_model?.category || o.deviceCategory,
                  undefined,
                  o.device_model?.name || o.device
                ).linkedParts
              );
              return {
                id: o.order_code || String(o.id),
                name: o.customer?.name || o.name || 'Khách lẻ',
                phone: o.customer?.phone || o.phone || '',
                deviceCategory: o.device_model?.category || o.deviceCategory || 'AirPods',
                device: o.device_model?.name || o.device || 'AirPods',
                serial: o.serial_number || o.serial || 'Chưa cập nhật',
                issue: o.issue_description || o.issue || 'Kiểm tra',
                status: mappedStatus.label,
                statusType: mappedStatus.type,
                price: Number(o.total_price || o.estimated_price || o.price || 0),
                total_price: Number(o.total_price || o.price || 0),
                tech: o.technician?.name || o.tech || 'Chưa phân công',
                date: o.created_at
                  ? new Intl.DateTimeFormat('vi-VN').format(new Date(o.created_at))
                  : formatSelectedDateVi(dateToUse),
                createdAt: o.created_at || o.createdAt,
                branch: o.branch?.name || o.branch || branch || 'FIXO',
                branchId: o.branch_id || o.branch?.id || 1,
                accessories: o.accessories,
                parts_needed: o.parts_needed || o.partsNeeded || fallbackParts,
                partsNeeded: o.parts_needed || o.partsNeeded || fallbackParts,
                partsUsed: o.parts_used_summary || o.partsUsed,
                additional_services: Array.isArray(o.additional_services)
                  ? o.additional_services
                  : [],
              } as RepairOrder;
            });
          }
        } catch {
          // Giữ fallback mappedOrdersForInventory
        }

        const branchLabel =
          !branchId || branchId === 'all'
            ? 'Toàn bộ chi nhánh'
            : branches.find((b) => String(b.id) === String(branchId))?.name ||
              branch ||
              'FIXO';

        const exported = exportPartsUsageExcel({
          orders: ordersToExport,
          periodLabel: `Ngày ${formatSelectedDateVi(dateToUse)}`,
          branchLabel,
          fileNamePrefix: `Bao_Cao_Linh_Kien_Theo_Don_${dateToUse}`,
          hideRevenue: role !== 'admin' && (role as string) !== 'super_admin',
        });

        toast(
          `Đã xuất file Linh kiện theo đơn (.xls): ${exported.totalPartQuantity} linh kiện đã trừ kho / ${exported.orderCount} đơn sửa chữa!`,
          'success'
        );
      } finally {
        setIsExportingOrderParts(false);
      }
    },
    [selectedExportDate, orders, branchId, branches, branch, role, toast]
  );

  // URL Tab Resolution with Fallback
  const rawTab = searchParams.get('tab') as InventoryTabKey | null;
  const activeTab: InventoryTabKey =
    rawTab && VALID_TABS.includes(rawTab) ? rawTab : 'stock';

  const handleTabChange = (newTab: InventoryTabKey) => {
    const params = new URLSearchParams(searchParams ? searchParams.toString() : '');
    params.set('tab', newTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  // Wave 1: KHÔNG gọi eager suppliers/parts/cashbook trên mount; modal tự lazy-load khi mở
  const [drawerBalance, setDrawerBalance] = useState<{
    current_cash_balance: number;
    has_active_shift: boolean;
  } | null>(null);

  const checkCashDrawer = useCallback(async () => {
    try {
      const res = await cashbookService.getBranchBalance();
      if (res?.data) {
        setDrawerBalance({
          current_cash_balance: res.data.current_cash_balance || 0,
          has_active_shift: res.data.has_active_shift || false,
        });
      }
    } catch {
      setDrawerBalance(null);
    }
  }, []);

  const handleRefreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory-parts'] });
    queryClient.invalidateQueries({ queryKey: ['goods-receipts'] });
    queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['inventory-daily-summary'] });
  };

  const tabsConfig: Array<{
    id: InventoryTabKey;
    label: string;
    icon: string;
    badgeCount?: number;
  }> = [
    { id: 'stock', label: 'Tồn kho & Kệ tủ', icon: 'inventory' },
    { id: 'receipts', label: 'Nhập hàng từ NCC', icon: 'receipt' },
    {
      id: 'suppliers',
      label: 'Nhà cung cấp & Sổ nợ',
      icon: 'partners',
    },
    { id: 'movements', label: 'Thẻ kho & Biến động', icon: 'timeline' },
  ];

  const deductedQtyDisplay =
    Math.abs(repairExportStats.totalDeductedQty) === 0
      ? '0'
      : `-${Math.abs(repairExportStats.totalDeductedQty)}`;

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <div className="text-[11px] font-bold text-[#87958e] uppercase tracking-wider mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>KHO LINH KIỆN &amp; MUA HÀNG</span>
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#176b58] shrink-0" />
            <span className="text-[#176b58] font-bold whitespace-nowrap shrink-0">
              {branch || 'FIXO'}
            </span>
          </div>
          <h1 className="font-heading font-bold text-xl sm:text-2xl text-[#1c302b] m-0">
            Kho &amp; Mua hàng
          </h1>
          <p className="text-xs text-[#758780] mt-0.5 mb-0">
            Quản lý tồn kho linh kiện, nhập hàng nhà cung cấp, công nợ và đối soát xuất kho hàng ngày.
          </p>
        </div>
      </div>

      {/* Unified Tab Navigation Bar — đặt ngay dưới Page Header để nội dung chính lên above-the-fold */}
      <div className="flex items-center border-b border-[#e2e8e5] gap-4 sm:gap-7 text-sm font-semibold overflow-x-auto no-scrollbar">
        {tabsConfig.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`pb-2.5 border-b-2 transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'border-[#176b58] text-[#176b58] font-bold'
                  : 'border-transparent text-[#6e7f77] hover:text-[#1c302b]'
              }`}
            >
              <Icon name={tab.icon} size={17} />
              <span>{tab.label}</span>
              {tab.badgeCount !== undefined && tab.badgeCount > 0 && (
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
                    isActive ? 'bg-[#d8ece1] text-[#176b58]' : 'bg-[#eef2ef] text-[#6b7b74]'
                  }`}
                >
                  {tab.badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Export Toolbar gọn 1 dòng (giữ nguyên testid inventory-export-parts-hub & chi tiết thu gọn mặc định) */}
      <div
        data-testid="inventory-export-parts-hub"
        className="bg-white rounded-[10px] border border-[#cde2d6] px-3.5 py-2.5 shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Cụm tiêu đề + chọn ngày + Hôm nay */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] bg-[#eaf4ef] text-[#176b58] shrink-0">
                <Icon name="download" size={14} />
              </span>
              <span className="text-xs font-bold text-[#1c302b] whitespace-nowrap">
                Báo cáo xuất kho
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                data-testid="inventory-export-date-input"
                value={selectedExportDate}
                onChange={(e) => setSelectedExportDate(e.target.value)}
                aria-label="Ngày xuất báo cáo kho"
                className="h-8 px-2 text-xs font-medium text-[#1c302b] bg-[#f9fbfa] border border-[#cde2d6] rounded-[7px] outline-none focus:border-[#176b58] cursor-pointer"
              />
              <button
                type="button"
                data-testid="inventory-export-today-btn"
                onClick={() => setSelectedExportDate(getTodayDateStringInGmt7())}
                className={`h-8 px-2.5 rounded-[7px] text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
                  selectedExportDate === getTodayDateStringInGmt7()
                    ? 'bg-[#eaf4ef] text-[#176b58] border-[#b8d9cb]'
                    : 'bg-white text-[#596962] border-[#e2e8e5] hover:bg-[#f5f8f6]'
                }`}
              >
                Hôm nay
              </button>
            </div>
          </div>

          {/* Cụm 2 nút xuất Excel (.xls) + Nút mở/thu gọn chi tiết xuất kho */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              icon="download"
              data-testid="export-daily-inventory-btn"
              disabled={isExportingDailyParts}
              onClick={() => handleExportDailyParts(selectedExportDate)}
              className="bg-[#176b58] hover:bg-[#125848] text-white font-semibold text-xs px-3 h-8 flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>
                {isExportingDailyParts ? 'Đang xuất...' : 'Xuất kho ngày (.xls)'}
              </span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              icon="download"
              data-testid="inventory-export-order-parts-btn"
              disabled={isExportingOrderParts}
              onClick={() => handleExportOrderPartsUsage(selectedExportDate)}
              className="bg-white text-[#176b58] border-[#176b58] hover:bg-[#eaf4ef] font-semibold text-xs px-3 h-8 flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>
                {isExportingOrderParts ? 'Đang tổng hợp...' : 'Linh kiện theo đơn (.xls)'}
              </span>
            </Button>

            <button
              type="button"
              data-testid="inventory-export-details-toggle"
              aria-expanded={exportDetailsExpanded}
              onClick={() => setExportDetailsExpanded((prev) => !prev)}
              className={`h-8 px-2.5 rounded-[7px] text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                exportDetailsExpanded
                  ? 'bg-[#eaf4ef] text-[#176b58] border-[#b8d9cb]'
                  : 'bg-[#f7faf8] text-[#4c5c54] border-[#dce6e0] hover:bg-[#eef5f1]'
              }`}
            >
              <span className="tabular-nums">
                Chi tiết xuất kho ({repairExportStats.orderCount} đơn · {repairExportStats.totalDeductedQty} cái)
              </span>
              <Icon
                name="chevronDown"
                size={14}
                className={`transition-transform duration-150 ${exportDetailsExpanded ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Chi tiết xuất kho trong ngày (thu gọn mặc định, bấm để xem đủ 3 KPI & bảng phiếu trừ kho) */}
        {exportDetailsExpanded && (
          <div className="mt-3 pt-3 border-t border-[#e8f0ec] space-y-3">
            {/* 3 Chỉ số nhanh trong ngày */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-[9px] bg-[#f4faf7] border border-[#cde2d6] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-[#176b58] uppercase block">
                    Lượt xuất sửa chữa
                  </span>
                  <span className="text-[11px] text-[#5c6f66] block mt-0.5">
                    Tự động trừ kho ngày {formatSelectedDateVi(selectedExportDate)}
                  </span>
                </div>
                <strong
                  data-testid="inventory-export-repair-tx-count"
                  className="font-heading text-xl font-extrabold text-[#176b58] tabular-nums whitespace-nowrap shrink-0"
                >
                  {repairExportStats.exportRepairCount}{' '}
                  <small className="text-xs font-semibold">lượt</small>
                </strong>
              </div>

              <div className="p-3 rounded-[9px] bg-[#fbefed] border border-[#f5d5d0] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-[#bc5b52] uppercase block">
                    Tổng linh kiện đã trừ kho
                  </span>
                  <span className="text-[11px] text-[#7a433e] block mt-0.5">
                    Xuất tiêu hao cho đơn sửa chữa
                  </span>
                </div>
                <strong
                  data-testid="inventory-export-repair-total-qty"
                  className="font-heading text-xl font-extrabold text-[#bc5b52] tabular-nums whitespace-nowrap shrink-0"
                >
                  {deductedQtyDisplay}{' '}
                  <small className="text-xs font-semibold">cái</small>
                </strong>
              </div>

              <div className="p-3 rounded-[9px] bg-[#faf3e7] border border-[#edd9b7] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-[#b77a21] uppercase block">
                    Số đơn đã trừ linh kiện
                  </span>
                  <span className="text-[11px] text-[#78531a] block mt-0.5">
                    Đơn có gắn định mức linh kiện kho
                  </span>
                </div>
                <strong
                  data-testid="inventory-export-repair-order-count"
                  className="font-heading text-xl font-extrabold text-[#b77a21] tabular-nums whitespace-nowrap shrink-0"
                >
                  {repairExportStats.orderCount}{' '}
                  <small className="text-xs font-semibold">đơn</small>
                </strong>
              </div>
            </div>

            {/* Danh sách tóm tắt các linh kiện vừa xuất cho đơn sửa chữa */}
            <div
              data-testid="inventory-recent-repair-exports-list"
              className="rounded-[9px] border border-[#e5ece8] bg-[#fafcfa] p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon name="timeline" size={15} className="text-[#176b58] shrink-0" />
                  <span className="text-xs font-bold text-[#1c302b] uppercase tracking-wide">
                    Linh kiện vừa trừ kho theo đơn sửa chữa
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="inventory-goto-movements-btn"
                  onClick={() => handleTabChange('movements')}
                  className="text-xs font-bold text-[#176b58] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>Xem toàn bộ Thẻ kho</span>
                  <Icon name="chevronRight" size={14} />
                </button>
              </div>

              {repairExportStats.recentDeductions.length === 0 ? (
                <div className="text-xs text-[#758780] py-2 text-center">
                  Chưa có lượt xuất linh kiện theo đơn sửa chữa nào trong ngày{' '}
                  {formatSelectedDateVi(selectedExportDate)}. Khi tạo đơn sửa chữa mới có gắn lỗi, linh kiện sẽ tự động trừ kho và hiển thị tại đây.
                </div>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#e2eae5] text-[11px] font-bold text-[#758780] uppercase whitespace-nowrap">
                          <th className="py-1.5 px-2">Mã đơn</th>
                          <th className="py-1.5 px-2">Thiết bị &amp; Lỗi sửa chữa</th>
                          <th className="py-1.5 px-2">Linh kiện đã trừ kho</th>
                          <th className="py-1.5 px-2 text-center">SL trừ</th>
                          <th className="py-1.5 px-2 text-right">Thời gian</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef3f0]">
                        {repairExportStats.recentDeductions.map((item) => (
                          <tr key={item.id} className="hover:bg-white transition-colors">
                            <td className="py-2 px-2 font-mono font-bold text-[#176b58] whitespace-nowrap">
                              #{item.orderCode}
                            </td>
                            <td className="py-2 px-2 text-[#1c302b]">
                              <span className="font-semibold">{item.deviceName}: </span>
                              <span className="text-[#556960]">{item.issueText}</span>
                            </td>
                            <td className="py-2 px-2">
                              <span className="font-semibold text-[#1c302b]">{item.partName}</span>{' '}
                              <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#eaf4ef] text-[#176b58] border border-[#cde2d6] whitespace-nowrap">
                                {item.partSku}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-bold text-[#bc5b52] whitespace-nowrap tabular-nums">
                              {item.quantity > 0 ? `-${item.quantity}` : '0'} {item.unit}
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-[#6e7f77] whitespace-nowrap tabular-nums">
                              {item.createdTime}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile cards */}
                  <div className="md:hidden space-y-2">
                    {repairExportStats.recentDeductions.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-[8px] border border-[#e5ece8] bg-white p-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#176b58]">
                            #{item.orderCode}
                          </span>
                          <span className="font-mono font-bold text-[#bc5b52] tabular-nums whitespace-nowrap">
                            {item.quantity > 0 ? `-${item.quantity}` : '0'} {item.unit}
                          </span>
                        </div>
                        <div className="text-[#1c302b] font-medium">
                          {item.partName}{' '}
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#eaf4ef] text-[#176b58]">
                            {item.partSku}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#6e7f77]">
                          <span className="truncate">
                            {item.deviceName}: {item.issueText}
                          </span>
                          <span className="font-mono shrink-0 tabular-nums">{item.createdTime}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Tab Panels */}
      {activeTab === 'stock' && (
        <StockTab
          role={role}
          currentUser={currentUser}
          branch={branch}
          branchId={branchId}
          branches={branches}
          setBranch={setBranch}
          onRefreshAll={handleRefreshAll}
        />
      )}

      {activeTab === 'receipts' && (
        <ReceiptsTab
          suppliers={[]}
          parts={[]}
          drawerBalance={drawerBalance}
          onCheckDrawer={checkCashDrawer}
          onRefreshAll={handleRefreshAll}
        />
      )}

      {activeTab === 'suppliers' && (
        <SuppliersTab
          parts={[]}
          drawerBalance={drawerBalance}
          onCheckDrawer={checkCashDrawer}
          onRefreshAll={handleRefreshAll}
        />
      )}

      {activeTab === 'movements' && (
        <MovementsTab
          role={role}
          currentUser={currentUser}
          branch={branch}
          branchId={branchId}
          branches={branches}
          parts={[]}
          selectedExportDate={selectedExportDate}
          onSelectExportDate={setSelectedExportDate}
          onExportDailyParts={handleExportDailyParts}
          isExportingDailyParts={isExportingDailyParts}
          onRefreshAll={handleRefreshAll}
        />
      )}
    </div>
  );
}

export default function InventoryPage() {
  return (
    <AppShell crumbName="Kho & Mua hàng">
      <Suspense fallback={<TableSkeleton rows={8} cols={6} />}>
        <InventoryMasterView />
      </Suspense>
    </AppShell>
  );
}
