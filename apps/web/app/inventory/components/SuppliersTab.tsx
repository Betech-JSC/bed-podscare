'use client';

import React, { useState, useMemo } from 'react';
import {
  Button,
  StatusTag,
  FilterBar,
  EmptyState,
  TableSkeleton,
  ErrorFallback,
  StatCard,
  PaginationBar,
} from '@podscare/ui';
import {
  supplierService,
  type Supplier,
} from '@podscare/api-client';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../hooks/useDebounce';
import { CreateSupplierModal } from './CreateSupplierModal';
import { RepaySupplierDebtModal } from './RepaySupplierDebtModal';
import { SupplierDebtHistoryModal } from './SupplierDebtHistoryModal';
import { CreateGoodsReceiptModal, type PartSelectItem } from './CreateGoodsReceiptModal';

export interface SuppliersTabProps {
  parts: PartSelectItem[];
  drawerBalance?: { current_cash_balance: number; has_active_shift: boolean } | null;
  onCheckDrawer?: () => void;
  onRefreshAll?: () => void;
}

const formatMoney = (val: number | string | undefined): string => {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num);
};

export const SuppliersTab: React.FC<SuppliersTabProps> = ({
  parts,
  drawerBalance,
  onCheckDrawer,
  onRefreshAll,
}) => {
  const [supplierSearch, setSupplierSearch] = useState('');
  const [hasDebtFilter, setHasDebtFilter] = useState<'all' | 'has_debt'>('all');
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number | 'all'>(15);

  // Modals state
  const [createSupplierModalOpen, setCreateSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);

  const [repayModalOpen, setRepayModalOpen] = useState(false);
  const [selectedSupplierForRepay, setSelectedSupplierForRepay] = useState<Supplier | null>(null);

  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [selectedSupplierForHistory, setSelectedSupplierForHistory] = useState<Supplier | null>(null);

  const [createReceiptModalOpen, setCreateReceiptModalOpen] = useState(false);

  const debouncedSupplierSearch = useDebounce(supplierSearch, 300);

  const {
    data: apiSuppliersData,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['suppliers', debouncedSupplierSearch, hasDebtFilter, page, perPage],
    queryFn: async () => {
      const res = await supplierService.getSuppliers({
        q: debouncedSupplierSearch.trim() || undefined,
        search: debouncedSupplierSearch.trim() || undefined,
        has_debt: hasDebtFilter === 'has_debt' ? true : undefined,
        page: perPage === 'all' ? 1 : page,
        per_page: perPage,
        all: perPage === 'all' ? true : undefined,
      });
      return res?.data || res;
    },
  });

  const suppliers: Supplier[] = useMemo(() => {
    if (Array.isArray(apiSuppliersData)) return apiSuppliersData;
    const nested = (apiSuppliersData as any)?.data;
    return Array.isArray(nested) ? nested : [];
  }, [apiSuppliersData]);

  const supplierSummary = (apiSuppliersData as any)?.summary;
  const total = (apiSuppliersData as any)?.total ?? suppliers.length;
  const currentPage = (apiSuppliersData as any)?.current_page ?? page;
  const lastPage = (apiSuppliersData as any)?.last_page ?? 1;
  const from = (apiSuppliersData as any)?.from ?? (suppliers.length > 0 ? 1 : 0);
  const to = (apiSuppliersData as any)?.to ?? suppliers.length;

  // KPI summaries (ưu tiên summary từ server, fallback về mảng hiện tại)
  const totalAccountsPayable = useMemo(() => {
    if (supplierSummary?.total_debt !== undefined) {
      return Number(supplierSummary.total_debt) || 0;
    }
    return suppliers
      .filter((s) => s.is_active)
      .reduce((sum, s) => sum + (Number(s.debt_balance) || 0), 0);
  }, [suppliers, supplierSummary]);

  const suppliersWithDebtCount = useMemo(() => {
    if (supplierSummary?.debt_suppliers_count !== undefined) {
      return Number(supplierSummary.debt_suppliers_count) || 0;
    }
    return suppliers.filter((s) => Number(s.debt_balance) > 0).length;
  }, [suppliers, supplierSummary]);

  const totalSuppliersCount = useMemo(() => {
    if (supplierSummary?.total_suppliers !== undefined) {
      return Number(supplierSummary.total_suppliers) || 0;
    }
    return total;
  }, [supplierSummary, total]);

  // Handlers
  const handleOpenCreateSupplier = () => {
    setEditingSupplier(null);
    setCreateSupplierModalOpen(true);
  };

  const handleOpenEditSupplier = (sup: Supplier) => {
    setEditingSupplier(sup);
    setCreateSupplierModalOpen(true);
  };

  const handleOpenRepay = (sup: Supplier) => {
    setSelectedSupplierForRepay(sup);
    setRepayModalOpen(true);
    onCheckDrawer?.();
  };

  const handleOpenHistory = (sup: Supplier) => {
    setSelectedSupplierForHistory(sup);
    setHistoryModalOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Sub-header & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-[#87958e] uppercase tracking-wider">
          <span>NHÀ CUNG CẤP & CÔNG NỢ PHẢI TRẢ (AP)</span>
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#176b58] shrink-0" />
          <span className="text-[#176b58] font-bold whitespace-nowrap shrink-0">
            {totalSuppliersCount} Đối tác
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleOpenCreateSupplier}
          >
            + Thêm NCC
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreateReceiptModalOpen(true)}
          >
            + Nhập kho linh kiện
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Tiền NCC còn phải trả"
          value={formatMoney(totalAccountsPayable)}
          icon="receipt"
          foot="Tổng công nợ phải trả đối tác đang giao dịch"
        />
        <StatCard
          label="Số NCC có công nợ"
          value={`${suppliersWithDebtCount} đối tác`}
          icon="account_balance_wallet"
          foot="Đang có số dư nợ > 0 ₫"
        />
        <StatCard
          label="Tổng nhà cung cấp"
          value={`${totalSuppliersCount} đối tác`}
          icon="partners"
          foot="Danh mục quản lý toàn chuỗi"
        />
      </div>

      {/* Filter Bar & Data Table */}
      <div className="space-y-4">
        <FilterBar
          searchValue={supplierSearch}
          onSearchChange={(val: string) => {
            setSupplierSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Tìm theo tên, mã NCC hoặc số điện thoại..."
          selectValue={hasDebtFilter}
          onSelectChange={(val: string) => {
            setHasDebtFilter(val as any);
            setPage(1);
          }}
          selectPlaceholder="Lọc theo công nợ"
          selectOptions={[
            { label: 'Tất cả nhà cung cấp', value: 'all' },
            { label: 'Chỉ NCC có nợ (> 0 ₫)', value: 'has_debt' },
          ]}
        />

        {isError ? (
          <ErrorFallback onRetry={() => refetch()} />
        ) : isLoading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : suppliers.length === 0 ? (
          <EmptyState
            title="Chưa có nhà cung cấp nào"
            description="Tạo nhà cung cấp linh kiện để quản lý hồ sơ và theo dõi công nợ mua hàng chính quy."
            actionLabel="+ Thêm nhà cung cấp ngay"
            onAction={handleOpenCreateSupplier}
          />
        ) : (
          <div className="bg-white rounded-[10px] border border-[#e5ece8] overflow-hidden shadow-card">
            {/* Desktop Table (zero horizontal overflow at 1280x800 & 1440x900) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-[#fafbfa] border-b border-[#e5ece8] text-[11px] font-bold text-[#8fa096] uppercase tracking-wider h-9 whitespace-nowrap">
                  <tr>
                    <th className="py-2.5 px-3">Nhà cung cấp</th>
                    <th className="py-2.5 px-3">Liên hệ &amp; Địa chỉ</th>
                    <th className="py-2.5 px-3 text-right">Công nợ hiện tại</th>
                    <th className="py-2.5 px-3 text-center">Trạng thái</th>
                    <th className="py-2.5 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f3f2]">
                  {suppliers.map((s) => {
                    const debt = Number(s.debt_balance) || 0;
                    return (
                      <tr key={s.id} className="hover:bg-[#fafcfa] transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#eaf4ef] text-[#176b58] whitespace-nowrap">
                              {s.code}
                            </span>
                            <span className="font-semibold text-[13px] text-[#1c302b]">
                              {s.name}
                            </span>
                          </div>
                          {s.email && (
                            <div className="text-[11px] text-[#6e7f77] font-normal mt-0.5">
                              {s.email}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[#4a5e52]">
                          <div className="font-mono font-semibold whitespace-nowrap">
                            {s.phone}
                          </div>
                          <div className="text-[11px] text-[#6e7f77] max-w-[220px] truncate" title={s.address || ''}>
                            {s.address || '—'}
                            {s.tax_code ? ` · MST: ${s.tax_code}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold font-mono text-xs whitespace-nowrap tabular-nums">
                          {debt > 0 ? (
                            <span className="text-[#bc5b52] bg-[#fbefed] px-2.5 py-1 rounded-[6px] border border-[#f5c7c2]">
                              {formatMoney(debt)}
                            </span>
                          ) : (
                            <span className="text-[#28805e] bg-[#eaf4ef] px-2.5 py-1 rounded-[6px] border border-[#c5e1d4]">
                              0 ₫
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <StatusTag
                            label={s.is_active ? 'Đang giao dịch' : 'Tạm ngưng'}
                            type={s.is_active ? 'ready' : 'gray'}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {debt > 0 && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => handleOpenRepay(s)}
                                className="text-xs font-semibold px-2.5 py-1"
                              >
                                Trả nợ
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenHistory(s)}
                              className="text-xs font-semibold px-2.5 py-1"
                              title="Xem sổ theo dõi biến động nợ"
                            >
                              Sổ nợ
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenEditSupplier(s)}
                              className="text-xs font-semibold px-2 py-1"
                              title="Chỉnh sửa thông tin"
                            >
                              Sửa
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View (390px 1-hand friendly) */}
            <div className="md:hidden p-3 space-y-2.5">
              {suppliers.map((s) => {
                const debt = Number(s.debt_balance) || 0;
                return (
                  <div
                    key={`m-${s.id}`}
                    className="rounded-[10px] border border-[#e5ece8] bg-[#fcfdfc] p-3 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#eaf4ef] text-[#176b58]">
                          {s.code}
                        </span>
                        <div className="font-semibold text-sm text-[#1c302b] mt-1 leading-snug">
                          {s.name}
                        </div>
                      </div>
                      <StatusTag
                        label={s.is_active ? 'Đang giao dịch' : 'Tạm ngưng'}
                        type={s.is_active ? 'ready' : 'gray'}
                      />
                    </div>

                    <div className="text-xs text-[#556960] space-y-0.5">
                      <div className="font-mono font-semibold text-[#2d4239]">{s.phone}</div>
                      {s.email && <div className="truncate">{s.email}</div>}
                      {(s.address || s.tax_code) && (
                        <div className="text-[11px] text-[#6e7f77]">
                          {s.address || '—'}
                          {s.tax_code ? ` · MST: ${s.tax_code}` : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#edf2ef]">
                      <span className="text-xs text-[#6e7f77] font-medium">Công nợ hiện tại</span>
                      {debt > 0 ? (
                        <span className="font-mono text-xs font-bold text-[#bc5b52] bg-[#fbefed] px-2.5 py-1 rounded-[6px] border border-[#f5c7c2] tabular-nums whitespace-nowrap">
                          {formatMoney(debt)}
                        </span>
                      ) : (
                        <span className="font-mono text-xs font-bold text-[#28805e] bg-[#eaf4ef] px-2.5 py-1 rounded-[6px] border border-[#c5e1d4] tabular-nums whitespace-nowrap">
                          0 ₫
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-[#edf2ef]">
                      {debt > 0 && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleOpenRepay(s)}
                          className="text-xs font-semibold px-3 py-1"
                        >
                          Trả nợ
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenHistory(s)}
                        className="text-xs font-semibold px-3 py-1"
                      >
                        Sổ nợ
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenEditSupplier(s)}
                        className="text-xs font-semibold px-3 py-1"
                      >
                        Sửa
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-3.5 sm:px-4 pb-4">
              <PaginationBar
                testIdPrefix="inventory-suppliers"
                itemLabel="nhà cung cấp"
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
          </div>
        )}
      </div>

      {/* Supplier Create/Edit Modal */}
      {createSupplierModalOpen && (
        <CreateSupplierModal
          isOpen={createSupplierModalOpen}
          onClose={() => setCreateSupplierModalOpen(false)}
          onSuccess={() => {
            refetch();
            onRefreshAll?.();
          }}
          supplier={editingSupplier}
        />
      )}

      {/* Repay Debt Modal */}
      {repayModalOpen && (
        <RepaySupplierDebtModal
          isOpen={repayModalOpen}
          onClose={() => setRepayModalOpen(false)}
          onSuccess={() => {
            refetch();
            onRefreshAll?.();
          }}
          supplier={selectedSupplierForRepay}
          drawerBalance={drawerBalance}
          onCheckDrawer={onCheckDrawer}
        />
      )}

      {/* Debt Ledger Modal */}
      {historyModalOpen && (
        <SupplierDebtHistoryModal
          isOpen={historyModalOpen}
          onClose={() => setHistoryModalOpen(false)}
          supplier={selectedSupplierForHistory}
        />
      )}

      {/* Create Goods Receipt Modal */}
      {createReceiptModalOpen && (
        <CreateGoodsReceiptModal
          isOpen={createReceiptModalOpen}
          onClose={() => setCreateReceiptModalOpen(false)}
          onSuccess={() => {
            refetch();
            onRefreshAll?.();
          }}
          suppliers={suppliers}
          parts={parts}
          drawerBalance={drawerBalance}
          onCheckDrawer={onCheckDrawer}
        />
      )}
    </div>
  );
};
