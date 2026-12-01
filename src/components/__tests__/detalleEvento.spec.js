import { test, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/services/api', () => ({ porteria: { get: vi.fn(), post: vi.fn(), patch: vi.fn() }, tokenStorage: { leer: () => 't', guardar: () => {} } }))
const toastExito = vi.hoisted(() => vi.fn())
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: toastExito, error: vi.fn() }) }))

import { porteria } from '@/services/api'
import { useConsultaStore } from '@/stores/consulta'
import DetalleEvento from '@/components/DetalleEvento.vue'

const MOTIVOS = [{ id: 6, nombre: 'Tanqueo', tipo_referencia: 'NINGUNA', referencia_obligatoria: false }, { id: 7, nombre: 'Lavado', tipo_referencia: 'NINGUNA', referencia_obligatoria: false }]
const evento = (cambios = {}) => ({
  id: 10, sede_id: 1, tipo_vehiculo: 'PROPIO', sentido: 'SALIDA', placa: 'ABC123', motivo_id: 6, motivo: { id: 6, nombre: 'Tanqueo' },
  asistencia_id: null, exequia_id: null, referencia_texto: null, referencia: null, conductor_usuario: 'jperez', conductor_nombre: 'Juan Pérez',
  conductor_documento: null, conductor_otro: false, empresa: null, kilometraje: 1200, observaciones: null, inconsistente: false,
  inconsistencia_tipo: null, registrado_at: new Date(2026, 9, 5, 8, 0).toISOString(), registrado_por: 'g1', corregido_por: null, anulado: false, ...cambios
})

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  setActivePinia(createPinia())
  vi.clearAllMocks()
  porteria.get.mockImplementation(async (url) => {
    if (url === '/catalogos/motivos') return { data: MOTIVOS }
    if (url === '/catalogos/conductores') return { data: [{ usuario: 'jperez', nombre: 'Juan Pérez' }, { usuario: 'mgomez', nombre: 'María Gómez' }] }
    if (url === '/eventos/10') return { data: evento({ kilometraje: 1300, corregido_por: 'otro' }) }
    return { data: [] }
  })
})
afterEach(() => vi.useRealTimers())

// El padre pasa la fila viva de la store, como AdminMovimientosView: recargar o anular cambian el prop.
const montar = (e = evento()) => {
  useConsultaStore().items = [e]
  return mount({
    components: { DetalleEvento },
    setup: () => ({ consulta: useConsultaStore() }),
    template: '<DetalleEvento :evento="consulta.items[0]" />'
  })
}

test('muestra los datos del evento', async () => {
  const w = montar(evento({ inconsistente: true, inconsistencia_tipo: 'SALIDA_OTRA_SEDE', observaciones: 'Salió por Sur' }))
  await flushPromises()
  const texto = w.text()
  expect(texto).toContain('ABC123')
  expect(texto).toContain('Tanqueo')
  expect(texto).toContain('Juan Pérez')
  expect(texto).toContain('Salida por otra sede')
  expect(texto).toContain('Salió por Sur')
})

test('corrige motivo y kilometraje', async () => {
  porteria.patch.mockResolvedValue({ data: evento({ motivo_id: 7, motivo: { id: 7, nombre: 'Lavado' }, kilometraje: 1250 }) })
  const w = montar()
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  await w.get('[data-test=correccion-motivo]').setValue('7')
  await w.get('[data-test=correccion-km]').setValue('1250')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', { motivo_id: 7, asistencia_id: null, exequia_id: null, referencia_texto: null, kilometraje: 1250 })
  expect(toastExito).toHaveBeenCalledWith('Registro de ABC123 corregido')
  expect(w.find('[data-test=correccion-guardar]').exists()).toBe(false)
  expect(useConsultaStore().items[0].kilometraje).toBe(1250)
})

test('cambia el conductor a otro de la lista', async () => {
  porteria.patch.mockResolvedValue({ data: evento({ conductor_usuario: 'mgomez', conductor_nombre: 'María Gómez' }) })
  const w = montar()
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  const opcion = w.findAll('[data-test=buscable-item]').find((b) => b.text() === 'María Gómez')
  await opcion.trigger('click')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', {
    conductor_otro: false, conductor_usuario: 'mgomez', conductor_nombre: 'María Gómez', conductor_documento: null, empresa: null, conductores_adicionales: []
  })
})

