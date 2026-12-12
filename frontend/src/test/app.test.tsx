import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import App from '../App'
import { AuthContext } from '../app/AuthContext'
import { AuthProvider } from '../app/AuthProvider'
import { AppLayout } from '../layouts/AppLayout'
import { AccessPage } from '../features/access/AccessPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { UsersPage } from '../features/users/UsersPage'
import { MemberCredentialPage, MemberFormPage, MembersPage } from '../features/members/MembersPages'
import { MembershipPlanFormPage, PaymentsPage } from '../features/memberships/MembershipPages'
import { PosPage } from '../features/sales/PosPage'
import { InventoryPage, ProductsPage } from '../features/products/CommercePages'
import { ReportsPage } from '../features/reports/ReportsPage'
import { downloadCashCutPdf } from '../features/reports/services/cashCutPdf'
import { api } from '../services/api'
import { membersApi } from '../services/membersApi'
import { createCredentialImage } from '../features/members/services/credentialImage'
import { commerceApi } from '../services/commerceApi'
import type { Product, User } from '../types/api'

vi.mock('../services/membersApi', () => ({
  membersApi: {
    list: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    get: vi.fn(),
    lookupByBarcode: vi.fn(),
    create: vi.fn(),
  },
}))

vi.mock('../features/members/services/credentialImage', () => ({ createCredentialImage: vi.fn() }))
vi.mock('../features/reports/services/cashCutPdf', () => ({ downloadCashCutPdf: vi.fn().mockResolvedValue(undefined) }))

vi.mock('../services/commerceApi', () => ({
  commerceApi: {
    plans: vi.fn().mockResolvedValue([]),
    createPlan: vi.fn(),
    updatePlan: vi.fn(),
    plan: vi.fn(),
    dashboard: vi.fn().mockResolvedValue({
      timezone: 'UTC', active_members: 0, new_active_members_this_week: 0,
      active_plans: 0, new_active_plans_this_week: 0,
      income_today: { memberships: '0.00', pos: '0.00', total: '0.00' },
      income_yesterday: { memberships: '0.00', pos: '0.00', total: '0.00' },
      income_change_percent: null, visits_today: 0, visits_change: 0,
      recent_visits: [], low_stock_count: 0, low_stock_products: [],
    }),
    posProducts: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    products: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    payments: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    movements: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    createMovement: vi.fn(),
    sales: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    createSale: vi.fn(),
    salePayments: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } }),
    createSalePayment: vi.fn(),
    report: vi.fn().mockResolvedValue({ summary: { count: 0, total: '0.00' } }),
    cashCut: vi.fn(),
  },
}))

const user: User = { id: 1, name: 'Reception', email: 'staff@example.test', role: 'admin', is_active: true }

beforeEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
})

afterEach(() => cleanup())

describe('Authentication and protected routes', () => {
  it('redirects unauthenticated users to login', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Inicia sesión' })).toBeInTheDocument()
    expect(screen.getByLabelText('Correo electrónico')).toBeInTheDocument()
  })

  it('logs in and opens the protected dashboard', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({
      data: { data: { user, token: 'test-token', token_type: 'Bearer' } },
    } as never)
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: user } } as never)
    vi.mocked(membersApi.list).mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } })
    vi.mocked(commerceApi.products).mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } })

    render(<App />)
    fireEvent.change(screen.getByLabelText('Correo electrónico'), { target: { value: user.email } })
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }))

    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument()
    expect(sessionStorage.getItem('gym-api-token')).toBe('test-token')
  })
})

