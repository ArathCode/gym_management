import { startTransition, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { usePermissions } from '../../app/usePermissions'
import { ArrowUpRight, Boxes, Package, Pencil, Plus, Search, ShoppingCart } from 'lucide-react'
import { EmptyState, ErrorMessage, FieldError, Loading, Page, Pagination, StatusBadge, Table } from '../../components/ui'
import { commerceApi } from '../../services/commerceApi'
import type { InventoryMovement, PageMeta, PaymentMethod, Product, Sale } from '../../types/api'
import { formatDate, formatMoney, getErrorMessage, getFieldErrors } from '../../utils/errors'

function stockLevel(product: Product): { status: string; label: string } {
  const stock = Number(product.stock)
  if (stock <= 0) return { status: 'out', label: 'Sin stock' }
  if (stock <= Number(product.minimum_stock)) return { status: 'low', label: 'Stock bajo' }
  return { status: 'active', label: 'Normal' }
}

function productPriceLabel(product: Product): string {
  if (product.sale_type === 'scoop') return `${formatMoney(product.sale_price)} / scoop`
  if (product.sale_type === 'weight') return `${formatMoney(product.sale_price)} / ${product.inventory_unit}`
  return `${formatMoney(product.sale_price)} / unidad`
}

const paymentLabels: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', other: 'Otro' }

export function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [meta, setMeta] = useState<PageMeta>()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    startTransition(() => setLoading(true))
    commerceApi.products({ search: search || undefined, page })
      .then((result) => { setProducts(result.data); setMeta(result.meta) })
      .catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudieron cargar los productos.')))
      .finally(() => setLoading(false))
  }, [search, page])

  return (
    <Page title="Productos" description="Consulta artículos, precios y existencias." actions={<Link className="button-link icon-button-link" to="/products/new"><Plus size={17} aria-hidden="true" />Nuevo producto</Link>}>
      <label className="catalog-search"><Search size={18} aria-hidden="true" /><input aria-label="Buscar producto" placeholder="Buscar producto o SKU" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></label>
      {loading ? <Loading /> : error ? <ErrorMessage>{error}</ErrorMessage> : products.length === 0 ? <EmptyState>No hay productos.</EmptyState> : (
        <div className="product-grid">
          {products.map((product) => {
            const level = stockLevel(product)
            const scoopCount = product.sale_type === 'scoop' && Number(product.portion_size) > 0
              ? Math.floor(Number(product.stock) / Number(product.portion_size))
              : null
            return (
              <article className="product-card" key={product.id}>
                <div className="product-card-top"><span className="product-icon"><Package size={20} aria-hidden="true" /></span><StatusBadge status={product.is_active ? 'active' : 'inactive'} label={product.is_active ? 'Activo' : 'Inactivo'} /></div>
                <p className="product-category">{product.category_id ? `Categoría #${product.category_id}` : 'Sin categoría'}</p>
                <h2>{product.name}</h2>
                <p className="product-sku">SKU {product.sku}</p>
                <p className="product-price">{productPriceLabel(product)}</p>
                <div className="product-stock-row"><div><span>Existencia</span><strong>{product.stock} {product.inventory_unit}</strong>{scoopCount !== null ? <small>≈ {scoopCount.toLocaleString()} scoops</small> : null}</div><StatusBadge status={level.status} label={level.label} /></div>
                <div className="product-card-actions">
                  <Link to={`/products/${product.id}`}><ArrowUpRight size={16} aria-hidden="true" />Ver</Link>
                  <Link to={`/products/${product.id}/edit`}><Pencil size={16} aria-hidden="true" />Editar</Link>
                  <Link to="/inventory"><Boxes size={16} aria-hidden="true" />Inventario</Link>
                </div>
              </article>
            )
          })}
        </div>
      )}
      <Pagination meta={meta} onChange={setPage} />
    </Page>
  )
}

