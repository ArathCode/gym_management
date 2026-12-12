export type ApiResponse<T> = {
  data: T
  message?: string
}

export type PageMeta = {
  current_page: number
  per_page: number
  total: number
  last_page: number
}

export type PageResponse<T> = {
  data: T[]
  meta: PageMeta
}

export type ApiError = {
  message: string
  errors?: Record<string, string[]>
}

export type User = {
  role: 'admin' | 'worker'
  is_active: boolean
  id: number
  name: string
  email: string
}

export type Member = {
  needs_renewal?: boolean
  has_membership?: boolean
  id: number
  public_code: string
  barcode_value: string
  first_name: string
  last_name: string
  phone: string | null
  email: string | null
  birth_date: string | null
  status: 'active' | 'inactive'
  registered_at: string | null
}

export type MembershipPlan = {
  id: number
  name: string
  description: string | null
  duration_days: number
  price: string
  is_active: boolean
}

export type Payment = {
  id: number
  member_id: number
  membership_id: number | null
  amount: string
  payment_method: PaymentMethod
  reference: string | null
  status: string
  paid_at: string | null
  member?: Member
}

export type Membership = {
  id: number
  member_id: number
  membership_plan_id: number
  start_date: string
  end_date: string
  status: 'active' | 'expired' | 'suspended' | 'cancelled'
  total_amount: string
  paid_amount: string
  pending_amount: string
  plan?: MembershipPlan
}

export type InventoryUnit = 'unit' | 'gram' | 'ml'
export type SaleType = 'piece' | 'weight' | 'scoop'
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'other'

export type Product = {
  id: number
  name: string
  sku: string
  category_id: number | null
  sale_type: SaleType
  inventory_unit: InventoryUnit
  sale_price: string
  cost_price: string
  stock: string
  minimum_stock: string
  portion_size: string
  is_active: boolean
}

export type SaleItem = {
  id: number
  product_id: number
  quantity: string
  unit_price: string
  subtotal: string
  inventory_quantity: string
  product?: Product
}

export type SalePaymentStatus = 'pending' | 'partial' | 'paid'

export type SalePayment = {
  id: number
  sale_id: number
  member_id: number | null
  amount: string
  payment_method: PaymentMethod
  reference: string | null
  status: 'partial' | 'paid' | 'cancelled'
  paid_at: string | null
  member?: Member | null
  sale?: Pick<Sale, 'id' | 'total' | 'paid_amount' | 'pending_amount' | 'payment_status' | 'status' | 'sold_at'>
}

export type Sale = {
  id: number
  member_id: number | null
  member?: Member | null
  subtotal: string
  discount: string
  total: string
  paid_amount?: string
  pending_amount?: string
  payment_method: PaymentMethod
  payment_status?: SalePaymentStatus
  status: 'completed' | 'cancelled'
  sold_at: string | null
  items?: SaleItem[]
  payments?: SalePayment[]
}

export type InventoryMovement = {
  id: number
  product_id: number
  product?: Product
  type: string
  quantity: string
  previous_stock: string
  new_stock: string
  reference_type: string | null
  reference_id: number | null
  notes: string | null
  created_at: string
}

export type Visit = {
  id: number
  member: Member
  checked_in_at: string
  access_status: 'granted' | 'denied'
}

export type Report = {
  summary: Record<string, number | string>
  by_day?: Array<Record<string, number | string>>
  by_method?: Array<Record<string, number | string>>
  low_stock_products?: Product[]
  by_movement_type?: Array<Record<string, number | string>>
  recent_visits?: Visit[]
}

export type CashCutMethodRow = {
  payment_method: PaymentMethod
  memberships_count: number
  memberships_total: string
  pos_count: number
  pos_total: string
  total: string
}

export type CashCutProductRow = {
  product_id: number
  name: string
  sku: string
  sale_type: SaleType
  inventory_unit: InventoryUnit
  quantity: string
  inventory_quantity: string
  unit_price: string
  sale_total: string
  unit_cost?: string
  cost_total?: string
  profit?: string
}

export type CashCutMembershipPaymentRow = {
  id: number
  paid_at: string | null
  member_name: string
  member_code: string
  plan_name: string
  payment_method: PaymentMethod
  status: string
  reference: string | null
  amount: string
}

export type CashCutPosPaymentRow = {
  id: number | null
  sale_id: number
  paid_at: string | null
  member_name: string
  payment_method: PaymentMethod
  status: string
  reference: string | null
  is_prior_sale: boolean
  amount: string
}

export type CashCutPendingSaleRow = {
  sale_id: number
  sold_at: string | null
  member_name: string
  member_code: string
  total: string
  paid_amount: string
  pending_amount: string
  payment_status: SalePaymentStatus
}

export type CashCutData = {
  date: string
  timezone: string
  generated_at: string
  generated_by: string
  include_costs: boolean
  summary: {
    memberships_count: number
    memberships_total: string
    pos_payments_count: number
    pos_collected_total: string
    cash_in_total: string
    sales_count: number
    sales_billed_total: string
    sales_pending_today: string
    cancelled_sales_count: number
    cancelled_sales_total: string
    visits_count: number
    products_cost_total?: string
    products_gross_profit?: string
  }
  by_method: CashCutMethodRow[]
  products_sold: CashCutProductRow[]
  membership_payments: CashCutMembershipPaymentRow[]
  pos_payments: CashCutPosPaymentRow[]
  pending_sales: CashCutPendingSaleRow[]
}

export type DashboardSummary = {
  timezone: string
  active_members: number
  new_active_members_this_week: number
  active_plans: number
  new_active_plans_this_week: number
  income_today?: { memberships: string; pos: string; total: string }
  income_yesterday?: { memberships: string; pos: string; total: string }
  income_change_percent?: string | null
  visits_today: number
  visits_change: number
  recent_visits: Visit[]
  low_stock_count?: number
  low_stock_products?: Pick<Product, 'id' | 'name' | 'sku' | 'stock' | 'minimum_stock' | 'inventory_unit'>[]
}
