import { test, expect } from 'vitest'
import { referenciaLegible } from '@/utils/referencia'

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
