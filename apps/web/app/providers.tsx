'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider, ConfirmProvider, useToast, resolveOrderStatus } from '@podscare/ui';
import type { UserRole, UserProfile, TenantInfo, RepairOrder, DeviceProfile, OrderDateFilter } from '@podscare/types';
import {
  repairService,
  branchService,
  deviceService,
  authService,
  defaultHttpClient,
} from '@podscare/api-client';

import { NotificationProvider } from './providers/NotificationProvider';
import {
  fetchDevicesDedup,
  fetchCategoriesDedup,
  invalidateDeviceCatalogDedup,
} from './devices/deviceCatalogDedup';
import { ShiftProvider } from './providers/ShiftProvider';

export * from './providers/NotificationProvider';
export * from './providers/ShiftProvider';

export interface BranchItem {
  id: string | number;
  name: string;
  code: string;
  address?: string;
  phone?: string;
  is_active?: boolean;
}

export interface PodsCareContextType {
  role: UserRole;
  setRole: (role: UserRole) => void;
  currentUser: UserProfile | null;
  tenantBranding: Partial<TenantInfo> | null;
  updateTenantBranding: (partial: Partial<TenantInfo> & Record<string, any>) => void;
  branch: string;
  branchId: string | number;
  setBranch: (branch: string, branchId?: string | number) => void;
  branches: BranchItem[];
  fetchBranches: () => Promise<void>;
  ensureBranches: () => Promise<void>;
  orders: RepairOrder[];
  addOrder: (order: RepairOrder) => void;
  updateOrder: (order: RepairOrder) => void;
  refreshOrders: (targetBranchId?: string | number, dateFilter?: OrderDateFilter) => Promise<void>;
  invalidateOrders: () => Promise<void>;
  queryClient: QueryClient;
  deviceProfiles: DeviceProfile[];
  fetchDeviceProfiles: () => Promise<void>;
  ensureDeviceCatalog: () => Promise<void>;
  categories: string[];
  addCategory: (name: string) => void;
  addOrUpdateProfile: (profile: DeviceProfile) => void;
  token: string | null;
  isAuthenticated: boolean;
  isLoadingAuth: boolean;
  login: (data: { token: string; user: any }) => void;
  logout: () => Promise<void> | void;
  isMounted: boolean;
}

export const PodsCareContext = createContext<PodsCareContextType | null>(null);

export const useOptionalPodsCare = () => useContext(PodsCareContext);

export const usePodsCare = () => {
  const context = useContext(PodsCareContext);
  if (!context) {
    throw new Error('usePodsCare must be used within PodsCareProvider');
  }
  return context;
};

export const useInvalidateOrders = () => {
  const { invalidateOrders } = usePodsCare();
  return invalidateOrders;
};

export const ORDER_QUERY_KEYS = [
  'orders',
  'repairs',
  'tech-orders',
  'qc-orders',
  'qc-pending-orders',
  'orders-sidebar-counts',
] as const;

export const invalidateOrdersQuery = async (client: QueryClient) => {
  await Promise.all([
    client.invalidateQueries({ queryKey: ['orders'] }),
    client.invalidateQueries({ queryKey: ['repairs'] }),
    client.invalidateQueries({ queryKey: ['tech-orders'] }),
    client.invalidateQueries({ queryKey: ['qc-orders'] }),
    client.invalidateQueries({ queryKey: ['qc-pending-orders'] }),
    client.invalidateQueries({ queryKey: ['orders-sidebar-counts'] }),
  ]);
};

export const PUBLIC_EXACT_ROUTES = new Set<string>([
  '/',
  '/login',
  '/register',
  '/privacy',
  '/terms',
  '/sla',
  '/billing-policy',
  '/changelog',
]);

export function isPublicAppRoute(pathname?: string | null): boolean {
  if (!pathname) return false;
  if (PUBLIC_EXACT_ROUTES.has(pathname)) return true;
  return pathname.startsWith('/track');
}

export const BRANCHES_AUTO_ROUTES = ['/branches', '/users', '/repairs', '/customers'] as const;
export const DEVICE_CATALOG_AUTO_ROUTES = ['/devices', '/repairs', '/customers'] as const;

