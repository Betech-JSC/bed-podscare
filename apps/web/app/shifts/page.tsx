'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Button,
  StatusTag,
  EmptyState,
  StatCard,
  PaginationBar,
  Icon,
  sanitizeInputLive,
  useToast,
} from '@podscare/ui';
import { shiftService, cashbookService } from '@podscare/api-client';
import type { WorkShift, CashTransaction } from '@podscare/types';
import { AppShell } from '../components/AppShell';
import { usePodsCare } from '../providers';
import { useShift } from '../providers/ShiftProvider';
import { CurrentShiftBanner } from '../components/CurrentShiftBanner';

const CATEGORY_LABELS: Record<string, string> = {
  order_payment: 'Thu tiền đơn sửa',
  repair_order_cash: 'Thu tiền mặt sửa chữa',
  repair_payment: 'Thu tiền đơn sửa',
  operational_expense: 'Chi phí vận hành',
  store_operations: 'Chi phí vận hành',
  part_purchase: 'Mua linh kiện ngoài',
  purchasing_parts: 'Mua linh kiện ngoài',
  supplier_repayment: 'Trả nợ NCC',
  supplier_payment: 'Trả nợ NCC',
  supplier_payable: 'Trả nợ NCC',
  refund: 'Hoàn tiền khách',
  order_refund: 'Hoàn tiền khách',
  opening_balance: 'Tiền đầu ca',
  opening_float: 'Tiền đầu ca',
  manual_income: 'Thu khác',
  other_income: 'Thu khác',
  manual_expense: 'Chi khác',
  other_expense: 'Chi khác',
  deposit: 'Đặt cọc',
  cod_settlement: 'Đối soát COD',
  shipping_cod: 'Cước giao nhận COD',
  cash_deposit: 'Nộp quỹ chi nhánh',
  shift_handover: 'Bàn giao ca',
};

const formatCategoryLabel = (category?: string | null): string => {
  if (!category) return 'Khác';
  const normalized = category.trim().toLowerCase();
  if (CATEGORY_LABELS[normalized]) {
    return CATEGORY_LABELS[normalized];
  }
  const readable = normalized.replace(/[_-]+/g, ' ').trim();
  return readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : 'Khác';
};

const moneyFormatted = (n?: number | string | null): string => {
  if (n === undefined || n === null || n === '') return '0 ₫';
  const num = Number(n);
  const rounded = Number.isNaN(num) ? 0 : Math.round(num);
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return new Intl.NumberFormat('vi-VN').format(normalized) + ' ₫';
};

const formatSignedMoney = (n?: number | string | null, sign?: '+' | '-'): string => {
  const num = Number(n ?? 0);
  const rounded = Number.isNaN(num) ? 0 : Math.round(num);
  if (rounded === 0) return '0 ₫';
  const formatted = new Intl.NumberFormat('vi-VN').format(Math.abs(rounded)) + ' ₫';
  if (sign) return `${sign}${formatted}`;
  return `${rounded > 0 ? '+' : '-'}${formatted}`;
};

