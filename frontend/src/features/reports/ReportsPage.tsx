import { startTransition, useEffect, useState } from 'react'
import { BarChart3, FileDown } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { usePermissions } from '../../app/usePermissions'
import { ErrorMessage, Loading, Page, Table } from '../../components/ui'
import { commerceApi } from '../../services/commerceApi'
import type { CashCutData, Report } from '../../types/api'
import { formatCalendarDate, formatMoney, getErrorMessage } from '../../utils/errors'
import { downloadCashCutPdf } from './services/cashCutPdf'

type ReportType = 'sales' | 'payments' | 'attendance' | 'inventory'
const titles: Record<ReportType, string> = {
  sales: 'Ventas', payments: 'Pagos', attendance: 'Asistencia', inventory: 'Inventario',
}
const fieldLabels: Record<string, string> = {
  date: 'Fecha', count: 'Operaciones', total: 'Importe', paid_total: 'Cobrado', pending_total: 'Saldo pendiente',
  payment_method: 'Método de pago', type: 'Movimiento', quantity: 'Cantidad', nombre: 'Producto', sku: 'SKU',
  existencia: 'Existencia', mínimo: 'Stock mínimo', unidad: 'Unidad', fecha: 'Fecha', miembro: 'Miembro', estado: 'Estado',
}
const moneySummaryKeys = new Set(['total', 'paid_total', 'pending_total'])

function ReportTable({ title, rows }: { title: string; rows?: Array<Record<string, number | string>> }) {
  if (!rows?.length) return null
  const columns = Object.keys(rows[0])
  return <section className="report-table-section"><h2>{title}</h2><Table><thead><tr>{columns.map((column) => <th key={column}>{fieldLabels[column] ?? column.replaceAll('_', ' ')}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}>{String(row[column] ?? '—')}</td>)}</tr>)}</tbody>
  </Table></section>
}

function ReportBarChart({ title, rows, amountKey }: { title: string; rows?: Array<Record<string, number | string>>; amountKey: 'total' | 'count' }) {
  if (!rows?.length) return null
  const maxValue = Math.max(...rows.map((row) => Number(row[amountKey] ?? 0)), 1)
  return (
    <section className="report-chart">
      <h2><BarChart3 size={18} aria-hidden="true" />{title}</h2>
      <div className="report-bars">
        {rows.map((row, index) => {
          const value = Number(row[amountKey] ?? 0)
          const label = String(row.date ?? row.payment_method ?? row.type ?? index + 1)
          return <div className="report-bar-row" key={`${label}-${index}`}>
            <span className="report-bar-label">{label}</span>
            <span className="report-bar-track"><span style={{ width: `${Math.max(value > 0 ? 3 : 0, value / maxValue * 100)}%` }} /></span>
            <strong>{amountKey === 'total' ? formatMoney(value) : value.toLocaleString()}</strong>
          </div>
        })}
      </div>
    </section>
  )
}

