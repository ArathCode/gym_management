import { startTransition, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Minus, Package, Plus, ScanLine, Search, Trash2, UserCheck, X } from 'lucide-react'
import { EmptyState, ErrorMessage, Loading, Page } from '../../components/ui'
import { commerceApi } from '../../services/commerceApi'
import { membersApi } from '../../services/membersApi'
import type { Member, PaymentMethod, Product, Sale } from '../../types/api'
import { formatMoney, getErrorMessage } from '../../utils/errors'

type CartLine = { product: Product; quantity: number }
type SalePaymentMode = 'full' | 'partial' | 'pending'

export function PosPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [scannedSku, setScannedSku] = useState('')
  const [scanPending, setScanPending] = useState(false)
  const scanInput = useRef<HTMLInputElement>(null)

  const [memberScan, setMemberScan] = useState('')
  const [memberLookupPending, setMemberLookupPending] = useState(false)
  const [memberLookupError, setMemberLookupError] = useState('')
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const [memberMatches, setMemberMatches] = useState<Member[]>([])
  const memberAutoTimer = useRef<ReturnType<typeof window.setTimeout> | null>(null)

  const [cart, setCart] = useState<CartLine[]>([])
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentMode, setPaymentMode] = useState<SalePaymentMode>('full')
  const [paidAmount, setPaidAmount] = useState('')
  const [reference, setReference] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [sale, setSale] = useState<Sale | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    startTransition(() => setLoading(true))
    commerceApi.posProducts({ search: search || undefined })
      .then((result) => setProducts(result.data.filter((product) => product.is_active)))
      .catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudieron cargar los productos.')))
      .finally(() => setLoading(false))
  }, [search])

  useEffect(() => () => {
    if (memberAutoTimer.current !== null) window.clearTimeout(memberAutoTimer.current)
  }, [])

  const estimate = useMemo(
    () => cart.reduce((sum, line) => sum + Number(line.product.sale_price) * line.quantity, 0),
    [cart],
  )

  const estimatedPaid = useMemo(() => {
    if (paymentMode === 'full') return estimate
    if (paymentMode === 'pending') return 0
    const parsed = Number(paidAmount)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
  }, [estimate, paidAmount, paymentMode])

  const estimatedPending = Math.max(0, estimate - estimatedPaid)
  const requiresMember = paymentMode !== 'full'

  const add = (product: Product) => {
    setSale(null)
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id)
      return existing
        ? current.map((line) => line.product.id === product.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { product, quantity: 1 }]
    })
  }

  const scanProduct = async (event: FormEvent) => {
    event.preventDefault()
    const sku = scannedSku.trim()
    if (!sku || scanPending) return
    setScanPending(true)
    setError('')
    try {
      const result = await commerceApi.posProducts({ search: sku })
      const product = result.data.find((item) => item.sku.trim().toLocaleLowerCase() === sku.toLocaleLowerCase())
      if (!product || !product.is_active) {
        setError(`No se encontró un producto activo con el SKU "${sku}".`)
        return
      }
      add(product)
      setSearch('')
    } catch (lookupError) {
      setError(getErrorMessage(lookupError, 'No se pudo buscar el producto por SKU.'))
    } finally {
      setScannedSku('')
      setScanPending(false)
      scanInput.current?.focus()
    }
  }

  const lookupMember = async (rawValue: string) => {
    if (memberAutoTimer.current !== null) {
      window.clearTimeout(memberAutoTimer.current)
      memberAutoTimer.current = null
    }
    const query = rawValue.trim()
    if (!query || memberLookupPending) return
    setMemberLookupPending(true)
    setMemberLookupError('')
    setMemberMatches([])
    try {
      try {
        const byBarcode = await membersApi.lookupByBarcode(query)
        setSelectedMember(byBarcode)
        setMemberScan('')
        return
      } catch {
        // Fallback to general member search when input is a name or public code.
      }

      const list = await membersApi.list({ search: query })
      if (list.data.length === 1) {
        setSelectedMember(list.data[0])
        setMemberScan('')
      } else if (list.data.length > 1) {
        setMemberMatches(list.data.slice(0, 5))
      } else {
        setMemberLookupError(`No se encontró ningún miembro para "${query}".`)
      }
    } catch (lookupError) {
      setMemberLookupError(getErrorMessage(lookupError, 'No se pudo buscar el miembro.'))
    } finally {
      setMemberLookupPending(false)
    }
  }

  const onMemberScanChange = (value: string) => {
    setMemberScan(value)
    setMemberLookupError('')
    if (memberAutoTimer.current !== null) {
      window.clearTimeout(memberAutoTimer.current)
      memberAutoTimer.current = null
    }
    if (/^MBR-?[A-Z0-9]{10}$/.test(value.trim()) && !memberLookupPending) {
      memberAutoTimer.current = window.setTimeout(() => { void lookupMember(value) }, 160)
    }
  }

  const onMemberLookupSubmit = (event: FormEvent) => {
    event.preventDefault()
    void lookupMember(memberScan)
  }

  const updateQuantity = (productId: number, quantity: number) => {
    if (quantity <= 0) setCart((current) => current.filter((line) => line.product.id !== productId))
    else setCart((current) => current.map((line) => line.product.id === productId ? { ...line, quantity } : line))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!cart.length) return
    if (requiresMember && !selectedMember) {
      setError('Escanea o selecciona un miembro para registrar una venta con pago parcial o pendiente.')
      return
    }
    if (paymentMode === 'partial') {
      const parsed = Number(paidAmount)
      if (!paidAmount.trim() || !Number.isFinite(parsed) || parsed <= 0 || parsed >= estimate) {
        setError('Ingresa un abono parcial mayor a $0 y menor al total de la venta.')
        return
      }
    }

    setPending(true); setError(''); setSale(null)
    try {
      const payload: Record<string, unknown> = {
        payment_method: paymentMethod,
        items: cart.map(({ product, quantity }) => ({ product_id: product.id, quantity })),
      }
      if (selectedMember) payload.member_id = selectedMember.id
      if (paymentMode === 'partial') payload.paid_amount = Number(paidAmount).toFixed(2)
      if (paymentMode === 'pending') payload.paid_amount = '0.00'
      if (paymentMode !== 'pending' && reference.trim()) payload.reference = reference.trim()

      const created = await commerceApi.createSale(payload)
      setProducts((current) => current.map((product) =>
        created.items?.find((item) => item.product_id === product.id)?.product ?? product,
      ))
      setSale(created)
      setCart([])
      setSelectedMember(null)
      setMemberMatches([])
      setMemberScan('')
      setPaymentMode('full')
      setPaidAmount('')
      setReference('')
    } catch (saleError) { setError(getErrorMessage(saleError, 'No se pudo confirmar la venta.')) }
    finally { setPending(false) }
  }

  return (
    <Page title="Punto de venta" description="Escanea o selecciona productos para iniciar una venta.">
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {sale ? (
        <div className="success-message" role="status">
          Venta #{sale.id} confirmada por {formatMoney(sale.total)}
          {sale.pending_amount && Number(sale.pending_amount) > 0
            ? ` (Pagado: ${formatMoney(sale.paid_amount ?? '0.00')} · Saldo pendiente: ${formatMoney(sale.pending_amount)})`
            : ''}
          . <Link to={`/sales/${sale.id}`}>Ver detalle</Link>
        </div>
      ) : null}
      <div className="pos-grid">
        <section className="pos-products-panel">
          <div className="pos-section-heading"><div><h2>Productos</h2><p>Selecciona un artículo para agregarlo al carrito.</p></div><span>{products.length} productos</span></div>
          <form className="filters pos-scan-form" onSubmit={scanProduct}>
            <label>Escanear SKU / código de barras
              <input ref={scanInput} value={scannedSku} onChange={(e) => setScannedSku(e.target.value)} placeholder="Escanea o escribe el SKU" />
            </label>
            <button disabled={scanPending || !scannedSku.trim()}>{scanPending ? 'Buscando...' : 'Agregar por código'}</button>
          </form>
          <label className="pos-search"><Search size={18} aria-hidden="true" /><input aria-label="Buscar producto" placeholder="Buscar producto" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          {loading ? <Loading /> : products.length === 0 ? <EmptyState>No se encontraron productos activos.</EmptyState> : (
            <div className="pos-product-grid">
              {products.map((product) => (
                <button className="pos-product-card" type="button" key={product.id} aria-label={`Agregar ${product.name}`} onClick={() => add(product)}>
                  <span className="pos-product-icon"><Package size={20} aria-hidden="true" /></span>
                  <span className="pos-product-name">{product.name}</span>
                  <span className="pos-product-category">{product.category_id ? `Categoría #${product.category_id}` : 'Producto'}</span>
                  <span className="pos-product-price">{formatMoney(product.sale_price)}{product.sale_type === 'scoop' ? ' / scoop' : product.sale_type === 'piece' ? ' / unidad' : ` / ${product.inventory_unit}`}</span>
                  <span className="pos-product-stock">{product.sale_type === 'scoop' ? 'Por scoop · ' : product.sale_type === 'weight' ? 'A granel · ' : ''}{product.stock} {product.inventory_unit} disponibles</span>
                  <span className="pos-product-add"><Plus size={16} aria-hidden="true" />Agregar</span>
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="pos-cart-panel">
          <div className="pos-section-heading"><div><h2>Carrito</h2><p>{cart.length} artículos</p></div></div>
          <div className="pos-member-box">
            <div className="pos-member-header">
              <strong>Miembro {requiresMember ? '(obligatorio para adeudo)' : '(opcional)'}</strong>
              {selectedMember ? (
                <button
                  type="button"
                  className="button-secondary button-compact"
                  onClick={() => { setSelectedMember(null); setMemberLookupError('') }}
                >
                  <X size={14} aria-hidden="true" />Quitar
                </button>
              ) : null}
            </div>
            {selectedMember ? (
              <div className="pos-member-selected" role="status">
                <UserCheck size={18} aria-hidden="true" />
                <div>
                  <strong>{selectedMember.first_name} {selectedMember.last_name}</strong>
                  <span>Socio {selectedMember.public_code} · {selectedMember.barcode_value}</span>
                </div>
              </div>
            ) : (
              <>
                <form className="pos-member-scan" onSubmit={onMemberLookupSubmit}>
                  <label>
                    Escanear credencial de miembro
                    <input
                      value={memberScan}
                      onChange={(e) => onMemberScanChange(e.target.value)}
                      placeholder="Escanea credencial o busca nombre"
                      autoComplete="off"
                    />
                  </label>
                  <button type="submit" className="button-secondary" disabled={memberLookupPending || !memberScan.trim()}>
                    <ScanLine size={15} aria-hidden="true" />{memberLookupPending ? 'Buscando...' : 'Relacionar'}
                  </button>
                </form>
                {memberLookupError ? <small className="field-error">{memberLookupError}</small> : null}
                {memberMatches.length > 0 ? (
                  <div className="pos-member-matches">
                    {memberMatches.map((candidate) => (
                      <button
                        type="button"
                        key={candidate.id}
                        className="pos-member-match"
                        onClick={() => { setSelectedMember(candidate); setMemberMatches([]); setMemberScan('') }}
                      >
                        <strong>{candidate.first_name} {candidate.last_name}</strong>
                        <span>{candidate.public_code}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            )}
          </div>
          {cart.length === 0 ? <EmptyState>Agrega productos para comenzar.</EmptyState> : (
            <div className="pos-cart-list">
              {cart.map(({ product, quantity }) => (
                <article className="pos-cart-item" key={product.id}>
                  <div className="pos-cart-item-info"><strong>{product.name}</strong><span>{formatMoney(product.sale_price)} c/u</span></div>
                  <label>Cantidad<input aria-label={`Cantidad ${product.name}`} type="number" min="0.01" step={product.sale_type === 'piece' || product.sale_type === 'scoop' ? '1' : '0.01'} value={quantity} onChange={(e) => updateQuantity(product.id, Number(e.target.value))} /></label>
                  <strong className="pos-line-total">{formatMoney(Number(product.sale_price) * quantity)}</strong>
                  <button className="button-icon button-secondary" type="button" aria-label={`Quitar ${product.name}`} onClick={() => updateQuantity(product.id, 0)}><Trash2 size={17} aria-hidden="true" /></button>
                </article>
              ))}
            </div>
          )}
          <div className="pos-total">
            <span>Total estimado</span>
            <strong>{formatMoney(estimate)}</strong>
            {paymentMode !== 'full' ? (
              <div className="pos-balance-preview">
                <span>Paga ahora: <b>{formatMoney(estimatedPaid)}</b></span>
                <span>Saldo pendiente: <b>{formatMoney(estimatedPending)}</b></span>
              </div>
            ) : null}
            <small>El importe definitivo lo confirma Laravel.</small>
          </div>
          <form className="pos-checkout" onSubmit={submit}>
            <div className="pos-payment-modes" role="group" aria-label="Tipo de cobro">
              <button
                type="button"
                className={paymentMode === 'full' ? 'pos-mode-button is-selected' : 'pos-mode-button'}
                onClick={() => { setPaymentMode('full'); setPaidAmount(''); setError('') }}
              >
                Pago completo
              </button>
              <button
                type="button"
                className={paymentMode === 'partial' ? 'pos-mode-button is-selected' : 'pos-mode-button'}
                onClick={() => { setPaymentMode('partial'); setError('') }}
              >
                Pago parcial
              </button>
              <button
                type="button"
                className={paymentMode === 'pending' ? 'pos-mode-button is-selected' : 'pos-mode-button'}
                onClick={() => { setPaymentMode('pending'); setPaidAmount('0.00'); setError('') }}
              >
                Pagar después
              </button>
            </div>
            {paymentMode === 'partial' ? (
              <label>
                Monto pagado ahora
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder="Ej. 20.00"
                  required
                />
              </label>
            ) : null}
            {requiresMember && !selectedMember ? (
              <small className="field-error">Relaciona un miembro con su credencial para guardar saldo pendiente.</small>
            ) : null}
            <label>Método de pago<select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Efectivo</option><option value="card">Tarjeta</option><option value="transfer">Transferencia</option><option value="other">Otro</option>
            </select></label>
            {paymentMode !== 'pending' ? (
              <label>Referencia (opcional)
                <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Folio o referencia" />
              </label>
            ) : null}
            <div className="button-row">
              <button
                className="pos-charge-button"
                disabled={pending || cart.length === 0 || (requiresMember && !selectedMember)}
              >
                {pending ? 'Procesando...' : paymentMode === 'full' ? 'Cobrar' : paymentMode === 'partial' ? 'Registrar pago parcial' : 'Registrar con adeudo'}
              </button>
              <button className="button-secondary" type="button" disabled={!cart.length || pending} onClick={() => setCart([])}><Minus size={16} aria-hidden="true" />Limpiar</button>
              {sale ? <button className="button-secondary" type="button" onClick={() => navigate(`/sales/${sale.id}`)}>Detalle de venta</button> : null}
            </div>
          </form>
        </section>
      </div>
    </Page>
  )
}
