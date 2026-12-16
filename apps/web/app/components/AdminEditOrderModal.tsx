'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  Button,
  Input,
  CurrencyInput,
  Textarea,
  useToast,
  Icon,
  sanitizeInputLive,
  sanitizeSearchQuery,
  normalizePhoneForStorage,
} from '@podscare/ui';
import type { RepairOrder } from '@podscare/types';
import { repairService, userService, type UserRecord } from '@podscare/api-client';
import { usePodsCare } from '../providers';
import { normalizeStatusCode } from '../repairs/fsm';

export interface AdminEditOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: RepairOrder;
  isDetailLoading?: boolean;
  isDetailReady?: boolean;
  detailError?: string | null;
  onRetryDetail?: () => void;
  onSuccess?: (updatedOrder: RepairOrder) => void;
}

export const AdminEditOrderModal: React.FC<AdminEditOrderModalProps> = ({
  isOpen,
  onClose,
  order,
  isDetailLoading = false,
  isDetailReady = true,
  detailError = null,
  onRetryDetail,
  onSuccess,
}) => {
  const { toast } = useToast();
  const { branches, ensureBranches } = usePodsCare();

  const [customerName, setCustomerName] = useState(order.name || '');
  const [customerPhone, setCustomerPhone] = useState(order.phone || '');
  const [serialNumber, setSerialNumber] = useState(order.serial === 'Chưa cập nhật' ? '' : order.serial || '');
  const [issueDescription, setIssueDescription] = useState(order.issue || '');
  const [accessories, setAccessories] = useState(order.accessories === 'Không gửi kèm' ? '' : order.accessories || '');
  const [appearanceNotes, setAppearanceNotes] = useState(order.appearance || '');
  const [orderType, setOrderType] = useState<'in_store' | 'cod'>((order.order_type as any) || (order.orderType as any) || 'in_store');
  const [shippingAddress, setShippingAddress] = useState(
    order.shipping_address || (order as any).shippingAddress || ''
  );
  const normalizeVndPrice = (raw: unknown): number => {
    const val = Number(raw) || 0;
    if (val <= 1) return 0;
    const rounded = Math.round(val);
    if (rounded >= 500 && rounded % 1000 !== 0) return Math.round(rounded / 1000) * 1000;
    return rounded;
  };

  const [totalPrice, setTotalPrice] = useState<number | string>(
    normalizeVndPrice(order.total_price !== undefined ? order.total_price : order.price || 0)
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string | number>(
    (order as any).branch_id || (order as any).branchId || 1
  );
  const [selectedTechId, setSelectedTechId] = useState<string>(
    (order as any).technician_id ? String((order as any).technician_id) : ''
  );
  const [warrantyDays, setWarrantyDays] = useState<number | string>(
    (order as any).warranty_terms_days || 90
  );
  const isOrderCompleted = normalizeStatusCode(order.status) === 'completed';

  const [technicians, setTechnicians] = useState<UserRecord[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const initializedOrderIdRef = useRef<string | null>(null);
  const canSubmit = !isSubmitting && !isDetailLoading && isDetailReady && !detailError;

  // Reset initialization marker when modal closes
  useEffect(() => {
    if (!isOpen) {
      initializedOrderIdRef.current = null;
      setErrorMsg('');
    }
  }, [isOpen]);

  // Initialize form state once per hydrated order.id so background query refetches do not overwrite user input mid-edit
  useEffect(() => {
    if (!isOpen || !order || isDetailLoading || !isDetailReady || detailError) return;
    const currentOrderId = String(order.id);
    if (initializedOrderIdRef.current === currentOrderId) return;
    initializedOrderIdRef.current = currentOrderId;

    setCustomerName(order.name || '');
    setCustomerPhone(order.phone || '');
    setSerialNumber(order.serial === 'Chưa cập nhật' ? '' : order.serial || '');
    setIssueDescription(order.issue || '');
    setAccessories(order.accessories === 'Không gửi kèm' ? '' : order.accessories || '');
    setAppearanceNotes(order.appearance || '');
    setOrderType((order.order_type as any) || (order.orderType as any) || 'in_store');
    setShippingAddress(order.shipping_address || (order as any).shippingAddress || '');
    setTotalPrice(normalizeVndPrice(order.total_price !== undefined ? order.total_price : order.price || 0));
    setSelectedBranchId((order as any).branch_id || (order as any).branchId || 1);
    setSelectedTechId((order as any).technician_id ? String((order as any).technician_id) : '');
    setWarrantyDays((order as any).warranty_terms_days || 90);
  }, [isOpen, order, isDetailLoading, isDetailReady, detailError]);

  // Load technicians & branches list only when modal is open via lightweight options / dedup catalog
  useEffect(() => {
    if (!isOpen) return;
    void ensureBranches();
    let active = true;
    userService
      .getOptions({ role: 'technician', is_active: true, limit: 200 })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.data?.data)
          ? res.data.data
          : Array.isArray(res?.data)
          ? res.data
          : [];
        setTechnicians(list);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen, ensureBranches]);

  const handleSave = async () => {
    if (isDetailLoading || !isDetailReady || Boolean(detailError)) {
      return;
    }
    const cleanCustomerName = sanitizeSearchQuery(customerName);
    const normalizedCustomerPhone = normalizePhoneForStorage(customerPhone);

    if (!cleanCustomerName) {
      setErrorMsg('Vui lòng nhập họ tên khách hàng.');
      return;
    }
    if (!issueDescription.trim()) {
      setErrorMsg('Vui lòng nhập mô tả lỗi thiết bị.');
      return;
    }

    const priceNum = typeof totalPrice === 'number' ? totalPrice : Number(totalPrice) || 0;
    const warrantyNum = typeof warrantyDays === 'number' ? warrantyDays : Number(warrantyDays) || 0;

    setIsSubmitting(true);
    setErrorMsg('');

    try {
      const payload: Record<string, any> = {
        customer_name: cleanCustomerName,
        customer_phone: normalizedCustomerPhone,
        serial_number: serialNumber.trim() || null,
        issue_description: issueDescription.trim(),
        accessories: accessories.trim() || null,
        appearance_notes: appearanceNotes.trim() || null,
        order_type: orderType,
        shipping_address: orderType === 'cod' ? (shippingAddress.trim() || null) : null,
        total_price: priceNum,
        branch_id: selectedBranchId,
        technician_id: selectedTechId ? Number(selectedTechId) : null,
        warranty_terms_days: warrantyNum,
      };

      await repairService.adminUpdate(order.id, payload);

      toast(`Admin đã cập nhật toàn diện thông tin đơn ${order.id}!`, 'success');

      const updatedOrder: RepairOrder = {
        ...order,
        name: cleanCustomerName,
        phone: normalizedCustomerPhone,
        serial: serialNumber.trim() || 'Chưa cập nhật',
        issue: issueDescription.trim(),
        accessories: accessories.trim() || 'Không gửi kèm',
        appearance: appearanceNotes.trim() || 'Không ghi chú',
        order_type: orderType,
        orderType: orderType,
        shipping_address: orderType === 'cod' ? (shippingAddress.trim() || null) : null,
        shippingAddress: orderType === 'cod' ? (shippingAddress.trim() || null) : null,
        price: priceNum,
        total_price: priceNum,
        technician_id: selectedTechId ? Number(selectedTechId) : null,
        tech: technicians.find((t) => String(t.id) === selectedTechId)?.name || order.tech,
      };

      if (onSuccess) {
        onSuccess(updatedOrder);
      }
      onClose();
    } catch (err: any) {
      console.error('Admin update failed:', err);
      const msg = err?.response?.data?.message || err?.message || 'Không thể lưu thay đổi đơn hàng.';
      setErrorMsg(msg);
      toast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="lg"
      eyebrow="QUẢN TRỊ VIÊN CỬA HÀNG · FULL CRUD"
      title={`Chỉnh sửa toàn diện đơn · ${order.id}`}
      subtitle="Chỉ dành cho Store Admin & Super Admin. Mọi thay đổi đều được ghi vết Audit Log."
      footer={
        <div className="flex items-center justify-between w-full">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Hủy bỏ
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!canSubmit}
            onClick={handleSave}
            className="bg-[#176b58] hover:bg-[#125848] text-white font-bold"
          >
            {isDetailLoading
              ? 'Đang tải chi tiết...'
              : isSubmitting
              ? 'Đang lưu...'
              : 'Lưu thay đổi thông tin đơn'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {(isDetailLoading || (!isDetailReady && !detailError)) && (
          <div className="p-3 bg-[#f2f7f5] border border-[#c8ddd4] rounded-[8px] text-xs text-[#176b58] font-medium flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 border-2 border-[#176b58] border-t-transparent rounded-full animate-spin flex-shrink-0" />
            <span>Đang tải đầy đủ chi tiết đơn hàng để tránh mất dữ liệu khi lưu...</span>
          </div>
        )}

        {detailError && (
          <div className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-[8px] text-xs text-[#b91c1c] font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Icon name="alert" size={14} />
              <span>{detailError}</span>
            </div>
            {onRetryDetail && (
              <Button variant="ghost" size="sm" onClick={onRetryDetail}>
                Thử lại
              </Button>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-[8px] text-xs text-[#b91c1c] font-medium flex items-center gap-1.5">
            <Icon name="alert" size={14} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Phân loại đơn: Tại quầy vs COD */}
        <div className="p-3.5 bg-[#f7faf8] rounded-[10px] border border-[#d8e6de] space-y-2">
          <label className="block text-xs font-bold text-[#176b58] uppercase tracking-wide">
            Kênh tiếp nhận / Phân loại đơn <span className="text-red-500">*</span>:
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              onClick={() => setOrderType('in_store')}
              className={`p-3 rounded-[8px] border-2 cursor-pointer transition-all flex items-center gap-2.5 ${
                orderType === 'in_store'
                  ? 'border-[#176b58] bg-[#eaf4ef] shadow-card'
                  : 'border-[#e0e8e4] bg-white hover:bg-[#fbfcfb]'
              }`}
            >
              <input
                type="radio"
                name="admin_order_type"
                value="in_store"
                checked={orderType === 'in_store'}
                onChange={() => setOrderType('in_store')}
                className="text-[#176b58] focus:ring-[#176b58]"
              />
              <div>
                <span className="font-bold text-xs text-[#1c302b] flex items-center gap-1">
                  <Icon name="building" size={13} className="text-[#176b58]" />
                  <span>Khách tại cửa hàng</span>
                </span>
                <span className="text-[11px] text-[#6b7c74]">Khách mang máy đến quầy</span>
              </div>
            </div>

            <div
              onClick={() => setOrderType('cod')}
              className={`p-3 rounded-[8px] border-2 cursor-pointer transition-all flex items-center gap-2.5 ${
                orderType === 'cod'
                  ? 'border-[#d97706] bg-[#fef3c7] shadow-card'
                  : 'border-[#e0e8e4] bg-white hover:bg-[#fbfcfb]'
              }`}
            >
              <input
                type="radio"
                name="admin_order_type"
                value="cod"
                checked={orderType === 'cod'}
                onChange={() => setOrderType('cod')}
                className="text-[#d97706] focus:ring-[#d97706]"
              />
              <div>
                <span className="font-bold text-xs text-[#92400e] flex items-center gap-1">
                  <Icon name="truck" size={13} className="text-[#92400e]" />
                  <span>Đơn COD (Khách tỉnh)</span>
                </span>
                <span className="text-[11px] text-[#b45309]">Gửi bưu điện, chuyển phát nhanh</span>
              </div>
            </div>
          </div>

          {orderType === 'cod' && (
            <div className="pt-2 border-t border-[#fde68a]">
              <label className="block text-xs font-bold text-[#92400e] mb-1">
                <span>Địa chỉ giao hàng COD (Khách tỉnh):</span>
              </label>
              <Input
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Ví dụ: Số 12 ngõ 45 đường Giải Phóng, P. Đồng Tâm, Q. Hai Bà Trưng, Hà Nội..."
                data-testid="admin-shipping-address-input"
              />
            </div>
          )}
        </div>

        {/* Thông tin khách hàng */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Tên khách hàng <span className="text-red-500">*</span>:
            </label>
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(sanitizeInputLive(e.target.value))}
              placeholder="Nguyễn Văn A..."
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Số điện thoại:
            </label>
            <Input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(sanitizeInputLive(e.target.value))}
              placeholder="090..."
            />
          </div>
        </div>

        {/* Thiết bị & Serial */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Dòng thiết bị:
            </label>
            <Input
              value={order.device}
              disabled
              className="bg-[#f5f7f6] text-[#6b7c74] cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Số Serial / Model:
            </label>
            <Input
              value={serialNumber}
              onChange={(e) => setSerialNumber(e.target.value)}
              placeholder="Nhập số serial nếu có..."
            />
          </div>
        </div>

        {/* Chi phí & Chi nhánh & Kỹ thuật viên */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <CurrencyInput
              label="Tổng chi phí sửa chữa (VNĐ) *"
              value={totalPrice}
              onChangeValue={(val) => setTotalPrice(val)}
              disabled={isOrderCompleted}
            />
            {isOrderCompleted && (
              <p className="mt-1 text-[11px] text-[#b45309] font-medium flex items-center gap-1">
                <Icon name="lock" size={12} className="flex-shrink-0" />
                <span>Đơn hàng đã hoàn tất, giá tiền đã được khóa cố định để bảo toàn sổ quỹ.</span>
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Chi nhánh tiếp nhận:
            </label>
            <select
              value={String(selectedBranchId)}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="w-full h-10 border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#1c302b] bg-white font-medium outline-none focus:border-[#75a994]"
            >
              {branches
                .filter((b) => b.id !== 'all')
                .map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} ({b.code})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Kỹ thuật viên phụ trách:
            </label>
            <select
              value={selectedTechId}
              onChange={(e) => setSelectedTechId(e.target.value)}
              className="w-full h-10 border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#1c302b] bg-white font-medium outline-none focus:border-[#75a994]"
            >
              <option value="">Chưa phân công</option>
              {technicians.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.name} ({t.phone || 'KTV'})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Mô tả lỗi & Phụ kiện */}
        <div>
          <label className="block text-xs font-bold text-[#2d3d35] mb-1">
            Mô tả lỗi tiếp nhận <span className="text-red-500">*</span>:
          </label>
          <Textarea
            rows={2}
            value={issueDescription}
            onChange={(e) => setIssueDescription(e.target.value)}
            placeholder="Mô tả lỗi thiết bị..."
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Phụ kiện gửi kèm:
            </label>
            <Input
              value={accessories}
              onChange={(e) => setAccessories(e.target.value)}
              placeholder="VD: Hộp sạc, tips tai size M, dây cáp..."
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#2d3d35] mb-1">
              Thời hạn bảo hành (ngày):
            </label>
            <Input
              type="number"
              value={warrantyDays}
              onChange={(e) => setWarrantyDays(e.target.value)}
              placeholder="90"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#2d3d35] mb-1">
            Ghi chú ngoại hình / hiện trạng tiếp nhận:
          </label>
          <Input
            value={appearanceNotes}
            onChange={(e) => setAppearanceNotes(e.target.value)}
            placeholder="VD: Trầy xước nhẹ nắp lưng, móp góc cấn nhẹ..."
          />
        </div>
      </div>
    </Modal>
  );
};