export function ReportsPage() {
  const { isAdmin } = usePermissions()
  const [searchParams] = useSearchParams()
  const [type, setType] = useState<ReportType>(() => {
    const requested = searchParams.get('type')
    return requested && Object.hasOwn(titles, requested) && (isAdmin || requested !== 'inventory') ? requested as ReportType : 'sales'
  })
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cashCutDate, setCashCutDate] = useState('')
  const [cashCutPending, setCashCutPending] = useState(false)
  const [cashCutError, setCashCutError] = useState('')
  const [lastCashCut, setLastCashCut] = useState<CashCutData | null>(null)

  useEffect(() => {
    startTransition(() => setLoading(true))
    commerceApi.report(type, { ...(from ? { from } : {}), ...(to ? { to } : {}) })
      .then((data) => { setReport(data); setError('') })
      .catch((loadError: unknown) => { setReport(null); setError(getErrorMessage(loadError, 'No se pudo cargar el reporte.')) })
      .finally(() => setLoading(false))
  }, [type, from, to])

  const generateCashCut = async (date?: string) => {
    if (cashCutPending) return
    setCashCutPending(true)
    setCashCutError('')
    try {
      const data = await commerceApi.cashCut(date || undefined)
      await downloadCashCutPdf(data)
      setLastCashCut(data)
    } catch (cutError) {
      setCashCutError(getErrorMessage(cutError, 'No se pudo generar el corte de caja en PDF.'))
    } finally {
      setCashCutPending(false)
    }
  }

  return (
    <Page
      title="Reportes"
      description="Analiza la actividad registrada en un periodo o descarga el corte de caja diario en PDF."
      actions={
        <div className="cash-cut-actions">
          <input
            aria-label="Fecha de corte de caja"
            type="date"
            value={cashCutDate}
            onChange={(e) => setCashCutDate(e.target.value)}
            title="Opcional: elige otra fecha o déjalo vacío para el corte de hoy"
          />
          <button
            type="button"
            className="cash-cut-button"
            disabled={cashCutPending}
            onClick={() => void generateCashCut(cashCutDate || undefined)}
          >
            <FileDown size={17} aria-hidden="true" />
            {cashCutPending ? 'Generando PDF...' : cashCutDate ? 'Corte de caja (PDF)' : 'Corte de caja de hoy (PDF)'}
          </button>
        </div>
      }
    >
      {cashCutError ? <ErrorMessage>{cashCutError}</ErrorMessage> : null}
      {lastCashCut ? (
        <div className="success-message" role="status">
          PDF de corte de caja del {formatCalendarDate(lastCashCut.date)} descargado · Total en caja:{' '}
          <strong>{formatMoney(lastCashCut.summary.cash_in_total)}</strong>{' '}
          (Membresías: {formatMoney(lastCashCut.summary.memberships_total)} · POS cobrado: {formatMoney(lastCashCut.summary.pos_collected_total)}
          {lastCashCut.include_costs ? ` · Costo productos: ${formatMoney(lastCashCut.summary.products_cost_total ?? '0.00')} · Utilidad POS: ${formatMoney(lastCashCut.summary.products_gross_profit ?? '0.00')}` : ''}).
        </div>
      ) : null}
      <div className="filters report-filters">
        <label>Tipo<select value={type} onChange={(e) => setType(e.target.value as ReportType)}>{Object.entries(titles).filter(([value]) => isAdmin || value !== 'inventory').map(([value, title]) => <option value={value} key={value}>{title}</option>)}</select></label>
        <label>Desde<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Hasta<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {loading ? <Loading /> : error ? <ErrorMessage>{error}</ErrorMessage> : report ? (
        <div className="report-content">
          <section className="report-kpis" aria-label={`Resumen de ${titles[type]}`}>
            {Object.entries(report.summary).map(([key, value]) => <article className="report-kpi" key={key}>
              <span>{fieldLabels[key] ?? key.replaceAll('_', ' ')}</span>
              <strong>{moneySummaryKeys.has(key) ? formatMoney(value) : Number(value).toLocaleString()}</strong>
            </article>)}
          </section>
          {report.by_day?.length || report.by_method?.length ? <div className="report-chart-grid">
            <ReportBarChart title="Actividad por día" rows={report.by_day} amountKey={report.by_day?.some((row) => row.total !== undefined) ? 'total' : 'count'} />
            {report.by_method?.length ? <ReportBarChart title="Por método" rows={report.by_method} amountKey={report.by_method.some((row) => row.total !== undefined) ? 'total' : 'count'} /> : null}
          </div> : null}
          {report.by_day?.length || report.by_method?.length ? <div className="report-detail-grid">
            <ReportTable title="Detalle por día" rows={report.by_day} />
            <ReportTable title="Detalle por método" rows={report.by_method} />
          </div> : null}
          <ReportTable title="Productos con stock bajo" rows={report.low_stock_products?.map((product) => ({
            nombre: product.name, sku: product.sku, existencia: product.stock, mínimo: product.minimum_stock, unidad: product.inventory_unit,
          }))} />
          <ReportTable title="Movimientos" rows={report.by_movement_type} />
          <ReportTable title="Visitas recientes" rows={report.recent_visits?.map((visit) => ({
            fecha: visit.checked_in_at, miembro: `${visit.member.first_name} ${visit.member.last_name}`, estado: visit.access_status,
          }))} />
        </div>
      ) : null}
    </Page>
  )
}
