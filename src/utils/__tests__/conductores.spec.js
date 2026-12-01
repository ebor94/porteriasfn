import { test, expect } from 'vitest'
import { conductorVacio, adicionalesDesde, adicionalesACuerpo, errorAdicionales, nombresConductores } from '@/utils/conductores'

test('conductorVacio según el tipo de vehículo', () => {
  expect(conductorVacio(true)).toEqual({ modo: 'ad', usuario: null, nombre: '', documento: '' })
  expect(conductorVacio(false)).toEqual({ modo: 'proveedor', usuario: null, nombre: '', documento: '' })
})

test('adicionalesDesde convierte lo guardado en el formulario', () => {
  expect(adicionalesDesde(null, true)).toEqual([])
  expect(adicionalesDesde([
    { conductor_usuario: 'lgomez', conductor_nombre: 'Luis', conductor_documento: null, conductor_otro: false },
    { conductor_usuario: null, conductor_nombre: 'Ana', conductor_documento: '9', conductor_otro: true }
  ], true)).toEqual([
    { modo: 'ad', usuario: 'lgomez', nombre: 'Luis', documento: '' },
    { modo: 'otro', usuario: null, nombre: 'Ana', documento: '9' }
  ])
  expect(adicionalesDesde([{ conductor_nombre: 'Ana', conductor_documento: '9' }], false)).toEqual([{ modo: 'proveedor', usuario: null, nombre: 'Ana', documento: '9' }])
})

test('adicionalesACuerpo arma lo que espera el servidor', () => {
  expect(adicionalesACuerpo([
    { modo: 'ad', usuario: 'lgomez', nombre: 'Luis', documento: 'x' },
    { modo: 'otro', usuario: null, nombre: ' Ana ', documento: ' ' },
    { modo: 'proveedor', usuario: null, nombre: ' Pepe ', documento: ' 7 ' }
  ])).toEqual([
    { conductor_usuario: 'lgomez', conductor_nombre: 'Luis', conductor_otro: false },
    { conductor_otro: true, conductor_nombre: 'Ana' },
    { conductor_nombre: 'Pepe', conductor_documento: '7' }
  ])
})

test('errorAdicionales: datos completos y sin repetir', () => {
  const principal = { modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' }
  expect(errorAdicionales([], principal)).toBeNull()
  expect(errorAdicionales([{ modo: 'ad', usuario: null, nombre: '', documento: '' }], principal)).toBe('Elige el conductor adicional o quítalo')
  expect(errorAdicionales([{ modo: 'otro', usuario: null, nombre: ' ', documento: '' }], principal)).toBe('Escribe el nombre del conductor adicional')
  expect(errorAdicionales([{ modo: 'proveedor', usuario: null, nombre: 'Ana', documento: '' }], { modo: 'proveedor', nombre: 'Luis', documento: '1' }))
    .toBe('Escribe el nombre y el documento de cada conductor')
  expect(errorAdicionales([{ modo: 'ad', usuario: 'jperez', nombre: 'Juan', documento: '' }], principal)).toBe('Un conductor está repetido')
  expect(errorAdicionales([{ modo: 'proveedor', usuario: null, nombre: 'Otro', documento: '1' }], { modo: 'proveedor', nombre: 'Luis', documento: '1' }))
    .toBe('Un conductor está repetido')
})

test('nombresConductores: el principal y los adicionales', () => {
  expect(nombresConductores({ conductor_nombre: 'Juan', conductores_adicionales: [{ conductor_nombre: 'Ana' }] })).toBe('Juan, Ana')
  expect(nombresConductores({ conductor_nombre: 'Juan' })).toBe('Juan')
})
