import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function FormModal({ title, background, children, onClose, pending = false }: {
  title: string; background: ReactNode; children: ReactNode; onClose: () => void; pending?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { element?.close(); document.body.style.overflow = previousOverflow }
  }, [])

  return <>
    {background}
    <dialog ref={dialog} className="barcode-confirmation form-modal" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose() }}>
      <header className="form-modal-heading"><h2 id={titleId}>{title}</h2>
        <button type="button" className="button-secondary form-modal-close" aria-label="Cerrar formulario" disabled={pending} onClick={onClose}><X size={20} aria-hidden="true" /></button>
      </header>
      {children}
      <button type="button" className="button-secondary form-modal-cancel" disabled={pending} onClick={onClose}>Cancelar</button>
    </dialog>
  </>
}
