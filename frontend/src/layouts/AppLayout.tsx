import {
  BarChart3,
  ChevronDown,
  CreditCard,
  Dumbbell,
  Ellipsis,
  House,
  UserRound,
  LogOut,
  Package,
  QrCode,
  ShoppingCart,
  UsersRound,
} from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../app/useAuth'
import { getErrorMessage } from '../utils/errors'

const primaryLinks = [
  { to: '/', label: 'Inicio', Icon: House, end: true },
  { to: '/members', label: 'Miembros', Icon: UsersRound },
  { to: '/payments', label: 'Pagos', Icon: CreditCard },
  { to: '/access', label: 'Accesos', Icon: QrCode },
  { to: '/pos', label: 'Punto de venta', Icon: ShoppingCart },
  { to: '/reports', label: 'Reportes', Icon: BarChart3 },
]

const moreLinks = [
  { to: '/membership-plans', label: 'Planes', Icon: Dumbbell },
  { to: '/products', label: 'Productos', Icon: Package },
  { to: '/inventory', label: 'Inventario', Icon: Package },
  { to: '/sales', label: 'Ventas', Icon: ShoppingCart },
]

export function AppLayout({ children }: { children?: ReactNode } = {}) {
  const { user, logout } = useAuth()
  const visibleMoreLinks = [...moreLinks.filter(({ to }) => user?.role === 'admin' || !['/products', '/inventory'].includes(to)), ...(user?.role === 'admin' ? [{ to: '/users', label: 'Usuarios', Icon: UsersRound }] : [])]
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const moreMenuRef = useRef<HTMLDetailsElement>(null)
  const moreIsActive = visibleMoreLinks.some(({ to }) => pathname === to || pathname.startsWith(`${to}/`))

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      const menu = moreMenuRef.current
      if (menu && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      const menu = moreMenuRef.current
      if (event.key === 'Escape' && menu?.open) {
        menu.open = false
        menu.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('click', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('click', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  useEffect(() => {
    if (moreMenuRef.current) moreMenuRef.current.open = false
  }, [pathname])

  const handleLogout = async () => {
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (logoutError) {
      navigate('/login', {
        replace: true,
        state: { message: getErrorMessage(logoutError, 'No se pudo invalidar el token en el servidor.') },
      })
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink className="brand" to="/" aria-label="Moicano Boxing Club, inicio">
          <span className="navigation-logo"><img src={`${import.meta.env.BASE_URL}images/moicano-logo.png`} alt="Moicano Boxing Club" /></span>
        </NavLink>
        <nav className="main-nav" aria-label="Navegación principal">
          <div className="nav-pill">
            {primaryLinks.map(({ to, label, Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => isActive ? 'active' : undefined}>
                <Icon size={19} strokeWidth={2.4} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
            <details ref={moreMenuRef} className={`nav-more${moreIsActive ? ' active' : ''}`}>
              <summary aria-label="Más secciones">
                <Ellipsis size={20} strokeWidth={2.4} aria-hidden="true" />
                <span>Más</span>
                <ChevronDown className="more-chevron" size={13} aria-hidden="true" />
              </summary>
              <div className="more-menu">
                {visibleMoreLinks.map(({ to, label, Icon }) => (
                  <NavLink key={to} to={to} onClick={() => {
                    if (moreMenuRef.current) moreMenuRef.current.open = false
                  }} className={({ isActive }) => isActive ? 'active' : undefined}>
                    <Icon size={17} aria-hidden="true" />{label}
                  </NavLink>
                ))}
              </div>
            </details>
          </div>
        </nav>
        <div className="user-actions">
          {user ? <>
            <span className="user-chip"><span className="user-avatar" aria-hidden="true">{user.name.charAt(0)}</span><span>{user.name}</span></span>
            <button className="button-secondary logout-button" onClick={handleLogout}><LogOut size={16} aria-hidden="true" /><span>Cerrar sesión</span></button>
          </> : <NavLink className="button-link access-login-link" to="/login"><UserRound size={16} aria-hidden="true" /><span>Iniciar sesión</span></NavLink>}
        </div>
      </header>
      <main className="content">
        <Outlet />{children}
      </main>
    </div>
  )
}
