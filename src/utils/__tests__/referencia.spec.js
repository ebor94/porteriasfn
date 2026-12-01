import { test, expect } from 'vitest'
import { referenciaLegible, destinoDesde, motivoLegible, asistenciasDe, alternarAsistencia, asistenciasDeEvento } from '@/utils/referencia'

test('asistencia: código y ser querido', () => {
  expect(referenciaLegible({ referencia: { tipo: 'ASISTENCIA', codigo: 'A-12', nombre_ser_querido: 'María Pérez', contrato: 'C9' } }))
    .toBe('Asistencia A-12 · María Pérez')
})

test('exequia: código, ser querido, tipo, fecha y hora', () => {
  expect(referenciaLegible({ referencia: { tipo: 'EXEQUIA', codigo: 'A-12', nombre_ser_querido: 'María Pérez', tipo_exequia: 'VELACION', fecha: '2026-11-26', hora: '15:00' } }))
    .toBe('Exequia A-12 · María Pérez · VELACION · 2026-11-26 15:00')
})

test('exequia sin hora ni tipo omite esas partes', () => {
  expect(referenciaLegible({ referencia: { tipo: 'EXEQUIA', codigo: 'A-12', nombre_ser_querido: null, fecha: '2026-11-26', hora: null } }))
    .toBe('Exequia A-12 · 2026-11-26')
})

test('referencia escrita a mano', () => {
  expect(referenciaLegible({ referencia: null, referencia_texto: '  Factura 4411  ' })).toBe('Factura 4411')
})

test('sin referencia devuelve vacío', () => {
  expect(referenciaLegible({ referencia: null, referencia_texto: null })).toBe('')
  expect(referenciaLegible({})).toBe('')
})

test('traslado: código, ser querido y destino', () => {
  expect(referenciaLegible({ referencia: { tipo: 'TRASLADO', codigo: 'A-30', nombre_ser_querido: 'Luis', destino_sede_id: 2, destino: 'Sede Norte' } }))
    .toBe('Traslado A-30 · Luis → Sede Norte')
  expect(referenciaLegible({ referencia: { tipo: 'TRASLADO', codigo: 'A-30', nombre_ser_querido: null, destino: null } })).toBe('Traslado A-30')
})

test('destinoDesde: sede, texto u otra referencia', () => {
  expect(destinoDesde({ tipo: 'TRASLADO', destino_sede_id: 2, destino: 'Norte' })).toEqual({ sedeId: 2, otro: false, texto: '' })
  expect(destinoDesde({ tipo: 'TRASLADO', destino_sede_id: null, destino: 'Ocaña' })).toEqual({ sedeId: null, otro: true, texto: 'Ocaña' })
  expect(destinoDesde({ tipo: 'ASISTENCIA' })).toEqual({ sedeId: null, otro: false, texto: '' })
  expect(destinoDesde(null)).toEqual({ sedeId: null, otro: false, texto: '' })
})

test('motivoLegible: nombre y, si hay, la opción elegida', () => {
  expect(motivoLegible({ motivo: { nombre: 'Mascotas' }, opcion: 'Cremación' })).toBe('Mascotas (Cremación)')
  expect(motivoLegible({ motivo: { nombre: 'Tanqueo' }, opcion: null })).toBe('Tanqueo')
  expect(motivoLegible({ motivo: null })).toBe('')
})

test('asistenciasDe y alternarAsistencia: varias asistencias en la referencia', () => {
  const vacia = { asistenciaId: null, exequiaId: null, texto: '', etiqueta: '' }
  expect(asistenciasDe(vacia)).toEqual([])
  expect(asistenciasDe({ ...vacia, asistenciaId: 5, etiqueta: 'A-5 · Ana' })).toEqual([{ id: 5, etiqueta: 'A-5 · Ana' }])
  const una = alternarAsistencia(vacia, { id: 5, codigo: 'A-5', nombre_ser_querido: 'Ana' })
  expect(una).toEqual({ asistenciaId: 5, exequiaId: null, texto: '', etiqueta: 'A-5 · Ana', asistencias: [{ id: 5, etiqueta: 'A-5 · Ana' }] })
  const dos = alternarAsistencia(una, { id: 6, codigo: 'A-6', nombre_ser_querido: 'Luis' })
  expect(dos).toMatchObject({ asistenciaId: 5, etiqueta: 'A-5 · Ana; A-6 · Luis' })
  expect(asistenciasDe(dos).map((a) => a.id)).toEqual([5, 6])
  const sinPrimera = alternarAsistencia(dos, { id: 5 })
  expect(sinPrimera).toMatchObject({ asistenciaId: 6, etiqueta: 'A-6 · Luis' })
  expect(alternarAsistencia(sinPrimera, { id: 6 })).toMatchObject({ asistenciaId: null, etiqueta: '', asistencias: [] })
})

test('asistenciasDeEvento: la lista del snapshot o la única asistencia', () => {
  expect(asistenciasDeEvento({ asistencia_id: null, referencia: null })).toEqual([])
  expect(asistenciasDeEvento({ asistencia_id: 5, referencia: { tipo: 'ASISTENCIA', codigo: 'A-5', nombre_ser_querido: 'Ana' } })).toEqual([{ id: 5, etiqueta: 'A-5 · Ana' }])
  expect(asistenciasDeEvento({ asistencia_id: 5, referencia: { tipo: 'ASISTENCIA', asistencias: [{ id: 5, codigo: 'A-5', nombre_ser_querido: 'Ana' }, { id: 6, codigo: 'A-6', nombre_ser_querido: 'Luis' }] } }))
    .toEqual([{ id: 5, etiqueta: 'A-5 · Ana' }, { id: 6, etiqueta: 'A-6 · Luis' }])
})

test('referenciaLegible con varias asistencias', () => {
  expect(referenciaLegible({ referencia: { tipo: 'ASISTENCIA', codigo: 'A-5', asistencias: [{ id: 5, codigo: 'A-5', nombre_ser_querido: 'Ana' }, { id: 6, codigo: 'A-6', nombre_ser_querido: 'Luis' }] } }))
    .toBe('Asistencias A-5 · Ana; A-6 · Luis')
})
