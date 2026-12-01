import { test, expect, describe } from 'vitest'
import { formularioCorreccion, validarCorreccion, cambiosCorreccion } from '@/admin/correccion'

const NINGUNA = { id: 6, tipo_referencia: 'NINGUNA', referencia_obligatoria: false }
const TEXTO = { id: 3, tipo_referencia: 'TEXTO', referencia_obligatoria: true }
const ASIST = { id: 1, tipo_referencia: 'ASISTENCIA', referencia_obligatoria: true }
const TRASLADO = { id: 7, tipo_referencia: 'TRASLADO', referencia_obligatoria: true }

const propio = {
  id: 10, tipo_vehiculo: 'PROPIO', sentido: 'SALIDA', placa: 'ABC123', motivo_id: 6, asistencia_id: null, exequia_id: null,
  referencia_texto: null, referencia: null, conductor_usuario: 'jperez', conductor_nombre: 'Juan Pérez', conductor_documento: null,
  conductor_otro: false, empresa: null, kilometraje: 1200, observaciones: null, inconsistente: false
}
const proveedor = {
  ...propio, id: 11, tipo_vehiculo: 'PROVEEDOR', motivo_id: 3, referencia_texto: 'Factura 1', conductor_usuario: null,
  conductor_nombre: 'Luis', conductor_documento: '1090', empresa: 'Flores', kilometraje: null
}

test('el formulario parte del evento', () => {
  expect(formularioCorreccion(propio)).toEqual({
    motivoId: 6, referencia: { asistenciaId: null, exequiaId: null, texto: '', etiqueta: '' }, destino: { sedeId: null, otro: false, texto: '' },
    opcion: null, adicionales: [],
    conductor: { modo: 'ad', usuario: 'jperez', nombre: 'Juan Pérez', documento: '' }, empresa: '', kilometraje: '1200', observaciones: ''
  })
  expect(formularioCorreccion(proveedor).conductor).toEqual({ modo: 'proveedor', usuario: null, nombre: 'Luis', documento: '1090' })
})

test('sin cambios no hay cuerpo', () => {
  expect(cambiosCorreccion(formularioCorreccion(propio), propio, NINGUNA)).toBeNull()
  expect(cambiosCorreccion(formularioCorreccion(proveedor), proveedor, TEXTO)).toBeNull()
})

test('kilometraje y observaciones viajan solos', () => {
  const f = { ...formularioCorreccion(propio), kilometraje: '', observaciones: ' Revisado ' }
  expect(cambiosCorreccion(f, propio, NINGUNA)).toEqual({ kilometraje: null, observaciones: 'Revisado' })
})

test('cambiar el motivo envía la referencia completa del nuevo motivo', () => {
  const f = { ...formularioCorreccion(propio), motivoId: 1, referencia: { asistenciaId: 77, exequiaId: null, texto: 'x', etiqueta: 'A-77' } }
  expect(cambiosCorreccion(f, propio, ASIST)).toEqual({ motivo_id: 1, asistencia_id: 77, exequia_id: null, referencia_texto: null })
})

test('cambiar el conductor envía el conductor completo', () => {
  const otro = { ...formularioCorreccion(propio), conductor: { modo: 'otro', usuario: null, nombre: 'Pedro', documento: '' } }
  expect(cambiosCorreccion(otro, propio, NINGUNA)).toEqual({
    conductor_otro: true, conductor_usuario: null, conductor_nombre: 'Pedro', conductor_documento: null, empresa: null, conductores_adicionales: []
  })
  const empresa = { ...formularioCorreccion(proveedor), empresa: 'Flores SAS' }
  expect(cambiosCorreccion(empresa, proveedor, TEXTO)).toEqual({
    conductor_otro: false, conductor_usuario: null, conductor_nombre: 'Luis', conductor_documento: '1090', empresa: 'Flores SAS', conductores_adicionales: []
  })
})

