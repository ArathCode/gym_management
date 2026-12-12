import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Page, Table, Pagination, Loading, ErrorMessage, FieldError } from '../../components/ui'
import { FormModal } from '../../components/FormModal'
import { api } from '../../services/api'
import { useAuth } from '../../app/useAuth'
import type { User, PageMeta, PageResponse } from '../../types/api'
import { getErrorMessage, getFieldErrors } from '../../utils/errors'

export function UsersPage() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [meta, setMeta] = useState<PageMeta>()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<User | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<User | null>(null)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [form, setForm] = useState({ name: '', email: '', password: '', password_confirmation: '', role: 'worker', is_active: true })
  const load = useCallback(async () => {
    const response = await api.get<PageResponse<User>>('/users', { params: { page, search } })
    setUsers(response.data.data); setMeta(response.data.meta)
  }, [page, search])
  useEffect(() => { Promise.resolve().then(load).then(() => setError('')).catch((e) => setError(getErrorMessage(e, 'No se pudieron cargar los usuarios.'))).finally(() => setLoading(false)) }, [load])
  const open = (user: User | null) => {
    setForm({ name: user?.name ?? '', email: user?.email ?? '', password: '', password_confirmation: '', role: user?.role ?? 'worker', is_active: user?.is_active ?? true })
    setFormError(''); setErrors({}); setEditing(user)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (pending) return
    setPending(true); setFormError(''); setErrors({})
    try {
      const payload = { ...form, ...(form.password ? {} : { password: undefined, password_confirmation: undefined }) }
      if (editing) await api.put(`/users/${editing.id}`, payload)
      else await api.post('/users', payload)
      setEditing(undefined); await load()
    } catch (e) { setFormError(getErrorMessage(e, 'No se pudo guardar el usuario.')); setErrors(getFieldErrors(e)) }
    finally { setPending(false) }
  }
  const deactivate = async () => {
    if (!deleting || pending) return
    setPending(true)
    try { await api.delete(`/users/${deleting.id}`); setDeleting(null); await load() }
    catch (e) { setError(getErrorMessage(e, 'No se pudo desactivar el usuario.')); setDeleting(null) }
    finally { setPending(false) }
  }
  const content = <Page title="Usuarios" description="Administra las cuentas y permisos del equipo." actions={<button onClick={() => open(null)}>Nuevo usuario</button>}>
    <label>Buscar usuarios<input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></label>
    {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    {loading ? <Loading /> : <Table><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
      {users.map((user) => <tr key={user.id}><td>{user.name}</td><td>{user.email}</td><td>{user.role === 'admin' ? 'Administrador' : 'Trabajador'}</td><td>{user.is_active ? 'Activo' : 'Inactivo'}</td><td><div className="button-row"><button className="button-secondary" onClick={() => open(user)}>Editar</button>{user.is_active && user.id !== currentUser?.id ? <button className="button-danger" onClick={() => setDeleting(user)}>Desactivar</button> : null}</div></td></tr>)}
    </tbody></Table>}
    <Pagination meta={meta} onChange={setPage} />
  </Page>
  if (editing !== undefined) return <FormModal title={editing ? 'Editar usuario' : 'Nuevo usuario'} background={content} onClose={() => setEditing(undefined)} pending={pending}>
    {formError ? <ErrorMessage>{formError}</ErrorMessage> : null}
    <form className="form-card" onSubmit={submit}>
      <label>Nombre<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label><FieldError>{errors.name}</FieldError>
      <label>Correo electrónico<input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label><FieldError>{errors.email}</FieldError>
      <label>{editing ? 'Nueva contraseña (opcional)' : 'Contraseña'}<input type="password" autoComplete="new-password" minLength={8} required={!editing} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label><FieldError>{errors.password}</FieldError>
      <label>Confirmar contraseña<input type="password" autoComplete="new-password" required={Boolean(form.password)} value={form.password_confirmation} onChange={(e) => setForm({ ...form, password_confirmation: e.target.value })} /></label>
      <label>Rol<select disabled={editing?.id === currentUser?.id} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="worker">Trabajador</option><option value="admin">Administrador</option></select></label><FieldError>{errors.role}</FieldError>
      <label><input type="checkbox" disabled={editing?.id === currentUser?.id} checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />Activo</label>
      <button disabled={pending}>{pending ? 'Guardando...' : 'Guardar usuario'}</button>
    </form>
  </FormModal>
  if (deleting) return <FormModal title="¿Desactivar usuario?" background={content} pending={pending} onClose={() => setDeleting(null)}>
    <p><strong>{deleting.name}</strong> ya no podrá iniciar sesión y se cerrarán sus sesiones actuales.</p>
    <button disabled={pending} onClick={() => void deactivate()}>{pending ? 'Desactivando...' : 'Desactivar usuario'}</button>
  </FormModal>
  return content
}
