import { HttpClient, defaultHttpClient } from '../http-client';

export interface InventoryPart {
  id: number;
  sku: string;
  name: string;
  category: string;
  stock_quantity: number;
  min_stock_alert: number;
  unit_price: number;
  cost_price?: number;
  compatible_models?: string | string[];
  location?: string;
  is_active?: boolean;
  inventory_transactions?: InventoryTransactionItem[];
  created_at?: string;
  updated_at?: string;
}

export interface InventoryTransactionItem {
  id: number;
  part_id: number;
  branch_id: number;
  repair_order_id?: number | null;
  transaction_type: 'import' | 'export_repair' | 'export_damage' | 'adjust_inventory' | string;
  quantity: number;
  unit_cost?: number | null;
  supplier_name?: string | null;
  notes?: string | null;
  created_by_user_id?: number | null;
  created_at?: string;
  part?: Partial<InventoryPart>;
  branch?: { id: number; name: string; code?: string };
  repair_order?: { id: number; order_code: string };
  created_by_user?: { id: number; name: string };
}

export interface CreateInventoryTransactionDTO {
  part_id: number | string;
  branch_id: number | string;
  transaction_type: 'import' | 'export_repair' | 'export_damage' | 'adjust_inventory' | string;
  quantity: number;
  unit_cost?: number;
  supplier_name?: string;
  notes?: string;
  repair_order_id?: number | string | null;
}

export interface InventorySummary {
  total_sku?: number;
  total_parts?: number;
  total_quantity?: number;
  total_stock_quantity?: number;
  low_stock_count?: number;
  out_of_stock_count?: number;
  total_stock_value?: number;
  total_cost_value?: number;
  total_retail_value?: number;
}

export interface InventoryPartQueryParams {
  branch_id?: number | string;
  category?: string;
  low_stock?: boolean;
  q?: string;
  search?: string;
  page?: number;
  per_page?: number | 'all';
  all?: boolean;
}

export interface InventoryTransactionQueryParams {
  part_id?: string | number;
  transaction_type?: string;
  branch_id?: string | number;
  q?: string;
  search?: string;
  page?: number;
  per_page?: number | 'all';
  all?: boolean;
}

function normalizePaginationParams(
  params?: Record<string, string | number | boolean | undefined>
): Record<string, string | number | boolean> | undefined {
  if (!params || typeof params !== 'object') {
    return undefined;
  }

  const cleanParams: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      cleanParams[key] = value;
    }
  }

  const queryText = params.q ?? params.search;
  if (queryText !== undefined && String(queryText).trim() !== '') {
    cleanParams.q = String(queryText).trim();
  }

  if (params.per_page === 'all' || params.all === true) {
    cleanParams.per_page = 'all';
    cleanParams.all = true;
  }

  return Object.keys(cleanParams).length > 0 ? cleanParams : undefined;
}

export interface InventoryPartOptionItem {
  id: number;
  sku: string;
  name: string;
  category?: string | null;
  unit?: string | null;
  stock_quantity: number;
  retail_price?: string | number | null;
  cost_price?: string | number | null;
}

export interface InventoryPartOptionsParams {
  branch_id?: number | string;
  category?: string;
  q?: string;
  search?: string;
  limit?: number;
}

export interface InventoryDailyDeductionItem {
  id: string;
  transaction_id: number;
  repair_order_id?: number | null;
  order_code?: string | null;
  device_name?: string | null;
  issue_text?: string | null;
  part_id?: number | null;
  part_sku?: string | null;
  part_name?: string | null;
  quantity: number;
  unit?: string | null;
  created_at?: string | null;
}

export interface InventoryDailySummary {
  date: string;
  branch_id?: number | null;
  export_repair_count: number;
  total_deducted_qty: number;
  order_count: number;
  recent_deductions: InventoryDailyDeductionItem[];
}

export class InventoryService {
  constructor(private http: HttpClient = defaultHttpClient) {}

  async getPartsOptions(params?: InventoryPartOptionsParams): Promise<any> {
    return this.http.get('/api/v1/inventory/parts/options', {
      params: normalizePaginationParams(params as Record<string, string | number | boolean | undefined>),
    });
  }

  async getDailySummary(params?: { date?: string; branch_id?: number | string }): Promise<any> {
    return this.http.get('/api/v1/inventory/daily-summary', {
      params: normalizePaginationParams(params as Record<string, string | number | boolean | undefined>),
    });
  }

  async getParts(params?: InventoryPartQueryParams): Promise<any> {
    return this.http.get('/api/v1/inventory/parts', {
      params: normalizePaginationParams(params as Record<string, string | number | boolean | undefined>),
    });
  }

  async getPartById(id: string | number): Promise<any> {
    return this.http.get(`/api/v1/inventory/parts/${id}`);
  }

  async getTransactions(params?: InventoryTransactionQueryParams): Promise<any> {
    return this.http.get('/api/v1/inventory/transactions', {
      params: normalizePaginationParams(params as Record<string, string | number | boolean | undefined>),
    });
  }

  async createTransaction(dto: CreateInventoryTransactionDTO): Promise<any> {
    return this.http.post('/api/v1/inventory/transactions', dto);
  }
}

export const inventoryService = new InventoryService();
