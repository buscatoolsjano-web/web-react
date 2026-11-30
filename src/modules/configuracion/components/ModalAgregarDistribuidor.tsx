import { useId, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Dialog } from '@/components/modals/Dialog'
import { Alert } from '@/components/feedback/Alert'
import { Field } from '@/components/forms/Field'
import { Input } from '@/components/forms/controls'
import { Button } from '@/components/ui/Button'
import { crearDistribuidor, ErrorUsuarios } from '../services/usuarios'
import { mensajeError } from '../lib/usuarios'
import styles from './ModalAgregarDistribuidor.module.css'

const DIRECCION_DE_ENTRADA = 'https://app.buscatools.com/auth/login'

/** Una contraseña legible y fuerte: 4 grupos de 3, sin caracteres que se confunden. */
function generarContrasena(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const azar = new Uint32Array(12)
  crypto.getRandomValues(azar)
  const t = [...azar].map((n) => letras[n % letras.length]).join('')
  return `${t.slice(0, 3)}-${t.slice(3, 6)}-${t.slice(6, 9)}-${t.slice(9, 12)}`
}

/** El mensaje para mandarle al distribuidor por WhatsApp o mail. */
function mensajeDeAcceso(nombre: string, email: string, password: string): string {
  return [
    `Hola ${nombre}! Ya tenés acceso a nuestro catálogo y sistema de cotizaciones.`,
    '',
    `Entrá en ${DIRECCION_DE_ENTRADA}`,
    `Usuario: ${email}`,
    `Contraseña: ${password}`,
  ].join('\n')
}

/**
 * Agregar un distribuidor (2026-11-30): nombre, mail, contraseña y su descuento.
 *
 * Por dentro se le arma su propio espacio (sus clientes y cotizaciones quedan
 * separados de los nuestros) con el catálogo compartido; acá no se nombra nada
 * de eso. Al terminar se muestra el mensaje con sus datos, listo para copiar:
 * los datos se los pasa quien lo da de alta.
 */
export function ModalAgregarDistribuidor({ ownerId, onCerrar }: { ownerId: string; onCerrar: () => void }) {
  const qc = useQueryClient()
  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState(generarContrasena)
  const [descuento, setDescuento] = useState('30')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [listo, setListo] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const idForm = useId()
  const primero = useRef<HTMLInputElement>(null)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const n = Number(descuento.replace(',', '.'))
    if (!nombre.trim()) return setError('Poné el nombre del distribuidor.')
    if (!email.trim()) return setError('Poné el mail con el que va a entrar.')
    if (password.length < 8) return setError(mensajeError('contrasena_corta'))
    if (!Number.isFinite(n) || n < 0 || n >= 100) return setError(mensajeError('descuento_invalido'))
    setError(null)
    setGuardando(true)
    try {
      await crearDistribuidor({ ownerId, nombre: nombre.trim(), email: email.trim(), password, descuento: n })
      setListo(mensajeDeAcceso(nombre.trim(), email.trim().toLowerCase(), password))
      void qc.invalidateQueries({ queryKey: ['config', ownerId, 'panel-distribuidores'] })
      void qc.invalidateQueries({ queryKey: ['empresa'] })
    } catch (err) {
      setError(mensajeError(err instanceof ErrorUsuarios ? err.codigo : 'desconocido'))
    } finally {
      setGuardando(false)
    }
  }

  if (listo) {
    return (
      <Dialog
        open
        onClose={onCerrar}
        title="Distribuidor agregado"
        description="Mandale estos datos por WhatsApp o mail. La contraseña no se vuelve a mostrar."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(listo).then(() => setCopiado(true))
              }}
            >
              {copiado ? 'Copiado' : 'Copiar mensaje'}
            </Button>
            <Button onClick={onCerrar}>Listo</Button>
          </>
        }
      >
        <pre className={styles.mensaje}>{listo}</pre>
      </Dialog>
    )
  }

  return (
    <Dialog
      open
      onClose={onCerrar}
      busy={guardando}
      closeOnOverlay={!guardando}
      title="Agregar distribuidor"
      description="Entra con este mail y esta contraseña. Ve el catálogo con su costo y el precio de venta sugerido, y arma sus propias cotizaciones."
      initialFocusRef={primero}
      footer={
        <>
          <Button variant="secondary" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
          <Button type="submit" form={idForm} loading={guardando}>
            Agregar
          </Button>
        </>
      }
    >
      <form id={idForm} className={styles.form} onSubmit={(e) => void enviar(e)} noValidate>
        {error ? (
          <Alert tone="danger" role="alert">
            {error}
          </Alert>
        ) : null}
        <Field label="Nombre del distribuidor" help="Así lo van a ver sus clientes en las cotizaciones (lo puede cambiar).">
          <Input ref={primero} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} autoComplete="off" />
        </Field>
        <Field label="Mail">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <div className={styles.fila}>
          <Field label="Contraseña" help="Mínimo 8 caracteres. Él la puede cambiar después.">
            <Input value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </Field>
          <Button type="button" variant="secondary" onClick={() => setPassword(generarContrasena())}>
            Generar
          </Button>
        </div>
        <Field label="Su descuento sobre el PVP (%)" help="Su costo: el PVP menos este descuento. Se cambia después en Configuración → Distribuidores.">
          <Input inputMode="decimal" value={descuento} onChange={(e) => setDescuento(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  )
}
