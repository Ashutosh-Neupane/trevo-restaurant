export interface BranchData {
  name: string;
  branch?: string;
  branch_name?: string;
  invoice_series_prefix?: string;
  aggregator_series_prefix?: string;
  tax_id?: string;
  address?: string;
  custom_no_taxes?: number;
  default_menu?: string;
  custom_enable_reservation?: number;
  custom_buffer_time?: number;
  custom_grace_period?: number;
  custom_avg_table_time_last_day?: number;
  custom_avg_table_time_last_week?: number;
}

interface RoomMenuRecord {
  name?: string;
  room?: string;
  trevo_room?: string;
  menu?: string;
  trevo_menu?: string;
}

interface OrderTypeMenuRecord {
  name?: string;
  order_type: string;
  menu?: string;
  trevo_menu?: string;
}

export interface RestaurantData {
  /** Loaded with the details (not fields of the Trevo Restaurant record): used to see what changed. */
  kot_prefix?: string;
  own_tax_series?: number;
  tax_office?: Omit<TaxOfficeForm, 'password'> | null;
  name: string;
  company?: string;
  invoice_series_prefix?: string;
  aggregator_series_prefix?: string;
  address?: string;
  active_menu?: string;
  default_room?: string;
  room_wise_menu?: number;
  order_type_wise_menu?: number;
  menu_for_room?: RoomMenuRecord[];
  order_type_menu?: OrderTypeMenuRecord[];
  default_tax_template?: string;
  tax_id?: string;
}

export interface BranchForm {
  branch_name: string;
  address: string;
  custom_no_taxes: number;
  custom_enable_reservation: number;
  custom_buffer_time: number | string;
  custom_grace_period: number | string;
  custom_avg_table_time_last_day: number | string;
  custom_avg_table_time_last_week: number | string;
}

export interface RestaurantForm {
  invoice_series_prefix: string;
  aggregator_series_prefix: string;
  tax_id: string;
  /** Kitchen-ticket prefix and own tax-invoice numbers: kept on the branch's counters, saved with the details. */
  kot_prefix: string;
  own_tax_series: number;
  /** Another branch uses this branch's delivery-app or kitchen-ticket prefix. */
  series_shared: boolean;
  active_menu: string;
  default_room: string;
  room_wise_menu: number;
  order_type_wise_menu: number;
  menu_for_room: RoomMenuRecord[];
  order_type_menu: OrderTypeMenuRecord[];
  default_tax_template: string;
  /** Tax-office (IRD) setup of trevo_compliance; null when that app is not installed. */
  tax_office: TaxOfficeForm | null;
}

export interface TaxOfficeForm {
  environment: string;
  user_name: string;
  /** Typed only to change it; the saved one is never sent to the screen. */
  password: string;
  has_password: boolean;
  auto_sync: number;
}

export const createEmptyBranchForm = (): BranchForm => ({
  branch_name: '',
  address: '',
  custom_no_taxes: 0,
  custom_enable_reservation: 0,
  custom_buffer_time: '',
  custom_grace_period: '',
  custom_avg_table_time_last_day: '',
  custom_avg_table_time_last_week: '',
});

export const createEmptyRestaurantForm = (): RestaurantForm => ({
  invoice_series_prefix: '',
  aggregator_series_prefix: '',
  tax_id: '',
  kot_prefix: '',
  own_tax_series: 0,
  series_shared: false,
  active_menu: '',
  default_room: '',
  room_wise_menu: 0,
  order_type_wise_menu: 0,
  menu_for_room: [],
  order_type_menu: [],
  default_tax_template: '',
  tax_office: null,
});