export function ProductFormPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    name: '', sku: '', category_id: '', sale_type: 'piece', inventory_unit: 'unit',
    sale_price: '', cost_price: '', stock: '0', minimum_stock: '0', portion_size: '1', is_active: true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(id))
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!id) return
    commerceApi.product(Number(id)).then((product) => setForm({
      name: product.name, sku: product.sku, category_id: product.category_id ? String(product.category_id) : '',
      sale_type: product.sale_type, inventory_unit: product.inventory_unit, sale_price: product.sale_price,
      cost_price: product.cost_price, stock: product.stock, minimum_stock: product.minimum_stock,
      portion_size: product.portion_size, is_active: product.is_active,
    })).catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudo cargar el producto.')))
      .finally(() => setLoading(false))
  }, [id])

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setPending(true); setErrors({}); setError('')
    const payload = {
      ...form,
      category_id: form.category_id ? Number(form.category_id) : null,
      sale_price: Number(form.sale_price), cost_price: Number(form.cost_price || 0),
      stock: Number(form.stock || 0), minimum_stock: Number(form.minimum_stock || 0),
      portion_size: Number(form.portion_size || 1),
    }
    try {
      if (id) await commerceApi.updateProduct(Number(id), payload)
      else await commerceApi.createProduct(payload)
      navigate('/products')
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'No se pudo guardar el producto.'))
      setErrors(getFieldErrors(saveError))
    } finally { setPending(false) }
  }

  if (loading) return <Page title="Producto"><Loading /></Page>
  return (
    <Page title={id ? 'Editar producto' : 'Nuevo producto'}>
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <form className="form-card" onSubmit={submit}>
        <label>Nombre<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label><FieldError>{errors.name}</FieldError>
        <label>SKU / código de barras<input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>
        <small>Escribe el SKU o escanéalo con el lector; el valor se guardará como código del producto.</small><FieldError>{errors.sku}</FieldError>
        <label>ID de categoría (opcional)<input type="number" min="1" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} /></label>
        <label>Tipo de venta<select value={form.sale_type} onChange={(e) => setForm((current) => ({
          ...current,
          sale_type: e.target.value,
          inventory_unit: e.target.value === 'piece' ? 'unit' : 'gram',
        }))}><option value="piece">Pieza</option><option value="weight">Granel/peso</option><option value="scoop">Scoop</option></select></label>
        <label>Unidad de inventario<select value={form.inventory_unit} onChange={(e) => setForm({ ...form, inventory_unit: form.sale_type === 'scoop' ? 'gram' : e.target.value })}>
          {form.sale_type === 'scoop' ? <option value="gram">Gramos</option> : <><option value="unit">Pieza (unit)</option><option value="gram">Gramos</option><option value="ml">Mililitros</option></>}
        </select></label><FieldError>{errors.inventory_unit}</FieldError>
        <label>Precio de venta<input type="number" min="0" step="0.01" required value={form.sale_price} onChange={(e) => setForm({ ...form, sale_price: e.target.value })} /></label><FieldError>{errors.sale_price}</FieldError>
        <label>Costo<input type="number" min="0" step="0.01" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} /></label>
        {form.sale_type === 'scoop' ? <label>Gramos por scoop<input type="number" min="0.01" step="0.01" required value={form.portion_size} onChange={(e) => setForm({ ...form, portion_size: e.target.value })} /></label> : null}
        {id ? <p>Existencia actual: {form.stock} {form.inventory_unit}. Modifícala desde Inventario para conservar el historial.</p> :
          <label>Existencia inicial<input type="number" min="0" step="0.01" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></label>}
        <label>Stock mínimo<input type="number" min="0" step="0.01" value={form.minimum_stock} onChange={(e) => setForm({ ...form, minimum_stock: e.target.value })} /></label>
        <label className="product-active-field">
          <span className="product-active-copy"><strong>Activo</strong><small id="product-active-description">{form.is_active ? 'Producto habilitado' : 'Producto desactivado'}</small></span>
          <span className="product-active-toggle">
            <input type="checkbox" aria-label="Activo" aria-describedby="product-active-description" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            <span className="product-active-track" aria-hidden="true" />
          </span>
        </label>
        <button disabled={pending}>{pending ? 'Guardando...' : 'Guardar producto'}</button>
      </form>
    </Page>
  )
}

