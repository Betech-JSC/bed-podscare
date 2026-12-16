'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  paymentService,
  repairService,
  tenantService,
  type PaymentItem,
  type PaymentSummary,
} from '@podscare/api-client';
import {
  Button,
  StatusTag,
  PaginationBar,
  EmptyState,
  Modal,
  useToast,
  StatCard,
  CurrencyInput,
  Icon,
  sanitizeInputLive,
  sanitizeSearchQuery,
  matchesPhoneFlexible,
} from '@podscare/ui';
import { AppShell } from '../components/AppShell';
import { usePodsCare } from '../providers';
import { useDebounce } from '../hooks/useDebounce';
import { VietQrPaymentModal } from '../components/VietQrPaymentModal';
import { RefundModal } from '../components/RefundModal';
import { normalizeStatusCode } from '../repairs/fsm';

interface FormattedPayment {
  id: number | string;
  paymentCode: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  method: string;
  methodShort: string;
  methodKey: 'cash' | 'bank_transfer' | 'card_pos' | 'wallet';
  status: string;
  statusType: 'ready' | 'wait' | 'danger' | 'gray';
  receivedBy: string;
  date: string;
  timePart: string;
  datePart: string;
  transactionRef?: string;
  rawStatus: string;
}

interface PendingOrderOption {
  id: number | string;
  order_code: string;
  customer_name: string;
  device_name: string;
  status: string;
  price: number;
}

const VIETQR_BANK_ID = process.env.NEXT_PUBLIC_VIETQR_BANK_ID || 'MB';
const VIETQR_ACCOUNT_NO = process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NO || '';
const VIETQR_ACCOUNT_NAME = process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NAME || '';
const VIETQR_TEMPLATE = process.env.NEXT_PUBLIC_VIETQR_TEMPLATE || 'compact2';

const ORDER_STATUS_LABELS: Record<string, string> = {
  ready_for_return: 'Sẵn sàng trả máy',
  waiting_pickup: 'Chờ khách nhận',
  in_repair: 'Đang sửa chữa',
  waiting_qc: 'Chờ kiểm tra QC',
  qc_pending: 'Chờ kiểm tra QC',
  qc_inspecting: 'Đang kiểm tra QC',
  completed: 'Đã hoàn tất',
};

const mapOrderStatusLabel = (status?: string): string => {
  if (!status) return 'Chờ thu tiền';
  const normalized = normalizeStatusCode(status);
  return ORDER_STATUS_LABELS[normalized] || ORDER_STATUS_LABELS[status] || 'Chờ thu tiền';
};

const normalizeMethodKey = (methodKey?: string): 'cash' | 'bank_transfer' | 'card_pos' | 'wallet' => {
  const key = (methodKey || '').toLowerCase();
  if (key === 'cash') return 'cash';
  if (key === 'card_pos' || key === 'card') return 'card_pos';
  if (key === 'wallet') return 'wallet';
  return 'bank_transfer';
};

const mapMethodLabel = (methodKey?: string): string => {
  switch (normalizeMethodKey(methodKey)) {
    case 'bank_transfer':
      return 'Chuyển khoản VietQR';
    case 'cash':
      return 'Tiền mặt';
    case 'card_pos':
      return 'Thẻ POS';
    case 'wallet':
      return 'Ví điện tử';
    default:
      return 'Chuyển khoản';
  }
};

const mapMethodShortLabel = (methodKey?: string): string => {
  switch (normalizeMethodKey(methodKey)) {
    case 'bank_transfer':
      return 'CK VietQR';
    case 'cash':
      return 'Tiền mặt';
    case 'card_pos':
      return 'Thẻ POS';
    case 'wallet':
      return 'Ví điện tử';
    default:
      return 'Chuyển khoản';
  }
};

const mapStatusInfo = (rawStatus?: string): { label: string; type: 'ready' | 'wait' | 'danger' | 'gray' } => {
  switch ((rawStatus || '').toLowerCase()) {
    case 'completed':
    case 'paid':
      return { label: 'Hoàn tất', type: 'ready' };
    case 'pending':
      return { label: 'Chờ chuyển khoản', type: 'wait' };
    case 'refunded':
      return { label: 'Đã hoàn tiền', type: 'danger' };
    case 'failed':
      return { label: 'Thất bại', type: 'danger' };
    case 'cancelled':
      return { label: 'Đã hủy', type: 'gray' };
    default:
      return { label: 'Chờ xử lý', type: 'wait' };
  }
};

const moneyFormatted = (n?: number | string | null): string => {
  if (n === undefined || n === null || n === '') return '0 ₫';
  const num = Number(n);
  const rounded = Number.isNaN(num) ? 0 : Math.round(num);
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return new Intl.NumberFormat('vi-VN').format(normalized) + ' ₫';
};