test('un 409 MODIFICADO recarga el evento y avisa', async () => {
  porteria.patch.mockRejectedValue({ status: 409, motivo: 'MODIFICADO', message: 'El registro cambió mientras lo editabas. Vuelve a abrirlo.' })
  const w = montar()
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  await w.get('[data-test=correccion-km]').setValue('1250')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(w.get('[data-test=detalle-error]').text()).toBe('El registro cambió mientras lo editabas. Vuelve a abrirlo.')
  expect(porteria.get).toHaveBeenCalledWith('/eventos/10')
  expect(useConsultaStore().items[0].kilometraje).toBe(1300)
  expect(w.get('[data-test=correccion-km]').element.value).toBe('1300')
})

test('anular pide el motivo; un anulado no ofrece acciones', async () => {
  porteria.post.mockResolvedValue({ data: evento({ anulado: true, anulado_motivo: 'Duplicado' }) })
  const w = montar()
  await flushPromises()
  await w.get('[data-test=detalle-anular]').trigger('click')
  await w.get('[data-test=dialogo-texto]').setValue('Duplicado')
  await w.get('[data-test=dialogo-aceptar]').trigger('click')
  await flushPromises()
  expect(porteria.post).toHaveBeenCalledWith('/eventos/10/anular', { motivo: 'Duplicado' })
  expect(w.find('[data-test=detalle-anular]').exists()).toBe(false)
  expect(w.find('[data-test=detalle-corregir]').exists()).toBe(false)
  expect(w.text()).toContain('Duplicado')
})

test('volver al motivo original recupera su referencia', async () => {
  const ASIST = { id: 1, nombre: 'Asistencia', tipo_referencia: 'ASISTENCIA', referencia_obligatoria: true }
  porteria.get.mockImplementation(async (url) => (url === '/catalogos/motivos' ? { data: [ASIST, ...MOTIVOS] } : { data: [] }))
  porteria.patch.mockResolvedValue({ data: evento({ motivo_id: 1, asistencia_id: 77, kilometraje: 1250 }) })
  const w = montar(evento({
    motivo_id: 1, motivo: { id: 1, nombre: 'Asistencia' }, asistencia_id: 77, referencia: { codigo: 'A-77', nombre_ser_querido: 'Ana' }
  }))
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  await w.get('[data-test=correccion-motivo]').setValue('6')
  await w.get('[data-test=correccion-motivo]').setValue('1')
  expect(w.get('[data-test=correccion-asistencias]').text()).toContain('A-77 · Ana')
  await w.get('[data-test=correccion-km]').setValue('1250')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(w.find('[data-test=detalle-error]').exists()).toBe(false)
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', { kilometraje: 1250 })
})

test('si no cargan los motivos, muestra el error y no deja guardar', async () => {
  porteria.get.mockImplementation(async (url) => {
    if (url === '/catalogos/motivos') throw { status: 0, motivo: 'SIN_CONEXION', message: 'Sin conexión con el servidor' }
    return { data: [] }
  })
  const w = montar()
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  expect(w.get('[data-test=detalle-error]').text()).toBe('Sin conexión con el servidor')
  expect(w.get('[data-test=correccion-guardar]').element.disabled).toBe(true)
})

test('corrige la empresa de un proveedor con el conductor completo', async () => {
  const TEXTO = { id: 3, nombre: 'Entrega', tipo_referencia: 'TEXTO', referencia_obligatoria: true }
  porteria.get.mockImplementation(async (url) => (url === '/catalogos/motivos' ? { data: [TEXTO] } : { data: [] }))
  porteria.patch.mockResolvedValue({ data: evento({ tipo_vehiculo: 'PROVEEDOR', empresa: 'Flores SAS' }) })
  const w = montar(evento({
    tipo_vehiculo: 'PROVEEDOR', motivo_id: 3, motivo: { id: 3, nombre: 'Entrega' }, referencia_texto: 'Factura 1', conductor_usuario: null,
    conductor_nombre: 'Luis', conductor_documento: '1090', empresa: 'Flores', kilometraje: null
  }))
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  await w.get('[data-test=correccion-empresa]').setValue('Flores SAS')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', {
    conductor_otro: false, conductor_usuario: null, conductor_nombre: 'Luis', conductor_documento: '1090', empresa: 'Flores SAS', conductores_adicionales: []
  })
})