export function shouldAutoFetchBranches(pathname?: string | null): boolean {
  if (!pathname) return false;
  return BRANCHES_AUTO_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

export function shouldAutoFetchDeviceCatalog(pathname?: string | null): boolean {
  if (!pathname) return false;
  return DEVICE_CATALOG_AUTO_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

function persistLoginSession(data: { token: string; user: any }) {
  const rawRole = (data.user.role || 'admin') as string;
  const normRole = (rawRole === 'technician' ? 'tech' : rawRole) as UserRole;
  const isSuperAdmin = normRole === 'super_admin';
  const isAdmin = normRole === 'admin';
  const userBranchId = isSuperAdmin
    ? null
    : data.user.branch_id ?? data.user.branch?.id ?? null;
  const userBranchName = isSuperAdmin
    ? 'Nền tảng FIXO'
    : data.user.branch?.name ||
      (typeof data.user.branch === 'string' && data.user.branch ? data.user.branch : null) ||
      (userBranchId !== null ? 'Chi nhánh FIXO' : 'Chưa phân công');

  const profile: UserProfile = {
    id: data.user.id,
    name: data.user.name,
    role: normRole,
    roleLabel:
      normRole === 'super_admin'
        ? 'Quản trị Nền tảng'
        : normRole === 'admin'
        ? 'Quản trị viên'
        : normRole === 'cskh'
        ? 'CSKH Tiếp nhận'
        : normRole === 'tech'
        ? 'Kỹ thuật viên'
        : normRole === 'qc'
        ? 'Kiểm định QC'
        : 'Nhân viên kho',
    branch: userBranchName,
    branch_id: userBranchId,
    initials: (data.user.name || 'SA')
      .split(' ')
      .map((w: string) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase(),
    email: data.user.email,
    phone: data.user.phone,
    avatar_url: data.user.avatar_url,
    tenant_id: isSuperAdmin ? null : data.user.tenant_id ?? (data.user.tenant?.id || null),
    tenant: isSuperAdmin ? null : data.user.tenant || null,
  };

  if (typeof window !== 'undefined') {
    localStorage.setItem('podscare_token', data.token);
    localStorage.setItem('podscare_user', JSON.stringify(profile));
    localStorage.setItem('podscare_role', normRole);
    if (isAdmin) {
      try {
        localStorage.setItem('podscare_branch', 'Tất cả chi nhánh');
        localStorage.setItem('podscare_branch_id', 'all');
      } catch {
        // ignore
      }
    } else if (!isSuperAdmin) {
      try {
        localStorage.setItem('podscare_branch', userBranchName);
        if (userBranchId !== null) {
          localStorage.setItem('podscare_branch_id', String(userBranchId));
        } else {
          localStorage.removeItem('podscare_branch_id');
        }
      } catch {
        // ignore
      }
    }
  }

  if (typeof document !== 'undefined') {
    document.cookie = `podscare_session_token=${encodeURIComponent(data.token)}; path=/; max-age=${30 * 86400}; SameSite=Lax`;
  }

  defaultHttpClient.setToken(data.token);

  return { profile, normRole, userBranchName, userBranchId, isSuperAdmin, isAdmin };
}

export const DEFAULT_MASTER_BRANCHES: BranchItem[] = [
  {
    id: 'all',
    name: 'Tất cả chi nhánh',
    code: 'ALL',
    address: 'Toàn hệ thống FIXO',
  },
];

/**
 * Component tự phục hồi khi gặp ChunkLoadError do deploy mã nguồn mới trên VPS.
 * Lắng nghe toàn cục sự kiện error & unhandledrejection, reload trang 1 lần trong 15s để chống vòng lặp.
 */
export const ChunkLoadErrorHandler: React.FC = () => {
  const { toast } = useToast();

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister();
        }
      });
    }

    const handleChunkError = (event: ErrorEvent | PromiseRejectionEvent) => {
      const message =
        'message' in event
          ? event.message
          : (event as PromiseRejectionEvent).reason?.message ||
            String((event as PromiseRejectionEvent).reason || '');

      const isChunkError =
        message.includes('Loading chunk') ||
        message.includes('ChunkLoadError') ||
        message.includes('Failed to fetch dynamically imported module');

      if (isChunkError) {
        const lastReload =
          sessionStorage.getItem('podscare_chunk_reload_ts') ||
          sessionStorage.getItem('fixo_last_chunk_reload');
        const now = Date.now();

        // Chỉ tự động reload 1 lần trong vòng 15 giây để chống reload lặp vô tận
        if (!lastReload || now - parseInt(lastReload, 10) > 15000) {
          sessionStorage.setItem('podscare_chunk_reload_ts', String(now));
          sessionStorage.setItem('fixo_last_chunk_reload', String(now));
          window.location.reload();
        } else {
          toast(
            'Hệ thống vừa cập nhật phiên bản mới. Vui lòng bấm Ctrl+F5 hoặc tải lại trình duyệt để tiếp tục sử dụng.',
            'error'
          );
        }
      }
    };

    window.addEventListener('error', handleChunkError);
    window.addEventListener('unhandledrejection', handleChunkError);

    return () => {
      window.removeEventListener('error', handleChunkError);
      window.removeEventListener('unhandledrejection', handleChunkError);
    };
  }, [toast]);

  return null;
};