export function ProductDetailPage() {
  const { id } = useParams()
  const [product, setProduct] = useState<Product | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    commerceApi.product(Number(id))
      .then(setProduct)
      .catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudo cargar el producto.')))
      .finally(() => setLoading(false))
  }, [id])

  if (loading) return <Page title="Producto"><Loading /></Page>
  if (!product) return <Page title="Producto"><ErrorMessage>{error || 'Producto no encontrado.'}</ErrorMessage></Page>
  return (
    <Page title={product.name} description="Detalle del producto y su unidad real de inventario." actions={<Link className="button-link icon-button-link" to={`/products/${product.id}/edit`}><Pencil size={16} aria-hidden="true" />Editar producto</Link>}>
      <dl className="details-grid product-detail-card surface-card">
        <dt>SKU</dt><dd>{product.sku}</dd><dt>Categoría (id)</dt><dd>{product.category_id ?? '—'}</dd>
        <dt>Tipo de venta</dt><dd>{product.sale_type}</dd><dt>Existencia</dt><dd>{product.stock} {product.inventory_unit}</dd>
        <dt>Precio</dt><dd>{formatMoney(product.sale_price)}</dd><dt>Costo</dt><dd>{formatMoney(product.cost_price)}</dd>
        <dt>Mínimo</dt><dd>{product.minimum_stock} {product.inventory_unit}</dd>
        {product.sale_type === 'scoop' ? <><dt>Porción</dt><dd>{product.portion_size} gramos por scoop</dd></> : null}
        <dt>Estado</dt><dd>{product.is_active ? 'Activo' : 'Inactivo'}</dd>
      </dl>
      <p><Link className="table-action" to="/inventory"><Boxes size={16} aria-hidden="true" />Abrir inventario</Link></p>
    </Page>
  )
}

