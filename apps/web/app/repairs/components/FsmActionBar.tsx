'use client';

import React from 'react';
import { Button } from '@podscare/ui';
import type { RepairOrder } from '@podscare/types';
import {
  normalizeStatusCode,
  getQuickActionsForStatus,
} from '../fsm';

export interface FsmActionBarProps {
  order: RepairOrder;
  role?: string;
  isTransitioning: boolean;
  onUpdateStatus: (nextStatus: string, nextType: any, targetStatus?: string) => void;
  onQuickTechComplete?: (order: RepairOrder) => void;
  onQuickCheckout: () => void;
  onOpenQc: (orderId: string) => void;
  onReturnOrder?: (order: RepairOrder) => void;
}

/**
 * Pure workflow state transition bar inside the Order Detail Modal.
 * Note: Primary completion (formerly repairs-quick-tech-complete-btn, now anchored at
 * repairs-modal-tech-complete-btn), checkout (cskh-checkout-btn), and return/restock
 * (return-order-restock-btn) live exclusively in the sticky modal footer to prevent
 * duplicate controls while staying reachable after scrolling BOM/checklist.
 */
export const FsmActionBar: React.FC<FsmActionBarProps> = ({
  order,
  role,
  isTransitioning,
  onUpdateStatus,
  onQuickCheckout,
  onOpenQc,
}) => {
  const currentStatusCode = normalizeStatusCode(order.status);
  const isWaitingQc = currentStatusCode === 'waiting_qc';
  const actions = getQuickActionsForStatus(currentStatusCode, role as any);
  const isCheckoutEligibleStatus = ['ready_for_return', 'waiting_pickup', 'in_repair', 'waiting_qc'].includes(
    currentStatusCode
  );

  const orderTotal = Number(order.total_price ?? order.price ?? 0) || 0;
  const orderDiscount = Number(order.discount_amount ?? 0) || 0;
  const effectiveTotal = Math.max(0, orderTotal - orderDiscount);
  const paidSum = Array.isArray(order.payments)
    ? order.payments
        .filter((p: any) => p?.status === 'paid')
        .reduce((s: number, p: any) => s + (Number(p?.amount) || 0), 0)
    : Number(order.paid_amount ?? order.paidAmount ?? 0) || 0;
  const hasUnpaidBalance = effectiveTotal > 0 && paidSum < effectiveTotal;
  const shouldRedirectCompletedToCheckout = isCheckoutEligibleStatus && hasUnpaidBalance;

  return (
    <div className="space-y-2.5 pt-1 pb-3 border-b border-[#e9eeeb]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[#81908a] font-bold">Chuyển trạng thái nhanh:</span>
        {actions.length === 0 ? (
          <span className="text-xs text-[#81908a] italic">
            {currentStatusCode === 'completed'
              ? 'Đơn hàng đã hoàn tất vòng đời'
              : currentStatusCode === 'cancelled'
              ? 'Đơn hàng đã hủy / hoàn trả'
              : 'Không có bước chuyển trạng thái tiếp theo'}
          </span>
        ) : (
          actions.map((act) => (
            <Button
              key={act.targetStatus}
              variant={act.variant || 'secondary'}
              size="sm"
              icon={act.icon}
              disabled={isTransitioning}
              onClick={() => {
                if ((act.targetStatus === 'completed' && hasUnpaidBalance) || (act.targetStatus === 'completed' && shouldRedirectCompletedToCheckout)) {
                  onQuickCheckout();
                  return;
                }
                onUpdateStatus(act.label, act.statusType, act.targetStatus);
              }}
            >
              {act.label}
            </Button>
          ))
        )}

        {/* Nút phụ điều hướng kiểm định QC khi đơn ở trạng thái Chờ QC */}
        {isWaitingQc && (
          <Button
            variant="outline"
            size="sm"
            icon="arrow"
            onClick={() => onOpenQc(order.id)}
            className="text-[#176b51] font-semibold border-[#b8d9cb] hover:bg-[#e9f4ef]"
          >
            Mở phiếu kiểm định QC ↗
          </Button>
        )}
      </div>

      {/* Thông báo nghiệp vụ chuyên biệt cho trạng thái Chờ QC */}
      {isWaitingQc && (
        <div className="flex items-center gap-2 p-2.5 rounded-[8px] bg-[#e9f4ef] border border-[#cde4d8] text-xs text-[#176b51]">
          <span className="w-2 h-2 rounded-full bg-[#176b51] flex-none" />
          <span>
            <strong>Lưu ý QC:</strong> Đơn hàng đang chờ kiểm định chất lượng. Nhân sự có thể bấm <strong>&ldquo;Sẵn sàng trả&rdquo;</strong> để xác nhận đạt chuẩn nhanh hoặc mở phiếu kiểm định QC chi tiết để đánh giá từng tiêu chí.
          </span>
        </div>
      )}
    </div>
  );
};
