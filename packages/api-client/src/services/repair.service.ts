import { HttpClient, defaultHttpClient } from '../http-client';
import type {
  CreateIntakeDTO,
  UpdateOrderDTO,
  UpdateOrderQuoteDTO,
  CompleteTechOrderDTO,
  AddAdditionalServiceDTO,
  SimpleCheckoutPayload,
  HandoverPayload,
  OrderFilterDTO,
} from '@podscare/types';

export interface OrderSidebarCounts {
  total: number;
  open: number;
  repairs_count: number;
  in_workshop: number;
  waiting_pickup: number;
  waiting_qc: number;
  qc_count: number;
  waiting_approval: number;
  waiting_parts: number;
  in_repair: number;
  completed: number;
  special_parts_pending: number;
  by_status: Record<string, number>;
}

export class RepairService {
  constructor(private http: HttpClient = defaultHttpClient) {}

  async getSidebarCounts(params?: { branch_id?: number | string }): Promise<any> {
    const cleanParams: Record<string, string | number> = {};
    if (params?.branch_id !== undefined && params.branch_id !== '' && params.branch_id !== 'all') {
      cleanParams.branch_id = params.branch_id;
    }
    return this.http.get('/api/v1/orders/sidebar-counts', {
      params: Object.keys(cleanParams).length > 0 ? cleanParams : undefined,
    });
  }

  async getRepairs(params?: OrderFilterDTO): Promise<any> {
    const queryParams: Record<string, any> = {
      ...params,
      q: params?.q || params?.search,
    };
    if (params?.per_page === 'all' || params?.all === true) {
      queryParams.per_page = 'all';
      queryParams.all = true;
    }
    return this.http.get('/api/v1/orders', {
      params: queryParams,
    });
  }

  async getOrders(params?: any): Promise<any> {
    return this.getRepairs(params);
  }

  async getRepairById(id: string | number): Promise<any> {
    return this.http.get(`/api/v1/orders/${id}`);
  }

  async createIntake(dto: CreateIntakeDTO | Record<string, any>): Promise<any> {
    return this.http.post('/api/v1/orders', dto);
  }

  async update(id: string | number, payload: UpdateOrderDTO | Record<string, any>): Promise<any> {
    return this.http.put(`/api/v1/orders/${id}`, payload);
  }

  async updateOrder(id: string | number, payload: UpdateOrderDTO | Record<string, any>): Promise<any> {
    return this.update(id, payload);
  }

  async adminUpdate(id: string | number, payload: UpdateOrderDTO | Record<string, any>): Promise<any> {
    return this.update(id, payload);
  }

  async adminUpdateOrder(id: string | number, payload: UpdateOrderDTO | Record<string, any>): Promise<any> {
    return this.update(id, payload);
  }

  async delete(id: string | number): Promise<any> {
    return this.http.delete(`/api/v1/orders/${id}`);
  }

  async deleteOrder(id: string | number): Promise<any> {
    return this.delete(id);
  }

  async simpleCheckout(
    id: string | number,
    payload: SimpleCheckoutPayload | {
      payment_method: 'cash' | 'bank_transfer' | string;
      amount?: number;
      service_price?: number;
      notes?: string;
      transaction_ref?: string;
      auto_confirm?: boolean;
      discount_type?: 'none' | 'percent' | 'fixed';
      discount_value?: number;
      discount_amount?: number;
      warranty_months?: 3 | 6 | 9 | 12;
      warranty_terms_days?: number;
    }
  ): Promise<any> {
    return this.http.post('/api/v1/payments', {
      repair_order_id: id,
      auto_confirm: true,
      ...payload,
    });
  }

  async transition(
    id: string | number,
    payload: { transition: string; [key: string]: any }
  ): Promise<any> {
    return this.http.post(`/api/v1/orders/${id}/transition`, payload);
  }

  async updatePartsNote(
    id: string | number,
    data: {
      parts_needed?: string;
      repair_note?: string;
      parts_note?: string;
      additional_issue?: {
        name: string;
        note?: string;
        linked_parts?: any[];
      };
    }
  ): Promise<any> {
    return this.http.patch(`/api/v1/orders/${id}/parts-note`, data);
  }

