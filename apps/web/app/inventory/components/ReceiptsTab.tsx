'use client';

import React, { useState } from 'react';
import {
  Button,
  StatusTag,
  FilterBar,
  EmptyState,
  TableSkeleton,
  ErrorFallback,
  PaginationBar,
} from '@podscare/ui';
import {
  supplierService,
  type GoodsReceipt,
  type Supplier,
} from '@podscare/api-client';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../hooks/useDebounce';
import { ViewReceiptDetailModal } from './ViewReceiptDetailModal';
import { CreateGoodsReceiptModal, type PartSelectItem } from './CreateGoodsReceiptModal';

export interface ReceiptsTabProps {
  suppliers: Supplier[];
  parts: PartSelectItem[];
  drawerBalance?: { current_cash_balance: number; has_active_shift: boolean } | null;
  onCheckDrawer?: () => void;
  onRefreshAll?: () => void;
}

const formatMoney = (val: number | string | undefined): string => {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num);
};

export const ReceiptsTab: React.FC<ReceiptsTabProps> = ({
  suppliers,
  parts,
  drawerBalance,
  onCheckDrawer,
  onRefreshAll,
}) => {
  const [receiptSearch, setReceiptSearch] = useState('');
  const debouncedReceiptSearch = useDebounce(receiptSearch, 300);
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number | 'all'>(15);
  const [selectedReceipt, setSelectedReceipt] = useState<GoodsReceipt | null>(null);
  const [viewDetailModalOpen, setViewDetailModalOpen] = useState(false);
  const [createReceiptModalOpen, setCreateReceiptModalOpen] = useState(false);

  const {
    data: apiReceiptsData,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['goods-receipts', debouncedReceiptSearch, page, perPage],
    queryFn: async () => {
      const res = await supplierService.getGoodsReceipts({
        q: debouncedReceiptSearch.trim() || undefined,
        search: debouncedReceiptSearch.trim() || undefined,
        page: perPage === 'all' ? 1 : page,
        per_page: perPage,
        all: perPage === 'all' ? true : undefined,
      });
      return res?.data || res;
    },
  });

  const receipts: GoodsReceipt[] = Array.isArray(apiReceiptsData)
    ? apiReceiptsData
    : Array.isArray((apiReceiptsData as any)?.data)
    ? (apiReceiptsData as any).data
    : [];

  const total = (apiReceiptsData as any)?.total ?? receipts.length;
  const currentPage = (apiReceiptsData as any)?.current_page ?? page;
  const lastPage = (apiReceiptsData as any)?.last_page ?? 1;
  const from = (apiReceiptsData as any)?.from ?? (receipts.length > 0 ? 1 : 0);
  const to = (apiReceiptsData as any)?.to ?? receipts.length;

  const handleOpenDetail = (gr: GoodsReceipt) => {
    setSelectedReceipt(gr);
    setViewDetailModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Sub-header & Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-[#87958e] uppercase tracking-wider">
          <span>PHIẾU NHẬP KHO CHÍNH QUY (MAC)</span>
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#176b58] shrink-0" />
          <span className="text-[#176b58] font-bold whitespace-nowrap shrink-0">
            {total} Phiếu
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setReceiptSearch('');
              setPage(1);
              refetch();
            }}
          >
            Làm mới
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreateReceiptModalOpen(true)}
          >
            + Lập phiếu nhập kho
          </Button>
        </div>
      </div>

      <FilterBar
        searchValue={receiptSearch}
        onSearchChange={(val) => {
          setReceiptSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Tìm kiếm mã phiếu nhập hoặc tên nhà cung cấp..."
      />

      {isError ? (
        <ErrorFallback onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableSkeleton rows={6} cols={9} />
      ) : receipts.length === 0 ? (
        <EmptyState
          title="Chưa có phiếu nhập kho nào"
          description="Lập phiếu nhập kho linh kiện để tự động cập nhật giá vốn bình quân và ghi nhận công nợ nhà cung cấp."
          actionLabel="+ Lập phiếu nhập kho ngay"
          onAction={() => setCreateReceiptModalOpen(true)}
        />
      ) : (
        <div className="bg-white rounded-[10px] border border-[#e5ece8] overflow-hidden shadow-card">
          {/* Desktop Table (zero horizontal overflow at 1280x800 & 1440x900) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-[#fafbfa] border-b border-[#e5ece8] text-[11px] font-bold text-[#8fa096] uppercase tracking-wider h-9 whitespace-nowrap">
                <tr>
                  <th className="py-2.5 px-2.5">Mã phiếu</th>
                  <th className="py-2.5 px-2.5">Nhà cung cấp / Kho</th>
                  <th className="py-2.5 px-2.5 text-right">Tổng tiền</th>
                  <th className="py-2.5 px-2.5 text-right">Thanh toán ngay</th>
                  <th className="py-2.5 px-2.5 text-right">Ghi nợ NCC</th>
                  <th className="py-2.5 px-2.5 text-center">Trạng thái</th>
                  <th className="py-2.5 px-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f3f2]">
                {receipts.map((gr) => {
                  const methodLabel =
                    gr.payment_method === 'cash'
                      ? 'Tiền mặt'
                      : gr.payment_method === 'bank_transfer'
                      ? 'Chuyển khoản'
                      : 'Ghi nợ';
                  return (
                    <tr key={gr.id} className="hover:bg-[#fafcfa] transition-colors">
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <div className="font-mono font-bold text-xs text-[#176b58]">
                          {gr.receipt_code}
                        </div>
                        <div className="text-[11px] text-[#86968f] font-normal tabular-nums">
                          {gr.created_at ? new Date(gr.created_at).toLocaleString('vi-VN') : ''}
                          {typeof ((gr as any).items_count ?? gr.items?.length) === 'number' && (
                            <span className="ml-1.5 text-[#516158] font-medium">
                              · {(gr as any).items_count ?? gr.items?.length} dòng hàng
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5">
                        <div className="font-semibold text-[13px] text-[#1c302b] leading-snug">
                          {gr.supplier?.name || '—'}
                        </div>
                        <div className="text-[11px] text-[#6e7f77] mt-0.5">
                          {gr.branch?.name || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-medium font-mono text-xs whitespace-nowrap tabular-nums">
                        {formatMoney(gr.final_amount)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-[#28805e] font-mono text-xs">
                          {formatMoney(gr.paid_amount)}
                        </div>
                        <span className="inline-block mt-0.5 bg-[#f0f4f2] text-[#4a5e52] px-1.5 py-0.5 rounded text-[10px] font-medium">
                          {methodLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-bold font-mono text-xs whitespace-nowrap tabular-nums">
                        {Number(gr.debt_amount) > 0 ? (
                          <span className="text-[#bc5b52]">{formatMoney(gr.debt_amount)}</span>
                        ) : (
                          <span className="text-[#6e7f77]">0 ₫</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <StatusTag label="Hoàn tất" type="ready" />
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleOpenDetail(gr)}
                          className="text-xs font-semibold px-2.5 py-1"
                        >
                          Chi tiết
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (390px 1-hand friendly) */}
          <div className="md:hidden p-3 space-y-2.5">
            {receipts.map((gr) => {
              const methodLabel =
                gr.payment_method === 'cash'
                  ? 'Tiền mặt'
                  : gr.payment_method === 'bank_transfer'
                  ? 'Chuyển khoản'
                  : 'Ghi nợ';
              return (
                <div
                  key={`m-${gr.id}`}
                  className="rounded-[10px] border border-[#e5ece8] bg-[#fcfdfc] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-xs text-[#176b58]">
                        {gr.receipt_code}
                      </div>
                      <div className="text-[11px] text-[#86968f] tabular-nums">
                        {gr.created_at ? new Date(gr.created_at).toLocaleString('vi-VN') : ''}
                      </div>
                    </div>
                    <StatusTag label="Hoàn tất" type="ready" />
                  </div>

                  <div>
                    <div className="font-semibold text-sm text-[#1c302b]">
                      {gr.supplier?.name || '—'}
                    </div>
                    <div className="text-xs text-[#6e7f77]">{gr.branch?.name || '—'}</div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#edf2ef] text-xs">
                    <div>
                      <span className="text-[10px] text-[#758780] uppercase font-semibold block">
                        Tổng tiền
                      </span>
                      <span className="font-mono font-semibold text-[#1c302b] tabular-nums whitespace-nowrap">
                        {formatMoney(gr.final_amount)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#758780] uppercase font-semibold block">
                        Trả ngay
                      </span>
                      <span className="font-mono font-semibold text-[#28805e] tabular-nums whitespace-nowrap">
                        {formatMoney(gr.paid_amount)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-[#758780] uppercase font-semibold block">
                        Ghi nợ
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums whitespace-nowrap ${
                          Number(gr.debt_amount) > 0 ? 'text-[#bc5b52]' : 'text-[#6e7f77]'
                        }`}
                      >
                        {Number(gr.debt_amount) > 0 ? formatMoney(gr.debt_amount) : '0 ₫'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#edf2ef]">
                    <span className="bg-[#f0f4f2] text-[#4a5e52] px-2 py-0.5 rounded text-xs font-medium">
                      {methodLabel}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleOpenDetail(gr)}
                      className="text-xs font-semibold px-3 py-1"
                    >
                      Chi tiết
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="px-3.5 sm:px-4 pb-4">
            <PaginationBar
              testIdPrefix="inventory-receipts"
              itemLabel="phiếu nhập hàng"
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

      {/* View Detail Modal */}
      {viewDetailModalOpen && selectedReceipt && (
        <ViewReceiptDetailModal
          isOpen={viewDetailModalOpen}
          onClose={() => setViewDetailModalOpen(false)}
          receipt={selectedReceipt}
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