export default function PaymentsPage() {
  const { toast } = useToast();
  const { invalidateOrders } = usePodsCare();
  const [payments, setPayments] = useState<FormattedPayment[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrderOption[]>([]);
  const [isLoadingPendingOrders, setIsLoadingPendingOrders] = useState(false);
  const [selectedPendingCode, setSelectedPendingCode] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [vietQrModalOpen, setVietQrModalOpen] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundTargetPayment, setRefundTargetPayment] = useState<FormattedPayment | null>(null);
  const [activeVietQrPayment, setActiveVietQrPayment] = useState<{
    paymentId: number | string;
    orderCode: string;
    amount: number;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending' | 'refunded'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | 'bank_transfer' | 'cash' | 'card_pos' | 'wallet'>('all');
  const [selectedDate, setSelectedDate] = useState('');
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number | 'all'>(15);
  const [total, setTotal] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [lastPage, setLastPage] = useState<number>(1);
  const [from, setFrom] = useState<number>(0);
  const [to, setTo] = useState<number>(0);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | string | null>(null);
  const [storeBank, setStoreBank] = useState<{
    bankCode?: string;
    accountNumber?: string;
    accountName?: string;
  }>({});

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    setPage(1);
  }, [search, selectedDate, statusFilter, methodFilter]);

  useEffect(() => {
    tenantService
      .getSettings()
      .then((res) => {
        if (res?.success && res.data) {
          setStoreBank({
            bankCode: res.data.bank_code || undefined,
            accountNumber: res.data.bank_account_number || undefined,
            accountName: res.data.bank_account_holder || undefined,
          });
        }
      })
      .catch(() => {});
  }, []);

  // VietQR modal state
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrOrderCode, setQrOrderCode] = useState('PC26-00985');
  const [qrAmount, setQrAmount] = useState<number>(1200000);
  const [qrMethod, setQrMethod] = useState<'bank_transfer' | 'cash'>('bank_transfer');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadPayments = useCallback(async () => {
    setIsLoading(true);
    try {
      const cleanQuery = sanitizeSearchQuery(debouncedSearch);
      const params: Record<string, any> = {
        page: perPage === 'all' ? 1 : page,
        per_page: perPage,
        all: perPage === 'all' ? true : undefined,
      };
      if (selectedDate) {
        params.date = selectedDate;
      }
      if (statusFilter !== 'all') {
        params.status = statusFilter;
      }
      if (methodFilter !== 'all') {
        params.payment_method = methodFilter;
      }
      if (cleanQuery) {
        params.q = cleanQuery;
      }
      const res = await paymentService.getPayments(params);
      const raw = res?.data;
      const list: PaymentItem[] = Array.isArray(raw) ? raw : raw?.data || [];

      if (raw && !Array.isArray(raw)) {
        setTotal(Number(raw.total) || list.length);
        setCurrentPage(Number(raw.current_page) || 1);
        setLastPage(Number(raw.last_page) || 1);
        setFrom(Number(raw.from) || (list.length > 0 ? 1 : 0));
        setTo(Number(raw.to) || list.length);
        if (raw.summary) {
          setSummary(raw.summary);
        }
      } else {
        setTotal(list.length);
        setCurrentPage(1);
        setLastPage(1);
        setFrom(list.length > 0 ? 1 : 0);
        setTo(list.length);
      }

      if (Array.isArray(list) && list.length > 0) {
        const mapped: FormattedPayment[] = list.map((p: any) => {
          const rawTimestamp = p.paid_at || p.created_at;
          const dateObj = rawTimestamp ? new Date(rawTimestamp) : null;
          const timePart = dateObj
            ? new Intl.DateTimeFormat('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
              }).format(dateObj)
            : '';
          const datePart = dateObj
            ? new Intl.DateTimeFormat('vi-VN', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              }).format(dateObj)
            : 'Hôm nay';
          const dateStr = timePart ? `${timePart} ${datePart}` : datePart;
          const statusInfo = mapStatusInfo(p.status);
          const normalizedMethod = normalizeMethodKey(p.payment_method);

          return {
            id: p.id,
            paymentCode: p.payment_code || `PC26-PY-${p.id}`,
            orderCode: p.repair_order?.order_code || `PC26-${p.repair_order_id}`,
            customerName: p.repair_order?.customer?.name || 'Khách lẻ',
            customerPhone: p.repair_order?.customer?.phone || p.customer?.phone || '',
            amount: Number(p.amount) || 0,
            method: mapMethodLabel(p.payment_method),
            methodShort: mapMethodShortLabel(p.payment_method),
            methodKey: normalizedMethod,
            status: statusInfo.label,
            statusType: statusInfo.type,
            receivedBy:
              p.received_by_user?.name ||
              (p.status === 'pending' ? 'Chờ CSKH duyệt' : 'Hệ thống SePay'),
            date: dateStr,
            timePart,
            datePart,
            transactionRef: p.transaction_ref || undefined,
            rawStatus: p.status || 'pending',
          };
        });
        setPayments(mapped);
      } else {
        setPayments([]);
      }
    } catch (err) {
      console.warn('Could not fetch payments from API:', err);
      setPayments([]);
      setTotal(0);
      setFrom(0);
      setTo(0);
    } finally {
      setIsLoading(false);
    }
  }, [page, perPage, selectedDate, statusFilter, methodFilter, debouncedSearch]);

  const handleConfirmPayment = async (paymentId: number | string, orderCode?: string) => {
    setConfirmingId(paymentId);
    try {
      await paymentService.confirmPayment(paymentId);
      toast(`Đã xác nhận nhận tiền thành công cho đơn ${orderCode || `#${paymentId}`}!`, 'success');
      await loadPayments();
      if (invalidateOrders) {
        await invalidateOrders();
      }
    } catch (err: any) {
      console.error('Could not confirm payment:', err);
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể duyệt thanh toán. Vui lòng kiểm tra lại quyền hạn hoặc kết nối.';
      toast(`Lỗi duyệt thanh toán: ${errMsg}`, 'error');
    } finally {
      setConfirmingId(null);
    }
  };

  const handleOpenRefund = (payment: FormattedPayment) => {
    setRefundTargetPayment(payment);
    setRefundModalOpen(true);
  };

  const loadPendingOrders = useCallback(async () => {
    setIsLoadingPendingOrders(true);
    try {
      const res = await repairService.getRepairs({
        statuses: 'ready_for_return,waiting_pickup',
        unpaid_only: 1,
        per_page: 50,
      });
      const raw = res?.data;
      const list = Array.isArray(raw) ? raw : raw?.data || (Array.isArray(res) ? res : []);
      if (Array.isArray(list) && list.length > 0) {
        const eligible = list.filter((o: any) => {
          const status = normalizeStatusCode(o.status);
          const isReadyStatus = ['ready_for_return', 'waiting_pickup'].includes(status);
          const hasPaidPayment =
            Array.isArray(o.payments) &&
            o.payments.some((p: any) => p.status === 'paid' || p.status === 'completed');
          return isReadyStatus && !hasPaidPayment;
        });
        const mapped: PendingOrderOption[] = eligible.map((o: any) => ({
          id: o.id,
          order_code: o.order_code || `PC26-${o.id}`,
          customer_name: o.customer?.name || 'Khách lẻ',
          device_name: o.device_model?.name || 'Thiết bị',
          status: o.status,
          price: Number(o.total_price) || Number(o.estimated_price) || 0,
        }));
        setPendingOrders(mapped);
      } else {
        setPendingOrders([]);
      }
    } catch (err) {
      console.warn('Could not fetch pending orders for payments:', err);
    } finally {
      setIsLoadingPendingOrders(false);
    }
  }, []);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  // Lazy-load danh sách đơn chờ thanh toán chỉ khi người dùng mở modal Tạo mã VietQR
  useEffect(() => {
    if (qrModalOpen) {
      loadPendingOrders();
    }
  }, [qrModalOpen, loadPendingOrders]);

  const handleSelectPendingOrder = (orderCode: string) => {
    setSelectedPendingCode(orderCode);
    if (!orderCode) return;
    const found = pendingOrders.find(
      (o) => o.order_code === orderCode || String(o.id) === orderCode
    );
    if (found) {
      setQrOrderCode(found.order_code);
      if (found.price > 0) {
        setQrAmount(found.price);
      }
    }
  };

  const handleCreatePayment = async () => {
    if (!qrOrderCode || qrAmount <= 0) {
      toast('Vui lòng nhập mã đơn và số tiền hợp lệ', 'info');
      return;
    }

    setIsSubmitting(true);
    try {
      // Task 3.1: Loại bỏ regex strip số, gửi trực tiếp order_code hoặc repair_order_id số
      const orderRef = qrOrderCode.trim();
      const repairOrderId = /^\d+$/.test(orderRef) ? Number(orderRef) : orderRef;
      const res = await paymentService.createPayment({
        repair_order_id: repairOrderId,
        amount: qrAmount,
        payment_method: qrMethod,
        notes: `Thanh toán cho đơn ${orderRef}`,
      });

      const paymentData = res?.data || res;
      setQrModalOpen(false);

      if (qrMethod === 'bank_transfer') {
        const paymentId = paymentData?.id || paymentData?.payment?.id;
        setActiveVietQrPayment({
          paymentId: paymentId || 0,
          orderCode: orderRef,
          amount: qrAmount,
        });
        setVietQrModalOpen(true);
      } else {
        toast('Tạo phiếu thu thành công', 'success');
        loadPayments();
      }
    } catch (err: any) {
      console.error('Could not create payment on API:', err);
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể tạo phiếu thu trên hệ thống. Vui lòng kiểm tra lại kết nối.';
      toast(`Lỗi tạo phiếu thu: ${errMsg}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalAmount =
    summary?.total_amount ?? payments.reduce((sum, p) => sum + p.amount, 0);
  const transferAmount =
    summary?.transfer_amount ??
    payments
      .filter((p) => p.methodKey === 'bank_transfer')
      .reduce((sum, p) => sum + p.amount, 0);
  const cashAmount =
    summary?.cash_amount ??
    payments.filter((p) => p.methodKey === 'cash').reduce((sum, p) => sum + p.amount, 0);
  const transferCount =
    summary?.transfer_count ?? payments.filter((p) => p.methodKey === 'bank_transfer').length;
  const cashCount =
    summary?.cash_count ?? payments.filter((p) => p.methodKey === 'cash').length;
  const totalPaymentsCount = summary?.total_count ?? (total || payments.length);

  const filtered = payments.filter((p) => {
    const q = sanitizeSearchQuery(search).toLowerCase();
    const matchQuery =
      !q ||
      p.paymentCode.toLowerCase().includes(q) ||
      p.orderCode.toLowerCase().includes(q) ||
      p.customerName.toLowerCase().includes(q) ||
      p.customerPhone.toLowerCase().includes(q) ||
      matchesPhoneFlexible(p.customerPhone, q) ||
      p.method.toLowerCase().includes(q);
    const matchStatus =
      statusFilter === 'all' ||
      (statusFilter === 'paid'
        ? p.rawStatus === 'paid' || p.rawStatus === 'completed'
        : p.rawStatus === statusFilter);
    const matchMethod = methodFilter === 'all' || p.methodKey === methodFilter;
    return matchQuery && matchStatus && matchMethod;
  });

  const hasActiveFilters = Boolean(
    search.trim() || selectedDate || statusFilter !== 'all' || methodFilter !== 'all'
  );

  const effectiveBankId = storeBank.bankCode || VIETQR_BANK_ID;
  const effectiveAccountNo = storeBank.accountNumber || VIETQR_ACCOUNT_NO;
  const effectiveAccountName = storeBank.accountName || VIETQR_ACCOUNT_NAME;
  const isBankConfigured = Boolean(effectiveBankId && effectiveAccountNo);

  // Dynamic VietQR link generation from store bank configuration or fallback
  const vietQrUrl = isBankConfigured
    ? `https://img.vietqr.io/image/${effectiveBankId}-${effectiveAccountNo}-${VIETQR_TEMPLATE}.png?amount=${qrAmount}&addInfo=${encodeURIComponent(
        qrOrderCode
      )}&accountName=${encodeURIComponent(effectiveAccountName)}`
    : '';

  return (
    <AppShell crumbName="Thanh toán">
      <div className="space-y-5 min-w-0">
        {/* Header Section */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#87958e] uppercase tracking-wider mb-1">
              FINANCE & PAYMENTS
            </div>
            <h1 className="font-heading font-bold text-xl sm:text-2xl text-[#1c302b] m-0">
              Giao dịch & Thanh toán
            </h1>
            <p className="text-sm text-[#85928c] mt-1 mb-0">
              Lịch sử phiếu thu, chuyển khoản VietQR và đối soát sổ sách.
            </p>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto flex-none">
            <Button
              variant="secondary"
              size="md"
              icon="refresh"
              onClick={() => {
                loadPayments();
                toast('Đã làm mới dữ liệu giao dịch', 'info');
              }}
              className="flex-none whitespace-nowrap justify-center"
            >
              Làm mới
            </Button>
            <Button
              variant="primary"
              size="md"
              icon="payments"
              onClick={() => setQrModalOpen(true)}
              className="flex-1 sm:flex-none whitespace-nowrap justify-center"
            >
              Tạo mã VietQR / Thu tiền
            </Button>
          </div>
        </div>

        {/* Navigation Tabs (giữ 1 điểm điều hướng duy nhất sang Sổ quỹ & Ca trực) */}
        <div className="flex items-center border-b border-[#e9eeeb] pt-1 overflow-x-auto">
          <div className="flex items-center gap-5">
            <span className="pb-3 text-sm font-bold border-b-2 border-[#176b51] text-[#176b51] whitespace-nowrap">
              Giao dịch thanh toán đơn hàng
            </span>
            <Link
              href="/shifts"
              className="pb-3 text-sm font-bold border-b-2 border-transparent text-[#81908a] hover:text-[#17231f] transition-all whitespace-nowrap"
            >
              Sổ quỹ & Ca trực
            </Link>
          </div>
        </div>

        {/* Financial StatCards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label="Tổng thực thu"
            value={moneyFormatted(totalAmount)}
            icon="payments"
            foot="Toàn bộ giao dịch"
            periodLabel=""
            trend="neutral"
            className="min-w-0 [&_.font-heading]:text-lg sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
          />
          <StatCard
            label="Chuyển khoản VietQR"
            value={moneyFormatted(transferAmount)}
            icon="check"
            foot={`${transferCount} giao dịch · Xác nhận CK`}
            periodLabel=""
            trend="neutral"
            className="min-w-0 [&_.font-heading]:text-lg sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
          />
          <StatCard
            label="Tiền mặt tại quầy"
            value={moneyFormatted(cashAmount)}
            icon="money"
            foot={`${cashCount} phiếu thu · Đã xác nhận`}
            periodLabel=""
            trend="neutral"
            className="min-w-0 [&_.font-heading]:text-lg sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
          />
          <StatCard
            label="Tổng phiếu thu"
            value={String(totalPaymentsCount).padStart(2, '0')}
            icon="quotes"
            foot="Cập nhật theo thời gian thực"
            periodLabel=""
            trend="neutral"
            className="min-w-0 [&_.font-heading]:text-lg sm:[&_.font-heading]:text-2xl [&_.font-heading]:tabular-nums [&_.font-heading]:whitespace-nowrap"
          />
        </div>

        {/* Payments Table Card */}
        <div className="bg-white rounded-[10px] border border-[#e5ece8] p-4 sm:p-5 shadow-card min-w-0">
          {/* Unified Filter Toolbar (h-9, stack sạch trên Mobile) */}
          <div className="mb-4 flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#91a098] pointer-events-none">
                <Icon name="search" size={15} />
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(sanitizeInputLive(e.target.value))}
                placeholder="Tìm mã phiếu, mã đơn, tên/SĐT khách..."
                className="w-full h-9 pl-9 pr-3 border border-[#e4eae6] rounded-[8px] text-xs sm:text-sm text-[#2b3a32] bg-white outline-none focus:border-[#75a994] focus:ring-2 focus:ring-[#176b58]/10 transition-all placeholder:text-[#9aa59f]"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-nowrap items-center gap-2">
              <select
                aria-label="Lọc trạng thái thanh toán"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="h-9 py-1.5 leading-normal px-2.5 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#1c302b] outline-none focus:border-[#176b58] cursor-pointer"
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="paid">Hoàn tất</option>
                <option value="pending">Chờ chuyển khoản</option>
                <option value="refunded">Đã hoàn tiền</option>
              </select>

              <select
                aria-label="Lọc phương thức thanh toán"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as any)}
                className="h-9 py-1.5 leading-normal px-2.5 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#1c302b] outline-none focus:border-[#176b58] cursor-pointer"
              >
                <option value="all">Tất cả phương thức</option>
                <option value="bank_transfer">Chuyển khoản VietQR</option>
                <option value="cash">Tiền mặt</option>
                <option value="card_pos">Thẻ POS</option>
                <option value="wallet">Ví điện tử</option>
              </select>

              <div className="col-span-2 sm:col-span-1 flex items-center gap-2">
                <input
                  type="date"
                  data-testid="payment-date-picker"
                  aria-label="Lọc theo ngày"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="h-9 py-1.5 leading-normal flex-1 sm:flex-none px-2.5 text-xs border border-[#d6dfda] rounded-[8px] bg-white text-[#1c302b] outline-none focus:border-[#176b58]"
                />
                {selectedDate && (
                  <button
                    type="button"
                    data-testid="payment-clear-date-btn"
                    onClick={() => setSelectedDate('')}
                    className="text-xs text-[#819089] hover:text-[#e05252] font-semibold underline px-1 whitespace-nowrap cursor-pointer"
                  >
                    Xóa lọc ngày
                  </button>
                )}
              </div>
            </div>
          </div>

          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3">
              <div className="w-8 h-8 rounded-full border-2 border-[#176b58]/20 border-t-[#176b58] animate-spin" />
              <span className="text-xs font-medium text-[#7a8a81]">
                Đang tải dữ liệu phiếu thu...
              </span>
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              title={hasActiveFilters ? 'Không tìm thấy phiếu thu nào' : 'Chưa có phiếu thu nào'}
              description={
                hasActiveFilters
                  ? 'Không có bản ghi thanh toán nào khớp với bộ lọc hoặc từ khóa tìm kiếm.'
                  : 'Hiện tại chưa có dữ liệu giao dịch hoặc phiếu thu nào được ghi nhận.'
              }
              icon="receipt"
              actionLabel={hasActiveFilters ? 'Xóa bộ lọc' : 'Làm mới'}
              onAction={() => {
                if (hasActiveFilters) {
                  setSearch('');
                  setSelectedDate('');
                  setStatusFilter('all');
                  setMethodFilter('all');
                } else {
                  loadPayments();
                }
              }}
            />
          ) : (
            <>
              {/* Desktop Table (7 cột gọn gàng, tableW <= parentW trên cả 1280×800 và 1440×900) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs min-[1380px]:text-[13px]">
                  <thead>
                    <tr className="border-y border-[#f0f3f1] bg-[#fafbfa] text-[11px] font-bold text-[#9aa59f] uppercase tracking-wider h-9">
                      <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Mã phiếu / Đơn</th>
                      <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Khách hàng</th>
                      <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Phương thức</th>
                      <th className="px-2 min-[1380px]:px-3 text-right whitespace-nowrap">Số tiền</th>
                      <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Thu / Thời gian</th>
                      <th className="px-2 min-[1380px]:px-3 whitespace-nowrap">Trạng thái</th>
                      <th className="px-2 min-[1380px]:px-3 text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f3f2]">
                    {filtered.map((p) => (
                      <tr key={p.id} className="hover:bg-[#fafcfa] transition-colors">
                        <td className="px-2 min-[1380px]:px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-[#176b58]">{p.paymentCode}</div>
                          <Link
                            href={`/repairs?q=${encodeURIComponent(p.orderCode)}`}
                            className="inline-block font-mono text-[11px] font-medium text-[#4d5e56] hover:text-[#176b58] hover:underline mt-0.5"
                            title="Xem đơn sửa chữa liên quan"
                          >
                            {p.orderCode}
                          </Link>
                        </td>
                        <td className="px-2 min-[1380px]:px-3 py-2.5 font-medium text-[#1c302b] max-w-[165px]">
                          <span className="block truncate" title={p.customerName}>
                            {p.customerName}
                          </span>
                          {p.customerPhone && (
                            <small className="block text-[11px] font-mono text-[#6e7e76] tabular-nums">
                              {p.customerPhone}
                            </small>
                          )}
                        </td>
                        <td className="px-2 min-[1380px]:px-3 py-2.5 text-[#4d5e56]">
                          <span
                            className="block font-medium whitespace-nowrap"
                            title={p.method}
                          >
                            {p.methodShort}
                          </span>
                          {p.transactionRef && (
                            <small
                              className="block text-[11px] font-mono text-[#8a9690] max-w-[125px] truncate"
                              title={p.transactionRef}
                            >
                              {p.transactionRef}
                            </small>
                          )}
                        </td>
                        <td className="px-2 min-[1380px]:px-3 py-2.5 text-right font-mono font-bold text-[#1c302b] whitespace-nowrap tabular-nums">
                          {moneyFormatted(p.amount)}
                        </td>
                        <td className="px-2 min-[1380px]:px-3 py-2.5 whitespace-nowrap leading-snug">
                          <div
                            className="text-xs font-medium text-[#54645c] max-w-[140px] truncate"
                            title={p.receivedBy}
                          >
                            {p.receivedBy}
                          </div>
                          <div className="text-[11px] text-[#8a9690] tabular-nums mt-0.5">
                            {p.timePart ? `${p.timePart} · ${p.datePart}` : p.date}
                          </div>
                        </td>
                        <td className="px-2 min-[1380px]:px-3 py-2.5 whitespace-nowrap">
                          <StatusTag label={p.status} type={p.statusType} />
                        </td>
                        <td className="px-2 min-[1380px]:px-3 py-2.5 text-right whitespace-nowrap">
                          {p.rawStatus === 'pending' ? (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={confirmingId === p.id}
                              onClick={() => handleConfirmPayment(p.id, p.orderCode)}
                              className="text-xs font-bold bg-[#176b58] hover:bg-[#0e4b3d] text-white whitespace-nowrap"
                            >
                              {confirmingId === p.id ? 'Đang duyệt...' : 'Duyệt đã nhận tiền'}
                            </Button>
                          ) : p.rawStatus === 'completed' || p.rawStatus === 'paid' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              icon="payments"
                              data-testid={`refund-payment-btn-${p.id}`}
                              onClick={() => handleOpenRefund(p)}
                              className="text-xs font-bold text-[#d9383a] border-[#fecaca] hover:bg-[#fef2f2] whitespace-nowrap"
                            >
                              Hoàn tiền
                            </Button>
                          ) : (
                            <span className="text-xs text-[#8a9690] font-medium">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View (390×844) */}
              <div className="md:hidden space-y-2.5">
                {filtered.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-[10px] border border-[#e5ece8] bg-[#fcfdfc] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-xs text-[#176b58] truncate">
                          {p.paymentCode}
                        </div>
                        <Link
                          href={`/repairs?q=${encodeURIComponent(p.orderCode)}`}
                          className="inline-block font-mono text-[11px] font-medium text-[#4d5e56] hover:text-[#176b58] underline mt-0.5"
                        >
                          Đơn: {p.orderCode}
                        </Link>
                      </div>
                      <StatusTag label={p.status} type={p.statusType} />
                    </div>

                    <div className="flex items-baseline justify-between gap-2 pt-1.5 border-t border-[#f0f3f1]">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#1c302b] truncate">
                          {p.method}
                        </div>
                        {p.transactionRef && (
                          <div className="text-[11px] font-mono text-[#8a9690] truncate">
                            {p.transactionRef}
                          </div>
                        )}
                      </div>
                      <div className="font-mono font-bold text-base text-[#1c302b] tabular-nums whitespace-nowrap">
                        {moneyFormatted(p.amount)}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 bg-[#f6f8f6] rounded-[8px] p-2.5 text-[11px]">
                      <div className="min-w-0">
                        <span className="text-[#81908a] block">Khách hàng</span>
                        <span className="font-semibold text-[#1c302b] block truncate">
                          {p.customerName}
                        </span>
                        {p.customerPhone && (
                          <span className="font-mono text-[#6e7e76] tabular-nums block">
                            {p.customerPhone}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <span className="text-[#81908a] block">Người thu / Thời gian</span>
                        <span className="font-medium text-[#1c302b] block truncate">
                          {p.receivedBy}
                        </span>
                        <span className="text-[#6e7e76] tabular-nums block">{p.date}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Link
                        href={`/repairs?q=${encodeURIComponent(p.orderCode)}`}
                        className="text-xs font-semibold text-[#176b58] hover:underline whitespace-nowrap"
                      >
                        Xem đơn sửa →
                      </Link>

                      {p.rawStatus === 'pending' ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={confirmingId === p.id}
                          onClick={() => handleConfirmPayment(p.id, p.orderCode)}
                          className="text-xs font-bold bg-[#176b58] hover:bg-[#0e4b3d] text-white whitespace-nowrap"
                        >
                          {confirmingId === p.id ? 'Đang duyệt...' : 'Duyệt đã nhận tiền'}
                        </Button>
                      ) : p.rawStatus === 'completed' || p.rawStatus === 'paid' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          icon="payments"
                          onClick={() => handleOpenRefund(p)}
                          className="text-xs font-bold text-[#d9383a] border-[#fecaca] hover:bg-[#fef2f2] whitespace-nowrap"
                        >
                          Hoàn tiền
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <PaginationBar
            total={total}
            currentPage={currentPage}
            lastPage={lastPage}
            perPage={perPage}
            from={from}
            to={to}
            onPageChange={(nextPage) => setPage(nextPage)}
            onPerPageChange={(nextPerPage) => {
              setPerPage(nextPerPage);
              setPage(1);
            }}
            itemLabel="giao dịch"
            testIdPrefix="payments"
            className="mt-4"
          />
        </div>

        {/* VietQR Generator Modal */}
        <Modal
          isOpen={qrModalOpen}
          onClose={() => setQrModalOpen(false)}
          maxWidth="md"
          eyebrow="SEPAY · VIETQR GATEWAY"
          title="Tạo mã thanh toán VietQR động"
          subtitle="Sinh mã QR thanh toán chuẩn VietQR tự động khớp đơn và đối soát qua SePay."
          footer={
            <div className="flex flex-wrap items-center justify-end gap-2.5 w-full">
              <Button variant="secondary" size="md" onClick={() => setQrModalOpen(false)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                size="md"
                disabled={isSubmitting}
                onClick={handleCreatePayment}
              >
                {isSubmitting ? 'Đang ghi nhận...' : 'Xác nhận thu tiền'}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            {/* Bộ chọn đơn chờ thanh toán từ hệ thống */}
            <div>
              <label className="text-xs font-bold text-[#516158] block mb-1">
                Chọn đơn chờ thanh toán trong hệ thống
              </label>
              <select
                value={selectedPendingCode}
                onChange={(e) => handleSelectPendingOrder(e.target.value)}
                disabled={isLoadingPendingOrders}
                className="w-full h-9 py-1.5 leading-normal text-xs font-medium px-3 rounded-[8px] border border-[#d2dcd6] bg-white outline-none focus:border-[#176b58] text-[#1c302b]"
              >
                <option value="">
                  {isLoadingPendingOrders
                    ? 'Đang tải danh sách đơn chờ thanh toán...'
                    : '-- Chọn đơn chờ thanh toán / thu tiền --'}
                </option>
                {pendingOrders.map((o) => (
                  <option key={o.id} value={o.order_code}>
                    {o.order_code} · {o.customer_name} ({o.device_name}) - {moneyFormatted(o.price)} [{mapOrderStatusLabel(o.status)}]
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#516158] block mb-1">
                  Mã đơn sửa chữa
                </label>
                <input
                  type="text"
                  value={qrOrderCode}
                  onChange={(e) => setQrOrderCode(e.target.value)}
                  className="w-full h-9 text-xs font-mono font-bold px-3 rounded-[8px] border border-[#d2dcd6] bg-white outline-none focus:border-[#176b58]"
                />
              </div>
              <div>
                <CurrencyInput
                  label="Số tiền thanh toán"
                  value={qrAmount}
                  onChangeValue={(val) => setQrAmount(val)}
                  placeholder="850.000"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-2 items-center">
              <label className="text-xs font-bold text-[#516158]">Hình thức:</label>
              <label className="flex items-center gap-1.5 text-xs text-[#2e3e36] cursor-pointer">
                <input
                  type="radio"
                  name="method"
                  checked={qrMethod === 'bank_transfer'}
                  onChange={() => setQrMethod('bank_transfer')}
                />
                VietQR (Chuyển khoản tiệm)
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[#2e3e36] cursor-pointer">
                <input
                  type="radio"
                  name="method"
                  checked={qrMethod === 'cash'}
                  onChange={() => setQrMethod('cash')}
                />
                Tiền mặt tại quầy
              </label>
            </div>

            {qrMethod === 'bank_transfer' &&
              (!isBankConfigured ? (
                <div className="p-4 bg-[#fff8eb] border border-[#fde68a] rounded-[10px] text-xs text-[#92400e] space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-sm text-[#b45309]">
                    <Icon name="alert" size={16} />
                    <span>Chưa cấu hình thông tin ngân hàng VietQR của tiệm</span>
                  </div>
                  <p>
                    Vui lòng truy cập trang <strong>Cài đặt Thương hiệu & Mẫu in</strong> để cập nhật
                    thông tin ngân hàng (Mã NH, STK, Chủ TK) của cửa hàng để tạo mã VietQR tự động.
                  </p>
                </div>
              ) : (
                <div className="p-4 bg-[#f8faf9] border border-[#e2ece6] rounded-[10px] flex flex-col sm:flex-row items-center gap-5">
                  <div className="bg-white p-2 rounded-lg border border-[#dae5df] shadow-card flex-none">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={vietQrUrl}
                      alt="Mã QR thanh toán VietQR"
                      className="w-[160px] h-[160px] object-contain rounded"
                    />
                  </div>
                  <div className="space-y-1.5 text-xs text-[#3a4b43] min-w-0">
                    <div className="text-xs font-bold text-[#176b58] uppercase">
                      Quét mã QR bằng App Ngân hàng
                    </div>
                    <div>
                      Ngân hàng: <b>{effectiveBankId}</b>
                    </div>
                    <div>
                      Số tài khoản:{' '}
                      <b className="font-mono text-sm text-[#1c302b]">{effectiveAccountNo}</b>
                    </div>
                    <div>
                      Chủ tài khoản: <b>{effectiveAccountName || 'CỬA HÀNG'}</b>
                    </div>
                    <div>
                      Số tiền:{' '}
                      <b className="text-sm text-[#176b58] tabular-nums whitespace-nowrap">
                        {moneyFormatted(qrAmount)}
                      </b>
                    </div>
                    <div>
                      Nội dung CK:{' '}
                      <b className="font-mono bg-[#eaf4ef] text-[#176b58] px-1.5 py-0.5 rounded">
                        {qrOrderCode}
                      </b>
                    </div>
                    <div className="text-xs text-[#7e8d85] pt-1">
                      Tiền chuyển trực tiếp vào tài khoản tiệm. CSKH bấm Duyệt đã nhận tiền để hoàn
                      tất.
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </Modal>

        {vietQrModalOpen && activeVietQrPayment && (
          <VietQrPaymentModal
            isOpen={vietQrModalOpen}
            onClose={() => {
              setVietQrModalOpen(false);
              setActiveVietQrPayment(null);
              loadPayments();
            }}
            paymentId={activeVietQrPayment.paymentId}
            orderCode={activeVietQrPayment.orderCode}
            amount={activeVietQrPayment.amount}
            onSuccess={() => {
              loadPayments();
              if (invalidateOrders) {
                invalidateOrders();
              }
            }}
          />
        )}

        {refundModalOpen && (
          <RefundModal
            isOpen={refundModalOpen}
            onClose={() => {
              setRefundModalOpen(false);
              setRefundTargetPayment(null);
            }}
            payment={refundTargetPayment}
            onSuccess={() => {
              loadPayments();
            }}
          />
        )}
      </div>
    </AppShell>
  );
}
