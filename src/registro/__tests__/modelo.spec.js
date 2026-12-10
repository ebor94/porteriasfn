// src/registro/__tests__/modelo.spec.js
import { test, expect, describe } from 'vitest'
import { estadoInicial, aplicarSugerencia, elegirMotivo, pasosPara, validarPaso, construirCuerpo, detalleInconsistencia, etiquetaDestino } from '@/registro/modelo'

const NINGUNA = { id: 1, tipo_referencia: 'NINGUNA', referencia_obligatoria: false }
const ASIST = { id: 2, tipo_referencia: 'ASISTENCIA', referencia_obligatoria: true }
const EXEQ = { id: 3, tipo_referencia: 'EXEQUIA', referencia_obligatoria: true }
const TEXTO = { id: 4, tipo_referencia: 'TEXTO', referencia_obligatoria: true }
const TRASLADO = { id: 6, tipo_referencia: 'TRASLADO', referencia_obligatoria: true }

const propio = (extra = {}) => ({
  placa: 'ABC123', tipo_vehiculo: 'PROPIO', vehiculo: { id: 9 }, vehiculo_externo: null,
  estado: { dentro: false, sede_id: 1, desde: '2026-10-05T13:00:00Z', sembrado: false }, sentido_sugerido: 'INGRESO',
  propuesta: {
    motivo: { id: 2, codigo: 'SERES_QUERIDOS', nombre: 'Seres queridos' }, asistencia_id: 50, exequia_id: null, referencia_texto: null,
    referencia: { tipo: 'ASISTENCIA', codigo: 'H360-1', nombre_ser_querido: 'María' }, conductor_usuario: 'jperez', conductor_nombre: 'Juan', conductor_otro: false
  },
  ...extra
})