test.each([
  [{ motivoId: null }, NINGUNA, 'Elige el motivo'],
  [{ motivoId: 1 }, ASIST, 'Selecciona la asistencia'],
  [{ conductor: { modo: 'ad', usuario: null, nombre: '', documento: '' } }, NINGUNA, 'Selecciona el conductor'],
  [{ conductor: { modo: 'otro', usuario: null, nombre: ' ', documento: '' } }, NINGUNA, 'Escribe el nombre del conductor'],
  [{ kilometraje: '12a' }, NINGUNA, 'Kilometraje inválido']
])('propio con %j → %s', (cambio, motivo, mensaje) => {
  expect(validarCorreccion({ ...formularioCorreccion(propio), ...cambio }, propio, motivo)).toBe(mensaje)
})

test('proveedor sin empresa o documento; forzado sin observación', () => {
  expect(validarCorreccion({ ...formularioCorreccion(proveedor), empresa: '' }, proveedor, TEXTO)).toBe('Escribe la empresa, el nombre y el documento del conductor')
  expect(validarCorreccion({ ...formularioCorreccion(proveedor), referencia: { asistenciaId: null, exequiaId: null, texto: '', etiqueta: '' } }, proveedor, TEXTO)).toBe('Escribe la referencia')
  const forzado = { ...propio, inconsistente: true, observaciones: 'x' }
  expect(validarCorreccion({ ...formularioCorreccion(forzado), observaciones: '' }, forzado, NINGUNA)).toBe('El registro forzado necesita una observación')
  expect(validarCorreccion(formularioCorreccion(propio), propio, NINGUNA)).toBeNull()
})

test('la referencia solo se valida si viaja: un motivo que luego pasó a obligatorio no bloquea otras correcciones', () => {
  const viejo = { ...propio, motivo_id: 1 }
  const f = { ...formularioCorreccion(viejo), kilometraje: '1300' }
  expect(validarCorreccion(f, viejo, ASIST)).toBeNull()
  expect(cambiosCorreccion(f, viejo, ASIST)).toEqual({ kilometraje: 1300 })
})

describe('traslado', () => {
  const traslado = {
    ...propio, id: 12, motivo_id: 7, asistencia_id: 30,
    referencia: { tipo: 'TRASLADO', codigo: 'A-30', nombre_ser_querido: 'Luis', destino_sede_id: 2, destino: 'Sede Norte' }
  }

  test('el formulario trae el destino y sin cambios no hay cuerpo', () => {
    expect(formularioCorreccion(traslado).destino).toEqual({ sedeId: 2, otro: false, texto: '' })
    expect(cambiosCorreccion(formularioCorreccion(traslado), traslado, TRASLADO)).toBeNull()
  })

  test('cambiar el destino envía la referencia del traslado', () => {
    const f = { ...formularioCorreccion(traslado), destino: { sedeId: null, otro: true, texto: ' Ocaña ' } }
    expect(validarCorreccion(f, traslado, TRASLADO)).toBeNull()
    expect(cambiosCorreccion(f, traslado, TRASLADO)).toEqual({
      motivo_id: 7, asistencia_id: 30, exequia_id: null, referencia_texto: null, destino_sede_id: null, destino_texto: 'Ocaña'
    })
  })

  test('pasar a traslado exige asistencia y destino', () => {
    const f = { ...formularioCorreccion(propio), motivoId: 7 }
    expect(validarCorreccion(f, propio, TRASLADO)).toBe('Selecciona la asistencia')
    const conAsistencia = { ...f, referencia: { ...f.referencia, asistenciaId: 30 } }
    expect(validarCorreccion(conAsistencia, propio, TRASLADO)).toBe('Elige el destino')
    expect(validarCorreccion({ ...conAsistencia, destino: { sedeId: null, otro: true, texto: '' } }, propio, TRASLADO)).toBe('Escribe el destino')
    expect(cambiosCorreccion({ ...conAsistencia, destino: { sedeId: 2, otro: false, texto: '' } }, propio, TRASLADO)).toMatchObject({
      motivo_id: 7, asistencia_id: 30, destino_sede_id: 2, destino_texto: null
    })
  })
})

