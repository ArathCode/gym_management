import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { CashCutData } from '../../../types/api'
import { formatCalendarDate, formatMoney } from '../../../utils/errors'

const methodLabels: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  other: 'Otro',
}

const statusLabels: Record<string, string> = {
  paid: 'Pagado',
  partial: 'Parcial',
  pending: 'Pendiente',
  cancelled: 'Cancelado',
}

const saleTypeLabels: Record<string, string> = {
  piece: 'Pieza',
  weight: 'Granel',
  scoop: 'Scoop',
}

type JsPdfWithAutoTable = jsPDF & { lastAutoTable?: { finalY?: number } }

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}images/moicano-login-logo.png`)
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function ensureSpace(doc: JsPdfWithAutoTable, y: number, needed: number): number {
  const pageHeight = doc.internal.pageSize.getHeight()
  if (y + needed > pageHeight - 20) {
    doc.addPage()
    return 18
  }
  return y
}

function drawSectionHeading(doc: JsPdfWithAutoTable, title: string, y: number): number {
  const nextY = ensureSpace(doc, y, 22)
  doc.setFillColor(217, 38, 38)
  doc.rect(14, nextY, 3, 6.5, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(17, 17, 17)
  doc.text(title, 19.5, nextY + 5)
  return nextY + 9.5
}

export async function downloadCashCutPdf(data: CashCutData): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' }) as JsPdfWithAutoTable
  const pageWidth = doc.internal.pageSize.getWidth()
  const marginX = 14
  const contentWidth = pageWidth - marginX * 2

  // Branded Header Band
  doc.setFillColor(17, 17, 17)
  doc.rect(0, 0, pageWidth, 32, 'F')
  doc.setFillColor(217, 38, 38)
  doc.rect(0, 32, pageWidth, 1.8, 'F')

  const logo = await loadLogoDataUrl()
  if (logo) {
    try {
      doc.addImage(logo, 'PNG', marginX, 5.5, 24, 18)
    } catch {
      // Continue cleanly without embedded image if decode fails.
    }
  }

  const titleX = logo ? marginX + 28 : marginX
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('CORTE DE CAJA DIARIO', titleX, 13.5)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(212, 212, 216)
  doc.text('MOICANO BOXING CLUB · REPORTE DETALLADO DE OPERACIÓN', titleX, 20)
  doc.text(`Elaboró: ${data.generated_by} · Generado: ${data.generated_at}`, titleX, 26)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(255, 255, 255)
  doc.text(formatCalendarDate(data.date), pageWidth - marginX, 14, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(212, 212, 216)
  doc.text(data.timezone, pageWidth - marginX, 20, { align: 'right' })

  let y = 41

  // Executive KPI Cards (Row 1: Cash In)
  const kpiCards: Array<{ label: string; value: string; sub: string; highlight?: boolean }> = [
    {
      label: 'INGRESOS MEMBRESÍAS',
      value: formatMoney(data.summary.memberships_total),
      sub: `${data.summary.memberships_count} pago(s) cobrado(s)`,
    },
    {
      label: 'INGRESOS POS (COBRADO)',
      value: formatMoney(data.summary.pos_collected_total),
      sub: `${data.summary.pos_payments_count} cobro(s) / abono(s)`,
    },
    {
      label: 'TOTAL EN CAJA HOY',
      value: formatMoney(data.summary.cash_in_total),
      sub: 'Membresías + Punto de venta',
      highlight: true,
    },
  ]

  const cardGap = 4
  const cardWidth = (contentWidth - cardGap * 2) / 3
  const cardHeight = 22

  kpiCards.forEach((card, index) => {
    const x = marginX + index * (cardWidth + cardGap)
    if (card.highlight) {
      doc.setFillColor(17, 17, 17)
      doc.roundedRect(x, y, cardWidth, cardHeight, 2.5, 2.5, 'F')
      doc.setTextColor(248, 113, 113)
    } else {
      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(226, 232, 240)
      doc.roundedRect(x, y, cardWidth, cardHeight, 2.5, 2.5, 'FD')
      doc.setTextColor(100, 116, 139)
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.text(card.label, x + 3.5, y + 6)

    doc.setFontSize(13)
    doc.setTextColor(card.highlight ? 255 : 17, card.highlight ? 255 : 17, card.highlight ? 255 : 17)
    doc.text(card.value, x + 3.5, y + 13.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(card.highlight ? 212 : 100, card.highlight ? 212 : 116, card.highlight ? 216 : 139)
    doc.text(card.sub, x + 3.5, y + 19)
  })

  y += cardHeight + 5

  // Secondary Metrics Strip (Billed Sales, Costs, Profit, Credit Pending, Visits)
  const secondaryItems: Array<{ label: string; value: string }> = [
    { label: 'Ventas facturadas', value: `${formatMoney(data.summary.sales_billed_total)} (${data.summary.sales_count})` },
    ...(data.include_costs
      ? [
          { label: 'Costo productos', value: formatMoney(data.summary.products_cost_total ?? '0.00') },
          { label: 'Utilidad bruta POS', value: formatMoney(data.summary.products_gross_profit ?? '0.00') },
        ]
      : []),
    { label: 'Fiado / pendiente hoy', value: formatMoney(data.summary.sales_pending_today) },
    { label: 'Asistencias', value: String(data.summary.visits_count) },
  ]

  const stripWidth = contentWidth / secondaryItems.length
  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(226, 232, 240)
  doc.roundedRect(marginX, y, contentWidth, 15, 2, 2, 'FD')
  secondaryItems.forEach((item, index) => {
    const x = marginX + index * stripWidth
    if (index > 0) {
      doc.setDrawColor(226, 232, 240)
      doc.line(x, y + 2.5, x, y + 12.5)
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(100, 116, 139)
    doc.text(item.label, x + 3, y + 5.5)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(17, 17, 17)
    doc.text(item.value, x + 3, y + 11.5)
  })

  y += 21

  // Section 1: Reconciliation by Payment Method
  y = drawSectionHeading(doc, '1. Cuadre de caja por método de pago', y)
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [['Método de pago', 'Pagos membresía', 'Membresías', 'Cobros POS', 'POS cobrado', 'Total en caja']],
    body: [
      ...data.by_method.map((row) => [
        methodLabels[row.payment_method] ?? row.payment_method,
        String(row.memberships_count),
        formatMoney(row.memberships_total),
        String(row.pos_count),
        formatMoney(row.pos_total),
        formatMoney(row.total),
      ]),
      [
        'TOTAL GENERAL',
        String(data.summary.memberships_count),
        formatMoney(data.summary.memberships_total),
        String(data.summary.pos_payments_count),
        formatMoney(data.summary.pos_collected_total),
        formatMoney(data.summary.cash_in_total),
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.4, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'center' },
      2: { halign: 'right' },
      3: { halign: 'center' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === data.by_method.length) {
        hookData.cell.styles.fillColor = [241, 245, 249]
        hookData.cell.styles.fontStyle = 'bold'
      }
    },
  })
  y = (doc.lastAutoTable?.finalY ?? y) + 8

  // Section 2: Detailed Products Sold Today (with Price, Cost & Profit)
  y = drawSectionHeading(
    doc,
    data.include_costs
      ? '2. Detalle de productos vendidos hoy (precio, costo y utilidad)'
      : '2. Detalle de productos vendidos hoy',
    y,
  )

  if (data.products_sold.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.setTextColor(113, 113, 122)
    doc.text('No se registraron ventas de productos en esta fecha.', marginX, y + 3)
    y += 10
  } else {
    const productHead = data.include_costs
      ? [['Producto', 'SKU', 'Tipo', 'Cant.', 'Desc. stock', 'P. Venta', 'Costo U.', 'Venta Total', 'Costo Total', 'Utilidad']]
      : [['Producto', 'SKU', 'Tipo', 'Cant.', 'Desc. stock', 'P. Venta', 'Venta Total']]

    const productBody = data.products_sold.map((item) => {
      const base = [
        item.name,
        item.sku,
        saleTypeLabels[item.sale_type] ?? item.sale_type,
        item.quantity,
        `${item.inventory_quantity} ${item.inventory_unit}`,
        formatMoney(item.unit_price),
      ]
      if (data.include_costs) {
        return [
          ...base,
          formatMoney(item.unit_cost ?? '0.00'),
          formatMoney(item.sale_total),
          formatMoney(item.cost_total ?? '0.00'),
          formatMoney(item.profit ?? '0.00'),
        ]
      }
      return [...base, formatMoney(item.sale_total)]
    })

    const totalsRow = data.include_costs
      ? [
          'TOTAL PRODUCTOS',
          '',
          '',
          '',
          '',
          '',
          '',
          formatMoney(data.summary.sales_billed_total),
          formatMoney(data.summary.products_cost_total ?? '0.00'),
          formatMoney(data.summary.products_gross_profit ?? '0.00'),
        ]
      : ['TOTAL PRODUCTOS', '', '', '', '', '', formatMoney(data.summary.sales_billed_total)]

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: productHead,
      body: [...productBody, totalsRow],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: [24, 24, 27] },
      headStyles: { fillColor: [24, 24, 27], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: data.include_costs
        ? {
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
            6: { halign: 'right' },
            7: { halign: 'right', fontStyle: 'bold' },
            8: { halign: 'right' },
            9: { halign: 'right', fontStyle: 'bold' },
          }
        : {
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
            6: { halign: 'right', fontStyle: 'bold' },
          },
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.row.index === productBody.length) {
          hookData.cell.styles.fillColor = [241, 245, 249]
          hookData.cell.styles.fontStyle = 'bold'
        }
      },
    })
    y = (doc.lastAutoTable?.finalY ?? y) + 8
  }

  // Section 3: Membership Payments Detail
  y = drawSectionHeading(doc, '3. Detalle de pagos de membresías cobrados hoy', y)
  if (data.membership_payments.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.setTextColor(113, 113, 122)
    doc.text('No se registraron pagos de membresías en esta fecha.', marginX, y + 3)
    y += 10
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['Hora', 'Miembro', 'Plan', 'Método', 'Estado', 'Referencia', 'Monto']],
      body: data.membership_payments.map((payment) => [
        payment.paid_at ?? '—',
        payment.member_code ? `${payment.member_name} (${payment.member_code})` : payment.member_name,
        payment.plan_name,
        methodLabels[payment.payment_method] ?? payment.payment_method,
        statusLabels[payment.status] ?? payment.status,
        payment.reference || '—',
        formatMoney(payment.amount),
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [24, 24, 27] },
      headStyles: { fillColor: [24, 24, 27], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } },
    })
    y = (doc.lastAutoTable?.finalY ?? y) + 8
  }

  // Section 4: POS Cash Collections & Installments Today
  y = drawSectionHeading(doc, '4. Cobros y abonos de punto de venta recibidos hoy', y)
  if (data.pos_payments.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.setTextColor(113, 113, 122)
    doc.text('No se recibieron cobros de punto de venta en esta fecha.', marginX, y + 3)
    y += 10
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['Hora', 'Venta', 'Cliente', 'Método', 'Tipo / Estado', 'Referencia', 'Monto']],
      body: data.pos_payments.map((payment) => [
        payment.paid_at ?? '—',
        `#${payment.sale_id}`,
        payment.member_name,
        methodLabels[payment.payment_method] ?? payment.payment_method,
        payment.is_prior_sale
          ? `Abono venta anterior (${statusLabels[payment.status] ?? payment.status})`
          : (statusLabels[payment.status] ?? payment.status),
        payment.reference || '—',
        formatMoney(payment.amount),
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [24, 24, 27] },
      headStyles: { fillColor: [24, 24, 27], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } },
    })
    y = (doc.lastAutoTable?.finalY ?? y) + 8
  }

  // Section 5: Credit / Pending Balance Sales Issued Today
  if (data.pending_sales.length > 0) {
    y = drawSectionHeading(doc, '5. Ventas de hoy con saldo pendiente (fiado / parcial)', y)
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['Hora', 'Folio', 'Miembro', 'Total venta', 'Pagado hoy', 'Saldo pendiente', 'Estado']],
      body: data.pending_sales.map((sale) => [
        sale.sold_at ?? '—',
        `#${sale.sale_id}`,
        sale.member_code ? `${sale.member_name} (${sale.member_code})` : sale.member_name,
        formatMoney(sale.total),
        formatMoney(sale.paid_amount),
        formatMoney(sale.pending_amount),
        statusLabels[sale.payment_status] ?? sale.payment_status,
      ]),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [24, 24, 27] },
      headStyles: { fillColor: [153, 27, 27], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
      },
    })
    y = (doc.lastAutoTable?.finalY ?? y) + 8
  }

  // Operational Note (Cancelled Sales) + Signature Lines
  if (data.summary.cancelled_sales_count > 0) {
    y = ensureSpace(doc, y, 10)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(153, 27, 27)
    doc.text(
      `Nota de auditoría: ${data.summary.cancelled_sales_count} venta(s) cancelada(s) hoy por ${formatMoney(data.summary.cancelled_sales_total)} (no incluidas en ingresos).`,
      marginX,
      y,
    )
    y += 8
  }

  y = ensureSpace(doc, y, 24)
  const sigY = y + 14
  const sigWidth = 68
  doc.setDrawColor(161, 161, 170)
  doc.line(marginX + 10, sigY, marginX + 10 + sigWidth, sigY)
  doc.line(pageWidth - marginX - 10 - sigWidth, sigY, pageWidth - marginX - 10, sigY)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(82, 82, 91)
  doc.text(`Elaboró / Caja (${data.generated_by})`, marginX + 10 + sigWidth / 2, sigY + 4.5, { align: 'center' })
  doc.text('Revisó / Administración', pageWidth - marginX - 10 - sigWidth / 2, sigY + 4.5, { align: 'center' })

  // Page numbers
  const totalPages = doc.getNumberOfPages()
  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
    doc.setPage(pageNumber)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(113, 113, 122)
    doc.text(
      `Moicano Boxing Club · Corte de caja ${data.date} · Página ${pageNumber} de ${totalPages}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 8,
      { align: 'center' },
    )
  }

  doc.save(`corte-de-caja-${data.date}.pdf`)
}
