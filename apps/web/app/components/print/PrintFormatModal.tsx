'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Modal, Button, Icon } from '@podscare/ui';
import {
  type PrintFormat,
  getStoredPrintFormat,
  setStoredPrintFormat,
} from './printerPreference';
import type { RepairOrder } from '@podscare/types';

export interface PrintFormatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectFormat?: (format: PrintFormat) => void;
}

/**
 * Modal cấu hình và chọn khổ in cho máy quầy giao dịch
 */
export const PrintFormatModal: React.FC<PrintFormatModalProps> = ({
  isOpen,
  onClose,
  onSelectFormat,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<PrintFormat>(getStoredPrintFormat);

  useEffect(() => {
    if (isOpen) {
      setSelectedFormat(getStoredPrintFormat());
    }
  }, [isOpen]);

  const handleSave = (format: PrintFormat) => {
    setSelectedFormat(format);
    setStoredPrintFormat(format);
    onSelectFormat?.(format);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="sm"
      eyebrow="CẤU HÌNH MÁY QUẦY"
      title="Khổ in phiếu mặc định"
      subtitle="Chọn định dạng in tối ưu theo thiết bị máy in tại quầy của bạn."
      footer={
        <div className="flex justify-end gap-2 w-full">
          <Button variant="secondary" onClick={onClose}>
            Đóng
          </Button>
        </div>
      }
    >
      <div className="space-y-3 pt-1">
        {/* Lựa chọn K80 */}
        <div
          onClick={() => handleSave('k80')}
          className={`p-3.5 rounded-[10px] border-2 cursor-pointer transition-all flex items-start gap-3.5 ${
            selectedFormat === 'k80'
              ? 'border-[#176b58] bg-[#f0f8f4]'
              : 'border-[#e2e9e5] hover:border-[#b8d0c5] bg-white'
          }`}
        >
          <div className="w-10 h-10 rounded-[8px] bg-[#176b58] text-white flex items-center justify-center flex-none">
            <Icon name="printer" size={22} />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between mb-0.5">
              <span className="font-heading font-bold text-sm text-[#1c302b]">
                Máy in nhiệt cuộn K80 (80mm)
              </span>
              {selectedFormat === 'k80' && (
                <span className="text-[10px] bg-[#176b58] text-white font-bold px-2 py-0.5 rounded-full">
                  Mặc định
                </span>
              )}
            </div>
            <p className="text-xs text-[#5c6e66] leading-relaxed m-0">
              Khổ giấy cuộn nhiệt 80mm in siêu tốc. Tự động in &amp; cắt 2 liên (Bản khách + Tem dán khay bảo mật giá) trên máy in POS Xprinter/Epson.
            </p>
          </div>
        </div>

        {/* Lựa chọn A4 */}
        <div
          onClick={() => handleSave('a4')}
          className={`p-3.5 rounded-[10px] border-2 cursor-pointer transition-all flex items-start gap-3.5 ${
            selectedFormat === 'a4'
              ? 'border-[#176b58] bg-[#f0f8f4]'
              : 'border-[#e2e9e5] hover:border-[#b8d0c5] bg-white'
          }`}
        >
          <div className="w-10 h-10 rounded-[8px] bg-[#3a524a] text-white flex items-center justify-center flex-none">
            <Icon name="receipt" size={22} />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between mb-0.5">
              <span className="font-heading font-bold text-sm text-[#1c302b]">
                Khổ văn phòng A4 (2 liên đối soát)
              </span>
              {selectedFormat === 'a4' && (
                <span className="text-[10px] bg-[#176b58] text-white font-bold px-2 py-0.5 rounded-full">
                  Mặc định
                </span>
              )}
            </div>
            <p className="text-xs text-[#5c6e66] leading-relaxed m-0">
              Khổ giấy tiêu chuẩn A4 in 2 liên (Cửa hàng giữ & Khách hàng giữ) kèm đường cắt đứt đoạn xé đôi. Dành cho máy in laser/phun văn phòng.
            </p>
          </div>
        </div>

        {/* Quick Link to Branding Settings */}
        <div className="pt-2.5 border-t border-[#e2e9e5] flex items-center justify-between text-xs text-[#5c6e66]">
          <span>Cấu hình Logo &amp; Lời dặn chân trang?</span>
          <a
            href="/branding"
            className="text-[#176b58] font-bold hover:underline inline-flex items-center gap-1"
          >
            <span>Thiết lập Logo cửa hàng ↗</span>
          </a>
        </div>
      </div>
    </Modal>
  );
};

export interface PrintButtonDropdownProps {
  order: RepairOrder;
  batchOrders?: RepairOrder[];
  onPrint: (order: RepairOrder | RepairOrder[], format: PrintFormat) => void;
  isPrinting?: boolean;
  className?: string;
  variant?: 'primary' | 'secondary' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  buttonText?: string;
  direction?: 'up' | 'down';
}

/**
 * Nút in tích hợp Dropdown lựa chọn khổ in nhanh hoặc in theo mặc định
 */
export const PrintButtonDropdown: React.FC<PrintButtonDropdownProps> = ({
  order,
  batchOrders,
  onPrint,
  isPrinting = false,
  className = '',
  variant = 'secondary',
  size = 'md',
  buttonText = 'In phiếu',
  direction = 'down',
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [currentFormat, setCurrentFormat] = useState<PrintFormat>(getStoredPrintFormat);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const effectiveBatchOrders =
    (batchOrders && batchOrders.length > 1 ? batchOrders : undefined) ||
    (order.batchOrders && order.batchOrders.length > 1 ? order.batchOrders : undefined);

  const hasBatch = Boolean(effectiveBatchOrders && effectiveBatchOrders.length > 1);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handlePrintDefault = () => {
    const pref = getStoredPrintFormat();
    setCurrentFormat(pref);
    if (hasBatch && effectiveBatchOrders) {
      onPrint(effectiveBatchOrders, pref);
    } else {
      onPrint(order, pref);
    }
  };

  const handlePrintSpecific = (format: PrintFormat) => {
    setDropdownOpen(false);
    if (hasBatch && effectiveBatchOrders) {
      onPrint(effectiveBatchOrders, format);
    } else {
      onPrint(order, format);
    }
  };

  const heightClass = size === 'sm' ? '!h-8' : size === 'lg' ? '!h-11' : '!h-9';

  return (
    <div className={`relative inline-flex items-center ${heightClass} ${className}`} ref={dropdownRef}>
      {/* Nút in theo khổ mặc định */}
      <Button
        variant={variant}
        size={size}
        disabled={isPrinting}
        onClick={handlePrintDefault}
        className={`${heightClass} rounded-r-none border-r-0 inline-flex items-center gap-1.5 whitespace-nowrap leading-none`}
      >
        <Icon name="printer" size={14} />
        <span>
          {isPrinting
            ? 'Đang in...'
            : hasBatch && effectiveBatchOrders
            ? `In phiếu gộp (${effectiveBatchOrders.length} máy)`
            : buttonText}
        </span>{' '}
        <span className="text-[10px] uppercase font-mono px-1.5 py-[2px] bg-[#e9f4ef] text-[#176b51] border border-[#cde4d8] rounded font-bold leading-none">
          {currentFormat.toUpperCase()}
        </span>
      </Button>

      {/* Nút mũi tên mở dropdown */}
      <button
        type="button"
        disabled={isPrinting}
        onClick={() => setDropdownOpen((prev) => !prev)}
        className={`px-1.5 ${heightClass} flex items-center justify-center border rounded-r-[8px] transition-colors cursor-pointer ${
          variant === 'primary'
            ? 'bg-[#176b58] text-white hover:bg-[#125848] border-[#176b58] border-l-white/20'
            : variant === 'outline'
            ? 'bg-transparent text-[#176b58] hover:bg-[#f0f8f4] border-[#b8d0c5]'
            : 'bg-white text-[#1c302b] hover:bg-[#f2f6f4] border-[#d8e2dc]'
        }`}
        title="Tùy chọn khổ in"
      >
        <Icon
          name="chevronDown"
          size={13}
          className={`transition-transform duration-150 ${
            direction === 'up'
              ? dropdownOpen ? '' : 'rotate-180'
              : dropdownOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Menu dropdown */}
      {dropdownOpen && (
        <div
          className={`absolute ${
            direction === 'up' ? 'left-0 bottom-full mb-1.5' : 'right-0 top-full mt-1.5'
          } w-64 bg-white rounded-[10px] shadow-lg border border-[#e2e9e5] p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100`}
        >
          <div className="text-[10px] font-bold text-[#83958c] uppercase px-2 py-1 tracking-wider">
            Chọn khổ in ngay
          </div>
          <button
            type="button"
            onClick={() => handlePrintSpecific('k80')}
            className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs hover:bg-[#f0f7f3] text-[#1c302b] flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Icon name="printer" size={14} className="text-[#176b58]" />
              <span>In nhiệt cuộn K80 (80mm)</span>
            </span>
            {currentFormat === 'k80' && (
              <span className="text-[9px] text-[#176b58] font-bold bg-[#eaf4ef] px-1.5 py-0.5 rounded">Mặc định</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => handlePrintSpecific('a4')}
            className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs hover:bg-[#f0f7f3] text-[#1c302b] flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Icon name="receipt" size={14} className="text-[#556960]" />
              <span>In A4 (2 liên đối soát)</span>
            </span>
            {currentFormat === 'a4' && (
              <span className="text-[9px] text-[#176b58] font-bold bg-[#eaf4ef] px-1.5 py-0.5 rounded">Mặc định</span>
            )}
          </button>

          {hasBatch && effectiveBatchOrders && (
            <>
              <div className="border-t border-[#eef3f0] my-1" />
              <div className="text-[10px] font-bold text-[#176b58] uppercase px-2 py-1 tracking-wider flex items-center justify-between">
                <span>Đợt tiếp nhận ({effectiveBatchOrders.length} máy)</span>
                {order.intake_batch_code && (
                  <span className="font-mono text-[9px] bg-[#eaf4ef] px-1 rounded text-[#176b58]">
                    {order.intake_batch_code}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="print-batch-combined-btn"
                onClick={() => {
                  setDropdownOpen(false);
                  onPrint(effectiveBatchOrders, currentFormat);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs bg-[#eaf4ef] hover:bg-[#deede4] text-[#176b58] font-bold flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Icon name="package" size={14} />
                  <span>In bill gộp ({effectiveBatchOrders.length} thiết bị)</span>
                </span>
                <span className="text-[9px] uppercase font-mono font-bold bg-[#176b58] text-white px-1.5 py-0.5 rounded">
                  {currentFormat}
                </span>
              </button>
              <button
                type="button"
                data-testid="print-single-device-only-btn"
                onClick={() => {
                  setDropdownOpen(false);
                  onPrint(order, currentFormat);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs hover:bg-[#f0f7f3] text-[#4a5c54] font-medium flex items-center justify-between transition-colors cursor-pointer mt-0.5"
              >
                <span className="flex items-center gap-1.5">
                  <Icon name="receipt" size={14} className="text-[#556960]" />
                  <span>{`In riêng phiếu máy này (${order.id})`}</span>
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setDropdownOpen(false);
              if (typeof window !== 'undefined') {
                window.open(`/print/${order.id}`, '_blank');
              }
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs text-[#1c302b] hover:bg-[#f0f7f3] flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Icon name="search" size={14} className="text-[#556960]" />
              <span>Xem trước mẫu in</span>
            </span>
            <span className="text-[10px] text-[#6e7f77]">↗</span>
          </button>

          <div className="border-t border-[#eef3f0] my-1" />

          <button
            type="button"
            onClick={() => {
              setDropdownOpen(false);
              setConfigModalOpen(true);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs text-[#5c6e66] hover:bg-[#f2f5f3] flex items-center gap-1.5"
          >
            <Icon name="wrench" size={14} className="text-[#556960]" />
            <span>Cài đặt khổ in mặc định...</span>
          </button>

          <a
            href="/branding"
            onClick={() => setDropdownOpen(false)}
            className="w-full text-left px-2.5 py-1.5 rounded-[6px] text-xs text-[#5c6e66] hover:bg-[#f2f5f3] flex items-center justify-between no-underline"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Icon name="edit" size={14} className="text-[#556960]" />
              <span>Thiết lập Logo cửa hàng</span>
            </span>
            <span className="text-[10px] text-[#6e7f77]">↗</span>
          </a>
        </div>
      )}

      {/* Modal cấu hình khổ mặc định */}
      <PrintFormatModal
        isOpen={configModalOpen}
        onClose={() => setConfigModalOpen(false)}
        onSelectFormat={(f) => setCurrentFormat(f)}
      />
    </div>
  );
};
