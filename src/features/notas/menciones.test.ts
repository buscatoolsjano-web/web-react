import { describe, expect, it } from 'vitest'
import { alternarMencion, apodoDe, mencionados, partirMenciones } from './menciones'

const facu = { id: 'f', nombre: 'Facundo' }
const juan = { id: 'j', nombre: 'Juan Manuel Jesús Mocciaro' }
const equipo = [facu, juan]

describe('menciones', () => {
  it('lee las del texto, sin importar mayúsculas ni acentos, una vez cada una', () => {
    expect(mencionados('@facundo y @Juan, ¿llegamos? @Facundo', equipo)).toEqual(['f', 'j'])
    expect(mencionados('@jose', [{ id: 'x', nombre: 'José' }])).toEqual(['x'])
  })

  it('no confunde un mail, otra palabra ni un desconocido', () => {
    expect(mencionados('ventas@juan.com, @Facundito y @Pedro', equipo)).toEqual([])
  })

  it('con el mismo primer nombre usa el completo', () => {
    const dos = [{ id: 'a', nombre: 'José' }, { id: 'b', nombre: 'José Luis' }]
    expect(apodoDe(dos[1]!, dos)).toBe('José Luis')
    expect(mencionados('@José Luis, fijate', dos)).toEqual(['b'])
    expect(mencionados('@José, fijate', dos)).toEqual(['a'])
  })

  it('partir y juntar devuelve el mismo texto', () => {
    const t = 'Hola @Facundo:\n¿y @Juan?'
    expect(partirMenciones(t, equipo).map((x) => x.texto).join('')).toBe(t)
  })

  it('el botón agrega y saca', () => {
    expect(alternarMencion('', facu, equipo)).toBe('@Facundo ')
    expect(alternarMencion('Mirá', facu, equipo)).toBe('Mirá @Facundo ')
    expect(alternarMencion('Mirá @Facundo esto', facu, equipo)).toBe('Mirá esto')
  })
})
