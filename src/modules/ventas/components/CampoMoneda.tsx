import { Field } from '@/components/forms/Field'
import { Select } from '@/components/forms/controls'
import { MONEDAS_DOCUMENTO as MONEDAS } from '../lib/moneda'

/** La moneda del documento. «Elegí la moneda» sólo aparece si no tiene ninguna. */
export function CampoMoneda({ valor, onCambiar }: { valor: string; onCambiar: (moneda: string) => void }) {
  return (
    <Field label="Moneda">
      <Select value={valor} required onChange={(e) => onCambiar(e.target.value)}>
        {valor === '' ? <option value="">Elegí la moneda</option> : null}
        {MONEDAS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </Select>
    </Field>
  )
}
