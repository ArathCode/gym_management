import { useContext } from 'react'
import { AuthContext } from './AuthContext'

export function usePermissions() {
  const auth = useContext(AuthContext)
  return { isAdmin: auth?.user?.role === 'admin' }
}