export function InventoryPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [movements, setMovements] = useState<InventoryMovement[]>([])
  const movementForm = useRef<HTMLFormElement>(null)
  const [meta, setMeta] = useState<PageMeta>()
  const [page, setPage] = useState(1)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [movementType, setMovementType] = useState('')
  const [productId, setProductId] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [sku, setSku] = useState('')
  const skuInput = useRef<HTMLInputElement>(null)
  const [lookupPending, setLookupPending] = useState(false)
  const [type, setType] = useState('IN')
  const [quantity, setQuantity] = useState('')
  const [stockCount, setStockCount] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)

  const load = useCallback(async () => {
    const [productResult, movementResult] = await Promise.all([
      commerceApi.products(),
      commerceApi.movements({ from: from || undefined, to: to || undefined, type: movementType || undefined, page }),
    ])
    startTransition(() => {
      setProducts(productResult.data)
      setMovements(movementResult.data)
      setMeta(movementResult.meta)
    })
  }, [from, movementType, page, to])
  useEffect(() => {
    load().catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudo cargar el inventario.')))
      .finally(() => setLoading(false))
  }, [load])

  const lookupProduct = async () => {
    const scannedSku = sku.trim()
    if (!scannedSku) return
    setError('')
    setLookupPending(true)
    try {
      const result = await commerceApi.products({ search: scannedSku })
      const product = result.data.find((item) => item.sku.trim().toLocaleLowerCase() === scannedSku.toLocaleLowerCase())
      if (!product) {
        setProductId('')
        setSelectedProduct(null)
        setError(`No se encontró un producto con el SKU "${scannedSku}".`)
        return
      }
      setProducts((current) => current.some((item) => item.id === product.id) ? current : [product, ...current])
      setSelectedProduct(product)
      setProductId(String(product.id))
    } catch (lookupError) {
      setError(getErrorMessage(lookupError, 'No se pudo buscar el producto por SKU.'))
    } finally {
      setSku('')
      setLookupPending(false)
      skuInput.current?.focus()
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setPending(true)
    try {
      const values = type === 'IN'
        ? { type, quantity: Number(quantity), notes }
        : { type, stock_count: Number(stockCount), notes }
      await commerceApi.createMovement(Number(productId), values)
      setQuantity(''); setStockCount(''); setNotes('')
      await load()
    } catch (saveError) { setError(getErrorMessage(saveError, 'No se pudo actualizar el inventario.')) }
    finally { setPending(false) }
  }

  const inventoryProducts = selectedProduct && !products.some((product) => product.id === selectedProduct.id)
    ? [selectedProduct, ...products]
    : products

  return (
    <Page title="Inventario" description="Controla existencias y registra cada movimiento.">
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <form ref={movementForm} className="form-card inventory-form" onSubmit={submit}>
        <div><h2>Registrar movimiento</h2><p>El stock se actualiza y queda auditado en el historial.</p></div>
        <div className="filters">
          <label>Escanear SKU / código de barras<input ref={skuInput} value={sku} onChange={(e) => setSku(e.target.value)} onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); void lookupProduct() }
          }} /></label>
          <button type="button" disabled={lookupPending || !sku.trim()} onClick={() => void lookupProduct()}>{lookupPending ? 'Buscando...' : 'Buscar producto'}</button>
        </div>
        <label>Producto<select required value={productId} onChange={(e) => {
          setProductId(e.target.value)
          setSelectedProduct(inventoryProducts.find((product) => String(product.id) === e.target.value) ?? null)
        }}><option value="">Seleccionar</option>{inventoryProducts.map((p) => <option key={p.id} value={p.id}>{p.name} · SKU {p.sku} · {p.stock} {p.inventory_unit}</option>)}</select></label>
        <label>Tipo<select value={type} onChange={(e) => setType(e.target.value)}><option value="IN">Entrada</option><option value="ADJUSTMENT">Ajuste a existencia contada</option></select></label>
        {type === 'IN' ? <label>Cantidad que ingresa<input required type="number" min="0.01" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
          : <label>Stock físico contado<input required type="number" min="0" step="0.01" value={stockCount} onChange={(e) => setStockCount(e.target.value)} /></label>}
        <label>Notas<textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button disabled={pending || !productId}>{pending ? 'Guardando...' : 'Registrar movimiento'}</button>
      </form>
      <section className="inventory-products">
        <div className="module-section-heading"><div><h2>Existencias</h2><p>El inventario se muestra en su unidad física real.</p></div></div>
        {products.length === 0 ? <EmptyState>No hay productos registrados.</EmptyState> : (
          <Table><thead><tr><th>Producto</th><th>Categoría</th><th>Existencia</th><th>Stock mínimo</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>{products.map((product) => {
              const level = stockLevel(product)
              const scoopCount = product.sale_type === 'scoop' && Number(product.portion_size) > 0
                ? Math.floor(Number(product.stock) / Number(product.portion_size))
                : null
              return <tr key={product.id}>
                <td><strong>{product.name}</strong><small className="table-subtext">SKU {product.sku}</small></td>
                <td>{product.category_id ? `#${product.category_id}` : '—'}</td>
                <td className="inventory-quantity"><strong>{product.stock} {product.inventory_unit}</strong>{scoopCount !== null ? <small>≈ {scoopCount.toLocaleString()} scoops</small> : null}</td>
                <td>{product.minimum_stock} {product.inventory_unit}</td>
                <td><StatusBadge status={level.status} label={level.label} /></td>
                <td><div className="inventory-actions"><button type="button" className="table-inline-action" onClick={() => { setProductId(String(product.id)); setSelectedProduct(product); movementForm.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); movementForm.current?.querySelector<HTMLSelectElement>('select')?.focus({ preventScroll: true }) }}><Package size={15} aria-hidden="true" />Ajustar</button><Link className="table-action" to={`/products/${product.id}`}><ArrowUpRight size={15} aria-hidden="true" />Ver</Link><Link className="table-action" to={`/products/${product.id}/edit`}><Pencil size={15} aria-hidden="true" />Editar</Link></div></td>
              </tr>
            })}</tbody>
          </Table>
        )}
      </section>
      <div className="filters">
        <label>Desde<input type="date" value={from} onChange={(e) => { setPage(1); setFrom(e.target.value) }} /></label>
        <label>Hasta<input type="date" value={to} onChange={(e) => { setPage(1); setTo(e.target.value) }} /></label>
        <label>Movimiento<select value={movementType} onChange={(e) => { setPage(1); setMovementType(e.target.value) }}><option value="">Todos</option><option value="IN">Entrada</option><option value="SALE">Venta</option><option value="ADJUSTMENT">Ajuste</option><option value="RETURN">Devolución</option><option value="WASTE">Merma</option><option value="CANCELLATION">Cancelación</option></select></label>
      </div>
      <h2>Movimientos recientes</h2>
      {loading ? <Loading /> : movements.length === 0 ? <EmptyState>No hay movimientos de inventario.</EmptyState> : (
        <Table><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th>Cantidad</th><th>Antes</th><th>Después</th><th>Referencia</th></tr></thead>
          <tbody>{movements.map((movement) => <tr key={movement.id}><td>{formatDate(movement.created_at)}</td><td>{movement.product?.name ?? movement.product_id}</td><td>{movement.type}</td><td>{movement.quantity}</td><td>{movement.previous_stock}</td><td>{movement.new_stock}</td><td>{movement.reference_id ?? '—'}</td></tr>)}</tbody>
        </Table>
      )}
      <Pagination meta={meta} onChange={setPage} />
    </Page>
  )
}

