# Moicano Boxing Club — Escritorio (Electron + Laravel + SQLite)

Empaquetado de escritorio local en **Electron** para ejecutar el sistema completo (Laravel 13 + React) en una sola computadora **Windows** (`.exe`), sin instalar MySQL, XAMPP ni Docker.

## Dónde se guardan los datos

- **Windows:** `%APPDATA%\Moicano Boxing Club\data\`
- **macOS (pruebas locales):** `~/Library/Application Support/Moicano Boxing Club/data/`

Contenido de `data/`:
- `database.sqlite` — Base de datos local (SQLite en modo `WAL` con claves foráneas activas).
- `backups/` — Respaldo automático diario (`gym-YYYY-MM-DD.sqlite`, últimos 14 días).
- `storage/logs/` — Logs de Laravel y arranque (`desktop-boot.log`).
- `app.key` — Clave de cifrado generada automáticamente en el primer arranque.

Desde el menú superior **Archivo → Respaldar base de datos ahora...** (`Ctrl+B`) puedes guardar una copia manual consistente (`VACUUM INTO`) en una memoria USB o carpeta de respaldo en cualquier momento.

## Credenciales iniciales (base de datos limpia)

Al iniciar por primera vez con base de datos vacía, se crea automáticamente el usuario administrador:
- **Correo:** `admin@moicano.local`
- **Contraseña:** `Admin1234!`

*(Cambia la contraseña desde el módulo **Usuarios** tras el primer ingreso.)*

## Probar en desarrollo (macOS o Windows con PHP local)

```bash
cd desktop
npm install
# Si usas npm 11+ y bloquea el script postinstall de Electron:
npm install-scripts approve electron
npm run dev
```

## Generar el instalador Windows (`.exe`)

### Opción 1 — Automático con GitHub Actions (recomendado desde macOS)
1. Sube los cambios a GitHub.
2. Ve a **Actions → Build Windows EXE → Run workflow** (o crea un tag `v1.0.0`).
3. Descarga el artifact `moicano-boxing-club-windows-x64` que contiene `Moicano Boxing Club Setup 1.0.0.exe`.

### Opción 2 — Directamente en una PC Windows
1. Instala PHP 8.4 x64 (con `pdo_sqlite`, `sqlite3`, `mbstring`, `openssl`, `fileinfo`, `curl`, `zip`), Composer y Node.js 22.
2. Copia la carpeta de PHP a `desktop/stage/php-win/` y copia `desktop/php-win.ini` como `desktop/stage/php-win/php.ini`.
3. Ejecuta:
   ```powershell
   cd frontend && npm ci
   cd ..\desktop && npm install
   npm run prepare:bundle
   npm run build:win
   ```
4. El instalador quedará en `desktop/dist/Moicano Boxing Club Setup 1.0.0.exe`.