describe('aplicarSugerencia', () => {
  test('propio fuera: sentido sugerido y propuesta de la salida abierta', () => {
    const e = estadoInicial()
    aplicarSugerencia(e, propio())
    expect(e).toMatchObject({
      placa: 'ABC123', tipo: 'PROPIO', tipoConocido: true, sentido: 'INGRESO', motivoId: 2,
      referencia: { asistenciaId: 50, exequiaId: null, texto: '', etiqueta: 'H360-1 · María' },
      conductor: { modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' }
    })
  })

  test('si el guarda eligió el otro sentido, no usa la propuesta', () => {
    const e = estadoInicial('SALIDA')
    aplicarSugerencia(e, propio())
    expect(e.sentido).toBe('SALIDA')
    expect(e.motivoId).toBeNull()
  })

  test('sentido fijado solo si viene del parámetro o del guarda', () => {
    expect(estadoInicial().sentidoFijado).toBe(false)
    expect(estadoInicial('SALIDA').sentidoFijado).toBe(true)
  })

  test('sentido sugerido (no fijado) se renueva con cada placa y trae su propuesta', () => {
    const e = estadoInicial()
    aplicarSugerencia(e, propio({ sentido_sugerido: 'SALIDA', propuesta: null }))
    expect(e.sentido).toBe('SALIDA')
    expect(e.sentidoFijado).toBe(false)
    aplicarSugerencia(e, propio({ placa: 'XYZ987' }))
    expect(e).toMatchObject({ sentido: 'INGRESO', motivoId: 2 })
  })

  test('el sentido fijado no cambia con la sugerencia', () => {
    const e = estadoInicial('SALIDA')
    aplicarSugerencia(e, propio())
    aplicarSugerencia(e, propio({ sentido_sugerido: 'INGRESO' }))
    expect(e.sentido).toBe('SALIDA')
  })

  test('propuesta con conductor "otro"', () => {
    const e = estadoInicial()
    aplicarSugerencia(e, propio({ propuesta: { ...propio().propuesta, conductor_usuario: null, conductor_nombre: 'Pedro', conductor_otro: true } }))
    expect(e.conductor).toEqual({ modo: 'otro', usuario: null, nombre: 'Pedro', documento: '' })
  })

  test('proveedor del catálogo dentro: empresa y conductor de su ingreso', () => {
    const e = estadoInicial()
    aplicarSugerencia(e, {
      placa: 'XYZ1', tipo_vehiculo: 'PROVEEDOR', vehiculo: null, vehiculo_externo: { id: 3, empresa: 'Flores SA' },
      estado: { dentro: true, sede_id: 1, desde: null, sembrado: false }, sentido_sugerido: 'SALIDA',
      propuesta: { motivo: { id: 7 }, empresa: 'Flores SA', conductor_nombre: 'Ana', conductor_documento: '123' }
    })
    expect(e).toMatchObject({
      tipo: 'PROVEEDOR', tipoConocido: true, sentido: 'SALIDA', empresa: 'Flores SA', motivoId: 7,
      conductor: { modo: 'ad', usuario: null, nombre: 'Ana', documento: '123' }
    })
  })

  test('placa desconocida: tipo por elegir', () => {
    const e = estadoInicial()
    aplicarSugerencia(e, { placa: 'NEW1', tipo_vehiculo: null, vehiculo: null, vehiculo_externo: null, estado: null, sentido_sugerido: 'INGRESO', propuesta: null })
    expect(e).toMatchObject({ tipo: null, tipoConocido: false, sentido: 'INGRESO', empresa: '' })
  })
})

describe('elegirMotivo', () => {
  const conReferencia = () => ({ ...estadoInicial(), motivoId: 2, referencia: { asistenciaId: 50, exequiaId: 7, texto: 'x', etiqueta: 'H360-1 · María' } })

  test('un motivo distinto limpia la referencia', () => {
    const e = conReferencia()
    elegirMotivo(e, 3)
    expect(e.motivoId).toBe(3)
    expect(e.referencia).toEqual({ asistenciaId: null, exequiaId: null, texto: '', etiqueta: '' })
  })

  test('limpiar el motivo también limpia la referencia', () => {
    const e = conReferencia()
    elegirMotivo(e, null)
    expect(e.motivoId).toBeNull()
    expect(e.referencia.asistenciaId).toBeNull()
  })

  test('el mismo motivo conserva la referencia', () => {
    const e = conReferencia()
    elegirMotivo(e, 2)
    expect(e.referencia.asistenciaId).toBe(50)
  })
})

test('pasosPara omite tipo conocido y referencia que no aplica', () => {
  const conocido = { ...estadoInicial(), tipoConocido: true }
  const nuevo = { ...estadoInicial(), tipoConocido: false }
  expect(pasosPara(conocido, NINGUNA)).toEqual(['placa', 'conductor', 'motivo', 'detalles', 'confirmar'])
  expect(pasosPara(conocido, null)).toEqual(['placa', 'conductor', 'motivo', 'detalles', 'confirmar'])
  expect(pasosPara(nuevo, ASIST)).toEqual(['placa', 'tipo', 'conductor', 'motivo', 'referencia', 'detalles', 'confirmar'])
})

describe('validarPaso', () => {
  const base = () => ({ ...estadoInicial('SALIDA'), placa: 'ABC123', sugerencia: { placa: 'ABC123' }, tipo: 'PROPIO', tipoConocido: true })

  test('placa', () => {
    expect(validarPaso('placa', { ...estadoInicial(), placa: ' - ' }, null)).toBe('Escribe la placa')
    expect(validarPaso('placa', { ...estadoInicial(), placa: 'ABC123' }, null)).toBe('Consulta la placa')
    expect(validarPaso('placa', { ...base(), placa: 'abc-124' }, null)).toBe('Consulta la placa')
    expect(validarPaso('placa', { ...base(), placa: 'abc-123' }, null)).toBeNull()
    expect(validarPaso('placa', { ...base(), sentido: null }, null)).toBe('Elige si es ingreso o salida')
    expect(validarPaso('placa', base(), null)).toBeNull()
  })

  test('tipo y motivo', () => {
    expect(validarPaso('tipo', { ...base(), tipo: null }, null)).toBe('Elige el tipo de vehículo')
    expect(validarPaso('motivo', base(), null)).toBe('Elige el motivo')
    expect(validarPaso('motivo', { ...base(), motivoId: 1 }, NINGUNA)).toBeNull()
  })

  test('conductor de propio y de proveedor', () => {
    expect(validarPaso('conductor', base(), null)).toBe('Elige el conductor')
    expect(validarPaso('conductor', { ...base(), conductor: { modo: 'otro', nombre: ' ', documento: '' } }, null)).toBe('Escribe el nombre del conductor')
    expect(validarPaso('conductor', { ...base(), conductor: { modo: 'ad', usuario: 'j', nombre: 'J', documento: '' } }, null)).toBeNull()
    const prov = { ...base(), tipo: 'PROVEEDOR', empresa: 'X', conductor: { modo: 'ad', usuario: null, nombre: 'Ana', documento: '' } }
    expect(validarPaso('conductor', prov, null)).toBe('Escribe la empresa, el nombre y el documento del conductor')
    expect(validarPaso('conductor', { ...prov, conductor: { ...prov.conductor, documento: '1' } }, null)).toBeNull()
  })

  test('referencia según el motivo', () => {
    expect(validarPaso('referencia', base(), ASIST)).toBe('Elige la asistencia')
    expect(validarPaso('referencia', base(), EXEQ)).toBe('Elige la exequia')
    expect(validarPaso('referencia', base(), TEXTO)).toBe('Escribe la referencia')
    expect(validarPaso('referencia', { ...base(), referencia: { ...base().referencia, asistenciaId: 5 } }, ASIST)).toBeNull()
    expect(validarPaso('referencia', base(), { ...TEXTO, referencia_obligatoria: false })).toBeNull()
  })

  test('kilometraje', () => {
    expect(validarPaso('detalles', { ...base(), kilometraje: '12a' }, null)).toBe('Kilometraje inválido')
    expect(validarPaso('detalles', { ...base(), kilometraje: '' }, null)).toBeNull()
    expect(validarPaso('detalles', { ...base(), kilometraje: '1500' }, null)).toBeNull()
    expect(validarPaso('detalles', { ...base(), kilometraje: '5000000' }, null)).toBeNull()
    expect(validarPaso('detalles', { ...base(), kilometraje: '5000001' }, null)).toBe('Kilometraje inválido')
  })
})

describe('construirCuerpo', () => {
  test('propio con conductor del AD, asistencia y kilometraje', () => {
    const e = { ...estadoInicial('SALIDA'), placa: 'abc-123', sugerencia: { vehiculo: { id: 9 } }, tipo: 'PROPIO', tipoConocido: true, motivoId: 2,
      conductor: { modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' },
      referencia: { asistenciaId: 50, exequiaId: null, texto: 'ignorado', etiqueta: '' }, kilometraje: '1200', observaciones: '  ' }
    expect(construirCuerpo(e, ASIST)).toEqual({
      sentido: 'SALIDA', placa: 'ABC123', motivo_id: 2, conductor_usuario: 'jperez', conductor_nombre: 'Juan', kilometraje: 1200, asistencia_id: 50
    })
  })

  test('propio con "otro", exequia, observación y forzado', () => {
    const e = { ...estadoInicial('INGRESO'), placa: 'ABC123', sugerencia: { vehiculo: { id: 9 } }, tipo: 'PROPIO', tipoConocido: true, motivoId: 3,
      conductor: { modo: 'otro', usuario: 'x', nombre: ' Pedro ', documento: '' },
      referencia: { asistenciaId: null, exequiaId: 8, texto: '', etiqueta: '' }, observaciones: ' Llegó sin registrar salida ' }
    expect(construirCuerpo(e, EXEQ, { forzar: true })).toEqual({
      sentido: 'INGRESO', placa: 'ABC123', motivo_id: 3, conductor_otro: true, conductor_nombre: 'Pedro', exequia_id: 8,
      observaciones: 'Llegó sin registrar salida', forzar: true
    })
  })

  test('proveedor nuevo con tipo, texto y catálogo', () => {
    const e = { ...estadoInicial('INGRESO'), placa: 'NEW1', sugerencia: { vehiculo_externo: null }, tipo: 'PROVEEDOR', tipoConocido: false, motivoId: 4,
      empresa: ' Cofres SA ', guardarEnCatalogo: true, conductor: { modo: 'ad', usuario: null, nombre: 'Ana', documento: ' 99 ' },
      referencia: { asistenciaId: null, exequiaId: null, texto: ' Repuestos ', etiqueta: '' }, kilometraje: '50' }
    expect(construirCuerpo(e, TEXTO)).toEqual({
      sentido: 'INGRESO', placa: 'NEW1', motivo_id: 4, tipo_vehiculo: 'PROVEEDOR', empresa: 'Cofres SA', conductor_nombre: 'Ana',
      conductor_documento: '99', guardar_en_catalogo: true, referencia_texto: 'Repuestos'
    })
  })
})

test('construirCuerpo: proveedor conocido sin catálogo envía tipo_vehiculo', () => {
  const e = { ...estadoInicial('SALIDA'), placa: 'XYZ1', sugerencia: { vehiculo: null, vehiculo_externo: null }, tipo: 'PROVEEDOR', tipoConocido: true, motivoId: 4,
    empresa: 'Flores SA', conductor: { modo: 'ad', usuario: null, nombre: 'Ana', documento: '1' } }
  expect(construirCuerpo(e, NINGUNA)).toMatchObject({ tipo_vehiculo: 'PROVEEDOR' })
})

test('construirCuerpo: propio "otro" con documento lo envía', () => {
  const e = { ...estadoInicial('INGRESO'), placa: 'ABC123', sugerencia: { vehiculo: { id: 9 } }, tipo: 'PROPIO', tipoConocido: true, motivoId: 1,
    conductor: { modo: 'otro', usuario: null, nombre: 'Pedro', documento: ' 55 ' } }
  expect(construirCuerpo(e, NINGUNA)).toMatchObject({ conductor_otro: true, conductor_nombre: 'Pedro', conductor_documento: '55' })
})

test('construirCuerpo: no lanza con nulos', () => {
  const e = { ...estadoInicial('INGRESO'), placa: 'NEW1', sugerencia: null, tipo: 'PROVEEDOR', motivoId: 4, empresa: null, observaciones: null,
    conductor: { modo: 'ad', usuario: null, nombre: null, documento: null }, referencia: { asistenciaId: null, exequiaId: null, texto: null, etiqueta: '' } }
  expect(() => construirCuerpo(e, TEXTO)).not.toThrow()
})

test('detalleInconsistencia', () => {
  const nombre = (id) => ({ 1: 'Norte', 2: 'Sur' }[id] || '')
  expect(detalleInconsistencia({ sin_historial: true, dentro: true }, nombre)).toBe('Es el primer registro de esta placa en el sistema.')
  expect(detalleInconsistencia({ otra_sede: true, dentro: true, sede_id: 2 }, nombre)).toBe('Figura dentro de la sede Sur.')
  expect(detalleInconsistencia({ dentro: true, sede_id: 1, desde: new Date(2026, 9, 5, 14, 20).toISOString() }, nombre)).toBe('Figura dentro de Norte desde las 14:20.')
  expect(detalleInconsistencia({ dentro: false, sede_id: 1, desde: null }, nombre)).toBe('Figura fuera.')
})

test('la clave viaja como clave_cliente solo si existe', () => {
  const estado = { ...estadoInicial('SALIDA'), placa: 'abc123', tipo: 'PROPIO', motivoId: 6, conductor: { modo: 'ad', usuario: 'j', nombre: 'J', documento: '' } }
  expect(estadoInicial().clave).toBeNull()
  expect(construirCuerpo(estado, null)).not.toHaveProperty('clave_cliente')
  expect(construirCuerpo({ ...estado, clave: 'k-12345678' }, null).clave_cliente).toBe('k-12345678')
})

describe('traslado de seres queridos', () => {
  const base = () => ({ ...estadoInicial('SALIDA'), placa: 'ABC123', sugerencia: { placa: 'ABC123', vehiculo: { id: 9 } }, tipo: 'PROPIO', tipoConocido: true,
    motivoId: 6, conductor: { modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' } })
  const conAsistencia = (destino) => ({ ...base(), referencia: { asistenciaId: 30, exequiaId: null, texto: '', etiqueta: 'H360-30 · Luis' }, destino })

  test('el destino empieza vacío y cambiar de motivo lo limpia', () => {
    expect(estadoInicial().destino).toEqual({ sedeId: null, otro: false, texto: '' })
    const e = conAsistencia({ sedeId: 2, otro: false, texto: '' })
    elegirMotivo(e, 1)
    expect(e.destino).toEqual({ sedeId: null, otro: false, texto: '' })
  })

  test('pide la asistencia y el destino (una sede u "otro" escrito)', () => {
    expect(pasosPara({ ...base() }, TRASLADO)).toContain('referencia')
    expect(validarPaso('referencia', base(), TRASLADO)).toBe('Elige la asistencia')
    expect(validarPaso('referencia', conAsistencia({ sedeId: null, otro: false, texto: '' }), TRASLADO)).toBe('Elige el destino')
    expect(validarPaso('referencia', conAsistencia({ sedeId: null, otro: true, texto: '  ' }), TRASLADO)).toBe('Escribe el destino')
    expect(validarPaso('referencia', conAsistencia({ sedeId: 2, otro: false, texto: '' }), TRASLADO)).toBeNull()
    expect(validarPaso('referencia', conAsistencia({ sedeId: null, otro: true, texto: 'Ocaña' }), TRASLADO)).toBeNull()
  })

  test('envía la asistencia y la sede o el texto del destino', () => {
    expect(construirCuerpo(conAsistencia({ sedeId: 2, otro: false, texto: 'ignorado' }), TRASLADO)).toMatchObject({ motivo_id: 6, asistencia_id: 30, destino_sede_id: 2 })
    expect(construirCuerpo(conAsistencia({ sedeId: 2, otro: false, texto: '' }), TRASLADO)).not.toHaveProperty('destino_texto')
    const otro = construirCuerpo(conAsistencia({ sedeId: null, otro: true, texto: ' Cementerio Central ' }), TRASLADO)
    expect(otro).toMatchObject({ asistencia_id: 30, destino_texto: 'Cementerio Central' })
    expect(otro).not.toHaveProperty('destino_sede_id')
    expect(construirCuerpo(conAsistencia({ sedeId: 2, otro: false, texto: '' }), ASIST)).not.toHaveProperty('destino_sede_id')
  })

  test('varios Seres Queridos con un mismo destino viajan en asistencia_ids', () => {
    const e = {
      ...base(), destino: { sedeId: 2, otro: false, texto: '' },
      referencia: { asistenciaId: 30, exequiaId: null, texto: '', etiqueta: 'H360-30 · Luis; H360-31 · Rosa',
        asistencias: [{ id: 30, etiqueta: 'H360-30 · Luis' }, { id: 31, etiqueta: 'H360-31 · Rosa' }] }
    }
    expect(validarPaso('referencia', e, TRASLADO)).toBeNull()
    const cuerpo = construirCuerpo(e, TRASLADO)
    expect(cuerpo).toMatchObject({ asistencia_ids: [30, 31], destino_sede_id: 2 })
    expect(cuerpo).not.toHaveProperty('asistencia_id')
    expect(validarPaso('referencia', { ...e, referencia: { asistenciaId: null, exequiaId: null, texto: '', etiqueta: '', asistencias: [] } }, TRASLADO)).toBe('Elige la asistencia')
  })

  test('la propuesta de un traslado trae su destino', () => {
    const e = estadoInicial()
    aplicarSugerencia(e, propio({ propuesta: { ...propio().propuesta, motivo: { id: 6 }, asistencia_id: 30,
      referencia: { tipo: 'TRASLADO', codigo: 'H360-30', nombre_ser_querido: 'Luis', destino_sede_id: null, destino: 'Ocaña' } } }))
    expect(e.destino).toEqual({ sedeId: null, otro: true, texto: 'Ocaña' })
    const f = estadoInicial()
    aplicarSugerencia(f, propio({ propuesta: { ...propio().propuesta, referencia: { tipo: 'TRASLADO', destino_sede_id: 2, destino: 'Norte' } } }))
    expect(f.destino).toEqual({ sedeId: 2, otro: false, texto: '' })
    const g = estadoInicial()
    aplicarSugerencia(g, propio())
    expect(g.destino).toEqual({ sedeId: null, otro: false, texto: '' })
  })

  test('etiquetaDestino', () => {
    const nombreSede = (id) => (id === 2 ? 'Sede Norte' : '')
    expect(etiquetaDestino({ sedeId: 2, otro: false, texto: '' }, nombreSede)).toBe('Sede Norte')
    expect(etiquetaDestino({ sedeId: null, otro: true, texto: ' Ocaña ' }, nombreSede)).toBe('Ocaña')
    expect(etiquetaDestino({ sedeId: null, otro: false, texto: '' }, nombreSede)).toBe('')
  })
})

describe('motivo con opciones', () => {
  const MASCOTAS = { id: 7, tipo_referencia: 'TEXTO', referencia_obligatoria: false, opciones: ['Incineración colectiva', 'Cremación'] }
  const base = () => ({ ...estadoInicial('INGRESO'), placa: 'ABC123', sugerencia: { placa: 'ABC123', vehiculo: { id: 9 } }, tipo: 'PROPIO', tipoConocido: true,
    motivoId: 7, conductor: { modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' } })

  test('la opción empieza vacía y cambiar de motivo la limpia', () => {
    expect(estadoInicial().opcion).toBeNull()
    const e = { ...base(), opcion: 'Cremación' }
    elegirMotivo(e, 7)
    expect(e.opcion).toBe('Cremación')
    elegirMotivo(e, 1)
    expect(e.opcion).toBeNull()
  })

  test('el paso del motivo exige una opción si el motivo las tiene', () => {
    expect(validarPaso('motivo', base(), MASCOTAS)).toBe('Elige una opción')
    expect(validarPaso('motivo', { ...base(), opcion: 'Cremación' }, MASCOTAS)).toBeNull()
    expect(validarPaso('motivo', { ...base(), motivoId: 1 }, NINGUNA)).toBeNull()
  })

  test('la opción viaja solo si el motivo tiene opciones', () => {
    expect(construirCuerpo({ ...base(), opcion: 'Cremación' }, MASCOTAS)).toMatchObject({ motivo_id: 7, opcion: 'Cremación' })
    expect(construirCuerpo({ ...base(), motivoId: 1, opcion: 'Cremación' }, NINGUNA)).not.toHaveProperty('opcion')
  })
})

describe('varias asistencias y varios conductores', () => {
  const base = () => ({ ...estadoInicial('SALIDA'), placa: 'ABC123', sugerencia: { placa: 'ABC123', vehiculo: { id: 9 } }, tipo: 'PROPIO', tipoConocido: true,
    motivoId: 2, conductor: { modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' } })
  const dos = { asistenciaId: 50, exequiaId: null, texto: '', etiqueta: 'A-50 · Ana; A-51 · Luis', asistencias: [{ id: 50, etiqueta: 'A-50 · Ana' }, { id: 51, etiqueta: 'A-51 · Luis' }] }

  test('empieza sin adicionales', () => {
    expect(estadoInicial().adicionales).toEqual([])
  })

  test('varias asistencias viajan como asistencia_ids; una sola como asistencia_id', () => {
    expect(validarPaso('referencia', { ...base(), referencia: dos }, ASIST)).toBeNull()
    const cuerpo = construirCuerpo({ ...base(), referencia: dos }, ASIST)
    expect(cuerpo).toMatchObject({ asistencia_ids: [50, 51] })
    expect(cuerpo).not.toHaveProperty('asistencia_id')
    const una = { ...dos, asistencias: [dos.asistencias[0]], etiqueta: 'A-50 · Ana' }
    expect(construirCuerpo({ ...base(), referencia: una }, ASIST)).toMatchObject({ asistencia_id: 50 })
    expect(validarPaso('referencia', { ...base(), referencia: { ...dos, asistenciaId: null, asistencias: [] } }, ASIST)).toBe('Elige la asistencia')
  })

  test('los conductores adicionales se validan en el paso del conductor y viajan en el cuerpo', () => {
    const e = { ...base(), adicionales: [{ modo: 'ad', usuario: null, nombre: '', documento: '' }] }
    expect(validarPaso('conductor', e, ASIST)).toBe('Elige el conductor adicional o quítalo')
    e.adicionales = [{ modo: 'otro', usuario: null, nombre: 'Ana Ruiz', documento: '' }]
    expect(validarPaso('conductor', e, ASIST)).toBeNull()
    expect(construirCuerpo(e, NINGUNA)).toMatchObject({ conductores_adicionales: [{ conductor_otro: true, conductor_nombre: 'Ana Ruiz' }] })
    expect(construirCuerpo(base(), NINGUNA)).not.toHaveProperty('conductores_adicionales')
  })

  test('la propuesta de la salida abierta trae las asistencias y los conductores adicionales', () => {
    const f = estadoInicial()
    aplicarSugerencia(f, propio({ propuesta: { ...propio().propuesta,
      referencia: { tipo: 'ASISTENCIA', codigo: 'A-50', asistencias: [{ id: 50, codigo: 'A-50', nombre_ser_querido: 'Ana' }, { id: 51, codigo: 'A-51', nombre_ser_querido: 'Luis' }] },
      conductores_adicionales: [{ conductor_usuario: 'lgomez', conductor_nombre: 'Luis Gómez', conductor_otro: false }] } }))
    expect(f.referencia.asistencias.map((a) => a.id)).toEqual([50, 51])
    expect(f.adicionales).toEqual([{ modo: 'ad', usuario: 'lgomez', nombre: 'Luis Gómez', documento: '' }])
  })
})
