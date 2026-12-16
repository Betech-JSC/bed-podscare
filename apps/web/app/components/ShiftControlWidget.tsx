'use client';

import React from 'react';
import { usePodsCare } from '../providers';
import { useShift } from '../providers/ShiftProvider';
import { OpenShiftModal } from './OpenShiftModal';
import { CloseShiftModal } from './CloseShiftModal';
import { CreateExpenseModal } from './CreateExpenseModal';
import { ShiftReceiptPrintModal } from './print/ShiftReceiptPrint';

export interface ShiftControlWidgetProps {
  className?: string;
  compact?: boolean;
}

export const ShiftControlWidget: React.FC<ShiftControlWidgetProps> = ({
  className = '',
  compact = false,
}) => {
  const { currentUser } = usePodsCare();
  const {
    currentShift,
    isLoading,
    openShiftModalOpen,
    setOpenShiftModalOpen,
    closeShiftModalOpen,
    setCloseShiftModalOpen,
    createExpenseModalOpen,
    setCreateExpenseModalOpen,
    printModalOpen,
    printShiftId,
    closePrintModal,
  } = useShift();

  if (currentUser?.role !== 'admin' && currentUser?.role !== 'cskh') {
    return null;
  }

  const moneyFormatted = (n?: number | null) => {
    if (n === undefined || n === null) return '0 ₫';
    return new Intl.NumberFormat('vi-VN').format(Math.round(n)) + ' ₫';
  };

  const expectedCash = currentShift
    ? Number(currentShift.expected_cash || 0)
    : 0;

  return (
    <>
      <div className={`inline-flex items-center gap-2 shrink-0 ${className}`}>
        {isLoading ? (
          <div className="h-8 px-2.5 sm:px-3 rounded-full bg-[#f4f7f5] border border-[#e5ece8] flex items-center gap-1.5 sm:gap-2 text-xs text-[#5c6b65] whitespace-nowrap shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#5c6b65]/60 shrink-0" />
            <span className="sm:hidden">Ca...</span>
            <span className="hidden sm:inline">Đang tải ca...</span>
          </div>
        ) : !currentShift ? (
          <button
            type="button"
            onClick={() => setOpenShiftModalOpen(true)}
            className="h-8 px-2.5 sm:px-3 rounded-full bg-[#eaf4ef] hover:bg-[#d6ecdf] text-[#176b51] border border-[#cde3d6] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm whitespace-nowrap shrink-0"
            title="Nhấn để bắt đầu ca trực mới tại chi nhánh"
          >
            <span className="w-2 h-2 rounded-full bg-[#8c5a12] shrink-0" />
            <span className="sm:hidden">Mở ca</span>
            <span className="hidden sm:inline">Mở ca làm việc</span>
          </button>
        ) : (
          <div className="h-8 pl-2.5 sm:pl-3 pr-1 sm:pr-1.5 rounded-full bg-[#eaf4ef] border border-[#cde3d6] text-[#176b51] text-xs flex items-center gap-1.5 sm:gap-2 font-medium whitespace-nowrap shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#186346] shrink-0" />
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-bold font-mono tracking-tight">
                {currentShift.shift_code}
              </span>
              {!compact && (
                <>
                  <span className="hidden md:inline text-[#a4c5b5] font-light">|</span>
                  <span className="hidden md:inline font-semibold font-mono text-[#17231f]">
                    {moneyFormatted(expectedCash)}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCloseShiftModalOpen(true)}
              className="ml-0.5 sm:ml-1 px-2 sm:px-2.5 py-1 rounded-full bg-white hover:bg-[#f6f8f6] text-[#9e3e36] hover:text-[#84322b] border border-[#e5ece8] text-[11px] font-bold transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
              title="Chốt két tiền mặt và bàn giao ca"
            >
              Chốt ca
            </button>
          </div>
        )}
      </div>

      {/* Global Modals for Shift Operations (conditional mount) */}
      {openShiftModalOpen && (
        <OpenShiftModal
          isOpen={openShiftModalOpen}
          onClose={() => setOpenShiftModalOpen(false)}
          suggestedOpeningCash={0}
        />
      )}

      {closeShiftModalOpen && (
        <CloseShiftModal
          isOpen={closeShiftModalOpen}
          onClose={() => setCloseShiftModalOpen(false)}
          shift={currentShift}
        />
      )}

      {createExpenseModalOpen && (
        <CreateExpenseModal
          isOpen={createExpenseModalOpen}
          onClose={() => setCreateExpenseModalOpen(false)}
        />
      )}

      {printModalOpen && (
        <ShiftReceiptPrintModal
          isOpen={printModalOpen}
          onClose={closePrintModal}
          shiftId={printShiftId}
        />
      )}
    </>
  );
};