describe('Main operation flows', () => {
  it('hides restricted navigation and dashboard panels for workers', async () => {
    const worker = { ...user, role: 'worker' as const }
    vi.mocked(commerceApi.dashboard).mockResolvedValueOnce({
      timezone: 'America/Mexico_City', active_members: 1, new_active_members_this_week: 0,
      active_plans: 1, new_active_plans_this_week: 0, visits_today: 0, visits_change: 0, recent_visits: [],
    })
    render(<MemoryRouter><AuthContext.Provider value={{ user: worker, loading: false, login: vi.fn(), logout: vi.fn() }}><AppLayout><DashboardPage /></AppLayout></AuthContext.Provider></MemoryRouter>)
    expect(await screen.findByText('Todavía no hay accesos registrados.')).toBeInTheDocument()
    expect(screen.queryByText('Ingresos de hoy')).not.toBeInTheDocument()
    expect(screen.queryByText('Inventario bajo')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Usuarios' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Productos' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Inventario' })).not.toBeInTheDocument()
  })

  it('creates a worker from the users modal', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } } } as never)
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { data: { id: 2 } } } as never)
    render(<MemoryRouter><AuthContext.Provider value={{ user, loading: false, login: vi.fn(), logout: vi.fn() }}><UsersPage /></AuthContext.Provider></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }))
    expect(screen.getByRole('dialog', { name: 'Nuevo usuario' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Empleado' } })
    fireEvent.change(screen.getByLabelText('Correo electrónico'), { target: { value: 'worker@example.test' } })
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'securepass' } })
    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), { target: { value: 'securepass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar usuario' }))
    await waitFor(() => expect(post).toHaveBeenCalledWith('/users', expect.objectContaining({ name: 'Empleado', role: 'worker', is_active: true })))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('shows dashboard visits, actual inventory units and actionable shortcuts', async () => {
    vi.mocked(commerceApi.dashboard).mockResolvedValueOnce({
      timezone: 'UTC', active_members: 5, new_active_members_this_week: 1,
      active_plans: 3, new_active_plans_this_week: 0,
      income_today: { memberships: '100.00', pos: '50.00', total: '150.00' },
      income_yesterday: { memberships: '50.00', pos: '50.00', total: '100.00' },
      income_change_percent: '50.00', visits_today: 8, visits_change: 3,
      recent_visits: [{ id: 1, checked_in_at: '2026-10-04T10:24:00Z', access_status: 'granted',
        member: { id: 8, public_code: 'M-8', barcode_value: '', first_name: 'Ana', last_name: 'Example', phone: null, email: null, birth_date: null, status: 'active', registered_at: null } }],
      low_stock_count: 1,
      low_stock_products: [{ id: 22, name: 'Whey', sku: 'WHEY', stock: '30.00', minimum_stock: '60.00', inventory_unit: 'gram' }],
    })
    render(<MemoryRouter><AuthContext.Provider value={{ user, loading: false, login: vi.fn(), logout: vi.fn() }}><DashboardPage /></AuthContext.Provider></MemoryRouter>)
    expect(await screen.findByRole('link', { name: 'Ana Example' })).toHaveAttribute('href', '/members/8')
    expect(screen.getByText('+50% vs. ayer')).toBeInTheDocument()
    expect(screen.getByText('Entrada')).toBeInTheDocument()
    expect(screen.getByText(/Mínimo: 60\.00 g/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver todos →' })).toHaveAttribute('href', '/reports?type=attendance')
    expect(screen.getByRole('link', { name: /Nuevo pago/ })).toHaveAttribute('href', '/members')
  })

  it('shows explicit dashboard empty states', async () => {
    render(<MemoryRouter><AuthContext.Provider value={{ user, loading: false, login: vi.fn(), logout: vi.fn() }}><DashboardPage /></AuthContext.Provider></MemoryRouter>)
    expect(await screen.findByText('Todavía no hay accesos registrados.')).toBeInTheDocument()
    expect(screen.getByText('No hay productos con inventario bajo.')).toBeInTheDocument()
    expect(screen.getByText('Sin base de comparación ayer')).toBeInTheDocument()
  })

  it('keeps public access inside the global navigation', () => {
    render(<MemoryRouter initialEntries={['/access']}><AuthProvider><AppLayout><AccessPage /></AppLayout></AuthProvider></MemoryRouter>)

    expect(screen.getByRole('navigation', { name: 'Navegación principal' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Accesos' })).toHaveClass('active')
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('textbox', { name: 'Escanear credencial' })).toBeInTheDocument()
  })

  it('renders products as cards with stock measured in grams', async () => {
    vi.mocked(commerceApi.products).mockResolvedValue({
      data: [{
        id: 22, name: 'Proteína whey', sku: 'WHEY-22', category_id: 5, sale_type: 'scoop', inventory_unit: 'gram',
        sale_price: '35.00', cost_price: '20.00', stock: '1940.00', minimum_stock: '100.00', portion_size: '30.00', is_active: true,
      }],
      meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 },
    })

    render(<MemoryRouter><ProductsPage /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'Proteína whey' })).toBeInTheDocument()
    expect(screen.getByText('1940.00 gram')).toBeInTheDocument()
    expect(screen.getByText('≈ 64 scoops')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/products/22/edit')
  })

  it('filters payments by status and payment method', async () => {
    vi.mocked(commerceApi.payments).mockResolvedValue({
      data: [{
        id: 31, member_id: 8, membership_id: 13, amount: '125.00', payment_method: 'card', reference: 'R-31',
        status: 'partial', paid_at: '2026-10-03T10:00:00Z',
        member: { id: 8, public_code: 'M-008', barcode_value: 'B-8', first_name: 'Eva', last_name: 'Diaz', phone: null, email: null, birth_date: null, status: 'active', registered_at: null },
      }],
      meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 },
    })

    render(<MemoryRouter><PaymentsPage /></MemoryRouter>)

    expect(await screen.findByText('Parcial')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'partial' } })
    fireEvent.change(screen.getByLabelText('Método'), { target: { value: 'card' } })
    await waitFor(() => expect(commerceApi.payments).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'partial', payment_method: 'card' })))
  })

  it('renders member cards with actions and retains the status filter', async () => {
    vi.mocked(membersApi.list).mockResolvedValue({
      data: [{
        id: 12, public_code: 'M-001', barcode_value: 'MBR-001', first_name: 'Ana', last_name: 'Lopez', needs_renewal: true,
        phone: '5550101001', email: 'ana@example.test', birth_date: null, status: 'active', registered_at: null,
      }],
      meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 },
    })

    render(<MemoryRouter><MembersPage /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'Ana Lopez' })).toBeInTheDocument()
    expect(screen.getByText('Código: M-001')).toBeInTheDocument()
    expect(screen.getByText('Falta renovar')).toHaveClass('needs-renewal')
    expect(screen.getByRole('link', { name: 'Ver' })).toHaveAttribute('href', '/members/12')
    expect(screen.getByRole('link', { name: 'Credencial' })).toHaveAttribute('href', '/members/12/credential')
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/members/12/edit')

    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'inactive' } })
    await waitFor(() => expect(membersApi.list).toHaveBeenLastCalledWith({ search: undefined, status: 'inactive', page: 1 }))
  })

  it('submits the member form and navigates to the created member', async () => {
    vi.mocked(membersApi.create).mockResolvedValue({
      id: 12, public_code: 'M-12', barcode_value: 'MBR-12', first_name: 'Ana', last_name: 'Lopez',
      phone: null, email: null, birth_date: null, status: 'active', registered_at: null,
    })

    render(
      <MemoryRouter initialEntries={['/members/new']}>
        <Routes><Route path="/members/new" element={<MemberFormPage />} /><Route path="/members/:id" element={<p>Member created</p>} /></Routes>
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Ana' } })
    fireEvent.change(screen.getByLabelText('Apellidos'), { target: { value: 'Lopez' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar miembro' }))

    expect(await screen.findByText('Member created')).toBeInTheDocument()
    expect(membersApi.create).toHaveBeenCalledWith(expect.objectContaining({ first_name: 'Ana', last_name: 'Lopez' }))
  })

  it('opens the member form as a modal and cancels without saving', async () => {
    const create = vi.mocked(membersApi.create)
    create.mockClear()
    render(<MemoryRouter initialEntries={['/members/new']}><Routes>
      <Route path="/members/new" element={<MemberFormPage />} />
      <Route path="/members" element={<p>Volvió a miembros</p>} />
    </Routes></MemoryRouter>)
    expect(screen.getByRole('dialog', { name: 'Nuevo miembro' })).toHaveAttribute('open')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByText('Volvió a miembros')).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
    expect(document.body.style.overflow).toBe('')
  })

  it('saves a membership plan from its modal and returns to the list', async () => {
    vi.mocked(commerceApi.createPlan).mockResolvedValueOnce({ id: 1, name: 'Mensual', description: '', duration_days: 30, price: '500.00', is_active: true })
    render(<MemoryRouter initialEntries={['/membership-plans/new']}><Routes>
      <Route path="/membership-plans/new" element={<MembershipPlanFormPage />} />
      <Route path="/membership-plans" element={<p>Volvió a planes</p>} />
    </Routes></MemoryRouter>)
    expect(screen.getByRole('dialog', { name: 'Nuevo plan' })).toHaveAttribute('open')
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Mensual' } })
    fireEvent.change(screen.getByLabelText('Precio'), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar plan' }))
    expect(await screen.findByText('Volvió a planes')).toBeInTheDocument()
    expect(commerceApi.createPlan).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mensual', price: 500 }))
  })

  it('renders a member credential using the provided template and barcode value', async () => {
    vi.mocked(membersApi.get).mockResolvedValue({
      id: 12, public_code: 'M-12', barcode_value: 'MBR-A7F9K2XQ', first_name: 'Ana', last_name: 'Lopez',
      phone: null, email: null, birth_date: null, status: 'active', registered_at: null,
    })
    const blob = new Blob(['credential'], { type: 'image/png' })
    vi.mocked(createCredentialImage).mockResolvedValueOnce(blob)
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:credential')
    let downloadedName = ''
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download
    })

    render(
      <MemoryRouter initialEntries={['/members/12/credential']}>
        <Routes><Route path="/members/:id/credential" element={<MemberCredentialPage />} /></Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Ana Lopez')).toBeInTheDocument()
    expect(screen.getByText('MBR-A7F9K2XQ')).toBeInTheDocument()
    expect(screen.getByAltText('')).toHaveAttribute('src', `${import.meta.env.BASE_URL}images/member-credential-template.png`)
    const barcode = screen.getByRole('img', { name: 'Código de barras MBR-A7F9K2XQ' })
    await waitFor(() => expect(barcode.querySelector('rect')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Descargar credencial PNG' }))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(createCredentialImage).toHaveBeenCalledWith(expect.objectContaining({ first_name: 'Ana', barcode_value: 'MBR-A7F9K2XQ' }))
    expect(createUrl).toHaveBeenCalledWith(blob)
    expect(downloadedName).toBe('credencial-M-12.png')
  })

  it('sends a barcode on Enter and clears the scanner input', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({
      data: {
        data: { access: 'granted', member: { first_name: 'Ana', last_name: 'Lopez', public_code: 'M-1' } },
        message: 'Access granted',
      },
    } as never)
    render(<MemoryRouter><AccessPage /></MemoryRouter>)
    const input = screen.getByLabelText('Escanear credencial')
    fireEvent.change(input, { target: { value: ' MBR-1 ' } })
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })

    expect(await screen.findByText('ACCESO PERMITIDO')).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledWith('/access/check-in', { barcode: 'MBR-1' })
    await waitFor(() => expect(input).toHaveValue(''))
  })

  it('validates a complete generated barcode automatically and restores focus', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { data: { access: 'granted' } } } as never)
    render(<MemoryRouter><AccessPage /></MemoryRouter>)
    const input = screen.getByLabelText('Escanear credencial')
    fireEvent.change(input, { target: { value: ' MBRYCF3HIS4YA ' } })
    expect(await screen.findByText('ACCESO PERMITIDO')).toBeInTheDocument()
    expect(post).toHaveBeenCalledExactlyOnceWith('/access/check-in', { barcode: 'MBRYCF3HIS4YA' })
    await waitFor(() => { expect(input).toHaveValue(''); expect(input).toHaveFocus() })
    expect(screen.queryByRole('link', { name: 'Pagar / renovar membresía' })).not.toBeInTheDocument()
  })

  it('does not submit incomplete codes and does not duplicate Enter with automatic submission', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { data: { access: 'granted' } } } as never)
    render(<MemoryRouter><AccessPage /></MemoryRouter>)
    const input = screen.getByLabelText('Escanear credencial')
    fireEvent.change(input, { target: { value: 'MBRYCF3' } })
    expect(post).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'MBRYCF3HIS4YA' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText('ACCESO PERMITIDO')).toBeInTheDocument()
    await new Promise((resolve) => window.setTimeout(resolve, 220))
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('offers membership payment and renewal for an identified inactive member', async () => {
    vi.spyOn(api, 'post').mockRejectedValue({ isAxiosError: true, response: { data: { data: { access: 'member_inactive', member: { id: 12, first_name: 'Ana', last_name: 'Lopez' } }, message: 'Member is inactive' } } })
    render(<MemoryRouter><AccessPage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('Escanear credencial'), { target: { value: 'MBRYCF3HIS4YA' } })
    expect(await screen.findByText('MIEMBRO INACTIVO')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pagar / renovar membresía' })).toHaveAttribute('href', '/members/12/memberships')
  })

  it('confirms a POS sale without sending prices or totals from the browser', async () => {
    const product: Product = {
      id: 5, name: 'Agua', sku: 'WATER', category_id: null, sale_type: 'piece', inventory_unit: 'unit',
      sale_price: '20.00', cost_price: '10.00', stock: '6.00', minimum_stock: '1.00', portion_size: '1.00', is_active: true,
    }
    vi.mocked(commerceApi.posProducts).mockResolvedValue({ data: [product], meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 } })
    const updatedProduct = { ...product, stock: '5.00' }
    vi.mocked(commerceApi.createSale).mockResolvedValue({
      id: 21, member_id: null, subtotal: '20.00', discount: '0.00', total: '20.00',
      payment_method: 'cash', status: 'completed', sold_at: '2026-10-03T12:00:00Z',
      items: [{ id: 1, product_id: product.id, quantity: '1.00', unit_price: '20.00', subtotal: '20.00', inventory_quantity: '1.00', product: updatedProduct }],
    })

    render(<MemoryRouter><PosPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar Agua' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))

    await waitFor(() => expect(commerceApi.createSale).toHaveBeenCalled())
    expect(commerceApi.createSale).toHaveBeenCalledWith({
      payment_method: 'cash',
      items: [{ product_id: product.id, quantity: 1 }],
    })
    expect(screen.getByText(/Venta #21 confirmada/)).toBeInTheDocument()
    expect(await screen.findByText(/5\.00 unit disponibles/)).toBeInTheDocument()
  })

  it('adds a POS product by scanned SKU while keeping name search available', async () => {
    const product: Product = {
      id: 8, name: 'Proteína', sku: 'PROT-128', category_id: null, sale_type: 'piece', inventory_unit: 'unit',
      sale_price: '35.00', cost_price: '20.00', stock: '4.00', minimum_stock: '1.00', portion_size: '1.00', is_active: true,
    }
    vi.mocked(commerceApi.posProducts).mockResolvedValue({ data: [product], meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 } })

    render(<MemoryRouter><PosPage /></MemoryRouter>)
    const scanner = screen.getByLabelText('Escanear SKU / código de barras')
    fireEvent.change(scanner, { target: { value: ' PROT-128 ' } })
    fireEvent.submit(scanner.closest('form')!)

    expect(await screen.findByLabelText('Cantidad Proteína')).toHaveValue(1)
    expect(commerceApi.posProducts).toHaveBeenCalledWith({ search: 'PROT-128' })
    expect(screen.getByLabelText('Buscar producto')).toBeInTheDocument()
  })

  it('selects an inventory product by scanned SKU', async () => {
    const product: Product = {
      id: 9, name: 'Agua', sku: 'WATER-9', category_id: null, sale_type: 'piece', inventory_unit: 'unit',
      sale_price: '20.00', cost_price: '10.00', stock: '6.00', minimum_stock: '1.00', portion_size: '1.00', is_active: true,
    }
    vi.mocked(commerceApi.products).mockImplementation(async ({ search } = {}) => ({
      data: search ? [product] : [],
      meta: { current_page: 1, per_page: 15, total: search ? 1 : 0, last_page: 1 },
    }))
    vi.mocked(commerceApi.movements).mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } })

    render(<MemoryRouter><InventoryPage /></MemoryRouter>)
    const scanner = screen.getByLabelText('Escanear SKU / código de barras')
    fireEvent.change(scanner, { target: { value: 'WATER-9' } })
    fireEvent.keyDown(scanner, { key: 'Enter', code: 'Enter' })

    await waitFor(() => expect(screen.getByLabelText('Producto')).toHaveValue('9'))
    expect(screen.getByRole('option', { name: /Agua · SKU WATER-9/ })).toBeInTheDocument()
    expect(commerceApi.products).toHaveBeenCalledWith({ search: 'WATER-9' })
  })

  it('links a member by credential barcode in POS and submits a partial payment sale', async () => {
    const product: Product = {
      id: 9, name: 'Bebida', sku: 'DRINK', category_id: null, sale_type: 'piece', inventory_unit: 'unit',
      sale_price: '50.00', cost_price: '20.00', stock: '10.00', minimum_stock: '1.00', portion_size: '1.00', is_active: true,
    }
    vi.mocked(commerceApi.posProducts).mockResolvedValue({ data: [product], meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 } })
    vi.mocked(membersApi.lookupByBarcode).mockResolvedValue({
      id: 12, public_code: 'M-12', barcode_value: 'MBRYCF3HIS4YA', first_name: 'Ana', last_name: 'Lopez',
      phone: null, email: null, birth_date: null, status: 'active', registered_at: null,
    })
    vi.mocked(commerceApi.createSale).mockResolvedValue({
      id: 30, member_id: 12, subtotal: '50.00', discount: '0.00', total: '50.00',
      paid_amount: '20.00', pending_amount: '30.00', payment_status: 'partial',
      payment_method: 'cash', status: 'completed', sold_at: '2026-10-03T12:00:00Z', items: [],
    })

    render(<MemoryRouter><PosPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar Bebida' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pago parcial' }))
    expect(screen.getByRole('button', { name: 'Registrar pago parcial' })).toBeDisabled()

    const memberInput = screen.getByLabelText('Escanear credencial de miembro')
    fireEvent.change(memberInput, { target: { value: 'MBRYCF3HIS4YA' } })
    expect(await screen.findByText('Ana Lopez')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Monto pagado ahora'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pago parcial' }))

    await waitFor(() => expect(commerceApi.createSale).toHaveBeenCalledWith({
      payment_method: 'cash',
      items: [{ product_id: 9, quantity: 1 }],
      member_id: 12,
      paid_amount: '20.00',
    }))
    expect(await screen.findByText(/Saldo pendiente:/)).toBeInTheDocument()
  })

  it('shows pending POS sales in Payments and records an installment', async () => {
    vi.mocked(commerceApi.payments).mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 15, total: 0, last_page: 1 } })
    vi.mocked(commerceApi.sales).mockResolvedValue({
      data: [{
        id: 40, member_id: 12,
        member: { id: 12, public_code: 'M-12', barcode_value: 'MBRYCF3HIS4YA', first_name: 'Ana', last_name: 'Lopez', phone: null, email: null, birth_date: null, status: 'active', registered_at: null },
        subtotal: '80.00', discount: '0.00', total: '80.00', paid_amount: '30.00', pending_amount: '50.00',
        payment_status: 'partial', payment_method: 'cash', status: 'completed', sold_at: '2026-10-03T12:00:00Z',
      }],
      meta: { current_page: 1, per_page: 50, total: 1, last_page: 1 },
    })
    vi.mocked(commerceApi.salePayments).mockResolvedValue({
      data: [{
        id: 1, sale_id: 40, member_id: 12,
        member: { id: 12, public_code: 'M-12', barcode_value: 'MBRYCF3HIS4YA', first_name: 'Ana', last_name: 'Lopez', phone: null, email: null, birth_date: null, status: 'active', registered_at: null },
        amount: '30.00', payment_method: 'cash', reference: null, status: 'partial', paid_at: '2026-10-03T12:00:00Z',
      }],
      meta: { current_page: 1, per_page: 15, total: 1, last_page: 1 },
    })
    vi.mocked(commerceApi.createSalePayment).mockResolvedValue({
      payment: { id: 2, sale_id: 40, member_id: 12, amount: '50.00', payment_method: 'cash', reference: null, status: 'paid', paid_at: '2026-10-04T12:00:00Z' },
      sale: { id: 40, member_id: 12, subtotal: '80.00', discount: '0.00', total: '80.00', paid_amount: '80.00', pending_amount: '0.00', payment_status: 'paid', payment_method: 'cash', status: 'completed', sold_at: '2026-10-03T12:00:00Z' },
    })

    render(<MemoryRouter><PaymentsPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('tab', { name: 'Ventas POS y adeudos' }))
    expect(await screen.findByText('Ventas con saldo pendiente')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Abonar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar abono' }))

    await waitFor(() => expect(commerceApi.createSalePayment).toHaveBeenCalledWith(40, {
      amount: '50.00',
      payment_method: 'cash',
      reference: null,
    }))
    expect(await screen.findByText('Abono registrado para la venta #40.')).toBeInTheDocument()
  })

  it('generates today daily cash cut PDF from Reports', async () => {
    const cashCutData = {
      date: '2026-12-11', timezone: 'America/Mexico_City', generated_at: '2026-12-11 23:00:00',
      generated_by: 'Reception', include_costs: true,
      summary: {
        memberships_count: 1, memberships_total: '500.00', pos_payments_count: 1, pos_collected_total: '80.00',
        cash_in_total: '580.00', sales_count: 1, sales_billed_total: '100.00', sales_pending_today: '20.00',
        cancelled_sales_count: 0, cancelled_sales_total: '0.00', visits_count: 4,
        products_cost_total: '45.00', products_gross_profit: '55.00',
      },
      by_method: [], products_sold: [], membership_payments: [], pos_payments: [], pending_sales: [],
    }
    vi.mocked(commerceApi.report).mockResolvedValue({ summary: { count: 1, total: '100.00', paid_total: '80.00', pending_total: '20.00' } })
    vi.mocked(commerceApi.cashCut).mockResolvedValue(cashCutData)

    render(<MemoryRouter><ReportsPage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Corte de caja de hoy (PDF)' }))

    await waitFor(() => expect(commerceApi.cashCut).toHaveBeenCalledWith(undefined))
    expect(downloadCashCutPdf).toHaveBeenCalledWith(cashCutData)
    expect(await screen.findByText(/PDF de corte de caja/)).toBeInTheDocument()
  })
})
