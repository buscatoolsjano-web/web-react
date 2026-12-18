/*
 * Qué cliente del ERP es una cuenta de STEL.
 *
 *   node scripts/lib/stel-clientes.test.mjs
 *
 * Node suelto, sin vitest, como el resto de `scripts/lib/*.test.mjs`.
 */
import { emparejarCliente, indexarClientes } from '../fase14-stel-api-auditoria.mjs'

let fallos = 0
const cliente = (id, legal_name, legacy_ref = null, tax_id = null, mas = {}) => ({ id, legal_name, legacy_ref, tax_id, trade_name: null, legacy_name: null, deleted_at: null, ...mas })
const cuenta = (ref, legal, cuit = null, name = legal) => ({ 'full-reference': ref, 'legal-name': legal, name, 'tax-identification-number': cuit })
const chequeo = (nombre, cs, clientes, clase, id = null) => {
  const r = emparejarCliente(cs, indexarClientes(clientes))
  const ok = r.clase === clase && (r.candidato?.id ?? null) === id
  if (!ok) fallos++
  console.log(`${ok ? '✓' : '✗'} ${nombre}${ok ? '' : ` — dio ${r.clase} ${r.candidato?.id ?? null}`}`)
}

chequeo('el CUIT manda', cuenta('CLI1', 'Gilera', '30-70100756-1'), [cliente('a', 'Gilera', 'CLI1', '30701007561')], 'POR_CUIT', 'a')
chequeo('el ERP no tiene el CUIT: alcanza código + razón social', cuenta('CLI00527', 'Mabe Argentina S.A.', '30502680478'), [cliente('a', 'Mabe Argentina S.A.', 'CLI00527')], 'POR_CODIGO', 'a')
chequeo('dos cuentas casi iguales: las separa el código', cuenta('CLI2', 'JOHNSON ACERO S.A.'), [cliente('a', 'Johnson Acero', 'CLI1'), cliente('b', 'JOHNSON ACERO S.A.', 'CLI2')], 'POR_CODIGO', 'b')
chequeo('mismo código, OTRA empresa (nacida en el ERP): no', cuenta('CLI01228', 'Geminelli SA'), [cliente('a', 'Otra SRL', 'CLI01228')], 'SIN_MATCH')
chequeo('mismo código y nombre pero CUIT contradictorio: no es firme', cuenta('CLI1', 'Acme', '30111111111'), [cliente('a', 'Acme', 'CLI1', '30222222222')], 'POR_NOMBRE', 'a')
chequeo('un cliente borrado no se toma por código', cuenta('CLI1', 'Acme', null, 'x'), [cliente('a', 'Acme', 'CLI1', null, { deleted_at: '2026-01-01' })], 'POR_NOMBRE', 'a')
chequeo('sin razón social no hay con qué confirmar', cuenta('CLI1', '.', null), [cliente('a', '.', 'CLI1')], 'SIN_MATCH')
chequeo('CUIT repetido en el ERP: desempata el código', cuenta('CLI2', 'Sucursal', '30111111111'), [cliente('a', 'Central', 'CLI1', '30111111111'), cliente('b', 'Sucursal', 'CLI2', '30111111111')], 'POR_CODIGO', 'b')
chequeo('sólo el nombre, sin código', cuenta('CLI9', 'Acme'), [cliente('a', 'Acme')], 'POR_NOMBRE', 'a')
chequeo('no existe', cuenta('CLI9', 'Nadie'), [cliente('a', 'Acme', 'CLI1')], 'SIN_MATCH')

console.log(fallos ? `\n${fallos} fallo(s)` : '\ntodo bien')
process.exit(fallos ? 1 : 0)