describe('motivo con opciones', () => {
  const MASCOTAS = { id: 8, tipo_referencia: 'NINGUNA', referencia_obligatoria: false, opciones: ['Incineración colectiva', 'Cremación'] }
  const mascota = { ...propio, motivo_id: 8, opcion: 'Cremación' }

  test('la opción parte del evento y sin cambios no viaja', () => {
    expect(formularioCorreccion(mascota).opcion).toBe('Cremación')
    expect(cambiosCorreccion(formularioCorreccion(mascota), mascota, MASCOTAS)).toBeNull()
  })

  test('cambiar la opción envía la referencia con la opción', () => {
    const f = { ...formularioCorreccion(mascota), opcion: 'Incineración colectiva' }
    expect(validarCorreccion(f, mascota, MASCOTAS)).toBeNull()
    expect(cambiosCorreccion(f, mascota, MASCOTAS)).toEqual({
      motivo_id: 8, asistencia_id: null, exequia_id: null, referencia_texto: null, opcion: 'Incineración colectiva'
    })
  })

  test('pasar a un motivo con opciones exige elegir una', () => {
    const f = { ...formularioCorreccion(propio), motivoId: 8, opcion: null }
    expect(validarCorreccion(f, propio, MASCOTAS)).toBe('Elige una opción')
  })
})

describe('varias asistencias y conductores adicionales', () => {
  const varias = {
    ...propio, motivo_id: 1, asistencia_id: 50,
    referencia: { tipo: 'ASISTENCIA', codigo: 'A-50', asistencias: [{ id: 50, codigo: 'A-50', nombre_ser_querido: 'Ana' }, { id: 51, codigo: 'A-51', nombre_ser_querido: 'Luis' }] },
    conductores_adicionales: [{ conductor_usuario: null, conductor_nombre: 'Ana Ruiz', conductor_documento: '9', conductor_otro: true }]
  }

  test('el formulario trae la lista y sin cambios no viaja nada', () => {
    const f = formularioCorreccion(varias)
    expect(f.referencia.asistencias.map((a) => a.id)).toEqual([50, 51])
    expect(f.adicionales).toEqual([{ modo: 'otro', usuario: null, nombre: 'Ana Ruiz', documento: '9' }])
    expect(cambiosCorreccion(f, varias, ASIST)).toBeNull()
  })

  test('quitar una asistencia envía la que queda; agregar envía asistencia_ids', () => {
    const f = formularioCorreccion(varias)
    const una = { ...f, referencia: { ...f.referencia, asistenciaId: 51, asistencias: [f.referencia.asistencias[1]] } }
    expect(cambiosCorreccion(una, varias, ASIST)).toEqual({ motivo_id: 1, asistencia_id: 51, exequia_id: null, referencia_texto: null })
    const sola = { ...propio, motivo_id: 1, asistencia_id: 50, referencia: { tipo: 'ASISTENCIA', codigo: 'A-50', nombre_ser_querido: 'Ana' } }
    const g = formularioCorreccion(sola)
    const mas = { ...g, referencia: { ...g.referencia, asistencias: [{ id: 50, etiqueta: 'A-50 · Ana' }, { id: 52, etiqueta: 'A-52' }] } }
    expect(cambiosCorreccion(mas, sola, ASIST)).toEqual({ motivo_id: 1, asistencia_id: 50, asistencia_ids: [50, 52], exequia_id: null, referencia_texto: null })
  })

  test('quitar el conductor adicional envía el bloque del conductor', () => {
    const f = { ...formularioCorreccion(varias), adicionales: [] }
    expect(cambiosCorreccion(f, varias, ASIST)).toEqual({
      conductor_otro: false, conductor_usuario: 'jperez', conductor_nombre: 'Juan Pérez', conductor_documento: null, empresa: null, conductores_adicionales: []
    })
    const malo = { ...formularioCorreccion(varias), adicionales: [{ modo: 'otro', usuario: null, nombre: '', documento: '' }] }
    expect(validarCorreccion(malo, varias, ASIST)).toBe('Escribe el nombre del conductor adicional')
  })
})
