'use client';

import React, { useState, useMemo } from 'react';
import {
  Button,
  EmptyState,
  TableSkeleton,
  ErrorFallback,
  Icon,
  PaginationBar,
} from '@podscare/ui';
import { inventoryService } from '@podscare/api-client';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../hooks/useDebounce';
import { CreatePartTransactionModal } from './CreatePartTransactionModal';
import {
  DEFAULT_ISSUE_PARTS_PRESETS,
  ALL_COMMON_ISSUE_CATALOG,
} from '../../constants/commonIssueCatalog';

export interface BranchOption {
  id: string | number;
  name: string;
  code?: string;
}

export interface BranchInventoryItem {
  id?: number;
  sku: string;
  name: string;
  category: string;
  stock: number;
  min: number;
  price: string;
  rawPrice: number;
  costPrice?: number;
  costPriceFormatted?: string;
  location: string;
  shelf: string;
  branchId: number;
  branchName: string;
  branchCode: string;
}

export interface StockTabProps {
  role?: string;
  currentUser?: any;
  branch?: string;
  branchId?: string | number;
  branches: BranchOption[];
  setBranch?: (name: string, id: string | number) => void;
  onRefreshAll?: () => void;
}

export const StockTab: React.FC<StockTabProps> = ({
  role = 'admin',
  currentUser,
  branch = 'FIXO · Quận 1',
  branchId = 1,
  branches,
  setBranch,
  onRefreshAll,
}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [selectedWarehouse, setSelectedWarehouse] = useState<string>(String(branchId || '1'));
  const [selectedShelf, setSelectedShelf] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number | 'all'>(15);
  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<string>('all');
  const [bomExpanded, setBomExpanded] = useState<boolean>(false);

  // Sync warehouse filter when context branchId changes or for non-admin
  React.useEffect(() => {
    if (role !== 'admin') {
      const userBranchId = currentUser?.branch_id || branchId || 1;
      setSelectedWarehouse(String(userBranchId));
    } else if (branchId !== undefined && branchId !== null) {
      setSelectedWarehouse(String(branchId));
    }
    setPage(1);
  }, [branchId, role, currentUser]);

  const handleWarehouseFilterChange = (val: string) => {
    if (role !== 'admin') return;
    setSelectedWarehouse(val);
    setPage(1);
    const found = branches.find((b) => String(b.id) === val);
    if (found && setBranch) {
      setBranch(found.name, found.id);
    }
  };

  // Nạp danh sách phụ tùng trực tiếp từ API
  const {
    data: apiPartsData,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['inventory-parts', selectedWarehouse, selectedCategory, onlyLowStock, debouncedSearch, page, perPage],
    queryFn: async () => {
      const res = await inventoryService.getParts({
        branch_id: selectedWarehouse && selectedWarehouse !== 'all' ? Number(selectedWarehouse) : undefined, // branch_id: selectedWarehouse ? Number(selectedWarehouse) : undefined
        category: selectedCategory || undefined,
        low_stock: onlyLowStock ? true : undefined,
        q: debouncedSearch.trim() || undefined,
        page: perPage === 'all' ? 1 : page,
        per_page: perPage,
        all: perPage === 'all' ? true : undefined,
      });
      return res?.data || res;
    },
  });

  const allParts: BranchInventoryItem[] = useMemo(() => {
    const raw = apiPartsData?.data || apiPartsData;
    const list = Array.isArray(raw) ? raw : [];
    const activeBranch = branches.find((b) => String(b.id) === selectedWarehouse) || {
      id: Number(selectedWarehouse) || 1,
      name: branch || 'FIXO · Quận 1',
      code: 'Q1',
    };

    return list.map((p: any) => {
      const stock = Number(p.stock_quantity) || 0;
      const min = Number(p.min_stock_alert) || 5;
      const rawPrice = Number(p.retail_price) || Number(p.unit_price) || 0;
      const costPrice =
        p.cost_price !== undefined && p.cost_price !== null ? Number(p.cost_price) : undefined;
      const costPriceFormatted =
        costPrice !== undefined
          ? new Intl.NumberFormat('vi-VN').format(costPrice) + ' ₫'
          : undefined;
      const loc = p.storage_location || p.location || 'Kệ A · Tầng 1';
      const shelf = loc.split('·')?.[0]?.trim() || 'Kệ A';

      return {
        id: p.id,
        sku: p.sku || `PART-${p.id}`,
        name: p.name,
        category: p.category || 'Linh kiện',
        stock,
        min,
        price: rawPrice ? new Intl.NumberFormat('vi-VN').format(rawPrice) + ' ₫' : '—',
        rawPrice,
        costPrice,
        costPriceFormatted,
        location: loc,
        shelf,
        branchId: Number(activeBranch.id) || 1,
        branchName: activeBranch.name,
        branchCode: activeBranch.code || 'Q1',
      };
    });
  }, [apiPartsData, branches, selectedWarehouse, branch]);

  // Danh sách kệ
  const availableShelves = useMemo(() => {
    const set = new Set(allParts.map((item) => item.shelf).filter(Boolean));
    return Array.from(set).sort();
  }, [allParts]);

  // Danh mục
  const categoriesList = useMemo(() => {
    const set = new Set(allParts.map((item) => item.category).filter(Boolean));
    return Array.from(set).sort();
  }, [allParts]);

  // Lọc theo kệ
  const filtered = useMemo(() => {
    return allParts.filter((item) => {
      if (selectedShelf && item.shelf !== selectedShelf) {
        return false;
      }
      return true;
    });
  }, [allParts, selectedShelf]);

  // Summary statistics (ưu tiên lấy từ apiPartsData.summary của Backend, fallback sang mảng hiện tại)
  const serverSummary = apiPartsData?.summary;
  const stats = useMemo(() => {
    const fallbackTotalItems = filtered.reduce((acc, curr) => acc + curr.stock, 0);
    const fallbackLowStockCount = filtered.filter((i) => i.stock <= i.min).length;
    const fallbackOutOfStockCount = filtered.filter((i) => i.stock <= 0).length;
    const fallbackTotalEstValue = filtered.reduce((acc, curr) => acc + curr.stock * curr.rawPrice, 0);
    const fallbackTotalCostValue = filtered.reduce(
      (acc, curr) => acc + curr.stock * (curr.costPrice || 0),
      0
    );

    const skuCount =
      serverSummary?.total_sku ??
      serverSummary?.total_parts ??
      apiPartsData?.total ??
      filtered.length;
    const totalItems =
      serverSummary?.total_quantity ??
      serverSummary?.total_stock_quantity ??
      fallbackTotalItems;
    const lowStockCount =
      serverSummary?.low_stock_count ?? fallbackLowStockCount;
    const outOfStockCount =
      serverSummary?.out_of_stock_count ?? fallbackOutOfStockCount;
    const rawCostValue =
      serverSummary?.total_stock_value ??
      serverSummary?.total_cost_value ??
      fallbackTotalCostValue;

    return {
      skuCount,
      totalItems,
      lowStockCount,
      outOfStockCount,
      totalEstValue: new Intl.NumberFormat('vi-VN').format(fallbackTotalEstValue) + ' ₫',
      totalCostValue: new Intl.NumberFormat('vi-VN').format(Number(rawCostValue) || 0) + ' ₫',
    };
  }, [filtered, serverSummary, apiPartsData]);

  const total = apiPartsData?.total ?? filtered.length;
  const currentPage = apiPartsData?.current_page ?? page;
  const lastPage = apiPartsData?.last_page ?? 1;
  const from = apiPartsData?.from ?? (filtered.length > 0 ? 1 : 0);
  const to = apiPartsData?.to ?? filtered.length;

  const currentWarehouseName =
    selectedWarehouse === 'all'
      ? 'Toàn bộ chi nhánh'
      : branches.find((b) => String(b.id) === selectedWarehouse)?.name || branch;

  return (
    <div className="space-y-4">
      {/* Sub-header & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-[#87958e] uppercase tracking-wider">
          <span>TỒN KHO LINH KIỆN</span>
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#176b58] shrink-0" />
          <span className="text-[#176b58] font-bold whitespace-nowrap shrink-0">
            {currentWarehouseName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setSearch('');
              setSelectedShelf('');
              setSelectedCategory('');
              setOnlyLowStock(false);
              setPage(1);
              refetch();
            }}
          >
            Đặt lại bộ lọc
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setTransactionModalOpen(true)}
          >
            + Tạo phiếu nhập / xuất
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={`grid grid-cols-2 ${role === 'admin' ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2.5 sm:gap-3`}>
        <div className="bg-white p-3 rounded-[9px] border border-[#e5ece8] shadow-card">
          <span className="text-[11px] text-[#758780] font-semibold block uppercase tracking-wider">
            MÃ LINH KIỆN
          </span>
          <b className="font-heading text-xl sm:text-2xl text-[#1c302b] block mt-0.5 tabular-nums whitespace-nowrap">
            {stats.skuCount} <small className="text-xs font-normal text-[#86968f]">SKU</small>
          </b>
          <span className="text-[11px] text-[#28805e]">Trong phạm vi kho</span>
        </div>

        <div className="bg-white p-3 rounded-[9px] border border-[#e5ece8] shadow-card">
          <span className="text-[11px] text-[#758780] font-semibold block uppercase tracking-wider">
            TỔNG SỐ LƯỢNG TỒN
          </span>
          <b className="font-heading text-xl sm:text-2xl text-[#176b58] block mt-0.5 tabular-nums whitespace-nowrap">
            {stats.totalItems} <small className="text-xs font-normal text-[#86968f]">cái</small>
          </b>
          <span className="text-[11px] text-[#556960]">Đang sẵn sàng cấp phát</span>
        </div>

        <div className="bg-white p-3 rounded-[9px] border border-[#e5ece8] shadow-card">
          <span className="text-[11px] text-[#758780] font-semibold block uppercase tracking-wider">
            CẢNH BÁO SẮP HẾT
          </span>
          <b
            className={`font-heading text-xl sm:text-2xl block mt-0.5 tabular-nums whitespace-nowrap ${
              stats.lowStockCount > 0 ? 'text-[#bc5b52]' : 'text-[#28805e]'
            }`}
          >
            {stats.lowStockCount} <small className="text-xs font-normal text-[#86968f]">mã</small>
          </b>
          <span
            className={`text-[11px] font-semibold ${
              stats.lowStockCount > 0 ? 'text-[#bc5b52]' : 'text-[#28805e]'
            }`}
          >
            {stats.lowStockCount > 0 ? 'Cần làm phiếu nhập kho' : 'Mức tồn an toàn'}
          </span>
        </div>

        {/* Inventory Cost Valuation for Admin */}
        {role === 'admin' && (
          <div className="bg-white p-3 rounded-[9px] border border-[#e5ece8] shadow-card min-w-0">
            <span className="text-[11px] text-[#758780] font-semibold block uppercase tracking-wider">
              TỔNG GIÁ TRỊ VỐN KHO
            </span>
            <b className="font-heading text-lg sm:text-xl text-[#176b58] block mt-0.5 truncate tabular-nums">
              {stats.totalCostValue}
            </b>
            <span className="text-[11px] text-[#81918a]">Giá vốn bình quân</span>
          </div>
        )}
      </div>

      {/* Filters Bar & Table */}
      <div className="bg-white rounded-[10px] border border-[#e5ece8] p-3.5 sm:p-4 shadow-card space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2.5 pb-3 border-b border-[#f0f3f1]">
          <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2 lg:flex-1 lg:min-w-0">
            {/* Search */}
            <div className="relative w-full lg:flex-1 lg:min-w-[180px] lg:max-w-[260px]">
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm mã SKU, tên, vị trí..."
                className="w-full h-9 py-0 px-3 box-border border border-[#e4eae6] rounded-[8px] text-xs leading-none text-[#2b3a32] bg-white outline-none focus:border-[#75a994] focus:ring-2 focus:ring-[#176b58]/10 transition-all placeholder:text-[#9aa59f]"
              />
            </div>

            {/* Warehouse, Shelf & Category Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:items-center gap-2 w-full lg:w-auto">
              {/* Warehouse Selector */}
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs text-[#7c8b84] font-medium hidden lg:inline whitespace-nowrap">Kho:</span>
                {role === 'admin' ? (
                  <select
                    value={selectedWarehouse}
                    onChange={(e) => handleWarehouseFilterChange(e.target.value)}
                    className="w-full lg:w-auto h-9 py-0 px-2.5 box-border border border-[#d6dfda] rounded-[8px] text-xs leading-9 text-[#1c302b] bg-[#f9fbf9] font-medium outline-none focus:border-[#75a994] cursor-pointer"
                  >
                    <option value="all">Tất cả chi nhánh / kho</option>
                    {branches
                      .filter((b) => b.id !== 'all')
                      .map((b) => (
                        <option key={b.id} value={String(b.id)}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                  </select>
                ) : (
                  <div className="w-full lg:w-auto h-9 border border-[#d6dfda] rounded-[8px] px-2.5 text-xs text-[#176b58] bg-[#eaf4ef] font-semibold flex items-center gap-1.5 cursor-default select-none pointer-events-none">
                    <Icon name="building" size={14} className="text-[#176b58] shrink-0" />
                    <span className="truncate">{branch}</span>
                  </div>
                )}
              </div>

              {/* Shelf Location Filter */}
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs text-[#7c8b84] font-medium hidden lg:inline whitespace-nowrap">Kệ:</span>
                <select
                  value={selectedShelf}
                  onChange={(e) => {
                    setSelectedShelf(e.target.value);
                    setPage(1);
                  }}
                  className="w-full lg:w-auto h-9 py-0 px-2.5 box-border border border-[#e4eae6] rounded-[8px] text-xs leading-9 text-[#4c5c54] bg-white outline-none focus:border-[#75a994] cursor-pointer"
                >
                  <option value="">Tất cả vị trí kệ</option>
                  {availableShelves.map((sh) => (
                    <option key={sh} value={sh}>
                      {sh}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category Filter */}
              <div className="flex items-center gap-1.5 min-w-0">
                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setPage(1);
                  }}
                  className="w-full lg:w-auto h-9 py-0 px-2.5 box-border border border-[#e4eae6] rounded-[8px] text-xs leading-9 text-[#4c5c54] bg-white outline-none focus:border-[#75a994] cursor-pointer"
                >
                  <option value="">Tất cả danh mục</option>
                  {categoriesList.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Low stock toggle */}
          <label className="flex items-center gap-2 cursor-pointer select-none h-9 px-3 py-0 box-border rounded-[8px] bg-[#f7f9f7] hover:bg-[#eff4f1] transition-colors border border-[#e2eae5] whitespace-nowrap w-full lg:w-auto shrink-0">
            <input
              type="checkbox"
              checked={onlyLowStock}
              onChange={(e) => {
                setOnlyLowStock(e.target.checked);
                setPage(1);
              }}
              className="w-4 h-4 rounded text-[#176b58] accent-[#176b58] cursor-pointer shrink-0"
            />
            <span className="text-xs font-semibold text-[#bc5b52]">Chỉ xem mã sắp hết hàng</span>
          </label>
        </div>

        {/* Table (Desktop) + Card View (Mobile) / Skeleton / Empty State */}
        {isError ? (
          <ErrorFallback onRetry={() => refetch()} />
        ) : isLoading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Không tìm thấy linh kiện nào phù hợp"
            description="Thử thay đổi bộ lọc tìm kiếm hoặc tạo phiếu nhập thêm linh kiện mới vào kho."
            actionLabel="Tạo phiếu nhập kho ngay"
            onAction={() => setTransactionModalOpen(true)}
          />
        ) : (
          <>
            {/* Desktop Table (zero horizontal overflow at 1280x800 & 1440x900) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-y border-[#f0f3f1] bg-[#fafbfa] text-[11px] font-bold text-[#8fa096] uppercase tracking-wider h-9 whitespace-nowrap">
                    <th className="px-2.5">Mã SKU / Nhóm</th>
                    <th className="px-2.5">Tên linh kiện</th>
                    <th className="px-2.5">Kho &amp; Vị trí</th>
                    <th className="px-2.5 text-right">Tồn / Tối thiểu</th>
                    {role === 'admin' && <th className="px-3">Giá vốn (MAC)</th>}
                    <th className="px-2.5 text-right">Giá bán lẻ</th>
                    <th className="px-2.5 text-right">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f3f2] text-sm">
                  {filtered.map((item) => {
                    const isLow = item.stock <= item.min;
                    return (
                      <tr
                        key={`${item.branchId}-${item.sku}`}
                        className="hover:bg-[#fafcfa] transition-colors"
                      >
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-xs text-[#176b58]">
                            {item.sku}
                          </div>
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-[#f2f5f3] text-[#556960] text-[10px] font-medium">
                            {item.category}
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 font-medium text-[#1c302b] text-[13px] leading-snug">
                          {item.name}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div className="inline-flex items-center gap-1.5 font-medium text-[#2d4239]">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#e8f2ec] text-[#176b58] shrink-0">
                              {item.branchCode}
                            </span>
                            <span className="text-xs truncate max-w-[120px]">{item.branchName}</span>
                          </div>
                          <div className="text-[11px] text-[#6e7f77] font-mono mt-0.5 whitespace-nowrap">
                            {item.location}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right whitespace-nowrap tabular-nums">
                          <div>
                            <b className={`font-mono text-sm ${isLow ? 'text-[#bc5b52]' : 'text-[#1c302b]'}`}>
                              {item.stock}
                            </b>{' '}
                            <small className="text-xs text-[#8b9991]">cái</small>
                          </div>
                          <div className="text-[11px] font-mono text-[#829289]">
                            Tối thiểu: {item.min}
                          </div>
                        </td>
                        {role === 'admin' && (
                          <td className="px-3 py-2.5 font-semibold text-[#176b58] font-mono text-xs whitespace-nowrap tabular-nums">
                            {item.costPriceFormatted ?? '—'}
                          </td>
                        )}
                        <td className="px-2.5 py-2.5 text-right font-semibold text-[#485951] font-mono text-xs whitespace-nowrap tabular-nums">
                          {item.price}
                        </td>
                        <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                          {isLow ? (
                            <span className="inline-block px-2 py-0.5 rounded-[10px] text-xs font-bold bg-[#fbefed] text-[#bc5b52] border border-[#f5d5d0]">
                              Cần nhập kho
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded-[10px] text-xs font-bold bg-[#eaf4ef] text-[#28805e]">
                              Đủ tồn kho
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View (390px 1-hand friendly, zero horizontal overflow) */}
            <div className="md:hidden space-y-2.5">
              {filtered.map((item) => {
                const isLow = item.stock <= item.min;
                return (
                  <div
                    key={`m-${item.branchId}-${item.sku}`}
                    className="rounded-[10px] border border-[#e5ece8] bg-[#fcfdfc] p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#176b58]">
                            {item.sku}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#f2f5f3] text-[#556960] text-[10px] font-medium">
                            {item.category}
                          </span>
                        </div>
                        <div className="font-semibold text-sm text-[#1c302b] mt-1 leading-snug">
                          {item.name}
                        </div>
                      </div>
                      {isLow ? (
                        <span className="shrink-0 px-2 py-0.5 rounded-[10px] text-[11px] font-bold bg-[#fbefed] text-[#bc5b52] border border-[#f5d5d0] whitespace-nowrap">
                          Cần nhập kho
                        </span>
                      ) : (
                        <span className="shrink-0 px-2 py-0.5 rounded-[10px] text-[11px] font-bold bg-[#eaf4ef] text-[#28805e] whitespace-nowrap">
                          Đủ tồn kho
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#586961]">
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#e8f2ec] text-[#176b58]">
                        {item.branchCode}
                      </span>
                      <span className="truncate">{item.branchName}</span>
                      <span className="text-[#a0afa7]">·</span>
                      <span className="font-mono text-[11px]">{item.location}</span>
                    </div>

                    <div
                      className={`grid ${
                        role === 'admin' ? 'grid-cols-3' : 'grid-cols-2'
                      } gap-2 pt-2 border-t border-[#edf2ef] text-xs`}
                    >
                      <div>
                        <span className="text-[10px] text-[#758780] uppercase font-semibold block">
                          Tồn kho
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums whitespace-nowrap ${
                            isLow ? 'text-[#bc5b52]' : 'text-[#1c302b]'
                          }`}
                        >
                          {item.stock} cái
                        </span>
                        <span className="text-[10px] text-[#829289] block tabular-nums">
                          Tối thiểu {item.min}
                        </span>
                      </div>

                      {role === 'admin' && (
                        <div>
                          <span className="text-[10px] text-[#758780] uppercase font-semibold block">
                            Giá vốn bình quân
                          </span>
                          <span className="font-mono font-semibold text-[#176b58] tabular-nums whitespace-nowrap">
                            {item.costPriceFormatted ?? '—'}
                          </span>
                        </div>
                      )}

                      <div className={role === 'admin' ? 'text-right' : 'text-right'}>
                        <span className="text-[10px] text-[#758780] uppercase font-semibold block">
                          Giá bán lẻ
                        </span>
                        <span className="font-mono font-semibold text-[#485951] tabular-nums whitespace-nowrap">
                          {item.price}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <PaginationBar
          testIdPrefix="inventory-stock"
          itemLabel="mã linh kiện"
          currentPage={currentPage}
          lastPage={lastPage}
          total={total}
          from={from}
          to={to}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={setPerPage}
          isLoading={isLoading}
        />
      </div>

      {/* Bảng Định mức Lỗi Sửa Chữa ↔ Linh Kiện Kho (Accordion thu gọn mặc định) */}
      <div
        data-testid="inventory-issue-parts-mapping-panel"
        className="bg-white rounded-[10px] border border-[#cde2d6] px-4 py-3 sm:px-5 sm:py-3.5 shadow-card"
      >
        <button
          type="button"
          data-testid="inventory-bom-accordion-toggle"
          aria-expanded={bomExpanded}
          onClick={() => setBomExpanded((prev) => !prev)}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#176b58] text-white text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                BOM ĐỊNH MỨC TRỪ KHO
              </span>
              <h3 className="font-heading font-bold text-sm sm:text-base text-[#1c302b] m-0">
                Định mức Lỗi Sửa Chữa ↔ Linh Kiện Kho (Tự động trừ khi tạo đơn)
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-semibold text-[#176b58] bg-[#eaf4ef] border border-[#cde2d6] px-2 py-0.5 rounded-[6px] tabular-nums whitespace-nowrap">
              {DEFAULT_ISSUE_PARTS_PRESETS.length} nhóm lỗi · {ALL_COMMON_ISSUE_CATALOG.length} mã lỗi
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#4c5c54] whitespace-nowrap">
              <span>{bomExpanded ? 'Thu gọn' : 'Xem định mức'}</span>
              <Icon
                name="chevronDown"
                size={15}
                className={`transition-transform duration-150 ${bomExpanded ? 'rotate-180' : ''}`}
              />
            </span>
          </div>
        </button>

        {bomExpanded && (
          <div className="mt-3.5 pt-3.5 border-t border-[#eaf1ed] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs text-[#6e7f77] m-0">
                Mỗi lỗi khách báo khi tạo đơn sửa chữa sẽ tự động gắn mã SKU linh kiện tương ứng và trừ trực tiếp khỏi tồn kho chi nhánh.
              </p>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'AirPods', 'Apple Watch', 'Apple Pencil'] as const).map((cat) => {
                  const active = presetCategoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      data-testid={`issue-parts-preset-filter-${cat.toLowerCase().replace(/\s+/g, '-')}`}
                      onClick={() => setPresetCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-[7px] text-xs font-bold transition-all cursor-pointer border whitespace-nowrap ${
                        active
                          ? 'bg-[#176b58] text-white border-[#176b58]'
                          : 'bg-[#f7faf8] text-[#4c5c54] border-[#dce6e0] hover:bg-[#eaf4ef]'
                      }`}
                    >
                      {cat === 'all' ? 'Tất cả thiết bị' : cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Desktop BOM table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-y border-[#f0f3f1] bg-[#f8fbf9] text-[11px] font-bold text-[#6e7f77] uppercase tracking-wider h-9 whitespace-nowrap">
                    <th className="px-2.5">Thiết bị</th>
                    <th className="px-2.5">Lỗi sửa chữa phổ biến</th>
                    <th className="px-2.5">Linh kiện kho gắn liền</th>
                    <th className="px-2.5 text-center">Định mức trừ</th>
                    <th className="px-2.5 text-right">Tồn hiện tại</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f3f2] text-sm">
                  {DEFAULT_ISSUE_PARTS_PRESETS.filter(
                    (p) => presetCategoryFilter === 'all' || p.category === presetCategoryFilter
                  ).map((preset) => (
                    <tr key={preset.id} className="hover:bg-[#fafcfa] transition-colors">
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-[6px] bg-[#eaf4ef] text-[#176b58] text-xs font-bold border border-[#cde2d6]">
                          {preset.category}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 font-semibold text-xs text-[#1c302b]">
                        {preset.issue_label}
                      </td>
                      <td className="px-2.5 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {preset.linked_parts.map((pt) => (
                            <span
                              key={`${preset.id}-${pt.part_sku}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#f4faf7] border border-[#c6e0d2] text-xs font-medium text-[#1c302b]"
                            >
                              <span className="font-mono font-bold text-[#176b58]">{pt.part_sku}</span>
                              <span>· {pt.part_name}</span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-center whitespace-nowrap tabular-nums">
                        <div className="flex flex-wrap justify-center gap-1">
                          {preset.linked_parts.map((pt) => (
                            <span
                              key={`${preset.id}-qty-${pt.part_sku}`}
                              className="inline-block font-mono text-xs font-bold text-[#bc5b52] bg-[#fbefed] border border-[#f5d5d0] px-1.5 py-0.5 rounded"
                            >
                              -{pt.quantity} {pt.unit}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-right whitespace-nowrap tabular-nums">
                        <div className="flex flex-col items-end gap-0.5">
                          {preset.linked_parts.map((pt) => {
                            const matchedStock = allParts.find(
                              (item) => item.sku.toUpperCase() === pt.part_sku.toUpperCase()
                            );
                            const stockVal = matchedStock ? matchedStock.stock : undefined;
                            const isLow =
                              matchedStock !== undefined && matchedStock.stock <= matchedStock.min;
                            return (
                              <span
                                key={`${preset.id}-stock-${pt.part_sku}`}
                                className={`inline-flex items-center gap-1 text-xs font-mono font-bold ${
                                  stockVal === undefined
                                    ? 'text-[#556960]'
                                    : isLow
                                    ? 'text-[#bc5b52]'
                                    : 'text-[#28805e]'
                                }`}
                              >
                                <span>{pt.part_sku}:</span>
                                <span>
                                  {stockVal !== undefined ? `${stockVal} cái` : 'Sẵn sàng'}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile BOM cards */}
            <div className="md:hidden space-y-2.5">
              {DEFAULT_ISSUE_PARTS_PRESETS.filter(
                (p) => presetCategoryFilter === 'all' || p.category === presetCategoryFilter
              ).map((preset) => (
                <div
                  key={`m-${preset.id}`}
                  className="rounded-[9px] border border-[#e5ece8] bg-[#fafcfa] p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#eaf4ef] text-[#176b58] text-[11px] font-bold border border-[#cde2d6]">
                      {preset.category}
                    </span>
                    <span className="font-semibold text-[#1c302b] text-right">
                      {preset.issue_label}
                    </span>
                  </div>
                  <div className="space-y-1.5 pt-1.5 border-t border-[#e8f0ec]">
                    {preset.linked_parts.map((pt) => {
                      const matchedStock = allParts.find(
                        (item) => item.sku.toUpperCase() === pt.part_sku.toUpperCase()
                      );
                      const stockVal = matchedStock ? matchedStock.stock : undefined;
                      const isLow =
                        matchedStock !== undefined && matchedStock.stock <= matchedStock.min;
                      return (
                        <div
                          key={`m-${preset.id}-${pt.part_sku}`}
                          className="flex items-center justify-between gap-2 bg-white rounded-[6px] px-2.5 py-1.5 border border-[#e5ece8]"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-[#176b58]">{pt.part_sku}</span>
                            <div className="text-[11px] text-[#556960] truncate">{pt.part_name}</div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <span className="font-mono font-bold text-[#bc5b52] block">
                              -{pt.quantity} {pt.unit}
                            </span>
                            <span
                              className={`font-mono text-[10px] font-semibold ${
                                stockVal === undefined
                                  ? 'text-[#556960]'
                                  : isLow
                                  ? 'text-[#bc5b52]'
                                  : 'text-[#28805e]'
                              }`}
                            >
                              {stockVal !== undefined ? `Tồn: ${stockVal}` : 'Sẵn sàng'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Transaction Modal */}
      {transactionModalOpen && (
        <CreatePartTransactionModal
          isOpen={transactionModalOpen}
          onClose={() => setTransactionModalOpen(false)}
          onSuccess={() => {
            refetch();
            onRefreshAll?.();
          }}
          parts={allParts}
          branchId={selectedWarehouse === 'all' ? 1 : Number(selectedWarehouse) || 1}
          branchName={currentWarehouseName}
          role={role}
        />
      )}
    </div>
  );
};