export default function ShiftsPage() {
  const { toast } = useToast();
  const { branchId, currentUser } = usePodsCare();
  const {
    currentShift,
    cashBalance,
    isLoading: isLoadingShift,
    refreshShift,
    setOpenShiftModalOpen,
    setCloseShiftModalOpen,
    setCreateExpenseModalOpen,
    openPrintModal,
  } = useShift();

  const [activeTab, setActiveTab] = useState<'cashbook' | 'shifts'>('cashbook');

  // Transactions state
  const [transactions, setTransactions] = useState<CashTransaction[]>([]);
  const [isLoadingTx, setIsLoadingTx] = useState<boolean>(true);
  const [txSearch, setTxSearch] = useState<string>('');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [txDate, setTxDate] = useState<string>('');
  const [txPage, setTxPage] = useState<number>(1);
  const [txPerPage, setTxPerPage] = useState<number | 'all'>(15);
  const [txTotalPages, setTxTotalPages] = useState<number>(1);
  const [txMeta, setTxMeta] = useState({
    current_page: 1,
    last_page: 1,
    total: 0,
    from: 0 as number | null,
    to: 0 as number | null,
  });

  // Shifts state
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [isLoadingShifts, setIsLoadingShifts] = useState<boolean>(true);
  const [shiftStatusFilter, setShiftStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [shiftDate, setShiftDate] = useState<string>('');
  const [shiftPage, setShiftPage] = useState<number>(1);
  const [shiftPerPage, setShiftPerPage] = useState<number | 'all'>(15);
  const [shiftTotalPages, setShiftTotalPages] = useState<number>(1);
  const [shiftMeta, setShiftMeta] = useState({
    current_page: 1,
    last_page: 1,
    total: 0,
    from: 0 as number | null,
    to: 0 as number | null,
  });

  const effectiveBranchId =
    (branchId && branchId !== 'all' ? branchId : currentUser?.branch_id) || undefined;

  const loadTransactions = useCallback(async () => {
    setIsLoadingTx(true);
    try {
      const cleanQuery = txSearch.trim() || undefined;
      const res = await cashbookService.getTransactions({
        branch_id: effectiveBranchId,
        type: txTypeFilter !== 'all' ? txTypeFilter : undefined,
        from_date: txDate || undefined,
        to_date: txDate || undefined,
        q: cleanQuery,
        search: cleanQuery,
        page: txPerPage === 'all' ? 1 : txPage,
        per_page: txPerPage,
        all: txPerPage === 'all' ? true : undefined,
      });

      if (res.success && res.data) {
        const paginated: any = res.data;
        const list = Array.isArray(paginated) ? paginated : paginated.data || [];
        setTransactions(list);
        const lastP = Number(paginated.last_page || 1);
        setTxTotalPages(lastP);
        setTxMeta({
          current_page: Number(paginated.current_page ?? (txPerPage === 'all' ? 1 : txPage)),
          last_page: lastP,
          total: Number(paginated.total ?? list.length),
          from: paginated.from ?? (list.length > 0 ? 1 : 0),
          to: paginated.to ?? list.length,
        });
      } else {
        setTransactions([]);
        setTxMeta({ current_page: 1, last_page: 1, total: 0, from: 0, to: 0 });
      }
    } catch {
      setTransactions([]);
      setTxMeta({ current_page: 1, last_page: 1, total: 0, from: 0, to: 0 });
    } finally {
      setIsLoadingTx(false);
    }
  }, [effectiveBranchId, txTypeFilter, txDate, txSearch, txPage, txPerPage]);

  const loadShifts = useCallback(async () => {
    setIsLoadingShifts(true);
    try {
      const res = await shiftService.getShifts({
        branch_id: effectiveBranchId,
        status: shiftStatusFilter !== 'all' ? shiftStatusFilter : undefined,
        from_date: shiftDate || undefined,
        to_date: shiftDate || undefined,
        page: shiftPerPage === 'all' ? 1 : shiftPage,
        per_page: shiftPerPage,
        all: shiftPerPage === 'all' ? true : undefined,
      });

      if (res.success && res.data) {
        const paginated: any = res.data;
        const list = Array.isArray(paginated) ? paginated : paginated.data || [];
        setShifts(list);
        const lastP = Number(paginated.last_page || 1);
        setShiftTotalPages(lastP);
        setShiftMeta({
          current_page: Number(paginated.current_page ?? (shiftPerPage === 'all' ? 1 : shiftPage)),
          last_page: lastP,
          total: Number(paginated.total ?? list.length),
          from: paginated.from ?? (list.length > 0 ? 1 : 0),
          to: paginated.to ?? list.length,
        });
      } else {
        setShifts([]);
        setShiftMeta({ current_page: 1, last_page: 1, total: 0, from: 0, to: 0 });
      }
    } catch {
      setShifts([]);
      setShiftMeta({ current_page: 1, last_page: 1, total: 0, from: 0, to: 0 });
    } finally {
      setIsLoadingShifts(false);
    }
  }, [effectiveBranchId, shiftStatusFilter, shiftDate, shiftPage, shiftPerPage]);

  useEffect(() => {
    if (activeTab !== 'cashbook') return;
    loadTransactions();
  }, [activeTab, loadTransactions]);

  useEffect(() => {
    if (activeTab !== 'shifts') return;
    loadShifts();
  }, [activeTab, loadShifts]);

  // Filtered transactions in view
  const filteredTransactions = transactions.filter((t) => {
    const q = txSearch.trim().toLowerCase();
    if (!q) return true;
    const codeMatch = t.transaction_code.toLowerCase().includes(q);
    const notesMatch = t.notes ? t.notes.toLowerCase().includes(q) : false;
    const recipientMatch = t.recipient_payer
      ? t.recipient_payer.toLowerCase().includes(q)
      : false;
    const catLabel = formatCategoryLabel(t.category).toLowerCase();
    const catRaw = (t.category || '').toLowerCase();
    const catMatch = catLabel.includes(q) || catRaw.includes(q);

    return codeMatch || notesMatch || recipientMatch || catMatch;
  });

  const currentCashInDrawer = currentShift
    ? Number(currentShift.expected_cash || 0)
    : cashBalance?.current_cash_balance || 0;

  const currentSystemCashIn = currentShift
    ? Number(currentShift.system_cash_in || 0)
    : cashBalance?.system_cash_in || 0;

  const currentSystemCashOut = currentShift
    ? Number(currentShift.system_cash_out || 0)
    : cashBalance?.system_cash_out || 0;

  const currentVietQrTotal = currentShift
    ? Number(currentShift.vietqr_total || 0)
    : Number((cashBalance as any)?.vietqr_total || (cashBalance as any)?.total_bank_transfer || 0);

  const hasTxFilter = Boolean(txSearch.trim() || txDate || txTypeFilter !== 'all');
  const hasShiftFilter = Boolean(shiftDate || shiftStatusFilter !== 'all');

  const formatShortDateTime = (iso?: string | null, fallback = '---') => {
    if (!iso) return fallback;
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    }).format(new Date(iso));
  };

  return (
    <AppShell crumbName="Sổ quỹ & Ca trực">
      <div className="space-y-5 min-w-0">
        {/* Header Section */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#81908a] uppercase tracking-wider mb-1">
              FINANCE & WORK SHIFTS
            </div>
            <h1 className="font-heading font-bold text-xl sm:text-2xl text-[#17231f] m-0">
              Sổ quỹ chi nhánh & Ca làm việc
            </h1>
            <p className="text-sm text-[#81908a] mt-1 mb-0">
              Đối soát két tiền mặt thực tế, lập phiếu chi ngoài két và quản lý bàn giao ca.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto flex-none">
            <Button
              variant="outline"
              size="md"
              icon="refresh"
              onClick={() => {
                refreshShift();
                loadTransactions();
                loadShifts();
                toast({
                  type: 'info',
                  message: 'Dữ liệu sổ quỹ và ca trực đã được đồng bộ.',
                });
              }}
              className="flex-1 sm:flex-none justify-center whitespace-nowrap"
            >
              Làm mới
            </Button>
            {!isLoadingShift && !currentShift && (
              <Button
                variant="primary"
                size="md"
                onClick={() => setCreateExpenseModalOpen(true)}
                className="!bg-[#176b51] hover:!bg-[#10583f] text-white flex-1 sm:flex-none justify-center whitespace-nowrap"
              >
                Lập phiếu chi
              </Button>
            )}
          </div>
        </div>

        {/* Current Shift Banner Widget (hiển thị duy nhất 1 cụm KPI & nút thao tác khi ca đang mở) */}
        <CurrentShiftBanner />

        {/* Fallback Financial StatCards chỉ hiển thị khi chi nhánh chưa có ca đang mở */}
        {!isLoadingShift && !currentShift && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label="Tồn két tiền mặt chi nhánh"
              value={moneyFormatted(currentCashInDrawer)}
              foot="Dòng tiền mặt khả dụng tại két"
              periodLabel=""
              trend="neutral"
              className="[&_.font-heading]:text-xl sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
            />
            <StatCard
              label="Tổng chi ngoài két trong ca"
              value={formatSignedMoney(currentSystemCashOut, '-')}
              foot="Chi mua linh kiện, COD, vận hành"
              periodLabel=""
              trend="neutral"
              className="[&_.font-heading]:text-xl sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
            />
            <StatCard
              label="Tổng thu tiền mặt trong ca"
              value={formatSignedMoney(currentSystemCashIn, '+')}
              foot="Thu bổ sung float hoặc khoản thu khác"
              periodLabel=""
              trend="neutral"
              className="[&_.font-heading]:text-xl sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
            />
            <StatCard
              label="Doanh thu Chuyển khoản (VietQR / CK)"
              value={moneyFormatted(currentVietQrTotal)}
              foot="Doanh thu thanh toán QR/CK trong ca"
              periodLabel=""
              trend="up"
              className="[&_.font-heading]:text-xl sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
            />
          </div>
        )}

        {/* Tabs Bar & Cross Links */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#e9eeeb] pt-1">
          <div className="flex items-center gap-4 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('cashbook')}
              className={`pb-3 text-sm font-bold border-b-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'cashbook'
                  ? 'border-[#176b51] text-[#176b51]'
                  : 'border-transparent text-[#81908a] hover:text-[#17231f]'
              }`}
            >
              Sổ quỹ tiền mặt ({txMeta.total || transactions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('shifts')}
              className={`pb-3 text-sm font-bold border-b-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'shifts'
                  ? 'border-[#176b51] text-[#176b51]'
                  : 'border-transparent text-[#81908a] hover:text-[#17231f]'
              }`}
            >
              Lịch sử ca làm việc ({shiftMeta.total || shifts.length})
            </button>
          </div>

          {currentUser?.role !== 'cskh' && (
            <Link
              href="/payments"
              className="text-xs font-semibold text-[#176b51] hover:underline pb-2.5 sm:pb-3 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Sang Quản lý Thanh toán đơn hàng</span>
              <span>→</span>
            </Link>
          )}
        </div>

        {/* TAB 1: SỔ QUỸ TIỀN MẶT */}
        {activeTab === 'cashbook' && (
          <div className="bg-white rounded-[10px] border border-[#e9eeeb] p-4 sm:p-5 shadow-card space-y-4 min-w-0">
            {/* Filter toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-0 lg:max-w-[380px]">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#91a098] pointer-events-none">
                  <Icon name="search" size={15} />
                </span>
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => {
                    setTxSearch(sanitizeInputLive(e.target.value));
                    setTxPage(1);
                  }}
                  placeholder="Tìm mã phiếu, nội dung, người nhận, danh mục..."
                  className="w-full h-9 pl-9 pr-3 border border-[#e4eae6] rounded-[8px] text-xs sm:text-sm text-[#2b3a32] bg-white outline-none focus:border-[#75a994] focus:ring-2 focus:ring-[#176b58]/10 transition-all placeholder:text-[#9aa59f]"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="inline-flex items-center h-9 rounded-[8px] border border-[#e9eeeb] p-0.5 bg-[#f6f8f6] w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setTxTypeFilter('all');
                      setTxPage(1);
                    }}
                    className={`flex-1 sm:flex-none h-full px-3 rounded-[6px] text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      txTypeFilter === 'all'
                        ? 'bg-white text-[#176b51] shadow-card'
                        : 'text-[#81908a] hover:text-[#17231f]'
                    }`}
                  >
                    Tất cả
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTxTypeFilter('expense');
                      setTxPage(1);
                    }}
                    className={`flex-1 sm:flex-none h-full px-3 rounded-[6px] text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      txTypeFilter === 'expense'
                        ? 'bg-white text-[#bc5b52] shadow-card'
                        : 'text-[#81908a] hover:text-[#17231f]'
                    }`}
                  >
                    Phiếu chi
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTxTypeFilter('income');
                      setTxPage(1);
                    }}
                    className={`flex-1 sm:flex-none h-full px-3 rounded-[6px] text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      txTypeFilter === 'income'
                        ? 'bg-white text-[#28805e] shadow-card'
                        : 'text-[#81908a] hover:text-[#17231f]'
                    }`}
                  >
                    Phiếu thu
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    aria-label="Lọc sổ quỹ theo ngày"
                    value={txDate}
                    onChange={(e) => {
                      setTxDate(e.target.value);
                      setTxPage(1);
                    }}
                    className="h-9 flex-1 sm:flex-none px-2.5 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#1c302b] outline-none focus:border-[#176b51]"
                  />
                  {txDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setTxDate('');
                        setTxPage(1);
                      }}
                      className="text-xs text-[#819089] hover:text-[#bc5b52] font-semibold underline px-1 whitespace-nowrap cursor-pointer"
                    >
                      Xóa ngày
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Content */}
            {isLoadingTx ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3">
                <div className="w-8 h-8 rounded-full border-2 border-[#176b51]/20 border-t-[#176b51] animate-spin" />
                <span className="text-xs font-medium text-[#81908a]">
                  Đang tải dữ liệu giao dịch sổ quỹ...
                </span>
              </div>
            ) : filteredTransactions.length === 0 ? (
              <EmptyState
                title={hasTxFilter ? 'Không tìm thấy giao dịch nào' : 'Chưa có giao dịch sổ quỹ nào'}
                description={
                  hasTxFilter
                    ? 'Không có phiếu thu/chi nào khớp với bộ lọc hoặc từ khóa tìm kiếm.'
                    : 'Chi nhánh chưa phát sinh giao dịch thu hoặc chi tiền mặt ngoài nào.'
                }
                actionLabel={hasTxFilter ? 'Xóa bộ lọc' : 'Lập phiếu chi đầu tiên'}
                onAction={() => {
                  if (hasTxFilter) {
                    setTxSearch('');
                    setTxTypeFilter('all');
                    setTxDate('');
                    setTxPage(1);
                  } else {
                    setCreateExpenseModalOpen(true);
                  }
                }}
              />
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-[#e9eeeb] bg-[#fafbfa] text-[11px] font-bold text-[#81908a] uppercase tracking-wider h-9">
                        <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Mã phiếu</th>
                        <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Thời gian</th>
                        <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Danh mục</th>
                        <th className="px-2 min-[1380px]:px-3 text-right whitespace-nowrap">Số tiền</th>
                        <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Người nhận / nộp</th>
                        <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Ca trực</th>
                        <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Người lập</th>
                        <th className="px-2 min-[1380px]:px-3">Nội dung</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f3f1]">
                      {filteredTransactions.map((tx) => {
                        const isExpense = tx.type === 'expense';
                        const dateFormatted = formatShortDateTime(tx.created_at);
                        const amountNum = Math.round(Number(tx.amount || 0));
                        const categoryLabel = formatCategoryLabel(tx.category);

                        return (
                          <tr key={tx.id} className="hover:bg-[#f8faf9] transition-colors">
                            <td className="px-2 min-[1380px]:px-3 py-2.5 font-mono font-bold text-[#17231f] whitespace-nowrap">
                              {tx.transaction_code}
                            </td>
                            <td className="px-2 min-[1380px]:px-3 py-2.5 text-[#60736b] whitespace-nowrap tabular-nums">
                              {dateFormatted}
                            </td>
                            <td className="px-2 min-[1380px]:px-3 py-2.5">
                              <span className="font-medium text-[#17231f]">{categoryLabel}</span>
                            </td>
                            <td className="px-2 min-[1380px]:px-3 py-2.5 text-right font-mono font-bold text-[13px] whitespace-nowrap tabular-nums">
                              <span
                                className={
                                  amountNum === 0
                                    ? 'text-[#60736b]'
                                    : isExpense
                                      ? 'text-[#bc5b52]'
                                      : 'text-[#28805e]'
                                }
                              >
                                {formatSignedMoney(tx.amount, isExpense ? '-' : '+')}
                              </span>
                            </td>
                            <td className="px-2 min-[1380px]:px-3 py-2.5 text-[#17231f] max-w-[130px] truncate" title={tx.recipient_payer || ''}>
                              {tx.recipient_payer || '---'}
                            </td>
                            <td className="px-2 min-[1380px]:px-3 py-2.5 font-mono text-[11px] text-[#176b51] whitespace-nowrap">
                              {tx.work_shift?.shift_code || '---'}
                            </td>
                            <td className="px-2 min-[1380px]:px-3 py-2.5 text-[#60736b] max-w-[110px] truncate" title={tx.created_by_user?.name || ''}>
                              {tx.created_by_user?.name || '---'}
                            </td>
                            <td
                              className="px-2 min-[1380px]:px-3 py-2.5 text-[#81908a] max-w-[150px] min-[1380px]:max-w-[210px] truncate"
                              title={tx.notes || ''}
                            >
                              {tx.notes || '---'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card View */}
                <div className="md:hidden space-y-2.5">
                  {filteredTransactions.map((tx) => {
                    const isExpense = tx.type === 'expense';
                    const dateFormatted = formatShortDateTime(tx.created_at);
                    const amountNum = Math.round(Number(tx.amount || 0));
                    const categoryLabel = formatCategoryLabel(tx.category);

                    return (
                      <div
                        key={tx.id}
                        className="rounded-[10px] border border-[#e9eeeb] bg-[#fcfdfc] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-xs text-[#17231f] truncate">
                              {tx.transaction_code}
                            </div>
                            <div className="text-[11px] text-[#60736b] tabular-nums mt-0.5">
                              {dateFormatted}
                            </div>
                          </div>
                          <div
                            className={`font-mono font-bold text-sm tabular-nums whitespace-nowrap ${
                              amountNum === 0
                                ? 'text-[#60736b]'
                                : isExpense
                                  ? 'text-[#bc5b52]'
                                  : 'text-[#28805e]'
                            }`}
                          >
                            {formatSignedMoney(tx.amount, isExpense ? '-' : '+')}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#f0f3f1] text-xs">
                          <span className="font-semibold text-[#17231f]">{categoryLabel}</span>
                          {tx.work_shift?.shift_code && (
                            <span className="font-mono text-[11px] text-[#176b51] bg-[#eaf4ef] px-2 py-0.5 rounded">
                              {tx.work_shift.shift_code}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] text-[#60736b]">
                          <div className="min-w-0">
                            <span className="text-[#81908a] block">Người nhận / nộp</span>
                            <span className="font-medium text-[#17231f] truncate block">
                              {tx.recipient_payer || '---'}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-[#81908a] block">Người lập</span>
                            <span className="font-medium text-[#17231f] truncate block">
                              {tx.created_by_user?.name || '---'}
                            </span>
                          </div>
                        </div>

                        {tx.notes && (
                          <div className="text-xs text-[#60736b] bg-[#f6f8f6] rounded-[6px] px-2.5 py-1.5 break-words">
                            {tx.notes}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* Pagination */}
            {filteredTransactions.length > 0 && (
              <PaginationBar
                testIdPrefix="cashbook-tx"
                itemLabel="bút toán"
                currentPage={txMeta.current_page}
                lastPage={txMeta.last_page || txTotalPages}
                total={txMeta.total || filteredTransactions.length}
                from={txMeta.from}
                to={txMeta.to}
                perPage={txPerPage}
                onPageChange={setTxPage}
                onPerPageChange={(val) => {
                  setTxPerPage(val);
                  setTxPage(1);
                }}
                isLoading={isLoadingTx}
              />
            )}
          </div>
        )}

        {/* TAB 2: LỊCH SỬ CA LÀM VIỆC */}
        {activeTab === 'shifts' && (
          <div className="bg-white rounded-[10px] border border-[#e9eeeb] p-4 sm:p-5 shadow-card space-y-4 min-w-0">
            {/* Filter toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-xs font-semibold text-[#81908a] whitespace-nowrap">
                  Trạng thái ca:
                </span>
                <div className="inline-flex items-center h-9 rounded-[8px] border border-[#e9eeeb] p-0.5 bg-[#f6f8f6] w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setShiftStatusFilter('all');
                      setShiftPage(1);
                    }}
                    className={`flex-1 sm:flex-none h-full px-3 rounded-[6px] text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      shiftStatusFilter === 'all'
                        ? 'bg-white text-[#176b51] shadow-card'
                        : 'text-[#81908a] hover:text-[#17231f]'
                    }`}
                  >
                    Tất cả
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShiftStatusFilter('open');
                      setShiftPage(1);
                    }}
                    className={`flex-1 sm:flex-none h-full px-3 rounded-[6px] text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      shiftStatusFilter === 'open'
                        ? 'bg-white text-[#28805e] shadow-card'
                        : 'text-[#81908a] hover:text-[#17231f]'
                    }`}
                  >
                    Đang mở
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShiftStatusFilter('closed');
                      setShiftPage(1);
                    }}
                    className={`flex-1 sm:flex-none h-full px-3 rounded-[6px] text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      shiftStatusFilter === 'closed'
                        ? 'bg-white text-[#77847e] shadow-card'
                        : 'text-[#81908a] hover:text-[#17231f]'
                    }`}
                  >
                    Đã đóng
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Lọc lịch sử ca theo ngày"
                  value={shiftDate}
                  onChange={(e) => {
                    setShiftDate(e.target.value);
                    setShiftPage(1);
                  }}
                  className="h-9 flex-1 sm:flex-none px-2.5 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#1c302b] outline-none focus:border-[#176b51]"
                />
                {shiftDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setShiftDate('');
                      setShiftPage(1);
                    }}
                    className="text-xs text-[#819089] hover:text-[#bc5b52] font-semibold underline px-1 whitespace-nowrap cursor-pointer"
                  >
                    Xóa ngày
                  </button>
                )}
              </div>
            </div>

            {/* Content */}
            {isLoadingShifts ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3">
                <div className="w-8 h-8 rounded-full border-2 border-[#176b51]/20 border-t-[#176b51] animate-spin" />
                <span className="text-xs font-medium text-[#81908a]">
                  Đang tải danh sách ca làm việc...
                </span>
              </div>
            ) : shifts.length === 0 ? (
              <EmptyState
                title={hasShiftFilter ? 'Không tìm thấy ca làm việc nào' : 'Chưa có ca làm việc nào'}
                description={
                  hasShiftFilter
                    ? 'Không có ca làm việc nào khớp với bộ lọc hiện tại.'
                    : 'Hệ thống chưa ghi nhận ca làm việc nào tại chi nhánh được chọn.'
                }
                actionLabel={hasShiftFilter ? 'Xóa bộ lọc' : 'Mở ca ngay'}
                onAction={() => {
                  if (hasShiftFilter) {
                    setShiftStatusFilter('all');
                    setShiftDate('');
                    setShiftPage(1);
                  } else {
                    setOpenShiftModalOpen(true);
                  }
                }}
              />
            ) : (
              <>
                {/* Desktop Table (10 cột gọn gàng, vừa khít <= parentW ở cả 1280×800 và 1440×900) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px] min-[1380px]:text-xs">
                    <thead>
                      <tr className="border-y border-[#e9eeeb] bg-[#fafbfa] text-[10px] min-[1380px]:text-[11px] font-bold text-[#81908a] uppercase tracking-wider h-9">
                        <th className="px-2 min-[1380px]:px-2.5 whitespace-nowrap">Mã ca</th>
                        <th className="px-2 min-[1380px]:px-2.5 whitespace-nowrap">Thu ngân</th>
                        <th className="px-2 min-[1380px]:px-2.5 whitespace-nowrap">Thời gian ca</th>
                        <th className="px-1.5 min-[1380px]:px-2.5 text-right whitespace-nowrap">Đầu ca</th>
                        <th
                          className="px-1.5 min-[1380px]:px-2.5 text-right whitespace-nowrap"
                          title="Thu tiền mặt"
                        >
                          Thu TM
                        </th>
                        <th
                          className="px-1.5 min-[1380px]:px-2.5 text-right whitespace-nowrap"
                          title="Doanh thu CK (VietQR)"
                        >
                          CK VietQR
                        </th>
                        <th
                          className="px-1.5 min-[1380px]:px-2.5 text-right whitespace-nowrap"
                          title="Két lý thuyết"
                        >
                          Lý thuyết
                        </th>
                        <th className="px-1.5 min-[1380px]:px-2.5 text-right whitespace-nowrap">
                          Thực kiểm
                        </th>
                        <th
                          className="px-1.5 min-[1380px]:px-2.5 text-right whitespace-nowrap"
                          title="Chênh lệch"
                        >
                          Lệch
                        </th>
                        <th className="px-1.5 min-[1380px]:px-2.5 text-center whitespace-nowrap">
                          Thao tác
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f3f1]">
                      {shifts.map((s) => {
                        const isOpen = s.status === 'open';
                        const diff = Math.round(Number(s.difference_amount || 0));
                        const openedFormatted = formatShortDateTime(s.opened_at);
                        const closedFormatted = formatShortDateTime(s.closed_at, 'Đang trực');

                        return (
                          <tr key={s.id} className="hover:bg-[#f8faf9] transition-colors">
                            <td className="px-2 min-[1380px]:px-2.5 py-2.5 whitespace-nowrap">
                              <div className="font-mono font-bold text-[#17231f]">
                                {s.shift_code}
                              </div>
                              <div className="mt-1">
                                <StatusTag
                                  type={isOpen ? 'ready' : 'gray'}
                                  label={isOpen ? 'Đang mở' : 'Đã chốt'}
                                />
                              </div>
                            </td>
                            <td
                              className="px-2 min-[1380px]:px-2.5 py-2.5 font-medium text-[#17231f] max-w-[100px] min-[1380px]:max-w-[130px] truncate"
                              title={s.cashier?.name || ''}
                            >
                              {s.cashier?.name || '---'}
                            </td>
                            <td className="px-2 min-[1380px]:px-2.5 py-2.5 text-[#60736b] whitespace-nowrap tabular-nums leading-snug">
                              <div>
                                <span className="text-[#81908a]">Mở:</span> {openedFormatted}
                              </div>
                              <div>
                                <span className="text-[#81908a]">Đóng:</span>{' '}
                                <span className={isOpen ? 'text-[#176b51] font-semibold' : ''}>
                                  {closedFormatted}
                                </span>
                              </div>
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-right font-mono font-semibold text-[#17231f] whitespace-nowrap tabular-nums">
                              {moneyFormatted(s.opening_cash)}
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-right font-mono font-semibold text-[#28805e] whitespace-nowrap tabular-nums">
                              {moneyFormatted(Number(s.system_cash_in ?? 0))}
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-right font-mono font-semibold text-[#0066cc] whitespace-nowrap tabular-nums">
                              {moneyFormatted(Number((s as any).vietqr_total ?? 0))}
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-right font-mono font-semibold text-[#176b51] whitespace-nowrap tabular-nums">
                              {moneyFormatted(s.expected_cash)}
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-right font-mono font-bold text-[#17231f] whitespace-nowrap tabular-nums">
                              {s.actual_cash !== null && s.actual_cash !== undefined
                                ? moneyFormatted(s.actual_cash)
                                : '---'}
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">
                              {s.actual_cash === null || s.actual_cash === undefined ? (
                                <span className="text-[#81908a]">---</span>
                              ) : diff === 0 ? (
                                <span className="text-[#28805e]">0 ₫</span>
                              ) : (
                                <span className={diff > 0 ? 'text-[#4778a4]' : 'text-[#bc5b52]'}>
                                  {formatSignedMoney(diff)}
                                </span>
                              )}
                            </td>
                            <td className="px-1.5 min-[1380px]:px-2.5 py-2.5 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {isOpen ? (
                                  <button
                                    type="button"
                                    onClick={() => setCloseShiftModalOpen(true)}
                                    className="px-2 py-1 rounded bg-[#eaf4ef] hover:bg-[#d6ecdf] text-[#176b51] font-bold text-[11px] transition-all cursor-pointer whitespace-nowrap"
                                  >
                                    Chốt ca
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openPrintModal(s.id)}
                                    className="px-2 py-1 rounded bg-[#f6f8f6] hover:bg-[#e9eeeb] text-[#17231f] font-semibold text-[11px] transition-all cursor-pointer whitespace-nowrap"
                                    title="In biên bản chốt ca K80/A4"
                                  >
                                    In phiếu
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card View */}
                <div className="md:hidden space-y-2.5">
                  {shifts.map((s) => {
                    const isOpen = s.status === 'open';
                    const diff = Math.round(Number(s.difference_amount || 0));
                    const openedFormatted = formatShortDateTime(s.opened_at);
                    const closedFormatted = formatShortDateTime(s.closed_at, 'Đang trực');

                    return (
                      <div
                        key={s.id}
                        className="rounded-[10px] border border-[#e9eeeb] bg-[#fcfdfc] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-xs text-[#17231f]">
                                {s.shift_code}
                              </span>
                              <StatusTag
                                type={isOpen ? 'ready' : 'gray'}
                                label={isOpen ? 'Đang mở' : 'Đã chốt'}
                              />
                            </div>
                            <div className="text-xs text-[#60736b] mt-1">
                              Thu ngân:{' '}
                              <span className="font-semibold text-[#17231f]">
                                {s.cashier?.name || '---'}
                              </span>
                            </div>
                          </div>

                          {isOpen ? (
                            <button
                              type="button"
                              onClick={() => setCloseShiftModalOpen(true)}
                              className="px-2.5 py-1.5 rounded-[6px] bg-[#eaf4ef] hover:bg-[#d6ecdf] text-[#176b51] font-bold text-xs transition-all cursor-pointer whitespace-nowrap flex-none"
                            >
                              Chốt ca
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPrintModal(s.id)}
                              className="px-2.5 py-1.5 rounded-[6px] bg-[#f6f8f6] hover:bg-[#e9eeeb] text-[#17231f] font-semibold text-xs transition-all cursor-pointer whitespace-nowrap flex-none"
                            >
                              In phiếu
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#60736b] tabular-nums">
                          <span>
                            Mở: <b className="text-[#17231f]">{openedFormatted}</b>
                          </span>
                          <span>
                            Đóng:{' '}
                            <b className={isOpen ? 'text-[#176b51]' : 'text-[#17231f]'}>
                              {closedFormatted}
                            </b>
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 bg-[#f6f8f6] rounded-[8px] p-2.5 text-[11px]">
                          <div>
                            <span className="text-[#81908a] block">Đầu ca</span>
                            <span className="font-mono font-semibold text-[#17231f] tabular-nums whitespace-nowrap">
                              {moneyFormatted(s.opening_cash)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#81908a] block">Thu tiền mặt</span>
                            <span className="font-mono font-semibold text-[#28805e] tabular-nums whitespace-nowrap">
                              {moneyFormatted(Number(s.system_cash_in ?? 0))}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#81908a] block">Doanh thu CK (VietQR)</span>
                            <span className="font-mono font-semibold text-[#0066cc] tabular-nums whitespace-nowrap">
                              {moneyFormatted(Number((s as any).vietqr_total ?? 0))}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#81908a] block">Két lý thuyết</span>
                            <span className="font-mono font-semibold text-[#176b51] tabular-nums whitespace-nowrap">
                              {moneyFormatted(s.expected_cash)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#81908a] block">Thực kiểm</span>
                            <span className="font-mono font-bold text-[#17231f] tabular-nums whitespace-nowrap">
                              {s.actual_cash !== null && s.actual_cash !== undefined
                                ? moneyFormatted(s.actual_cash)
                                : '---'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#81908a] block">Chênh lệch</span>
                            <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                              {s.actual_cash === null || s.actual_cash === undefined ? (
                                <span className="text-[#81908a]">---</span>
                              ) : diff === 0 ? (
                                <span className="text-[#28805e]">0 ₫</span>
                              ) : (
                                <span className={diff > 0 ? 'text-[#4778a4]' : 'text-[#bc5b52]'}>
                                  {formatSignedMoney(diff)}
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* Pagination */}
            {shifts.length > 0 && (
              <PaginationBar
                testIdPrefix="shifts-history"
                itemLabel="ca làm việc"
                currentPage={shiftMeta.current_page}
                lastPage={shiftMeta.last_page || shiftTotalPages}
                total={shiftMeta.total || shifts.length}
                from={shiftMeta.from}
                to={shiftMeta.to}
                perPage={shiftPerPage}
                onPageChange={setShiftPage}
                onPerPageChange={(val) => {
                  setShiftPerPage(val);
                  setShiftPage(1);
                }}
                isLoading={isLoadingShifts}
              />
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
