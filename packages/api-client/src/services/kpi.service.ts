import { HttpClient, defaultHttpClient } from '../http-client';
import type {
  OperationalSummary,
  OperationalReconciliation,
  ActionableTasks,
  DashboardKpiResponse,
  TechnicianKpiItem,
  CskhKpiItem,
  StaffKpiItem,
  StaffKpiSummary,
  StaffPerformanceSummary,
  StaffPerformanceData,
  StaffKpiFilterParams,
  ApiResponse,
} from '@podscare/types';

export type {
  OperationalSummary,
  OperationalReconciliation,
  ActionableTasks,
  DashboardKpiResponse,
  TechnicianKpiItem,
  CskhKpiItem,
  StaffKpiItem,
  StaffKpiSummary,
  StaffPerformanceSummary,
  StaffPerformanceData,
  StaffKpiFilterParams,
};

export interface KpiSummary {
  total_technicians?: number;
  total_orders?: number;
  total_completed: number;
  completed?: number;
  total_rework?: number;
  rework_needed?: number;
  warranty_count?: number;
  warranty_rate?: number;
  warranty_rate_formatted?: string;
  qc_pass_rate?: number;
  avg_processing_time_minutes?: number;
  avg_processing_time_hours?: number;
  avg_processing_time_formatted?: string;
  avg_repair_days: string;
  customer_satisfaction: string;
}

export interface KpiData {
  summary: KpiSummary;
  staff: StaffKpiItem[];
}

export interface DashboardStats {
  active_orders?: number;
  today_orders?: number;
  daily_revenue?: number;
  daily_revenue_formatted?: string;
  selected_date?: string;
  from_date?: string;
  to_date?: string;
  selected_date_revenue?: number;
  selected_date_revenue_formatted?: string;
  selected_date_completed_orders?: number;
  monthly_revenue?: number;
  monthly_revenue_formatted?: string;
  total_revenue?: number;
  revenue_display?: string;
  qc_pass_rate?: number;
  completed_orders?: number;
  total_uncollected_amount?: number;
  total_uncollected_amount_formatted?: string;
  ready_for_pickup_orders_count?: number;
  in_workshop_orders_count?: number;
  ready_for_pickup_amount?: number;
  in_workshop_amount?: number;
  selected_date_ready_for_pickup_orders_count?: number;
  selected_date_in_workshop_orders_count?: number;
  selected_date_ready_for_pickup_amount?: number;
  selected_date_in_workshop_amount?: number;
  monthly_ready_for_pickup_orders_count?: number;
  monthly_in_workshop_orders_count?: number;
  monthly_ready_for_pickup_amount?: number;
  monthly_in_workshop_amount?: number;
  period_operational_summary?: OperationalSummary;
  period_reconciliation?: OperationalReconciliation;
  period_workload_by_status?: Record<string, number>;
  reconciliation?: {
    handed_over_count: number;
    handed_over_revenue: number;
    handed_over_revenue_formatted: string;
    ready_for_pickup_count: number;
    ready_for_pickup_amount: number;
    ready_for_pickup_amount_formatted: string;
    in_workshop_count: number;
    in_workshop_amount: number;
    in_workshop_amount_formatted: string;
    total_uncollected_amount?: number;
    total_uncollected_amount_formatted?: string;
  };
  operational_summary?: OperationalSummary;
  actionable_tasks?: ActionableTasks;
  [key: string]: any;
}

export interface RevenueChartPoint {
  date: string;
  revenue: number;
  orders_count?: number;
  [key: string]: any;
}

export interface DashboardKpiData {
  stats?: DashboardStats;
  status_distribution?: Record<string, number>;
  revenue_chart?: RevenueChartPoint[];
  recent_orders?: any[];
  operational_summary?: OperationalSummary;
  actionable_tasks?: ActionableTasks;
  [key: string]: any;
}

export interface KpiOrdersBreakdownParams {
  period?: 'month' | 'day';
  date?: string;
  from_date?: string;
  to_date?: string;
  branch_id?: string | number;
  bucket?: 'all' | 'collected' | 'uncollected' | 'ready_for_pickup' | 'in_workshop' | 'completed' | 'unpaid_completed';
  status?: string;
  q?: string;
  search?: string;
  sort_by?: 'created_at' | 'customer' | 'order' | 'total' | 'collected' | 'uncollected';
  sort_dir?: 'asc' | 'desc';
  page?: number;
  per_page?: number | 'all';
  all?: boolean;
}

export interface KpiOrdersBreakdownSummary {
  period?: string;
  from_date?: string;
  to_date?: string;
  total_revenue: number;
  collected_amount: number;
  uncollected_amount: number;
  cash_amount: number;
  transfer_amount: number;
  orders_count: number;
  completed_orders_count: number;
  uncollected_orders_count: number;
  ready_for_pickup_orders_count?: number;
  in_workshop_orders_count?: number;
  ready_for_pickup_amount?: number;
  in_workshop_amount?: number;
}

export class KpiService {
  constructor(private http: HttpClient = defaultHttpClient) {}

  async getStaffKpi(
    params?: StaffKpiFilterParams
  ): Promise<ApiResponse<StaffPerformanceData>> {
    return this.http.get('/api/v1/kpi/staff', { params: params as Record<string, string | number | boolean | undefined> });
  }

  async getDashboardKpi(params?: {
    branch_id?: string | number;
    period?: string;
    date?: string;
    from_date?: string;
    to_date?: string;
    actionable_limit?: number;
    fresh?: boolean;
  }): Promise<any> {
    return this.http.get('/api/v1/kpi/dashboard', { params });
  }

  async getOrdersBreakdown(params?: KpiOrdersBreakdownParams): Promise<any> {
    const queryParams: Record<string, any> = {
      ...params,
      q: params?.q || params?.search,
    };
    if (params?.per_page === 'all' || params?.all === true) {
      queryParams.per_page = 'all';
      queryParams.all = true;
    }
    return this.http.get('/api/v1/kpi/orders-breakdown', { params: queryParams });
  }
}

export const kpiService = new KpiService();
