'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  AppSidebar,
  rolePermissions,
  Topbar,
  NotificationPopover,
  type NotificationItem,
  Avatar,
  Button,
  Icon,
  Modal,
  useToast,
  sanitizeInputLive,
  sanitizeSearchQuery,
} from '@podscare/ui';
import type { UserProfile } from '@podscare/types';
import { repairService } from '@podscare/api-client';
import { usePodsCare, useNotifications } from '../providers';
import { ShiftControlWidget } from './ShiftControlWidget';
import { HelpCenterModal } from './help-center/HelpCenterModal';
import { OnboardingTourModal } from './onboarding/OnboardingTourModal';
import {
  ONBOARDING_UPDATED_EVENT,
  getOnboardingState,
  resetOnboardingTour,
  shouldAutoOpenOnboarding,
} from './onboarding/onboardingStorage';
import {
  normalizeOnboardingRole,
  resolveOnboardingTenantId,
} from './onboarding/types';
import { CURRENT_APP_VERSION } from '../changelog/changelogData';

export interface AppShellProps {
  children: React.ReactNode;
  crumbName?: string;
}

interface LogoutConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  user: UserProfile | null;
  branchName: string;
  loading: boolean;
}

const LogoutConfirmModal: React.FC<LogoutConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  user,
  branchName,
  loading,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={loading ? () => {} : onClose}
      title="Kết thúc ca làm việc"
      eyebrow="Xác thực phiên"
      maxWidth="sm"
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            variant="secondary"
            size="md"
            disabled={loading}
            onClick={onClose}
            className="text-sm font-semibold"
          >
            Hủy bỏ
          </Button>

          <Button
            variant="danger"
            size="md"
            loading={loading}
            onClick={onConfirm}
            className="text-sm font-semibold"
          >
            {loading ? 'Đang kết thúc ca làm việc...' : 'Xác nhận đăng xuất'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* User Card */}
        <div className="p-4 rounded-[12px] bg-[#f7f9f8] border border-[#e5ece8] flex items-center gap-3.5">
          <Avatar
            initials={user?.initials || 'NV'}
            variant="dark"
            size="lg"
            className="shadow-sm"
          />
          <div className="min-w-0 flex-1">
            <b className="text-base text-[#1c302b] font-bold block truncate">
              {user?.name || 'Nhân viên'}
            </b>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-[#6e7f77]">
              <span className="font-semibold text-[#176b58] bg-[#eaf4ef] px-2 py-0.5 rounded-[5px] border border-[#cde2d6]">
                {user?.roleLabel || user?.role || 'Nhân sự'}
              </span>
              <span>·</span>
              <span className="truncate">{branchName}</span>
            </div>
          </div>
        </div>

        {/* Warning Banner */}
        <div className="p-3.5 rounded-[10px] bg-[#fbefed] border border-[#f5c7c2] flex items-start gap-2.5 text-xs text-[#bc5b52] leading-relaxed">
          <Icon name="alert" size={18} className="shrink-0 mt-0.5" />
          <span>
            Bạn có chắc chắn muốn kết thúc ca làm việc? Mọi dữ liệu thao tác chưa lưu sẽ bị mất và phiên làm việc sẽ được thu hồi an toàn khỏi hệ thống.
          </span>
        </div>
      </div>
    </Modal>
  );
};