const salePaymentStatusLabels: Record<string, string> = {
  paid: 'Pagada',
  partial: 'Parcial',
  pending: 'Pendiente',
  cancelled: 'Cancelado',
}

export function SalesPage() {
  const [sales, setSales] = useState<Sale[]>([])
  const [meta, setMeta] = useState<PageMeta>()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [status, setStatus] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [method, setMethod] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    startTransition(() => setLoading(true))
    commerceApi.sales({
      search: search || undefined,
      from: from || undefined,
      to: to || undefined,
      status: status || undefined,
      payment_status: paymentStatus || undefined,
      payment_method: method || undefined,
      page,
    })
      .then((result) => { setSales(result.data); setMeta(result.meta); setError('') })
      .catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudieron cargar las ventas.')))
      .finally(() => setLoading(false))
  }, [from, method, page, paymentStatus, search, status, to])

  return (
    <Page title="Ventas" description="Consulta y audita las operaciones del punto de venta." actions={<Link className="button-link icon-button-link" to="/pos"><ShoppingCart size={17} aria-hidden="true" />Nueva venta</Link>}>
      <div className="filters sales-filters">
        <label className="filter-search"><Search size={18} aria-hidden="true" /><input aria-label="Buscar venta" placeholder="Folio, miembro o credencial" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value) }} /></label>
        <label>Desde<input type="date" value={from} onChange={(e) => { setPage(1); setFrom(e.target.value) }} /></label>
        <label>Hasta<input type="date" value={to} onChange={(e) => { setPage(1); setTo(e.target.value) }} /></label>
        <label>Estado<select value={status} onChange={(e) => { setPage(1); setStatus(e.target.value) }}><option value="">Todos</option><option value="completed">Completada</option><option value="cancelled">Cancelada</option></select></label>
        <label>Cobro<select value={paymentStatus} onChange={(e) => { setPage(1); setPaymentStatus(e.target.value) }}><option value="">Todos</option><option value="paid">Pagada</option><option value="partial">Parcial</option><option value="pending">Pendiente</option></select></label>
        <label>Método<select value={method} onChange={(e) => { setPage(1); setMethod(e.target.value) }}><option value="">Todos</option><option value="cash">Efectivo</option><option value="card">Tarjeta</option><option value="transfer">Transferencia</option><option value="other">Otro</option></select></label>
      </div>
      {loading ? <Loading /> : error ? <ErrorMessage>{error}</ErrorMessage> : sales.length === 0 ? <EmptyState>No hay ventas.</EmptyState> : (
        <Table><thead><tr><th>Folio</th><th>Fecha</th><th>Cliente</th><th>Total</th><th>Pagado</th><th>Pendiente</th><th>Cobro</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>{sales.map((sale) => <tr key={sale.id}>
            <td><Link to={`/sales/${sale.id}`}>#{sale.id}</Link></td><td>{formatDate(sale.sold_at)}</td>
            <td>{sale.member ? <Link to={`/members/${sale.member.id}`}>{sale.member.first_name} {sale.member.last_name}</Link> : 'Venta general'}</td>
            <td className="table-amount">{formatMoney(sale.total)}</td>
            <td className="table-amount">{formatMoney(sale.paid_amount ?? sale.total)}</td>
            <td className="table-amount">{formatMoney(sale.pending_amount ?? '0.00')}</td>
            <td><StatusBadge status={sale.payment_status ?? 'paid'} label={salePaymentStatusLabels[sale.payment_status ?? 'paid'] ?? 'Pagada'} /></td>
            <td><StatusBadge status={sale.status} label={sale.status === 'completed' ? 'Completada' : 'Cancelada'} /></td>
            <td><Link className="table-action" to={`/sales/${sale.id}`} aria-label={`Ver venta ${sale.id}`}><ArrowUpRight size={16} aria-hidden="true" />Detalle</Link></td>
          </tr>)}</tbody>
        </Table>
      )}
      <Pagination meta={meta} onChange={setPage} />
    </Page>
  )
}