test('el motivo actual que ya no aplica se ofrece marcado así', async () => {
  const w = montar(evento({ motivo_id: 99, motivo: { id: 99, nombre: 'Viejo' } }))
  await flushPromises()
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  const opciones = w.findAll('[data-test=correccion-motivo] option').map((o) => o.text())
  expect(opciones).toContain('Viejo (ya no aplica)')
  expect(opciones.some((t) => t.includes('(inactivo)'))).toBe(false)
})

test('traslado: muestra el destino y lo corrige a una sede', async () => {
  const TRASLADO = { id: 8, nombre: 'Traslado de seres queridos', tipo_referencia: 'TRASLADO', referencia_obligatoria: true }
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => {
    if (url === '/catalogos/motivos') return { data: [...MOTIVOS, TRASLADO] }
    if (url === '/catalogos/sedes') return { data: [{ id: 1, nombre: 'Norte' }, { id: 2, nombre: 'Sur' }] }
    return base(url, cfg)
  })
  const e = evento({
    motivo_id: 8, motivo: { id: 8, nombre: 'Traslado de seres queridos' }, asistencia_id: 30,
    referencia: { tipo: 'TRASLADO', codigo: 'A-30', nombre_ser_querido: 'Luis', destino_sede_id: null, destino: 'Ocaña' }
  })
  porteria.patch.mockResolvedValue({ data: e })
  const w = montar(e)
  await flushPromises()
  expect(w.get('[data-test=detalle-destino]').text()).toBe('Ocaña')
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  expect(w.get('[data-test=correccion-destino-texto]').element.value).toBe('Ocaña')
  await w.get('[data-test=correccion-destino]').setValue('2')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', {
    motivo_id: 8, asistencia_id: 30, exequia_id: null, referencia_texto: null, destino_sede_id: 2, destino_texto: null
  })
})

test('motivo con opciones: muestra la opción y la corrige', async () => {
  const MASCOTAS = { id: 9, nombre: 'Mascotas', tipo_referencia: 'NINGUNA', referencia_obligatoria: false, opciones: ['Incineración colectiva', 'Cremación'] }
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => (url === '/catalogos/motivos' ? { data: [...MOTIVOS, MASCOTAS] } : base(url, cfg)))
  const e = evento({ motivo_id: 9, motivo: { id: 9, nombre: 'Mascotas' }, opcion: 'Cremación' })
  porteria.patch.mockResolvedValue({ data: e })
  const w = montar(e)
  await flushPromises()
  expect(w.text()).toContain('Mascotas (Cremación)')
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  expect(w.get('[data-test=correccion-opcion]').element.value).toBe('Cremación')
  await w.get('[data-test=correccion-opcion]').setValue('Incineración colectiva')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', {
    motivo_id: 9, asistencia_id: null, exequia_id: null, referencia_texto: null, opcion: 'Incineración colectiva'
  })
})

test('varias asistencias y conductores: los muestra y agrega un conductor', async () => {
  const ASIST = { id: 1, nombre: 'Seres queridos', tipo_referencia: 'ASISTENCIA', referencia_obligatoria: true }
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => (url === '/catalogos/motivos' ? { data: [ASIST, ...MOTIVOS] } : base(url, cfg)))
  const e = evento({
    motivo_id: 1, motivo: { id: 1, nombre: 'Seres queridos' }, asistencia_id: 50,
    referencia: { tipo: 'ASISTENCIA', codigo: 'A-50', asistencias: [{ id: 50, codigo: 'A-50', nombre_ser_querido: 'Ana' }, { id: 51, codigo: 'A-51', nombre_ser_querido: 'Luis' }] },
    conductores_adicionales: [{ conductor_usuario: null, conductor_nombre: 'Ana Ruiz', conductor_documento: '9', conductor_otro: true }]
  })
  porteria.patch.mockResolvedValue({ data: e })
  const w = montar(e)
  await flushPromises()
  expect(w.get('[data-test=detalle-referencia]').text()).toBe('Asistencias A-50 · Ana; A-51 · Luis')
  expect(w.get('[data-test=detalle-conductores]').text()).toContain('Ana Ruiz (otro) · 9')
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  await w.get('[data-test=correccion-agregar-conductor]').trigger('click')
  await w.get('[data-test=correccion-adicional-1]').find('button.btn-secundario.w-full').trigger('click')
  await w.get('[data-test=correccion-adicional-nombre-1]').setValue('Pedro Paz')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', expect.objectContaining({
    conductores_adicionales: [{ conductor_otro: true, conductor_nombre: 'Ana Ruiz', conductor_documento: '9' }, { conductor_otro: true, conductor_nombre: 'Pedro Paz' }]
  }))
  expect(porteria.patch.mock.calls[0][1]).not.toHaveProperty('asistencia_ids')
})