const PodsCareProvidersCore: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 60 * 2, // 2 phút
            gcTime: 1000 * 60 * 10, // 10 phút
            retry: 1, // thử lại 1 lần nếu gặp lỗi kết nối
            refetchOnWindowFocus: false, // tránh refetch đột ngột khi chuyển tab trình duyệt
          },
        },
      })
  );

  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [role, setRoleState] = useState<UserRole>('admin');
  const [branch, setBranchState] = useState<string>('Tất cả chi nhánh');
  const [branchId, setBranchIdState] = useState<string | number>('all');
  const [branches, setBranches] = useState<BranchItem[]>(DEFAULT_MASTER_BRANCHES);
  const [orders, setOrders] = useState<RepairOrder[]>([]);
  const [categories, setCategories] = useState<string[]>([
    'AirPods',
    'Apple Watch',
    'Apple Pencil',
    'MacBook',
    'iPad',
  ]);
  const [deviceProfiles, setDeviceProfiles] = useState<DeviceProfile[]>([]);

  const [token, setToken] = useState<string | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [tenantBranding, setTenantBranding] = useState<Partial<TenantInfo> | null>(null);

  const updateTenantBranding = useCallback(
    (partial: Partial<TenantInfo> & Record<string, any>) => {
      if (!partial) return;
      setTenantBranding((prev) => ({ ...(prev || {}), ...partial }));
      setUserProfile((prev) => {
        if (!prev) return prev;
        const nextTenant = { ...(prev.tenant || {}), ...partial } as TenantInfo;
        const resolvedTenantId =
          prev.role === 'super_admin'
            ? null
            : prev.tenant_id ?? nextTenant?.id ?? null;
        const nextProfile = {
          ...prev,
          tenant_id: resolvedTenantId,
          tenant: nextTenant,
        };
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('podscare_user', JSON.stringify(nextProfile));
          }
        } catch {
          // ignore
        }
        return nextProfile;
      });
      try {
        if (typeof window !== 'undefined') {
          const rawUser = localStorage.getItem('podscare_user');
          if (rawUser) {
            const parsed = JSON.parse(rawUser);
            const mergedTenant = { ...(parsed.tenant || {}), ...partial };
            const updatedUser = {
              ...parsed,
              tenant_id:
                parsed.role === 'super_admin'
                  ? null
                  : parsed.tenant_id ?? mergedTenant?.id ?? null,
              tenant: mergedTenant,
            };
            localStorage.setItem('podscare_user', JSON.stringify(updatedUser));
          }
        }
      } catch {
        // ignore
      }
      setOrders((prev) =>
        prev.map((ord) => ({
          ...ord,
          tenant: { ...(ord.tenant || {}), ...partial },
        }))
      );
    },
    []
  );

  // Đồng bộ lại thông tin định danh tài khoản, tenant_id & branch_id từ /api/v1/auth/me khi F5 reload trang
  const syncCurrentUserFromMe = useCallback(async () => {
    if (!isAuthenticated || !token) return;
    try {
      const res = await authService.getMe();
      const me = res?.data ?? res;
      if (!me || !me.id) return;

      const rawMeRole = (me.role || 'admin') as string;
      const normMeRole = (rawMeRole === 'technician' ? 'tech' : rawMeRole) as UserRole;
      const isSuperAdminMe = normMeRole === 'super_admin';
      const resolvedTenantId = isSuperAdminMe
        ? null
        : me.tenant_id ?? me.tenant?.id ?? null;
      const hasExplicitBranchInMe =
        Object.prototype.hasOwnProperty.call(me, 'branch_id') ||
        Object.prototype.hasOwnProperty.call(me, 'branch');

      let syncedBranchId: number | null = null;
      let syncedBranchName = 'Nền tảng FIXO';

      setUserProfile((prev) => {
        const mergedBranchId = isSuperAdminMe
          ? null
          : hasExplicitBranchInMe
          ? me.branch_id ?? me.branch?.id ?? null
          : prev?.branch_id ?? null;
        const mergedBranchName = isSuperAdminMe
          ? 'Nền tảng FIXO'
          : me.branch?.name ||
            (typeof me.branch === 'string' && me.branch ? me.branch : null) ||
            (mergedBranchId !== null ? prev?.branch || 'Chi nhánh FIXO' : 'Chưa phân công');

        syncedBranchId = mergedBranchId;
        syncedBranchName = mergedBranchName;

        const nextProfile: UserProfile = {
          ...(prev || ({} as UserProfile)),
          id: me.id,
          name: me.name || prev?.name || '',
          role: normMeRole,
          roleLabel:
            normMeRole === 'super_admin'
              ? 'Quản trị Nền tảng'
              : normMeRole === 'admin'
              ? 'Quản trị viên'
              : normMeRole === 'cskh'
              ? 'CSKH Tiếp nhận'
              : normMeRole === 'tech'
              ? 'Kỹ thuật viên'
              : normMeRole === 'qc'
              ? 'Kiểm định QC'
              : 'Nhân viên kho',
          branch: mergedBranchName,
          branch_id: mergedBranchId,
          initials:
            prev?.initials ||
            (me.name || 'SA')
              .split(' ')
              .map((w: string) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase(),
          email: me.email ?? prev?.email,
          phone: me.phone ?? prev?.phone,
          avatar_url: me.avatar_url ?? prev?.avatar_url,
          tenant_id: resolvedTenantId,
          tenant: isSuperAdminMe ? null : me.tenant || prev?.tenant || null,
        };

        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('podscare_user', JSON.stringify(nextProfile));
            localStorage.setItem('podscare_role', normMeRole);
          }
        } catch {
          // ignore
        }

        return nextProfile;
      });

      setRoleState(normMeRole);
      if (isSuperAdminMe) {
        setTenantBranding(null);
        setBranchState('Nền tảng FIXO');
        setBranchIdState('all');
      } else {
        if (me.tenant) {
          setTenantBranding((prev) => ({ ...(prev || {}), ...me.tenant }));
        }
        if (normMeRole !== 'admin') {
          const effectiveMeBranchId = hasExplicitBranchInMe
            ? me.branch_id ?? me.branch?.id ?? null
            : syncedBranchId;
          const effectiveMeBranchName =
            me.branch?.name ||
            (typeof me.branch === 'string' && me.branch ? me.branch : null) ||
            (effectiveMeBranchId !== null ? syncedBranchName || 'Chi nhánh FIXO' : 'Chưa phân công');
          setBranchState(effectiveMeBranchName);
          setBranchIdState(effectiveMeBranchId ?? '');
          try {
            if (typeof window !== 'undefined') {
              localStorage.setItem('podscare_branch', effectiveMeBranchName);
              if (effectiveMeBranchId !== null) {
                localStorage.setItem('podscare_branch_id', String(effectiveMeBranchId));
              } else {
                localStorage.removeItem('podscare_branch_id');
              }
            }
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // Giữ nguyên profile từ localStorage nếu tạm thời không gọi được /auth/me
    }
  }, [isAuthenticated, token]);

  // Nạp danh sách chi nhánh từ API và đồng bộ localStorage
  const fetchBranches = useCallback(async () => {
    if (!isAuthenticated || !token) return;
    if (role === 'super_admin' || userProfile?.role === 'super_admin') return;
    try {
      const res = await branchService.getBranches();
      const raw = res?.data;
      const list = Array.isArray(raw) ? raw : (raw as any)?.data || (Array.isArray(res) ? res : []);
      const allBranch: BranchItem = {
        id: 'all',
        name: 'Tất cả chi nhánh',
        code: 'ALL',
        address: 'Toàn hệ thống FIXO',
      };
      if (Array.isArray(list) && list.length > 0) {
        const mapped: BranchItem[] = [
          allBranch,
          ...list.map((b: any) => ({
            id: b.id,
            name: b.name,
            code: b.code || '',
            address: b.address,
            phone: b.phone,
            is_active: b.is_active,
          })),
        ];
        setBranches(mapped);
        try {
          localStorage.setItem('podscare_branches', JSON.stringify(mapped));
        } catch {
          // ignore
        }
      } else {
        setBranches([allBranch]);
        try {
          localStorage.setItem('podscare_branches', JSON.stringify([allBranch]));
        } catch {
          // ignore
        }
      }
    } catch (e) {
      console.warn('Could not fetch branches from API:', e);
    }
  }, [isAuthenticated, token, role, userProfile?.role]);

  // Nạp danh mục thiết bị từ API song song (Promise.allSettled) và đồng bộ localStorage
  const fetchDeviceProfiles = useCallback(async () => {
    if (!isAuthenticated || !token) return;
    if (role === 'super_admin' || userProfile?.role === 'super_admin') return;
    try {
      const [devicesOutcome, tplOutcome, catOutcome] = await Promise.allSettled([
        fetchDevicesDedup(() => deviceService.getDevices()),
        deviceService.getChecklistTemplate(),
        fetchCategoriesDedup(() => deviceService.getCategories()),
      ]);

      let defaultChecks = [
        'Kết nối Bluetooth',
        'Âm thanh tai trái',
        'Âm thanh tai phải',
        'Microphone',
        'Pin & thời lượng sử dụng',
        'Hộp sạc / nhận sạc',
        'Chống ồn ANC',
        'Xuyên âm',
        'Cảm ứng / thao tác',
      ];

      if (tplOutcome.status === 'fulfilled') {
        const tplRes = tplOutcome.value;
        const tplData = tplRes?.data || tplRes;
        if (Array.isArray(tplData) && tplData.length > 0) {
          defaultChecks = tplData.map((item: any) => item.item_name || item.name || String(item));
        }
      } else {
        console.warn('Could not fetch default checklist templates:', tplOutcome.reason);
      }

      if (catOutcome.status === 'fulfilled') {
        const catRes = catOutcome.value;
        const catData = catRes?.data || (Array.isArray(catRes) ? catRes : []);
        if (Array.isArray(catData) && catData.length > 0) {
          setCategories(catData);
          try {
            localStorage.setItem('podscare_categories', JSON.stringify(catData));
          } catch {
            // ignore
          }
        }
      } else {
        console.warn('Could not fetch categories from API:', catOutcome.reason);
      }

      if (devicesOutcome.status === 'fulfilled') {
        const res = devicesOutcome.value;
        const raw = res?.data;
        const list = Array.isArray(raw) ? raw : (raw as any)?.data || (Array.isArray(res) ? res : []);
        if (Array.isArray(list) && list.length > 0) {
          const mapped: DeviceProfile[] = list.map((d: any) => {
            const modelChecks =
              Array.isArray(d.checklist_templates) && d.checklist_templates.length > 0
                ? d.checklist_templates.map((c: any) => c.item_name || c.name || String(c))
                : defaultChecks;

            return {
              id: d.id,
              name: d.name,
              category: d.category || 'AirPods',
              maker: d.manufacturer || 'Apple',
              model: d.model_code || '',
              icon:
                d.category === 'Apple Watch'
                  ? 'watch'
                  : d.category === 'Apple Pencil'
                  ? 'pencil'
                  : d.category === 'MacBook' || d.category === 'iPad'
                  ? 'device'
                  : 'headphones',
              checks: modelChecks,
            };
          });
          setDeviceProfiles(mapped);
          try {
            localStorage.setItem('podscare_device_profiles', JSON.stringify(mapped));
          } catch {
            // ignore
          }
        }
      } else {
        console.warn('Could not fetch device profiles from API:', devicesOutcome.reason);
      }
    } catch (e) {
      console.warn('Could not fetch device profiles from API:', e);
    }
  }, [isAuthenticated, token, role, userProfile?.role]);

  // Sync auth, role, branch and cached data from localStorage on mount
  useEffect(() => {
    setIsMounted(true);
    try {
      const savedBranch = localStorage.getItem('podscare_branch');
      const savedBranchId = localStorage.getItem('podscare_branch_id');

      const savedToken = localStorage.getItem('podscare_token');
      const savedUserStr = localStorage.getItem('podscare_user');
      const savedRole = localStorage.getItem('podscare_role') as UserRole;
      const cachedBranches = localStorage.getItem('podscare_branches');
      const cachedProfiles = localStorage.getItem('podscare_device_profiles');

      if (cachedBranches) {
        try {
          const parsed = JSON.parse(cachedBranches);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setBranches(parsed);
          }
        } catch {
          // ignore
        }
      }

      if (cachedProfiles) {
        try {
          const parsed = JSON.parse(cachedProfiles);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setDeviceProfiles(parsed);
          }
        } catch {
          // ignore
        }
      }

      const cachedCategories = localStorage.getItem('podscare_categories');
      if (cachedCategories) {
        try {
          const parsedCats = JSON.parse(cachedCategories);
          if (Array.isArray(parsedCats) && parsedCats.length > 0) {
            setCategories(parsedCats);
          }
        } catch {
          // ignore
        }
      }

      let parsedUser: UserProfile | null = null;
      let effectiveRole: UserRole = savedRole || 'admin';

      if (savedToken && savedUserStr) {
        try {
          parsedUser = JSON.parse(savedUserStr);
          if (parsedUser?.role) {
            effectiveRole = parsedUser.role;
          }
          if (parsedUser) {
            parsedUser = {
              ...parsedUser,
              tenant_id:
                effectiveRole === 'super_admin'
                  ? null
                  : parsedUser.tenant_id ?? parsedUser.tenant?.id ?? null,
            };
          }
          defaultHttpClient.setToken(savedToken);
          setToken(savedToken);
          setUserProfile(parsedUser);
          if (parsedUser?.tenant && effectiveRole !== 'super_admin') {
            setTenantBranding(parsedUser.tenant);
          } else if (effectiveRole === 'super_admin') {
            setTenantBranding(null);
          }
          setRoleState(effectiveRole);
          setIsAuthenticated(true);
        } catch {
          defaultHttpClient.setToken(null);
          setToken(null);
          setIsAuthenticated(false);
          if (typeof document !== 'undefined') {
            document.cookie = 'podscare_session_token=; path=/; max-age=0; SameSite=Lax';
          }
        }
      } else {
        defaultHttpClient.setToken(null);
        setToken(null);
        setIsAuthenticated(false);
        if (typeof document !== 'undefined') {
          document.cookie = 'podscare_session_token=; path=/; max-age=0; SameSite=Lax';
        }
      }

      // Bảo vệ hydration: Nếu role !== 'admin' và !== 'super_admin', luôn luôn khóa branchId theo user.branch_id (không ép cứng về 1 của Master Tenant)
      if (effectiveRole === 'super_admin') {
        setBranchState('Nền tảng FIXO');
        setBranchIdState('all');
      } else if (effectiveRole !== 'admin') {
        const enforcedBranchId =
          parsedUser?.branch_id ?? (parsedUser as any)?.branch?.id ?? null;
        const enforcedBranch =
          parsedUser?.branch ||
          (enforcedBranchId !== null ? 'Chi nhánh FIXO' : 'Chưa phân công');
        setBranchState(enforcedBranch);
        setBranchIdState(enforcedBranchId ?? '');
        try {
          localStorage.setItem('podscare_branch', enforcedBranch);
          if (enforcedBranchId !== null) {
            localStorage.setItem('podscare_branch_id', String(enforcedBranchId));
          } else {
            localStorage.removeItem('podscare_branch_id');
          }
        } catch {
          // ignore
        }
      } else {
        if (savedBranch) {
          setBranchState(savedBranch);
        } else {
          setBranchState('Tất cả chi nhánh');
        }
        if (savedBranchId) {
          setBranchIdState(savedBranchId === 'all' ? 'all' : Number(savedBranchId) || savedBranchId);
        } else {
          setBranchIdState('all');
        }
      }
    } catch {
      defaultHttpClient.setToken(null);
      setToken(null);
      setIsAuthenticated(false);
      if (typeof document !== 'undefined') {
        document.cookie = 'podscare_session_token=; path=/; max-age=0; SameSite=Lax';
      }
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  // Dedup refs cho on-demand / route-gated catalog (branches & devices*)
  const branchesLoadedRef = React.useRef<boolean>(false);
  const branchesInFlightRef = React.useRef<Promise<void> | null>(null);
  const deviceCatalogLoadedRef = React.useRef<boolean>(false);
  const deviceCatalogInFlightRef = React.useRef<Promise<void> | null>(null);

  const prevTokenRef = React.useRef<string | null>(null);

  useEffect(() => {
    const prevToken = prevTokenRef.current;
    prevTokenRef.current = token;
    branchesLoadedRef.current = false;
    branchesInFlightRef.current = null;
    deviceCatalogLoadedRef.current = false;
    deviceCatalogInFlightRef.current = null;
    // Chỉ xóa dedup cache khi đổi tài khoản (tokenA -> tokenB) hoặc logout (token -> null),
    // KHÔNG xóa lúc initial hydration (null -> token) để giữ in-flight Promise từ /devices mount.
    if (prevToken !== null && prevToken !== token) {
      invalidateDeviceCatalogDedup();
    }
  }, [token]);

  const ensureBranches = useCallback(async () => {
    if (!isAuthenticated || !token) return;
    if (role === 'super_admin' || userProfile?.role === 'super_admin') return;
    if (branchesLoadedRef.current) return;
    if (branchesInFlightRef.current) return branchesInFlightRef.current;

    const promise = fetchBranches()
      .then(() => {
        branchesLoadedRef.current = true;
      })
      .finally(() => {
        branchesInFlightRef.current = null;
      });
    branchesInFlightRef.current = promise;
    return promise;
  }, [isAuthenticated, token, role, userProfile?.role, fetchBranches]);

  const ensureDeviceCatalog = useCallback(async () => {
    if (!isAuthenticated || !token) return;
    if (role === 'super_admin' || userProfile?.role === 'super_admin') return;
    if (deviceCatalogLoadedRef.current) return;
    if (deviceCatalogInFlightRef.current) return deviceCatalogInFlightRef.current;

    const promise = fetchDeviceProfiles()
      .then(() => {
        deviceCatalogLoadedRef.current = true;
      })
      .finally(() => {
        deviceCatalogInFlightRef.current = null;
      });
    deviceCatalogInFlightRef.current = promise;
    return promise;
  }, [isAuthenticated, token, role, userProfile?.role, fetchDeviceProfiles]);

  // Kích hoạt nạp định danh phiên (/auth/me — đã bao gồm tenant branding/plan) khi đã đăng nhập
  useEffect(() => {
    if (isAuthenticated && token) {
      syncCurrentUserFromMe();
    }
  }, [isAuthenticated, token, syncCurrentUserFromMe]);

  // Route-gated + dedup: chỉ tự động tải /branches và /devices* trên các trang thật sự cần
  useEffect(() => {
    if (!isAuthenticated || !token) return;
    if (shouldAutoFetchBranches(pathname)) {
      void ensureBranches();
    }
    if (shouldAutoFetchDeviceCatalog(pathname)) {
      void ensureDeviceCatalog();
    }
  }, [isAuthenticated, token, pathname, ensureBranches, ensureDeviceCatalog]);

  const tenantRef = React.useRef(userProfile?.tenant || tenantBranding || undefined);
  React.useEffect(() => {
    tenantRef.current = userProfile?.tenant || tenantBranding || undefined;
  }, [userProfile?.tenant, tenantBranding]);

  const fetchOrders = useCallback(async (targetBranchId?: string | number, dateFilter: OrderDateFilter = 'today') => {
    if (!isAuthenticated || !token) return;
    if (role === 'super_admin' || userProfile?.role === 'super_admin') return;
    try {
      const activeBranchId = targetBranchId !== undefined ? targetBranchId : branchId;
      const isAdminUser =
        userProfile?.role === 'admin' ||
        role === 'admin';
      const effectiveDateFilter: OrderDateFilter = isAdminUser ? '30_days' : dateFilter;
      const params: Record<string, any> = {
        per_page: isAdminUser ? 150 : 200,
        date_filter: effectiveDateFilter,
      };
      if (activeBranchId && activeBranchId !== 'all') {
        params.branch_id = activeBranchId;
      }
      const res = await queryClient.fetchQuery({
        queryKey: ['repairs', activeBranchId, effectiveDateFilter],
        queryFn: async () => {
          const response = await repairService.getRepairs(params);
          return response?.data || response;
        },
        staleTime: 30_000,
      });
      const raw = res?.data ?? res;
      const list = Array.isArray(raw) ? raw : (raw as any)?.data || (Array.isArray(res) ? res : []);
      if (Array.isArray(list)) {
        const mapped: RepairOrder[] = list.map((o: any) => {
          const mappedStatus = resolveOrderStatus(o.status);
          const mappedChecks = Array.isArray(o.intake_checklists)
            ? o.intake_checklists.map((c: any) => ({
                label: c.item_name,
                status:
                  c.status === 'pass' || c.status === 'passed' || c.status === 'good' || c.status === 'Hoạt động'
                    ? ('Hoạt động' as const)
                    : c.status === 'fail' || c.status === 'failed' || c.status === 'Lỗi'
                    ? ('Lỗi' as const)
                    : ('Không kiểm tra' as const),
              }))
            : Array.isArray(o.checks)
            ? o.checks
            : [];

          const mappedPhotos = Array.isArray(o.intake_photos)
            ? o.intake_photos.map((p: any) => ({
                name: p.photo_type || 'Ảnh thiết bị',
                url: p.photo_url || p.file_path || p.url,
              }))
            : Array.isArray(o.photos)
            ? o.photos.map((p: any) => ({
                name: p.name || p.photo_type || 'Ảnh thiết bị',
                url: p.photo_url || p.file_path || p.url,
              }))
            : [];

          return {
            id: o.order_code || String(o.id),
            order_type: o.order_type || o.orderType || 'in_store',
            orderType: o.order_type || o.orderType || 'in_store',
            name: o.customer?.name || 'Khách lẻ',
            phone: o.customer?.phone || '',
            deviceCategory: o.device_model?.category || 'AirPods',
            device: o.device_model?.name || 'AirPods',
            device_id: o.device_model_id || o.device_model?.id || o.device_id || null,
            device_model_id: o.device_model_id || o.device_model?.id || o.device_id || null,
            serial: o.serial_number || 'Chưa cập nhật',
            issue: o.issue_description || 'Kiểm tra',
            status: mappedStatus.label,
            statusType: mappedStatus.type,
            price: Number(o.total_price) || Number(o.estimated_price) || 0,
            total_price: Number(o.total_price) || Number(o.price) || 0,
            initial_price: o.initial_price !== null && o.initial_price !== undefined ? Number(o.initial_price) : (Number(o.total_price) || Number(o.price) || 0),
            initialPrice: o.initial_price !== null && o.initial_price !== undefined ? Number(o.initial_price) : (Number(o.total_price) || Number(o.price) || 0),
            additional_services: Array.isArray(o.additional_services) ? o.additional_services : (Array.isArray(o.additionalServices) ? o.additionalServices : []),
            additionalServices: Array.isArray(o.additional_services) ? o.additional_services : (Array.isArray(o.additionalServices) ? o.additionalServices : []),
            tech: o.technician?.name || 'Chưa phân công',
            technicianId: o.technician_id ?? o.technician?.id ?? null,
            technician_id: o.technician_id ?? o.technician?.id ?? null,
            date: o.created_at
              ? new Intl.DateTimeFormat('vi-VN').format(new Date(o.created_at))
              : 'Hôm nay',
            branch: o.branch?.name || 'Chi nhánh FIXO',
            branchId: o.branch_id || o.branch?.id || 1,
            branchName: o.branch?.name || 'Chi nhánh FIXO',
            accessories: o.accessories,
            appearance: o.appearance_notes,
            testNote: o.test_note || o.testNote || (Array.isArray(o.intake_checklists) ? o.intake_checklists.find((c: any) => c.note)?.note : '') || '',
            test_note: o.test_note || o.testNote || '',
            repairNote: o.repair_note,
            partsUsed: o.parts_used_summary,
            parts_needed: o.parts_needed,
            partsNeeded: o.parts_needed,
            special_parts_needed: o.special_parts_needed,
            specialPartsNeeded: o.special_parts_needed,
            special_parts_status: o.special_parts_status,
            specialPartsStatus: o.special_parts_status,
            special_parts_requested_at: o.special_parts_requested_at,
            specialPartsRequestedAt: o.special_parts_requested_at,
            special_parts_fulfilled_at: o.special_parts_fulfilled_at,
            specialPartsFulfilledAt: o.special_parts_fulfilled_at,
            warranty_terms_days: o.warranty_terms_days ?? (o.warranty_months ? Number(o.warranty_months) * 30 : undefined),
            warranty_months: o.warranty_months ?? (o.warranty_terms_days ? Math.round(Number(o.warranty_terms_days) / 30) : undefined),
            paused_at: o.paused_at,
            pausedAt: o.paused_at,
            finalCheck: o.final_check_result,
            qcIssue: o.qc_note,
            acceptedAt: o.tech_accepted_at,
            startedAt: o.repair_started_at,
            completedAt: o.repair_completed_at,
            customerApprovedAt: o.customer_approved_at,
            createdAt: o.created_at,
            checks: mappedChecks,
            photos: mappedPhotos,
            createdBy: o.created_by_user?.name || o.createdBy || 'FIXO',
            tenant: o.tenant || tenantRef.current,
          };
        });

        setOrders(mapped);
      } else {
        setOrders([]);
      }
    } catch (e) {
      console.warn('Could not fetch orders from API:', e);
      setOrders([]);
    }
  }, [branchId, isAuthenticated, token, userProfile?.role, role, queryClient]);

  const shouldAutoFetchOrders = useCallback((_targetPath?: string | null) => {
    // Toàn bộ các trang đều tự nạp dữ liệu server-side riêng, không auto-fetch danh sách đơn toàn cục
    return false;
  }, []);

  useEffect(() => {
    if (isAuthenticated && token && shouldAutoFetchOrders(pathname)) {
      fetchOrders(branchId);
    }
  }, [branchId, fetchOrders, isAuthenticated, token, pathname, shouldAutoFetchOrders]);

  // Helper tập trung để invalidate React Query cache và làm mới danh sách đơn hàng
  const invalidateOrders = useCallback(async () => {
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
        queryClient.invalidateQueries({ queryKey: ['repairs'] }),
        queryClient.invalidateQueries({ queryKey: ['tech-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['qc-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['qc-pending-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['orders-sidebar-counts'] }),
      ]);
    } catch {
      // ignore
    }
    if (shouldAutoFetchOrders(pathname)) {
      await fetchOrders(branchId, role === 'admin' ? '30_days' : 'today');
    }
  }, [queryClient, fetchOrders, branchId, role, pathname, shouldAutoFetchOrders]);

  const setBranch = useCallback((newBranchName: string, newBranchId?: string | number) => {
    // Non-Admin không được phép thay đổi chi nhánh (Strict Branch Isolation)
    if (role !== 'admin') {
      return;
    }
    setBranchState(newBranchName);
    let resolvedId = newBranchId;
    if (resolvedId === undefined || resolvedId === null) {
      const found = branches.find((b) => b.name === newBranchName);
      resolvedId = found ? found.id : 'all';
    }
    setBranchIdState(resolvedId);
    try {
      localStorage.setItem('podscare_branch', newBranchName);
      localStorage.setItem('podscare_branch_id', String(resolvedId));
    } catch {
      // ignore
    }
    if (shouldAutoFetchOrders(pathname)) {
      fetchOrders(resolvedId);
    }
  }, [role, branches, shouldAutoFetchOrders, pathname, fetchOrders]);

  const setRole = useCallback((newRole: UserRole) => {
    setRoleState(newRole);
    localStorage.setItem('podscare_role', newRole);
    if (userProfile) {
      const updatedProfile = {
        ...userProfile,
        role: newRole,
        roleLabel:
          newRole === 'admin'
            ? 'Quản trị viên'
            : newRole === 'cskh'
            ? 'CSKH Tiếp nhận'
            : 'Kỹ thuật viên',
      };
      setUserProfile(updatedProfile);
      localStorage.setItem('podscare_user', JSON.stringify(updatedProfile));
    }
    if (newRole === 'super_admin') {
      setBranchState('Nền tảng FIXO');
      setBranchIdState('all');
    } else if (newRole !== 'admin') {
      const enforcedBranchId =
        userProfile?.branch_id ?? (userProfile as any)?.branch?.id ?? null;
      const enforcedBranch =
        userProfile?.branch ||
        (enforcedBranchId !== null ? 'Chi nhánh FIXO' : 'Chưa phân công');
      setBranchState(enforcedBranch);
      setBranchIdState(enforcedBranchId ?? '');
      try {
        localStorage.setItem('podscare_branch', enforcedBranch);
        if (enforcedBranchId !== null) {
          localStorage.setItem('podscare_branch_id', String(enforcedBranchId));
        } else {
          localStorage.removeItem('podscare_branch_id');
        }
      } catch {
        // ignore
      }
      if (shouldAutoFetchOrders(pathname)) {
        fetchOrders(enforcedBranchId ?? '');
      }
    }
  }, [userProfile, shouldAutoFetchOrders, pathname, fetchOrders]);

  const login = useCallback((data: { token: string; user: any }) => {
    const { profile, normRole, userBranchName, userBranchId, isSuperAdmin, isAdmin } =
      persistLoginSession(data);

    setToken(data.token);
    setUserProfile(profile);
    setTenantBranding(profile.tenant || null);
    setRoleState(normRole);
    setIsAuthenticated(true);

    if (isSuperAdmin) {
      setBranchState('Nền tảng FIXO');
      setBranchIdState('all');
    } else if (isAdmin) {
      setBranchState('Tất cả chi nhánh');
      setBranchIdState('all');
      if (shouldAutoFetchOrders(pathname)) {
        fetchOrders('all');
      }
    } else {
      setBranchState(userBranchName);
      setBranchIdState(userBranchId ?? '');
      if (shouldAutoFetchOrders(pathname)) {
        fetchOrders(userBranchId ?? '');
      }
    }
  }, [fetchOrders, pathname, shouldAutoFetchOrders]);

  const logout = useCallback(async () => {
    try {
      await authService.logout().catch((err) => {
        console.warn('Backend logout API returned error (safe fallback ignored):', err);
      });
    } finally {
      // Fail-safe teardown: xóa sạch LocalStorage (bao gồm cache chi nhánh/thiết bị của tenant cũ), Cookie và React Query Cache
      if (typeof window !== 'undefined') {
        localStorage.removeItem('podscare_token');
        localStorage.removeItem('podscare_user');
        localStorage.removeItem('podscare_role');
        localStorage.removeItem('podscare_branch');
        localStorage.removeItem('podscare_branch_id');
        localStorage.removeItem('podscare_branches');
        localStorage.removeItem('podscare_device_profiles');
        localStorage.removeItem('podscare_categories');
        document.cookie = 'podscare_session_token=; path=/; max-age=0; SameSite=Lax';
      }
      branchesLoadedRef.current = false;
      branchesInFlightRef.current = null;
      deviceCatalogLoadedRef.current = false;
      deviceCatalogInFlightRef.current = null;
      invalidateDeviceCatalogDedup();
      queryClient.clear();
      defaultHttpClient.setToken(null);
      setToken(null);
      setUserProfile(null);
      setTenantBranding(null);
      setBranches(DEFAULT_MASTER_BRANCHES);
      setIsAuthenticated(false);
      setOrders([]);
    }
  }, [queryClient]);

  const currentUser: UserProfile | null = userProfile;

  const addOrder = useCallback((order: RepairOrder) => {
    setOrders((prev) => [order, ...prev]);
  }, []);

  const updateOrder = useCallback((order: RepairOrder) => {
    setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
  }, []);

  const addCategory = useCallback((name: string) => {
    setCategories((prev) => (prev.includes(name) ? prev : [...prev, name]));
  }, []);

  const addOrUpdateProfile = useCallback((profile: DeviceProfile) => {
    setDeviceProfiles((prev) => {
      const idx = prev.findIndex((p) => p.name === profile.name);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = profile;
        return copy;
      }
      return [...prev, profile];
    });
  }, []);

  const contextValue = useMemo<PodsCareContextType>(
    () => ({
      role,
      setRole,
      currentUser,
      tenantBranding,
      updateTenantBranding,
      branch,
      branchId,
      setBranch,
      branches,
      fetchBranches,
      ensureBranches,
      orders,
      addOrder,
      updateOrder,
      refreshOrders: fetchOrders,
      invalidateOrders,
      queryClient,
      deviceProfiles,
      fetchDeviceProfiles,
      ensureDeviceCatalog,
      categories,
      addCategory,
      addOrUpdateProfile,
      token,
      isAuthenticated,
      isLoadingAuth,
      login,
      logout,
      isMounted,
    }),
    [
      role,
      setRole,
      currentUser,
      tenantBranding,
      updateTenantBranding,
      branch,
      branchId,
      setBranch,
      branches,
      fetchBranches,
      ensureBranches,
      orders,
      addOrder,
      updateOrder,
      fetchOrders,
      invalidateOrders,
      queryClient,
      deviceProfiles,
      fetchDeviceProfiles,
      ensureDeviceCatalog,
      categories,
      addCategory,
      addOrUpdateProfile,
      token,
      isAuthenticated,
      isLoadingAuth,
      login,
      logout,
      isMounted,
    ]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PodsCareContext.Provider value={contextValue}>
        <NotificationProvider
          tenantId={
            (currentUser?.role || role) === 'super_admin'
              ? null
              : currentUser?.tenant_id ?? currentUser?.tenant?.id ?? tenantBranding?.id ?? null
          }
          branchId={
            (currentUser?.role || role) === 'super_admin'
              ? 'all'
              : (currentUser?.role || role) === 'admin'
              ? branchId
              : currentUser?.branch_id ?? (currentUser as any)?.branch?.id ?? null
          }
          role={currentUser?.role || role}
          userId={currentUser?.id ?? null}
          enabled={isAuthenticated}
        >
          <ToastProvider>
            <ChunkLoadErrorHandler />
            <ShiftProvider>
              <ConfirmProvider>{children}</ConfirmProvider>
            </ShiftProvider>
          </ToastProvider>
        </NotificationProvider>
      </PodsCareContext.Provider>
    </QueryClientProvider>
  );
};

// Lightweight provider cho public routes (/, /login, /register, /track*, /privacy, /terms, /sla, /billing-policy, /changelog):
// Không mount PodsCareProvidersCore, NotificationProvider hay ShiftProvider và không gọi bất kỳ API nào lúc F5.
const PublicRouteProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queryClient] = useState(() => new QueryClient());
  const [isMounted, setIsMounted] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    try {
      const savedToken = localStorage.getItem('podscare_token');
      const savedUserStr = localStorage.getItem('podscare_user');
      if (savedToken && savedUserStr) {
        const parsedUser = JSON.parse(savedUserStr) as UserProfile;
        defaultHttpClient.setToken(savedToken);
        setToken(savedToken);
        setCurrentUser(parsedUser);
        setIsAuthenticated(true);
      } else {
        defaultHttpClient.setToken(null);
        setToken(null);
        setCurrentUser(null);
        setIsAuthenticated(false);
      }
    } catch {
      defaultHttpClient.setToken(null);
      setToken(null);
      setCurrentUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  const login = useCallback((data: { token: string; user: any }) => {
    const { profile } = persistLoginSession(data);
    setToken(data.token);
    setCurrentUser(profile);
    setIsAuthenticated(true);
  }, []);

  const logout = useCallback(() => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('podscare_token');
      localStorage.removeItem('podscare_user');
      localStorage.removeItem('podscare_role');
      document.cookie = 'podscare_session_token=; path=/; max-age=0; SameSite=Lax';
    }
    defaultHttpClient.setToken(null);
    setToken(null);
    setCurrentUser(null);
    setIsAuthenticated(false);
  }, []);

  const noopAsync = useCallback(async () => {}, []);
  const noop = useCallback(() => {}, []);

  const contextValue = useMemo<PodsCareContextType>(
    () => ({
      role: currentUser?.role || 'admin',
      setRole: noop,
      currentUser,
      tenantBranding: currentUser?.tenant || null,
      updateTenantBranding: noop,
      branch: currentUser?.branch || 'Tất cả chi nhánh',
      branchId: currentUser?.branch_id ?? 'all',
      setBranch: noop,
      branches: DEFAULT_MASTER_BRANCHES,
      fetchBranches: noopAsync,
      ensureBranches: noopAsync,
      orders: [],
      addOrder: noop,
      updateOrder: noop,
      refreshOrders: noopAsync,
      invalidateOrders: noopAsync,
      queryClient,
      deviceProfiles: [],
      fetchDeviceProfiles: noopAsync,
      ensureDeviceCatalog: noopAsync,
      categories: [],
      addCategory: noop,
      addOrUpdateProfile: noop,
      token,
      isAuthenticated,
      isLoadingAuth,
      login,
      logout,
      isMounted,
    }),
    [currentUser, queryClient, token, isAuthenticated, isLoadingAuth, login, logout, isMounted, noop, noopAsync]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PodsCareContext.Provider value={contextValue}>
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
      </PodsCareContext.Provider>
    </QueryClientProvider>
  );
};

export const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  if (isPublicAppRoute(pathname)) {
    return <PublicRouteProviders>{children}</PublicRouteProviders>;
  }
  return <PodsCareProvidersCore>{children}</PodsCareProvidersCore>;
};