export function SaleDetailPage() {
  const { isAdmin } = usePermissions()
  const { id } = useParams()
  const [sale, setSale] = useState<Sale | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [payReference, setPayReference] = useState('')
  const [payPending, setPayPending] = useState(false)

  const load = useCallback(() => commerceApi.sale(Number(id)).then((loaded) => {
    setSale(loaded)
    setPayAmount(loaded.pending_amount && Number(loaded.pending_amount) > 0 ? loaded.pending_amount : '')
    setError('')
  })
    .catch((loadError: unknown) => setError(getErrorMessage(loadError, 'No se pudo cargar la venta.')))
    .finally(() => setLoading(false)), [id])
  useEffect(() => { void load() }, [load])

  const cancel = async () => {
    if (!window.confirm('¿Cancelar esta venta y devolver los productos al inventario?')) return
    setPending(true); setError(''); setMessage('')
    try {
      const updated = await commerceApi.cancelSale(Number(id))
      setSale(updated)
      setPayAmount('')
    }
    catch (cancelError) { setError(getErrorMessage(cancelError, 'No se pudo cancelar la venta.')) }
    finally { setPending(false) }
  }

  const recordPayment = async (event: FormEvent) => {
    event.preventDefault()
    if (!sale) return
    setPayPending(true); setError(''); setMessage('')
    try {
      const result = await commerceApi.createSalePayment(sale.id, {
        amount: payAmount,
        payment_method: payMethod,
        reference: payReference || null,
      })
      setSale(result.sale)
      setPayAmount(result.sale.pending_amount && Number(result.sale.pending_amount) > 0 ? result.sale.pending_amount : '')
      setPayReference('')
      setMessage('Abono registrado correctamente.')
    } catch (payError) {
      setError(getErrorMessage(payError, 'No se pudo registrar el abono.'))
    } finally {
      setPayPending(false)
    }
  }

  if (loading) return <Page title="Venta"><Loading /></Page>
  if (!sale) return <Page title="Venta"><ErrorMessage>{error || 'Venta no encontrada.'}</ErrorMessage></Page>
  const pendingBalance = Number(sale.pending_amount ?? 0)

  return (
    <Page title={`Venta #${sale.id}`} description="Detalle de productos, cantidades, abonos y saldo pendiente.">
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {message ? <div className="success-message" role="status">{message}</div> : null}
      <section className="sale-summary surface-card">
        <div><span>Fecha</span><strong>{formatDate(sale.sold_at)}</strong></div>
        <div><span>Estado</span><StatusBadge status={sale.status} label={sale.status === 'completed' ? 'Completada' : 'Cancelada'} /></div>
        <div><span>Cobro</span><StatusBadge status={sale.payment_status ?? 'paid'} label={salePaymentStatusLabels[sale.payment_status ?? 'paid'] ?? 'Pagada'} /></div>
        <div><span>Método inicial</span><strong>{paymentLabels[sale.payment_method]}</strong></div>
        <div><span>Cliente</span><strong>{sale.member ? <Link to={`/members/${sale.member.id}`}>{sale.member.first_name} {sale.member.last_name}</Link> : 'Venta general'}</strong></div>
        <div><span>Total</span><strong>{formatMoney(sale.total)}</strong></div>
        <div><span>Pagado</span><strong>{formatMoney(sale.paid_amount ?? sale.total)}</strong></div>
        <div><span>Pendiente</span><strong>{formatMoney(sale.pending_amount ?? '0.00')}</strong></div>
      </section>
      <Table><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Subtotal</th><th>Descuento stock</th></tr></thead>
        <tbody>{sale.items?.map((item) => <tr key={item.id}><td>{item.product?.name ?? item.product_id}</td><td>{item.quantity}</td><td>{formatMoney(item.unit_price)}</td><td>{formatMoney(item.subtotal)}</td><td>{item.inventory_quantity} {item.product?.inventory_unit}</td></tr>)}</tbody>
      </Table>
      {sale.status === 'completed' && pendingBalance > 0 ? (
        <section className="surface-card sale-payment-form">
          <h2>Registrar abono</h2>
          <form className="form-grid" onSubmit={recordPayment}>
            <label>Monto<input type="number" step="0.01" min="0.01" max={sale.pending_amount} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required /></label>
            <label>Método<select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Efectivo</option><option value="card">Tarjeta</option><option value="transfer">Transferencia</option><option value="other">Otro</option>
            </select></label>
            <label>Referencia<input value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="Opcional" /></label>
            <div className="button-row"><button disabled={payPending}>{payPending ? 'Registrando...' : 'Registrar abono'}</button></div>
          </form>
        </section>
      ) : null}
      <section className="surface-card pos-debt-section">
        <h2>Pagos registrados</h2>
        {!sale.payments || sale.payments.length === 0 ? <EmptyState>Aún no se han registrado abonos para esta venta.</EmptyState> : (
          <Table>
            <thead><tr><th>Fecha</th><th>Monto</th><th>Método</th><th>Estado</th><th>Referencia</th></tr></thead>
            <tbody>
              {sale.payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{formatDate(payment.paid_at)}</td>
                  <td className="table-amount">{formatMoney(payment.amount)}</td>
                  <td>{paymentLabels[payment.payment_method]}</td>
                  <td><StatusBadge status={payment.status} label={salePaymentStatusLabels[payment.status] ?? payment.status} /></td>
                  <td>{payment.reference || '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
      <div className="sale-detail-actions">
        {sale.status === 'completed' ? isAdmin ? <button className="button-danger" disabled={pending} onClick={cancel}>{pending ? 'Cancelando...' : 'Cancelar venta'}</button> : null : <p>La venta está cancelada.</p>}
      </div>
    </Page>
  )
}
