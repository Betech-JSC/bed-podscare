import React, { useEffect, useRef } from 'react';
import { Icon } from '../atoms/Icons';
import { sanitizeInputText } from '../utils/text';

export interface TopbarProps {
  crumbName: string;
  onOpenMobileMenu?: () => void;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  onSearchSubmit?: (val: string) => void;
  showSearch?: boolean;
  onOpenNotifications?: () => void;
  hasUnreadNotification?: boolean;
  unreadCount?: number;
  isNotificationOpen?: boolean;
  notificationSlot?: React.ReactNode;
  planBadgeSlot?: React.ReactNode;
  shiftSlot?: React.ReactNode;
}

export const Topbar: React.FC<TopbarProps> = ({
  crumbName,
  onOpenMobileMenu,
  searchValue = '',
  onSearchChange,
  onSearchSubmit,
  showSearch = true,
  onOpenNotifications,
  hasUnreadNotification = false,
  unreadCount,
  isNotificationOpen = false,
  notificationSlot,
  planBadgeSlot,
  shiftSlot,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!showSearch || typeof window === 'undefined') return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showSearch]);

  const todayFormatted = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());

  return (
    <header className="h-16 bg-white border-b border-[#e5ece8] sticky top-0 z-30 px-3 sm:px-4 md:px-6 xl:px-8 flex items-center justify-between gap-2 sm:gap-3">
      {/* Left: Mobile Toggle & Breadcrumbs */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden w-9 h-9 rounded-[8px] text-[#5c6b65] hover:bg-[#f1f4f2] grid place-items-center shrink-0"
            aria-label="Mở menu"
          >
            <Icon name="menu" size={20} />
          </button>
        )}
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs md:text-sm text-[#5c6b65] min-w-0">
          <span className="hidden sm:inline whitespace-nowrap shrink-0">FIXO OS</span>
          <i className="hidden sm:inline not-italic text-[#c2cbc6] shrink-0">/</i>
          <b className="text-[#20332d] font-semibold truncate whitespace-nowrap">{crumbName}</b>
        </div>
      </div>

      {/* Right: Shift Widget, Plan Badge, Search, Notifications, Date */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {shiftSlot}
        {planBadgeSlot}

        {/* Global Search with ⌘K */}
        {showSearch && (
          <div className="w-[180px] lg:w-[210px] xl:w-[250px] h-9 border border-[#e4eae6] rounded-[8px] hidden md:flex items-center px-3 gap-2 text-[#5c6b65] bg-white focus-within:border-[#75a994] focus-within:ring-2 focus-within:ring-[#176b58]/10 transition-all shrink-0">
            <Icon name="search" size={16} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchValue}
              onChange={(e) => onSearchChange?.(sanitizeInputText(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSearchSubmit?.(sanitizeInputText(e.currentTarget.value));
                }
              }}
              placeholder="Tìm mã đơn, khách..."
              className="w-full min-w-0 text-sm outline-none bg-transparent text-[#1c302b] placeholder:text-[#75857e]"
            />
            <kbd className="text-[11px] font-sans border border-[#e6ebe8] rounded px-1.5 py-0.5 text-[#5c6b65] flex-none whitespace-nowrap">
              ⌘K
            </kbd>
          </div>
        )}

        {/* Notification Icon with Dot / Count & Popover Slot */}
        <div className="relative shrink-0">
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className={`relative w-9 h-9 rounded-[8px] transition-colors grid place-items-center ${
                isNotificationOpen
                  ? 'bg-[#e7f3ee] text-[#176b51]'
                  : 'text-[#5c6b65] hover:bg-[#f1f4f2]'
              }`}
              aria-label="Thông báo"
              aria-expanded={isNotificationOpen}
            >
              <Icon name="bell" size={19} />
              {typeof unreadCount === 'number' && unreadCount > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#bc5b52] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white leading-none shadow-sm">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              ) : hasUnreadNotification ? (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#bc5b52] border border-white" />
              ) : null}
            </button>
          )}
          {notificationSlot}
        </div>

        <div className="h-5 border-l border-[#e5ece8] hidden xl:block shrink-0" />

        {/* Date Display */}
        <div className="text-xs tracking-[0.4px] text-[#5c6b65] font-semibold hidden xl:block whitespace-nowrap shrink-0 tabular-nums">
          {todayFormatted}
        </div>
      </div>
    </header>
  );
};