  async updateStatus(
    id: string | number,
    status: string,
    extraOrType?: string | Record<string, any>
  ): Promise<any> {
    const payload =
      typeof extraOrType === 'object' && extraOrType !== null
        ? { transition: status, ...extraOrType }
        : { transition: status, statusType: extraOrType };
    return this.transition(id, payload);
  }

  async updateQuote(
    dto: UpdateOrderQuoteDTO | { orderId: string | number; amount: number; warranty?: string; note: string }
  ): Promise<any> {
    return this.http.post('/api/v1/quotes', dto);
  }

  async acceptOrder(id: string | number, techName?: string): Promise<any> {
    return this.transition(id, { transition: 'assigned', techName });
  }

  async startRepair(id: string | number): Promise<any> {
    return this.transition(id, { transition: 'in_repair' });
  }

  async completeTechOrder(
    dto: CompleteTechOrderDTO | { orderId: string | number; repairNote: string; partsUsed?: string; finalCheck?: string }
  ): Promise<any> {
    return this.transition(dto.orderId, {
      transition: 'waiting_qc',
      repair_note: dto.repairNote,
      parts_used: dto.partsUsed,
      final_check: dto.finalCheck,
    });
  }

  async approveByCustomer(id: string | number): Promise<any> {
    return this.transition(id, { transition: 'waiting_tech' });
  }

  async handover(id: string | number): Promise<any> {
    return this.transition(id, { transition: 'completed' });
  }

  async handoverOrder(id: string | number, payload: HandoverPayload): Promise<any> {
    return this.http.post(`/api/v1/orders/${id}/handover`, payload);
  }

  async trackOrder(code: string | number, phone?: string): Promise<any> {
    return this.http.get(`/api/v1/tracking/${encodeURIComponent(String(code))}`, {
      params: phone ? { phone } : undefined,
    });
  }

  async storeChecklist(id: string | number, payload: Record<string, any>): Promise<any> {
    return this.http.post(`/api/v1/orders/${id}/checklists`, payload);
  }

  async uploadPhoto(
    id: string | number,
    payload: FormData | { photo_url: string; photo_type?: string; caption?: string }
  ): Promise<any> {
    return this.http.post(`/api/v1/orders/${id}/photos`, payload);
  }

  async addAdditionalService(
    orderId: string | number,
    data: AddAdditionalServiceDTO | { name: string; price: number; service_id?: number | null; note?: string | null }
  ): Promise<any> {
    return this.http.post(`/api/v1/orders/${orderId}/additional-services`, data);
  }

  async deleteAdditionalService(
    orderId: string | number,
    serviceId: string
  ): Promise<any> {
    return this.http.delete(`/api/v1/orders/${orderId}/additional-services/${serviceId}`);
  }

  async removeAdditionalService(
    orderId: string | number,
    serviceId: string
  ): Promise<any> {
    return this.deleteAdditionalService(orderId, serviceId);
  }

  async requestSpecialPart(
    orderId: string | number,
    noteOrPayload: string | { special_parts_needed: string; pause_order?: boolean; note?: string },
    pauseOrder: boolean = true
  ): Promise<any> {
    const payload =
      typeof noteOrPayload === 'string'
        ? { special_parts_needed: noteOrPayload, pause_order: pauseOrder }
        : {
            special_parts_needed: noteOrPayload.special_parts_needed || noteOrPayload.note || '',
            pause_order: noteOrPayload.pause_order !== undefined ? noteOrPayload.pause_order : pauseOrder,
          };

    return this.http.post(`/api/v1/orders/${orderId}/special-parts-request`, payload);
  }

  async fulfillSpecialPart(
    orderId: string | number,
    resumeOrder: boolean = false
  ): Promise<any> {
    return this.http.post(`/api/v1/orders/${orderId}/special-parts-fulfill`, {
      resume_order: resumeOrder,
    });
  }

  async refundOrder(
    orderId: string | number,
    payload: {
      refund_amount?: number;
      refund_method: 'cash' | 'bank_transfer' | string;
      refund_reason: string;
    }
  ): Promise<any> {
    return this.http.post(`/api/v1/orders/${orderId}/refund`, payload);
  }

  async groupOrdersBatch(orderIds: (string | number)[]): Promise<any> {
    return this.http.post('/api/v1/orders/batch-group', {
      order_ids: orderIds,
    });
  }
}

export const repairService = new RepairService();
export const orderService = repairService;