export const AppShell: React.FC<AppShellProps> = ({ children, crumbName = 'Tổng quan' }) => {
  const router = useRouter();
  const pathname = usePathname();
  const {
    currentUser,
    tenantBranding,
    branch,
    branchId,
    setBranch,
    branches,
    ensureBranches,
    isAuthenticated,
    isLoadingAuth,
    logout,
  } = usePodsCare();
  const { toast } = useToast();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchVal, setSearchVal] = useState('');
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [hasUnreadChangelog, setHasUnreadChangelog] = useState(false);

  // Đảm bảo Sidebar Branch Switcher luôn có đủ danh sách chi nhánh cho admin trên mọi trang sau login sạch
  useEffect(() => {
    if (!isLoadingAuth && isAuthenticated && currentUser?.role === 'admin') {
      void ensureBranches();
    }
  }, [isLoadingAuth, isAuthenticated, currentUser?.role, ensureBranches]);

  // Tự động kích hoạt Onboarding Tour cho 5 vai trò cấp cửa hàng khi chưa hoàn thành/chưa bỏ qua (loại trừ hoàn toàn super_admin)
  useEffect(() => {
    if (!isLoadingAuth && isAuthenticated && currentUser) {
      const storeRole = normalizeOnboardingRole(currentUser.role);
      if (storeRole && shouldAutoOpenOnboarding(currentUser)) {
        setOnboardingModalOpen(true);
      } else {
        setOnboardingModalOpen(false);
      }
    }
  }, [isLoadingAuth, isAuthenticated, currentUser]);

  // Theo dõi trạng thái đã xem phiên bản Changelog mới nhất (CURRENT_APP_VERSION)
  useEffect(() => {
    if (isLoadingAuth || !isAuthenticated || !currentUser) {
      return undefined;
    }

    const syncChangelogBadge = () => {
      const tenantId = resolveOnboardingTenantId(currentUser);
      const state = getOnboardingState(tenantId, currentUser.id);
      const seenVersion =
        state.lastSeenVersion ?? state.lastSeenChangelogVersion;
      setHasUnreadChangelog(seenVersion !== CURRENT_APP_VERSION);
    };

    syncChangelogBadge();

    if (typeof window !== 'undefined') {
      window.addEventListener(ONBOARDING_UPDATED_EVENT, syncChangelogBadge);
      window.addEventListener('storage', syncChangelogBadge);
      return () => {
        window.removeEventListener(ONBOARDING_UPDATED_EVENT, syncChangelogBadge);
        window.removeEventListener('storage', syncChangelogBadge);
      };
    }

    return undefined;
  }, [isLoadingAuth, isAuthenticated, currentUser, pathname]);

  const handleReplayOnboarding = () => {
    const tenantId = resolveOnboardingTenantId(currentUser);
    resetOnboardingTour(tenantId, currentUser?.id);
    setHelpModalOpen(false);
    setOnboardingModalOpen(true);
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlSearch = params.get('search') ?? params.get('q') ?? '';
      if (pathname === '/repairs') {
        setSearchVal(sanitizeInputLive(urlSearch));
      } else if (!urlSearch) {
        setSearchVal('');
      }
    }
  }, [pathname]);

  const handleTopbarSearchChange = (val: string) => {
    setSearchVal(sanitizeInputLive(val));
  };

  const handleTopbarSearchSubmit = (val: string) => {
    const cleanVal = sanitizeSearchQuery(val);
    setSearchVal(cleanVal);
    if (cleanVal) {
      router.push(`/repairs?search=${encodeURIComponent(cleanVal)}`);
    } else if (pathname === '/repairs') {
      router.push('/repairs');
    }
  };

  // Quản lý Notification Center Popover kết nối trực tiếp với NotificationProvider & Web Audio Chime
  const [notificationOpen, setNotificationOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    handleNotificationClick: handleContextNotificationClick,
  } = useNotifications();

  // Click-outside listener để đóng popover khi người dùng nhấp ra ngoài
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setNotificationOpen(false);
      }
    };

    if (notificationOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [notificationOpen]);

  // Theo dõi thông tin bản quyền SaaS và hạn dùng từ /auth/me (currentUser.tenant / tenantBranding), không gọi /saas/current toàn cục
  const subInfo = useMemo<{
    plan: string;
    daysRemaining: number | null;
    isExpired: boolean;
  } | null>(() => {
    if (!isAuthenticated || currentUser?.role === 'super_admin') {
      return null;
    }
    const tenant = (currentUser?.tenant || tenantBranding) as Record<string, any> | null | undefined;
    if (!tenant) {
      return null;
    }
    const plan = tenant.plan || 'pro';
    const days = tenant.days_remaining ?? 365;
    const expired =
      tenant.status === 'expired' ||
      tenant.status === 'suspended' ||
      (typeof days === 'number' && days <= 0);
    return {
      plan,
      daysRemaining: days,
      isExpired: expired,
    };
  }, [isAuthenticated, currentUser?.role, currentUser?.tenant, tenantBranding]);
  const isLoadingSub = isLoadingAuth;

  // Đếm badge sidebar nhẹ bằng 1 query GROUP BY (GET /api/v1/orders/sidebar-counts) thay vì đếm từ list orders toàn cục
  const { data: sidebarCountsRes } = useQuery({
    queryKey: ['orders-sidebar-counts', branchId, currentUser?.role],
    queryFn: () => repairService.getSidebarCounts({ branch_id: branchId }),
    enabled: isAuthenticated && currentUser?.role !== 'super_admin',
    staleTime: 30_000,
  });
  const sidebarCountsData = sidebarCountsRes?.data ?? sidebarCountsRes ?? null;

  // Auth & Role Guard: redirect if unauthenticated or accessing unauthorized portal
  useEffect(() => {
    if (!isLoadingAuth) {
      if (!isAuthenticated) {
        if (typeof document !== 'undefined') {
          document.cookie = 'podscare_session_token=; path=/; max-age=0; SameSite=Lax';
        }
        router.replace('/login');
      } else {
        const isPlatformRoute = pathname.startsWith('/platform');
        if (currentUser?.role === 'super_admin' && !isPlatformRoute) {
          router.replace('/platform');
          return;
        } else if (currentUser?.role !== 'super_admin' && isPlatformRoute) {
          router.replace('/dashboard');
          return;
        }

        // Full Role & Streamlined Route Guard for direct URL access
        const routeModuleMap: Record<string, string> = {
          '/dashboard': 'dashboard',
          '/repairs': 'repairs',
          '/customers': 'customers',
          '/timeline': 'timeline',
          '/tech': 'tech',
          '/qc': 'qc',
          '/warranty': 'warranty',
          '/branches': 'branches',
          '/branding': 'branding',
          '/users': 'users',
          '/payments': 'payments',
          '/shifts': 'shifts',
          '/subscription': 'subscription',
          '/kpi': 'kpi',
          '/audit': 'audit',
          '/quotes': 'quotes',
          '/inventory': 'inventory',
          '/shipments': 'shipments',
          '/partners': 'partners',
          '/devices': 'devices',
          '/suppliers': 'suppliers',
          '/outsource': 'outsource',
          '/analytics': 'analytics',
          '/settings': 'settings',
          '/pricing': 'pricing',
          '/super-admin': 'super-admin',
        };
        const hiddenRouteMap = routeModuleMap;

        const matchingPrefix = Object.keys(hiddenRouteMap).find(
          (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
        );

        if (matchingPrefix) {
          const moduleKey = hiddenRouteMap[matchingPrefix];
          const rawRole = (currentUser?.role || 'admin') as string;
          const normalizedRole: 'admin' | 'cskh' | 'tech' | 'qc' | 'inventory' | 'super_admin' =
            rawRole === 'super_admin'
              ? 'super_admin'
              : rawRole === 'technician' || rawRole === 'tech'
              ? 'tech'
              : rawRole === 'cskh'
              ? 'cskh'
              : rawRole === 'qc'
              ? 'qc'
              : rawRole === 'inventory'
              ? 'inventory'
              : 'admin';

          const allowedModules = rolePermissions[normalizedRole] || [];
          const hasAccess =
            allowedModules.includes(moduleKey) ||
            (moduleKey === 'suppliers' && allowedModules.includes('inventory'));
          if (!hasAccess) {
            toast('Tính năng này đã được tinh gọn hoặc bạn không có quyền truy cập.', 'error');
            const defaultRoute = normalizedRole === 'tech' ? '/tech' : '/dashboard';
            if (defaultRoute === '/tech') {
              router.replace('/tech');
            } else {
              router.replace('/dashboard');
            }
            return;
          }
        }
      }
    }
  }, [isLoadingAuth, isAuthenticated, currentUser?.role, pathname, router, toast]);

  const currentNav =
    pathname === '/dashboard' || pathname === '/'
      ? 'dashboard'
      : pathname;

  const handleNavigate = (page: string) => {
    const target = page.startsWith('/')
      ? page
      : page === 'dashboard'
      ? '/dashboard'
      : `/${page}`;
    router.push(target, { scroll: false });
  };

  const handleNotificationClick = (item: NotificationItem) => {
    setNotificationOpen(false);
    handleContextNotificationClick(item, router);
  };

  const handleLogoutConfirm = async () => {
    setLogoutLoading(true);
    try {
      await logout();
      setLogoutModalOpen(false);
      router.replace('/login');
    } finally {
      setLogoutLoading(false);
    }
  };

  const repairsCount = Number(sidebarCountsData?.repairs_count ?? sidebarCountsData?.open ?? 0);
  const qcCount = Number(sidebarCountsData?.qc_count ?? sidebarCountsData?.waiting_qc ?? 0);

  if (isLoadingAuth) {
    return (
      <div className="min-h-screen bg-[#f4f7f5] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-[3px] border-[#176b58]/20 border-t-[#176b58] animate-spin" />
          <span className="text-sm font-semibold text-[#516158]">Đang khởi tạo FIXO Repair OS...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#f7faf8] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-[3px] border-[#176b58] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-[#4a5e52]">Đang chuyển hướng đến trang đăng nhập...</p>
        </div>
      </div>
    );
  }

  const isPlatformArea = currentUser?.role === 'super_admin' || pathname.startsWith('/platform');

  return (
    <div className="min-h-screen bg-[#f4f7f5] text-[#1c302b]">
      {/* Sidebar with role filtering & auto group hide */}
      <AppSidebar
        currentPath={currentNav}
        onNavigate={handleNavigate}
        user={currentUser || undefined}
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        branchName={branch}
        selectedBranchId={branchId}
        branches={branches}
        onBranchChange={(b) => setBranch(b.name, b.id)}
        repairsCount={repairsCount}
        qcCount={qcCount}
        onHelpClick={
          currentUser?.role !== 'super_admin'
            ? () => setHelpModalOpen(true)
            : undefined
        }
        appVersion={CURRENT_APP_VERSION}
        hasUnreadChangelog={hasUnreadChangelog}
        onChangelogClick={() => handleNavigate('/changelog')}
        onLogout={() => setLogoutModalOpen(true)}
      />

      {/* Main Area */}
      <div className="lg:ml-[260px] min-h-screen flex flex-col">
        {/* Topbar với Notification Center Popover thả xuống */}
        <Topbar
          crumbName={crumbName}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          searchValue={searchVal}
          onSearchChange={handleTopbarSearchChange}
          onSearchSubmit={handleTopbarSearchSubmit}
          showSearch={!isPlatformArea}
          unreadCount={unreadCount}
          isNotificationOpen={notificationOpen}
          onOpenNotifications={() => setNotificationOpen((prev) => !prev)}
          shiftSlot={
            currentUser?.role === 'admin' || currentUser?.role === 'cskh' ? (
              <ShiftControlWidget />
            ) : undefined
          }
          planBadgeSlot={
            currentUser?.role !== 'super_admin' ? (
              isLoadingSub ? (
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-flex items-center h-6 w-14 rounded-full bg-[#f0f3f1] border border-[#e5ece8] animate-pulse shrink-0"
                />
              ) : subInfo ? (
                <button
                  type="button"
                  onClick={() => router.push('/subscription')}
                  title="Quản lý Gói cước & Bản quyền"
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all border cursor-pointer whitespace-nowrap shrink-0 ${
                    subInfo.isExpired
                      ? 'bg-[#fbefed] text-[#9e3e36] border-[#f5c7c2] hover:bg-[#f8deda]'
                      : subInfo.daysRemaining !== null &&
                        subInfo.daysRemaining !== undefined &&
                        subInfo.daysRemaining <= 3
                      ? 'bg-[#faf3e7] text-[#8c5a12] border-[#f4dfc2] hover:bg-[#f4ebd9]'
                      : subInfo.plan === 'pro'
                      ? 'bg-[#f2eff8] text-[#5c507b] border-[#ded7eb] hover:bg-[#e7e1f2]'
                      : subInfo.plan === 'standard'
                      ? 'bg-[#eaf4ef] text-[#176b58] border-[#cde3d6] hover:bg-[#d6ecdf]'
                      : 'bg-[#faf3e7] text-[#8c5a12] border-[#f4dfc2] hover:bg-[#f4ebd9]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      subInfo.isExpired
                        ? 'bg-[#ef4444]'
                        : subInfo.daysRemaining !== null &&
                          subInfo.daysRemaining !== undefined &&
                          subInfo.daysRemaining <= 3
                        ? 'bg-[#f59e0b] animate-pulse'
                        : subInfo.plan === 'pro'
                        ? 'bg-[#8b5cf6]'
                        : 'bg-[#10b981]'
                    }`}
                  />
                  <span>
                    {subInfo.isExpired
                      ? 'Hết hạn bản quyền'
                      : subInfo.plan === 'trial'
                      ? `Trial · Còn ${subInfo.daysRemaining ?? 90} ngày`
                      : subInfo.plan === 'pro'
                      ? 'Pro'
                      : typeof subInfo.daysRemaining === 'number'
                      ? `Standard · Còn ${subInfo.daysRemaining} ngày`
                      : 'Standard'}
                  </span>
                </button>
              ) : null
            ) : null
          }
          notificationSlot={
            <div ref={popoverRef}>
              <NotificationPopover
                isOpen={notificationOpen}
                onClose={() => setNotificationOpen(false)}
                notifications={notifications}
                onNotificationClick={handleNotificationClick}
                onMarkAllAsRead={markAllAsRead}
                onMarkAsRead={markAsRead}
                role={currentUser?.role}
                mode={currentUser?.role === 'super_admin' ? 'platform' : 'store'}
              />
            </div>
          }
        />

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 md:p-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Enterprise Logout Confirmation Modal (conditional mount) */}
      {logoutModalOpen && (
        <LogoutConfirmModal
          isOpen={logoutModalOpen}
          onClose={() => setLogoutModalOpen(false)}
          onConfirm={handleLogoutConfirm}
          user={currentUser}
          branchName={branch}
          loading={logoutLoading}
        />
      )}

      {/* In-App Role-Based Operations Help Center Modal (Store Roles Only, conditional mount) */}
      {currentUser?.role !== 'super_admin' && helpModalOpen && (
        <HelpCenterModal
          isOpen={helpModalOpen}
          onClose={() => setHelpModalOpen(false)}
          user={currentUser}
          branchName={branch}
          onNavigate={handleNavigate}
          onReplayOnboarding={handleReplayOnboarding}
        />
      )}

      {/* Role-Based Interactive Onboarding Step Tour Modal (Store Roles Only, conditional mount) */}
      {currentUser?.role !== 'super_admin' && onboardingModalOpen && (
        <OnboardingTourModal
          isOpen={onboardingModalOpen}
          onClose={() => setOnboardingModalOpen(false)}
          user={currentUser}
          branchName={branch}
          onNavigate={handleNavigate}
        />
      )}
    </div>
  );
};
