'use client';

import React, { useState, useMemo } from 'react';
import {
  Button,
  EmptyState,
  TableSkeleton,
  ErrorFallback,
  Icon,
  PaginationBar,
} from '@podscare/ui';
import {
  inventoryService,
  type InventoryTransactionItem,
} from '@podscare/api-client';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../hooks/useDebounce';
import { CreatePartTransactionModal, type PartOption } from './CreatePartTransactionModal';
import type { BranchOption } from './StockTab';
import {
  exportDailyExportedPartsExcel,
  getTodayDateStringInGmt7,
} from '../utils/dailyExportedPartsExcel';

export interface MovementsTabProps {
  role?: string;
  currentUser?: any;
  branch?: string;
  branchId?: string | number;
  branches: BranchOption[];
  parts: PartOption[];
  selectedExportDate?: string;
  onSelectExportDate?: (dateStr: string) => void;
  onExportDailyParts?: (targetDate?: string, overrideBranchId?: string | number) => void;
  isExportingDailyParts?: boolean;
  onRefreshAll?: () => void;
}

const formatMoney = (val: number | string | undefined): string => {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num);
};

export const MovementsTab: React.FC<MovementsTabProps> = ({
  role = 'admin',
  currentUser,
  branch = 'FIXO · Quận 1',
  branchId = 1,
  branches,
  parts,
  selectedExportDate,
  onSelectExportDate,
  onExportDailyParts,
  isExportingDailyParts = false,
  onRefreshAll,
}) => {
  const todayStr = useMemo(() => getTodayDateStringInGmt7(), []);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [selectedBranch, setSelectedBranch] = useState<string>(String(branchId || '1'));
  const [selectedType, setSelectedType] = useState<string>('');
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'today' | 'custom'>('all');
  const [customDate, setCustomDate] = useState<string>(selectedExportDate || todayStr);
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number | 'all'>(15);
  const [transactionModalOpen, setTransactionModalOpen] = useState(false);

  React.useEffect(() => {
    if (selectedExportDate) {
      setCustomDate(selectedExportDate);
    }
  }, [selectedExportDate]);

  const effectiveFilterDate =
    dateFilterMode === 'today'
      ? todayStr
      : dateFilterMode === 'custom'
      ? customDate
      : '';

  // Sync warehouse filter when context branchId changes or for non-admin
  React.useEffect(() => {
    if (role !== 'admin') {
      const userBranchId = currentUser?.branch_id || branchId || 1;
      setSelectedBranch(String(userBranchId));
    } else if (branchId !== undefined && branchId !== null) {
      setSelectedBranch(String(branchId));
    }
    setPage(1);
  }, [branchId, role, currentUser]);

  const {
    data: apiTxData,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [
      'inventory-transactions',
      selectedBranch,
      selectedType,
      effectiveFilterDate,
      debouncedSearch,
      page,
      perPage,
    ],
    queryFn: async () => {
      const res = await inventoryService.getTransactions({
        branch_id: selectedBranch && selectedBranch !== 'all' ? Number(selectedBranch) : undefined,
        transaction_type: selectedType || undefined,
        from_date: effectiveFilterDate || undefined,
        to_date: effectiveFilterDate || undefined,
        q: debouncedSearch.trim() || undefined,
        search: debouncedSearch.trim() || undefined,
        page: perPage === 'all' ? 1 : page,
        per_page: perPage,
        all: perPage === 'all' ? true : undefined,
      } as any);
      return res?.data || res;
    },
  });

  const transactions: InventoryTransactionItem[] = useMemo(() => {
    if (Array.isArray(apiTxData)) return apiTxData;
    const nested = (apiTxData as any)?.data;
    return Array.isArray(nested) ? nested : [];
  }, [apiTxData]);

  const total = (apiTxData as any)?.total ?? transactions.length;
  const currentPage = (apiTxData as any)?.current_page ?? page;
  const lastPage = (apiTxData as any)?.last_page ?? 1;
  const from = (apiTxData as any)?.from ?? (transactions.length > 0 ? 1 : 0);
  const to = (apiTxData as any)?.to ?? transactions.length;

  const filtered = transactions;

  const currentWarehouseName =
    selectedBranch === 'all'
      ? 'Toàn bộ chi nhánh'
      : branches.find((b) => String(b.id) === selectedBranch)?.name || branch;

  const renderTypeBadge = (type: string) => {
    switch (type) {
      case 'import':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#eaf4ef] text-[#28805e] border border-[#c5e1d4]">
            <span>Nhập kho</span>
          </span>
        );
      case 'import_reversal':
      case 'import_return':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#eaf4ef] text-[#176b58] border border-[#b8d9cb]">
            <span>Hoàn trả kho</span>
          </span>
        );
      case 'export_repair':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#edf4f8] text-[#4778a4] border border-[#cbdfe9]">
            <span>Xuất sửa chữa</span>
          </span>
        );
      case 'export_damage':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#fbefed] text-[#bc5b52] border border-[#f5c7c2]">
            <span>Xuất hao hụt/hỏng</span>
          </span>
        );
      case 'adjust_inventory':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#faf3e7] text-[#b77a21] border border-[#edd9b7]">
            <span>Điều chỉnh kiểm kê</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#f0f3f1] text-[#77847e]">
            <span>{type}</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-header & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-[#87958e] uppercase tracking-wider">
          <span>THẺ KHO & LỊCH SỬ BIẾN ĐỘNG TOÀN CHUỖI</span>
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#176b58] shrink-0" />
          <span className="text-[#176b58] font-bold whitespace-nowrap shrink-0">
            {currentWarehouseName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            icon="download"
            data-testid="movements-export-daily-btn"
            disabled={isExportingDailyParts}
            onClick={() => {
              const targetDate = effectiveFilterDate || customDate || todayStr;
              if (onExportDailyParts) {
                onExportDailyParts(targetDate, selectedBranch);
              } else {
                exportDailyExportedPartsExcel({
                  transactions: filtered,
                  selectedDate: targetDate,
                  branchLabel: currentWarehouseName,
                });
              }
            }}
            className="text-xs text-[#176b58] border-[#cde2d6] hover:bg-[#eaf4ef] font-semibold whitespace-nowrap"
          >
            {isExportingDailyParts ? 'Đang xuất...' : 'Xuất theo bộ lọc (.xls)'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setSearch('');
              setSelectedType('');
              setDateFilterMode('all');
              setPage(1);
              refetch();
            }}
          >
            Làm mới
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setTransactionModalOpen(true)}
          >
            + Tạo giao dịch kho
          </Button>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="bg-white rounded-[10px] border border-[#e5ece8] p-3.5 sm:p-4 shadow-card">
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2 pb-3 border-b border-[#f0f3f1]">
          {/* Search */}
          <div className="relative w-full lg:flex-1 lg:min-w-[190px] lg:max-w-[260px]">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm mã SKU, tên linh kiện, mã đơn..."
              className="w-full h-9 py-0 px-3 box-border border border-[#e4eae6] rounded-[8px] text-xs leading-none text-[#2b3a32] bg-white outline-none focus:border-[#75a994] focus:ring-2 focus:ring-[#176b58]/10 transition-all placeholder:text-[#9aa59f]"
            />
          </div>

          {/* Warehouse & Transaction Type Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center gap-2 w-full lg:w-auto">
            {/* Warehouse Selector */}
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs text-[#7c8b84] font-medium hidden lg:inline whitespace-nowrap">Kho:</span>
              {role === 'admin' ? (
                <select
                  value={selectedBranch}
                  onChange={(e) => {
                    setSelectedBranch(e.target.value);
                    setPage(1);
                  }}
                  className="w-full lg:w-auto h-9 py-0 px-2.5 box-border border border-[#d6dfda] rounded-[8px] text-xs leading-9 text-[#1c302b] bg-[#f9fbf9] font-medium outline-none focus:border-[#75a994] cursor-pointer"
                >
                  <option value="all">Tất cả chi nhánh / kho</option>
                  {branches
                    .filter((b) => b.id !== 'all')
                    .map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                </select>
              ) : (
                <div className="w-full lg:w-auto h-9 border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#176b58] bg-[#eaf4ef] font-semibold flex items-center gap-1.5 cursor-default select-none pointer-events-none">
                  <Icon name="building" size={14} className="text-[#176b58] shrink-0" />
                  <span className="truncate">{branch}</span>
                </div>
              )}
            </div>

            {/* Transaction Type Filter */}
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs text-[#7c8b84] font-medium hidden lg:inline whitespace-nowrap">Loại GD:</span>
              <select
                value={selectedType}
                onChange={(e) => {
                  setSelectedType(e.target.value);
                  setPage(1);
                }}
                className="w-full lg:w-auto h-9 py-0 px-2.5 box-border border border-[#e4eae6] rounded-[8px] text-xs leading-9 text-[#4c5c54] bg-white outline-none focus:border-[#75a994] cursor-pointer"
              >
                <option value="">Tất cả loại giao dịch</option>
                <option value="import">Nhập kho (NCC)</option>
                <option value="export_repair">Xuất sửa chữa</option>
                <option value="export_damage">Xuất hỏng / hao hụt</option>
                <option value="import_reversal">Hoàn trả kho (Hoàn đơn)</option>
                <option value="adjust_inventory">Điều chỉnh kiểm kê</option>
              </select>
            </div>
          </div>

          {/* Quick Date Filter (Tất cả / Hôm nay / Chọn ngày) */}
          <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
            <span className="text-xs text-[#7c8b84] font-medium hidden lg:inline whitespace-nowrap">Ngày:</span>
            <button
              type="button"
              data-testid="movements-date-filter-all"
              onClick={() => {
                setDateFilterMode('all');
                setPage(1);
              }}
              className={`h-9 px-2.5 rounded-[8px] text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
                dateFilterMode === 'all'
                  ? 'bg-[#176b58] text-white border-[#176b58]'
                  : 'bg-white text-[#596962] border-[#e4eae6] hover:bg-[#f5f8f6]'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              data-testid="movements-date-filter-today"
              onClick={() => {
                setDateFilterMode('today');
                setCustomDate(todayStr);
                onSelectExportDate?.(todayStr);
                setPage(1);
              }}
              className={`h-9 px-2.5 rounded-[8px] text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
                dateFilterMode === 'today'
                  ? 'bg-[#176b58] text-white border-[#176b58]'
                  : 'bg-white text-[#596962] border-[#e4eae6] hover:bg-[#f5f8f6]'
              }`}
            >
              Hôm nay
            </button>
            <input
              type="date"
              data-testid="movements-date-picker-input"
              value={customDate}
              onChange={(e) => {
                const val = e.target.value;
                setCustomDate(val);
                if (val) {
                  setDateFilterMode('custom');
                  onSelectExportDate?.(val);
                } else {
                  setDateFilterMode('all');
                }
                setPage(1);
              }}
              className={`flex-1 sm:flex-initial min-w-0 h-9 py-0 px-2.5 box-border text-xs leading-none rounded-[8px] border outline-none cursor-pointer ${
                dateFilterMode === 'custom'
                  ? 'bg-[#eaf4ef] text-[#176b58] font-bold border-[#176b58]'
                  : 'bg-white text-[#2b3a32] border-[#e4eae6] focus:border-[#75a994]'
              }`}
            />
          </div>
        </div>

        {/* Table (Desktop) + Card View (Mobile) / Skeleton / Empty State */}
        {isError ? (
          <ErrorFallback onRetry={() => refetch()} />
        ) : isLoading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Chưa có bản ghi biến động kho nào"
            description="Lịch sử nhập kho, xuất sửa chữa và điều chỉnh kiểm kê sẽ được ghi nhận tự động tại đây."
            actionLabel="+ Tạo giao dịch kho ngay"
            onAction={() => setTransactionModalOpen(true)}
          />
        ) : (
          <>
            {/* Desktop Table (zero horizontal overflow at 1280x800 & 1440x900) */}
            <div className="hidden md:block overflow-x-auto mt-3">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-y border-[#f0f3f1] bg-[#fafbfa] text-[11px] font-bold text-[#8fa096] uppercase tracking-wider h-9 whitespace-nowrap">
                    <th className="px-2.5">Thời gian</th>
                    <th className="px-2.5">Linh kiện</th>
                    <th className="px-2.5">Kho &amp; Nhân sự</th>
                    <th className="px-2.5">Loại biến động</th>
                    <th className="px-2.5 text-center">SL</th>
                    {role === 'admin' && <th className="px-3 text-right">Giá vốn (MAC)</th>}
                    <th className="px-2.5">Đơn / Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f3f2] text-sm">
                  {filtered.map((tx: any) => {
                    const isExport = tx.transaction_type === 'export_repair' || tx.transaction_type === 'export_damage';
                    const absQty = Math.abs(Number(tx.quantity) || 0);
                    const qtyDisplay = absQty === 0 ? '0' : isExport ? `-${absQty}` : `+${absQty}`;
                    const deviceModelObj =
                      tx.repair_order?.device_model || tx.repair_order?.deviceModel || tx.repairOrder?.deviceModel;
                    const productLineText =
                      deviceModelObj?.name ||
                      tx.part?.category ||
                      deviceModelObj?.category ||
                      '';
                    const noteText = tx.notes || tx.supplier_name || '';
                    return (
                      <tr key={tx.id} className="hover:bg-[#fafcfa] transition-colors">
                        <td className="px-2.5 py-2.5 text-xs text-[#6e7f77] whitespace-nowrap tabular-nums">
                          {tx.created_at ? new Date(tx.created_at).toLocaleString('vi-VN') : '—'}
                        </td>
                        <td className="px-2.5 py-2.5 font-medium text-[#1c302b]">
                          <div className="text-[13px] leading-snug">
                            {tx.part?.name || `Linh kiện #${tx.part_id}`}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            {tx.part?.sku && (
                              <span className="text-[10px] font-mono text-[#176b58] font-bold">
                                {tx.part.sku}
                              </span>
                            )}
                            {productLineText && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#eef2ef] text-[#556960] font-semibold">
                                {productLineText}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-xs">
                          <div className="font-semibold text-[#47574f]">
                            {tx.branch?.name || '—'}
                          </div>
                          <div className="text-[11px] text-[#6e7f77]">
                            {tx.created_by_user?.name || 'Hệ thống'}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          {renderTypeBadge(tx.transaction_type)}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-bold font-mono text-xs whitespace-nowrap tabular-nums">
                          <span
                            className={
                              absQty === 0
                                ? 'text-[#6e7f77]'
                                : isExport
                                ? 'text-[#bc5b52]'
                                : 'text-[#28805e]'
                            }
                          >
                            {qtyDisplay}
                          </span>
                        </td>
                        {role === 'admin' && (
                          <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold text-[#176b58] whitespace-nowrap tabular-nums">
                            {tx.unit_cost !== undefined && tx.unit_cost !== null
                              ? formatMoney(tx.unit_cost)
                              : '—'}
                          </td>
                        )}
                        <td className="px-2.5 py-2.5 text-xs">
                          {tx.repair_order?.order_code && (
                            <span className="inline-block mb-0.5 px-1.5 py-0.5 rounded bg-[#e8f2ec] text-[#176b58] font-mono font-bold text-[11px] whitespace-nowrap">
                              {tx.repair_order.order_code}
                            </span>
                          )}
                          <div
                            className="text-[11px] text-[#6e7f77] max-w-[180px] truncate"
                            title={noteText}
                          >
                            {noteText || (!tx.repair_order?.order_code ? '—' : '')}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View (390px 1-hand friendly) */}
            <div className="md:hidden mt-3 space-y-2.5">
              {filtered.map((tx: any) => {
                const isExport = tx.transaction_type === 'export_repair' || tx.transaction_type === 'export_damage';
                const absQty = Math.abs(Number(tx.quantity) || 0);
                const qtyDisplay = absQty === 0 ? '0' : isExport ? `-${absQty}` : `+${absQty}`;
                const deviceModelObj =
                  tx.repair_order?.device_model || tx.repair_order?.deviceModel || tx.repairOrder?.deviceModel;
                const productLineText =
                  deviceModelObj?.name ||
                  tx.part?.category ||
                  deviceModelObj?.category ||
                  '';
                const noteText = tx.notes || tx.supplier_name || '';

                return (
                  <div
                    key={`m-${tx.id}`}
                    className="rounded-[10px] border border-[#e5ece8] bg-[#fcfdfc] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {renderTypeBadge(tx.transaction_type)}
                      <span
                        className={`font-mono font-bold text-sm tabular-nums whitespace-nowrap ${
                          absQty === 0
                            ? 'text-[#6e7f77]'
                            : isExport
                            ? 'text-[#bc5b52]'
                            : 'text-[#28805e]'
                        }`}
                      >
                        {qtyDisplay} cái
                      </span>
                    </div>

                    <div>
                      <div className="font-semibold text-sm text-[#1c302b] leading-snug">
                        {tx.part?.name || `Linh kiện #${tx.part_id}`}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {tx.part?.sku && (
                          <span className="text-[11px] font-mono text-[#176b58] font-bold">
                            {tx.part.sku}
                          </span>
                        )}
                        {productLineText && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#eef2ef] text-[#556960] font-semibold">
                            {productLineText}
                          </span>
                        )}
                        {tx.repair_order?.order_code && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#e8f2ec] text-[#176b58] font-mono font-bold">
                            {tx.repair_order.order_code}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#edf2ef] text-[11px] text-[#6e7f77]">
                      <span>
                        {tx.branch?.name || '—'} · {tx.created_by_user?.name || 'Hệ thống'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {tx.created_at ? new Date(tx.created_at).toLocaleString('vi-VN') : '—'}
                      </span>
                    </div>

                    {(role === 'admin' && tx.unit_cost !== undefined && tx.unit_cost !== null) || noteText ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                        {role === 'admin' && tx.unit_cost !== undefined && tx.unit_cost !== null && (
                          <span className="font-mono font-semibold text-[#176b58] tabular-nums whitespace-nowrap">
                            Giá vốn bình quân: {formatMoney(tx.unit_cost)}
                          </span>
                        )}
                        {noteText && (
                          <span className="text-[11px] text-[#6e7f77] truncate">{noteText}</span>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        )}

        <PaginationBar
          testIdPrefix="inventory-movements"
          itemLabel="giao dịch kho"
          currentPage={currentPage}
          lastPage={lastPage}
          total={total}
          from={from}
          to={to}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={setPerPage}
          isLoading={isLoading}
        />
      </div>

      {/* Quick Transaction Modal */}
      {transactionModalOpen && (
        <CreatePartTransactionModal
          isOpen={transactionModalOpen}
          onClose={() => setTransactionModalOpen(false)}
          onSuccess={() => {
            refetch();
            onRefreshAll?.();
          }}
          parts={parts}
          branchId={selectedBranch === 'all' ? 1 : Number(selectedBranch) || 1}
          branchName={currentWarehouseName}
          role={role}
        />
      )}
    </div>
  );
};