test('varios Seres Queridos en el vehículo: muestra con quién llegó, el motivo no cambia, se elige uno solo y se puede anular todo', async () => {
  const ASIST = { id: 1, nombre: 'Seres queridos', tipo_referencia: 'ASISTENCIA', referencia_obligatoria: true }
  porteria.get.mockImplementation(async (url) => {
    if (url === '/catalogos/motivos') return { data: [ASIST, ...MOTIVOS] }
    if (url === '/catalogos/asistencias') return { data: [{ id: 53, codigo: 'A-53', nombre_ser_querido: 'Rosa' }] }
    return { data: [] }
  })
  const e = evento({
    grupo_id: 10, motivo_id: 1, motivo: { id: 1, nombre: 'Seres queridos' }, asistencia_id: 50,
    referencia: { tipo: 'ASISTENCIA', codigo: 'A-50', nombre_ser_querido: 'Ana' },
    grupo: [
      { id: 10, asistencia_id: 50, codigo: 'A-50', nombre_ser_querido: 'Ana', anulado: false },
      { id: 11, asistencia_id: 51, codigo: 'A-51', nombre_ser_querido: 'Luis', anulado: false },
      { id: 12, asistencia_id: 52, codigo: 'A-52', nombre_ser_querido: 'Marta', anulado: true }
    ]
  })
  porteria.patch.mockResolvedValue({ data: e })
  const w = montar(e)
  await flushPromises()
  expect(w.get('[data-test=detalle-grupo]').text()).toBe('A-51 · Luis')
  await w.get('[data-test=detalle-corregir]').trigger('click')
  await flushPromises()
  expect(w.get('[data-test=correccion-motivo]').attributes('disabled')).toBeDefined()
  await w.get('[data-test=buscable-texto]').setValue('A-5')
  await w.get('[data-test=buscable-texto]').trigger('input')
  await vi.advanceTimersByTimeAsync(400)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  expect(w.get('[data-test=correccion-asistencias]').text()).toContain('A-53 · Rosa')
  expect(w.get('[data-test=correccion-asistencias]').text()).not.toContain('A-50')
  await w.get('[data-test=correccion-guardar]').trigger('click')
  await flushPromises()
  expect(porteria.patch).toHaveBeenCalledWith('/eventos/10', expect.objectContaining({ motivo_id: 1, asistencia_id: 53 }))
  expect(porteria.patch.mock.calls[0][1]).not.toHaveProperty('asistencia_ids')

  porteria.post.mockResolvedValue({ data: { ...e, anulado: true, anulado_motivo: 'Mal registrado' } })
  await w.get('[data-test=detalle-anular-grupo]').trigger('click')
  await w.get('[data-test=dialogo-texto]').setValue('Mal registrado')
  await w.get('[data-test=dialogo-aceptar]').trigger('click')
  await flushPromises()
  expect(porteria.post).toHaveBeenCalledWith('/eventos/10/anular', { motivo: 'Mal registrado', todo_el_grupo: true })
})

test('un evento suelto no ofrece anular todo el movimiento', async () => {
  const w = montar()
  await flushPromises()
  expect(w.find('[data-test=detalle-anular-grupo]').exists()).toBe(false)
  expect(w.find('[data-test=detalle-grupo]').exists()).toBe(false)
})
