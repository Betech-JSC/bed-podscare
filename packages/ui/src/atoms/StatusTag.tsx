import React from 'react';
import type { OrderStatusType } from '@podscare/types';

export interface StatusTagProps {
  label: string;
  type?: OrderStatusType;
  className?: string;
  showDot?: boolean;
}

const statusColorMap: Record<OrderStatusType, string> = {
  wait: 'text-[#8c5a12] bg-[#faf3e7]',
  progress: 'text-[#2d5c86] bg-[#edf4f8]',
  ready: 'text-[#186346] bg-[#eaf5ef]',
  danger: 'text-[#9e3e36] bg-[#fbefed]',
  new: 'text-[#5c507b] bg-[#f2eff8]',
  gray: 'text-[#525f59] bg-[#f0f3f1]',
};

export const StatusTag: React.FC<StatusTagProps> = ({
  label,
  type = 'wait',
  className = '',
  showDot = true,
}) => {
  const colorClass = statusColorMap[type] || statusColorMap.gray;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[20px] text-xs font-semibold tracking-wide ${colorClass} ${className}`}
    >
      {showDot && <span className="w-1.5 h-1.5 rounded-full bg-current flex-none" />}
      <span>{label}</span>
    </span>
  );
};
