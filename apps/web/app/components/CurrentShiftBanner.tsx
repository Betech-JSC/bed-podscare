'use client';

import React from 'react';
import { Button, StatusTag } from '@podscare/ui';
import { useShift } from '../providers/ShiftProvider';
import { usePodsCare } from '../providers';

export interface CurrentShiftBannerProps {
  className?: string;
}

export const CurrentShiftBanner: React.FC<CurrentShiftBannerProps> = ({
  className = '',
}) => {
  const { branch } = usePodsCare();
  const {
    currentShift,
    isLoading,
    setOpenShiftModalOpen,
    setCloseShiftModalOpen,
    setCreateExpenseModalOpen,
  } = useShift();

  const moneyFormatted = (n?: number | null) => {
    if (n === undefined || n === null || Number.isNaN(Number(n))) return '0 ₫';
    const rounded = Math.round(Number(n));
    const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
    return new Intl.NumberFormat('vi-VN').format(normalized) + ' ₫';
  };

  const formatSignedMoney = (n?: number | null, sign?: '+' | '-') => {
    const num = Number(n ?? 0);
    const rounded = Number.isNaN(num) ? 0 : Math.round(num);
    if (rounded === 0) return '0 ₫';
    const formatted = new Intl.NumberFormat('vi-VN').format(Math.abs(rounded)) + ' ₫';
    if (sign) return `${sign}${formatted}`;
    return `${rounded > 0 ? '+' : '-'}${formatted}`;
  };

  const openedAtFormatted = currentShift?.opened_at
    ? new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(currentShift.opened_at))
    : '';

  if (isLoading) {
    return (
      <div
        className={`p-4 bg-white border border-[#e9eeeb] rounded-[10px] animate-pulse ${className}`}
      >
        <div className="h-5 bg-[#f6f8f6] rounded w-1/4 mb-3" />
        <div className="h-10 bg-[#f6f8f6] rounded w-full" />
      </div>
    );
  }

  if (!currentShift) {
    return (
      <div
        className={`p-4 bg-white border border-[#e9eeeb] rounded-[10px] flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 ${className}`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[8px] bg-[#faf3e7] text-[#b77a21] flex items-center justify-center font-bold text-sm flex-none">
            !
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-bold text-sm text-[#17231f]">
                Chưa mở ca trực tại {branch || 'chi nhánh'}
              </span>
              <StatusTag type="wait" label="Chưa mở ca" />
            </div>
            <p className="text-xs text-[#81908a] mt-0.5 leading-relaxed">
              Vui lòng mở ca làm việc để khai báo số dư đầu ca và đối soát két tiền mặt trong ngày.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-none w-full sm:w-auto">
          <Button
            type="button"
            variant="primary"
            onClick={() => setOpenShiftModalOpen(true)}
            className="!bg-[#176b51] hover:!bg-[#10583f] text-white w-full sm:w-auto justify-center whitespace-nowrap"
          >
            Mở ca làm việc
          </Button>
        </div>
      </div>
    );
  }

  const openingCash = Number(currentShift.opening_cash || 0);
  const systemCashIn = Number(currentShift.system_cash_in || 0);
  const systemCashOut = Number(currentShift.system_cash_out || 0);
  const expectedCash = Number(currentShift.expected_cash || 0);
  const vietQrTotal = Number(currentShift.vietqr_total || 0);

  return (
    <div
      className={`p-4 bg-white border border-[#cde3d6] rounded-[10px] shadow-card ${className}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 pb-3.5 border-b border-[#e9eeeb]">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-2.5 h-2.5 rounded-full bg-[#186346] flex-none mt-1.5 sm:mt-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-xs font-bold text-[#81908a] uppercase tracking-[0.8px]">
                Ca trực đang mở
              </span>
              <span className="font-bold text-sm text-[#176b51] font-mono">
                {currentShift.shift_code}
              </span>
              <StatusTag type="ready" label="Đang hoạt động" />
            </div>
            <div className="text-xs text-[#81908a] mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                Thu ngân:{' '}
                <b className="text-[#17231f] font-semibold">
                  {currentShift.cashier?.name || 'Nhân viên thu ngân'}
                </b>
              </span>
              <span className="hidden sm:inline">•</span>
              <span>
                Bắt đầu lúc: <b className="text-[#17231f] tabular-nums">{openedAtFormatted}</b>
              </span>
              <span className="hidden sm:inline">•</span>
              <span>
                Chi nhánh:{' '}
                <b className="text-[#17231f]">
                  {currentShift.branch?.name || branch}
                </b>
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full lg:w-auto flex-none">
          <Button
            type="button"
            variant="outline"
            onClick={() => setCreateExpenseModalOpen(true)}
            className="text-xs justify-center whitespace-nowrap"
          >
            Lập phiếu chi
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => setCloseShiftModalOpen(true)}
            className="!bg-[#176b51] hover:!bg-[#10583f] text-white text-xs justify-center whitespace-nowrap"
          >
            Chốt ca & Bàn giao
          </Button>
        </div>
      </div>

      {/* Số liệu thống kê chi tiết két tiền mặt trong ca */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-3">
        <div className="bg-[#f6f8f6] p-2.5 rounded-[8px] min-w-0">
          <div className="text-[10px] font-bold text-[#81908a] uppercase tracking-[0.6px] truncate">
            Tiền đầu ca
          </div>
          <div className="text-sm xl:text-[15px] font-bold text-[#17231f] font-mono tabular-nums whitespace-nowrap mt-0.5">
            {moneyFormatted(openingCash)}
          </div>
        </div>

        <div className="bg-[#f6f8f6] p-2.5 rounded-[8px] min-w-0">
          <div className="text-[10px] font-bold text-[#81908a] uppercase tracking-[0.6px] truncate">
            Thu tiền mặt
          </div>
          <div className="text-sm xl:text-[15px] font-bold text-[#28805e] font-mono tabular-nums whitespace-nowrap mt-0.5">
            {formatSignedMoney(systemCashIn, '+')}
          </div>
        </div>

        <div className="bg-[#f6f8f6] p-2.5 rounded-[8px] min-w-0">
          <div className="text-[10px] font-bold text-[#81908a] uppercase tracking-[0.6px] truncate">
            Chi tiền mặt ngoài
          </div>
          <div className="text-sm xl:text-[15px] font-bold text-[#bc5b52] font-mono tabular-nums whitespace-nowrap mt-0.5">
            {formatSignedMoney(systemCashOut, '-')}
          </div>
        </div>

        <div className="bg-[#eaf4ef] p-2.5 rounded-[8px] border border-[#cde3d6] min-w-0">
          <div className="text-[10px] font-bold text-[#176b51] uppercase tracking-[0.6px] truncate">
            Két lý thuyết
          </div>
          <div className="text-sm xl:text-base font-bold text-[#176b51] font-mono tabular-nums whitespace-nowrap mt-0.5">
            {moneyFormatted(expectedCash)}
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-[#f0f7ff] p-2.5 rounded-[8px] border border-[#d0e3f7] min-w-0">
          <div className="text-[10px] font-bold text-[#0066cc] uppercase tracking-[0.6px] truncate">
            Chuyển khoản (VietQR)
          </div>
          <div className="text-sm xl:text-base font-bold text-[#0066cc] font-mono tabular-nums whitespace-nowrap mt-0.5">
            {moneyFormatted(vietQrTotal)}
          </div>
        </div>
      </div>
    </div>
  );
};
