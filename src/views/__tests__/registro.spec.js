// Flujo completo del asistente con la API simulada.
import { test, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory, RouterView } from 'vue-router'
import { h } from 'vue'

const esHistorial = vi.hoisted(() => vi.fn(() => false))
const confirmar = vi.hoisted(() => vi.fn())
vi.mock('@/composables/confirmar', () => ({ confirmar, responder: vi.fn() }))
vi.mock('@/utils/rutas', async (original) => ({ ...(await original()), esNavegacionDeHistorial: esHistorial }))

vi.mock('@/services/api', () => ({
  porteria: { get: vi.fn(), post: vi.fn() },
  tokenStorage: { leer: () => 't', guardar: () => {} }
}))
const toastExito = vi.hoisted(() => vi.fn())
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: toastExito, error: vi.fn() }) }))

import { porteria } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import RegistroView from '@/views/RegistroView.vue'

const SUGERENCIA = {
  placa: 'ABC123', tipo_vehiculo: 'PROPIO', vehiculo: { id: 9, placa: 'ABC123' }, vehiculo_externo: null,
  estado: null, sentido_sugerido: 'SALIDA', propuesta: null
}
const MOTIVOS = [{ id: 6, codigo: 'TANQUEO', nombre: 'Tanqueo', tipo_referencia: 'NINGUNA', referencia_obligatoria: false }]

function apiSimulada() {
  porteria.get.mockImplementation(async (url) => {
    if (url.startsWith('/estado/placa/')) return { data: SUGERENCIA }
    if (url === '/catalogos/conductores') return { data: [{ usuario: 'jperez', nombre: 'Juan Pérez' }] }
    if (url === '/catalogos/motivos') return { data: MOTIVOS }
    if (url === '/catalogos/sedes') return { data: [{ id: 1, nombre: 'Norte' }] }
    return { data: [] }
  })
}

// Se monta dentro de RouterView para que onBeforeRouteLeave tenga la ruta activa.
async function montar(ruta = '/registrar') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/registrar/:sentido?', component: RegistroView }, { path: '/inicio', component: { template: '<div />' } }]
  })
  router.push('/inicio')
  await router.push(ruta)
  await router.isReady()
  const w = mount({ render: () => h(RouterView) }, { global: { plugins: [router], stubs: { MarcoGuarda: { template: '<div><slot /></div>' } } } })
  await flushPromises()
  return { w, router }
}

async function avanzar(w) {
  await w.get('[data-test=registro-siguiente]').trigger('click')
  await flushPromises()
}

afterEach(() => vi.useRealTimers())

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  setActivePinia(createPinia())
  vi.clearAllMocks()
  confirmar.mockReset()
  esHistorial.mockReset()
  esHistorial.mockReturnValue(false)
  porteria.get.mockReset()
  porteria.post.mockReset()
  useAuthStore().usuario = { usuario: 'g1', nombre: 'G', rol: 'guarda', sede: { id: 1, nombre: 'Norte' } }
  apiSimulada()
})

async function llenarHastaConfirmar(w) {
  await w.get('[data-test=registro-placa]').setValue('abc-123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  expect(porteria.get).toHaveBeenCalledWith('/estado/placa/ABC123')
  await avanzar(w)
  expect(w.find('[data-test=paso-conductor]').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  await w.get('[data-test=registro-motivo-6]').trigger('click')
  await avanzar(w)
  expect(w.find('[data-test=paso-detalles]').exists()).toBe(true)
  await w.get('[data-test=registro-km]').setValue('1200')
  await avanzar(w)
  expect(w.find('[data-test=paso-confirmar]').exists()).toBe(true)
}

test('registra la salida de un propio con los pasos que aplican', async () => {
  porteria.post.mockResolvedValueOnce({ data: { id: 1, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w, router } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(porteria.post).toHaveBeenCalledWith('/eventos', {
    sentido: 'SALIDA', placa: 'ABC123', motivo_id: 6, conductor_usuario: 'jperez', conductor_nombre: 'Juan Pérez', kilometraje: 1200,
    clave_cliente: expect.any(String)
  })
  expect(router.currentRoute.value.path).toBe('/inicio')
})

test('un 409 de sentido abre el diálogo y "registrar igual" reenvía con observación', async () => {
  porteria.post
    .mockRejectedValueOnce({
      status: 409, motivo: 'SENTIDO_INCOHERENTE', message: 'Este vehículo figura fuera. Para registrar la salida igual, confírmalo y escribe una observación.',
      errors: { estado: { dentro: false, sede_id: 1, desde: null, sin_historial: false, otra_sede: false } }
    })
    .mockResolvedValueOnce({ data: { id: 2, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(w.get('[data-test=inconsistencia-detalle]').text()).toBe('Figura fuera.')
  await w.get('[data-test=inconsistencia-observacion]').setValue('Salió de noche sin registro')
  await w.get('[data-test=inconsistencia-registrar]').trigger('click')
  await flushPromises()
  expect(porteria.post).toHaveBeenLastCalledWith('/eventos', expect.objectContaining({ forzar: true, observaciones: 'Salió de noche sin registro' }))
})

test('un paso incompleto muestra el error y no avanza', async () => {
  const { w } = await montar()
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Escribe la placa')
  expect(w.get('[data-test=registro-error]').attributes('role')).toBe('alert')
  expect(w.find('[data-test=paso-placa]').exists()).toBe(true)
})

test('otros errores del servidor se muestran sin diálogo', async () => {
  porteria.post.mockRejectedValueOnce({ status: 409, motivo: 'OCUPADO', message: 'Otro registro de esta placa está en curso. Intenta de nuevo.', errors: [] })
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(w.find('[data-test=inconsistencia-registrar]').exists()).toBe(false)
  expect(w.get('[data-test=registro-error]').text()).toBe('Otro registro de esta placa está en curso. Intenta de nuevo.')
})

test('si el motivo propuesto no está en la lista del sentido, se descarta', async () => {
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, ...resto) => {
    if (url.startsWith('/estado/placa/')) return { data: { ...SUGERENCIA, propuesta: { motivo: { id: 99 } } } }
    return base(url, ...resto)
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  expect(w.find('[data-test=paso-motivo]').exists()).toBe(true)
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Elige el motivo')
})

test('los campos de texto respetan los límites del servidor', async () => {
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, ...resto) => {
    if (url.startsWith('/estado/placa/')) {
      return { data: { placa: 'XYZ987', tipo_vehiculo: null, vehiculo: null, vehiculo_externo: null, estado: null, sentido_sugerido: 'INGRESO', propuesta: null } }
    }
    return base(url, ...resto)
  })
  const { w } = await montar()
  expect(w.get('[data-test=registro-placa]').attributes('maxlength')).toBe('20')
  await w.get('[data-test=registro-placa]').setValue('xyz987')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  await avanzar(w)
  expect(w.get('[data-test=registro-tipo-PROVEEDOR]').attributes('aria-pressed')).toBe('false')
  await w.get('[data-test=registro-tipo-PROVEEDOR]').trigger('click')
  expect(w.get('[data-test=registro-tipo-PROVEEDOR]').attributes('aria-pressed')).toBe('true')
  await avanzar(w)
  expect(w.get('[data-test=registro-empresa]').attributes('maxlength')).toBe('150')
  expect(w.get('[data-test=registro-conductor-nombre]').attributes('maxlength')).toBe('150')
  expect(w.get('[data-test=registro-conductor-documento]').attributes('maxlength')).toBe('30')
})

function diferido() {
  const d = {}
  d.promesa = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject })
  return d
}

async function consultar(w, placa = 'abc123') {
  await w.get('[data-test=registro-placa]').setValue(placa)
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
}

async function hastaMotivo(w) {
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  expect(w.find('[data-test=paso-motivo]').exists()).toBe(true)
}

test('la respuesta de motivos de un sentido viejo no pisa la nueva', async () => {
  const base = porteria.get.getMockImplementation()
  const porSentido = { SALIDA: diferido(), INGRESO: diferido() }
  porteria.get.mockImplementation(async (url, cfg) => (url === '/catalogos/motivos' ? porSentido[cfg.params.sentido].promesa : base(url, cfg)))
  const { w } = await montar()
  await consultar(w)
  await w.get('[data-test=registro-sentido-INGRESO]').trigger('click')
  await flushPromises()
  porSentido.INGRESO.resolve({ data: [{ id: 7, nombre: 'Visita', tipo_referencia: 'NINGUNA', referencia_obligatoria: false }] })
  await flushPromises()
  porSentido.SALIDA.resolve({ data: MOTIVOS })
  await flushPromises()
  await hastaMotivo(w)
  expect(w.find('[data-test=registro-motivo-7]').exists()).toBe(true)
  expect(w.find('[data-test=registro-motivo-6]').exists()).toBe(false)
})

test('si falla la carga de motivos se muestra el error y "Reintentar" recarga', async () => {
  const base = porteria.get.getMockImplementation()
  let llamadas = 0
  porteria.get.mockImplementation(async (url, cfg) => {
    if (url === '/catalogos/motivos' && ++llamadas === 1) throw new Error('No se pudo cargar los motivos')
    return base(url, cfg)
  })
  const { w } = await montar()
  await consultar(w)
  await hastaMotivo(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('No se pudo cargar los motivos')
  expect(w.find('[data-test=registro-motivo-6]').exists()).toBe(false)
  await w.get('[data-test=registro-motivos-reintentar]').trigger('click')
  await flushPromises()
  expect(w.find('[data-test=registro-error]').exists()).toBe(false)
  expect(w.find('[data-test=registro-motivos-reintentar]').exists()).toBe(false)
  expect(w.find('[data-test=registro-motivo-6]').exists()).toBe(true)
})

test('editar la placa tras consultar no deja avanzar hasta consultar de nuevo', async () => {
  const { w } = await montar()
  await consultar(w)
  await w.get('[data-test=registro-placa]').setValue('abc124')
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Consulta la placa')
  expect(w.find('[data-test=paso-placa]').exists()).toBe(true)
})

test('la respuesta de una consulta de placa vieja se descarta', async () => {
  const base = porteria.get.getMockImplementation()
  const porPlaca = { ABC123: diferido(), XYZ987: diferido() }
  porteria.get.mockImplementation(async (url, cfg) => {
    const placa = url.startsWith('/estado/placa/') ? url.split('/').pop() : null
    return placa ? porPlaca[placa].promesa : base(url, cfg)
  })
  const { w } = await montar()
  await consultar(w, 'abc123')
  await consultar(w, 'xyz987')
  porPlaca.XYZ987.resolve({ data: { ...SUGERENCIA, placa: 'XYZ987', vehiculo: { id: 10, placa: 'XYZ987' } } })
  await flushPromises()
  porPlaca.ABC123.resolve({ data: SUGERENCIA })
  await flushPromises()
  expect(w.get('[data-test=registro-placa]').element.value).toBe('XYZ987')
  expect(w.get('.tarjeta').text()).toContain('XYZ987')
})

test('sin conexión al registrar avisa que se revisen los movimientos', async () => {
  porteria.post.mockRejectedValueOnce({ motivo: 'SIN_CONEXION', message: 'Sin red' })
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Sin conexión: no se pudo confirmar el registro. Revisa los movimientos antes de reintentar.')
})

test('el toast concuerda con el sentido y Atrás se deshabilita mientras se envía', async () => {
  const envio = diferido()
  porteria.post.mockReturnValue(envio.promesa)
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(w.get('[data-test=registro-atras]').attributes('disabled')).toBeDefined()
  envio.resolve({ data: { id: 1, sentido: 'SALIDA', placa: 'ABC123' } })
  await flushPromises()
  expect(toastExito).toHaveBeenCalledWith('Salida de ABC123 registrada')
})

test('la referencia solo aparece al confirmar si el motivo la pide', async () => {
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  expect(w.get('[data-test=paso-confirmar]').text()).not.toContain('Referencia')
})

const sentidoActivo = (w) => ['INGRESO', 'SALIDA'].find((s) => w.get(`[data-test=registro-sentido-${s}]`).attributes('aria-pressed') === 'true')

function conSugerencias(porPlaca) {
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => {
    const placa = url.startsWith('/estado/placa/') ? url.split('/').pop() : null
    return placa ? { data: porPlaca[placa] } : base(url, cfg)
  })
}

test('el sentido sugerido de una placa no se arrastra a la siguiente', async () => {
  conSugerencias({
    ABC123: SUGERENCIA,
    XYZ987: { ...SUGERENCIA, placa: 'XYZ987', sentido_sugerido: 'INGRESO', propuesta: { motivo: { id: 6 } } }
  })
  const { w } = await montar()
  await consultar(w, 'abc123')
  expect(sentidoActivo(w)).toBe('SALIDA')
  await consultar(w, 'xyz987')
  expect(sentidoActivo(w)).toBe('INGRESO')
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  expect(w.get('[data-test=registro-motivo-6]').attributes('aria-pressed')).toBe('true')
})

test('el sentido que tocó el guarda o vino en la ruta se conserva al cambiar de placa', async () => {
  conSugerencias({ ABC123: SUGERENCIA, XYZ987: { ...SUGERENCIA, placa: 'XYZ987', sentido_sugerido: 'INGRESO' } })
  const tocado = await montar()
  await consultar(tocado.w, 'xyz987')
  await tocado.w.get('[data-test=registro-sentido-SALIDA]').trigger('click')
  await consultar(tocado.w, 'abc123')
  expect(sentidoActivo(tocado.w)).toBe('SALIDA')
  await consultar(tocado.w, 'xyz987')
  expect(sentidoActivo(tocado.w)).toBe('SALIDA')

  const deRuta = await montar('/registrar/INGRESO')
  await consultar(deRuta.w, 'abc123')
  expect(sentidoActivo(deRuta.w)).toBe('INGRESO')
})

test('si el motivo cargó vacío avisa que no hay motivos', async () => {
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => (url === '/catalogos/motivos' ? { data: [] } : base(url, cfg)))
  const { w } = await montar()
  await consultar(w)
  await hastaMotivo(w)
  expect(w.get('[data-test=registro-sin-motivos]').text()).toBe('No hay motivos para este vehículo y sentido. Avisa al administrador.')
})

test('el atrás del sistema retrocede un paso del asistente en vez de salir', async () => {
  const { w, router } = await montar()
  await consultar(w)
  await avanzar(w)
  expect(w.find('[data-test=paso-conductor]').exists()).toBe(true)
  esHistorial.mockReturnValue(true)
  await router.push('/inicio').catch(() => {})
  await flushPromises()
  expect(router.currentRoute.value.path).toBe('/registrar')
  expect(w.find('[data-test=paso-placa]').exists()).toBe(true)
})

test('un enlace de la barra en el paso 4 con placa pide confirmar y, si acepta, sale', async () => {
  confirmar.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { w, router } = await montar()
  await consultar(w)
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  expect(w.find('[data-test=paso-motivo]').exists()).toBe(true)
  esHistorial.mockReturnValue(false)
  await router.push('/inicio')
  await flushPromises()
  expect(confirmar).toHaveBeenCalledWith('¿Salir sin registrar?', { aceptar: 'Salir', peligro: true })
  expect(router.currentRoute.value.path).toBe('/registrar')
  expect(w.find('[data-test=paso-motivo]').exists()).toBe(true)
  await router.push('/inicio')
  await flushPromises()
  expect(router.currentRoute.value.path).toBe('/inicio')
})

test('en el primer paso con placa escrita pide confirmar la salida', async () => {
  confirmar.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { w, router } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc123')
  await router.push('/inicio')
  await flushPromises()
  expect(confirmar).toHaveBeenCalledWith('¿Salir sin registrar?', { aceptar: 'Salir', peligro: true })
  expect(router.currentRoute.value.path).toBe('/registrar')
  await router.push('/inicio')
  await flushPromises()
  expect(router.currentRoute.value.path).toBe('/inicio')
})

test('sin placa escrita sale sin preguntar y tras registrar no se bloquea la ida al inicio', async () => {
  const vacio = await montar()
  await vacio.router.push('/inicio')
  await flushPromises()
  expect(vacio.router.currentRoute.value.path).toBe('/inicio')
  expect(confirmar).not.toHaveBeenCalled()

  porteria.post.mockResolvedValueOnce({ data: { id: 1, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w, router } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(router.currentRoute.value.path).toBe('/inicio')
  expect(confirmar).not.toHaveBeenCalled()
})

test('el reenvío forzado usa la misma clave; otra placa estrena clave', async () => {
  porteria.post
    .mockRejectedValueOnce({ status: 409, motivo: 'SENTIDO_INCOHERENTE', message: 'Figura fuera', errors: { estado: { dentro: false, sede_id: 1 } } })
    .mockResolvedValueOnce({ data: { id: 2, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  await w.get('[data-test=inconsistencia-observacion]').setValue('Sin registro previo')
  await w.get('[data-test=inconsistencia-registrar]').trigger('click')
  await flushPromises()
  const [[, primero], [, segundo]] = porteria.post.mock.calls
  expect(primero.clave_cliente).toMatch(/^[A-Za-z0-9-]{8,64}$/)
  expect(segundo.clave_cliente).toBe(primero.clave_cliente)
})

test('consultar otra placa descarta la clave anterior', async () => {
  porteria.post.mockRejectedValueOnce({ status: 0, motivo: 'SIN_CONEXION', message: 'Sin conexión' })
  const { w } = await montar()
  await llenarHastaConfirmar(w)
  await avanzar(w)
  const clave = porteria.post.mock.calls[0][1].clave_cliente
  // Cuatro pasos atrás (confirmar → detalles → motivo → conductor → placa); un quinto saldría de la ruta.
  for (let i = 0; i < 4; i += 1) await w.get('[data-test=registro-atras]').trigger('click')
  await w.get('[data-test=registro-placa]').setValue('abc-123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  porteria.post.mockResolvedValueOnce({ data: { id: 3, sentido: 'SALIDA', placa: 'ABC123' } })
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  await w.get('[data-test=registro-motivo-6]').trigger('click')
  await avanzar(w)
  await avanzar(w)
  await avanzar(w)
  expect(porteria.post.mock.calls[1][1].clave_cliente).not.toBe(clave)
})

test('sugiere vehículos del catálogo de proveedores al escribir la placa', async () => {
  const externos = [{ id: 4, placa: 'XYZ123', tipo: 'PROVEEDOR', empresa: 'Flores del Norte' }]
  porteria.get.mockImplementation(async (url, opciones) => {
    if (url === '/vehiculos-externos') return { data: opciones.params.q === 'XY' ? externos : [] }
    if (url.startsWith('/estado/placa/')) return { data: { ...SUGERENCIA, placa: 'XYZ123', vehiculo: null, vehiculo_externo: externos[0], tipo_vehiculo: 'PROVEEDOR' } }
    return { data: [] }
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('x')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  expect(porteria.get).not.toHaveBeenCalledWith('/vehiculos-externos', expect.anything())
  await w.get('[data-test=registro-placa]').setValue('xy')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  expect(porteria.get).toHaveBeenCalledWith('/vehiculos-externos', { params: { q: 'XY' } })
  const sugerida = w.get('[data-test=registro-proveedor]')
  expect(sugerida.text()).toBe('XYZ123 · Flores del Norte')
  await sugerida.trigger('click')
  await flushPromises()
  expect(porteria.get).toHaveBeenCalledWith('/estado/placa/XYZ123')
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
})

test('si el catálogo falla, no estorba', async () => {
  porteria.get.mockImplementation(async (url) => {
    if (url === '/vehiculos-externos') throw { status: 0, motivo: 'SIN_CONEXION', message: 'Sin conexión' }
    return { data: [] }
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  expect(porteria.get).toHaveBeenCalledWith('/vehiculos-externos', { params: { q: 'ABC' } })
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
  expect(w.find('[data-test=registro-error]').exists()).toBe(false)
})

const EXTERNOS = [{ id: 4, placa: 'XYZ123', tipo: 'PROVEEDOR', empresa: 'Flores del Norte' }]

test('mientras la consulta de la placa está pendiente no aparecen sugerencias, ni después', async () => {
  const consulta = diferido()
  porteria.get.mockImplementation(async (url) => {
    if (url === '/vehiculos-externos') return { data: EXTERNOS }
    if (url.startsWith('/estado/placa/')) return consulta.promesa
    return { data: [] }
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await vi.advanceTimersByTimeAsync(400)
  await flushPromises()
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
  consulta.resolve({ data: SUGERENCIA })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(400)
  await flushPromises()
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
})

test('si la consulta de la placa falla no queda una lista de sugerencias junto al error', async () => {
  const consulta = diferido()
  porteria.get.mockImplementation(async (url) => {
    if (url === '/vehiculos-externos') return { data: EXTERNOS }
    if (url.startsWith('/estado/placa/')) return consulta.promesa
    return { data: [] }
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await vi.advanceTimersByTimeAsync(400)
  consulta.reject({ status: 500, message: 'Fallo del servidor' })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(400)
  await flushPromises()
  expect(w.get('[data-test=registro-error]').text()).toBe('Fallo del servidor')
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
})

test('editar la placa después de una consulta vuelve a habilitar el autocompletar', async () => {
  porteria.get.mockImplementation(async (url) => {
    if (url === '/vehiculos-externos') return { data: EXTERNOS }
    if (url.startsWith('/estado/placa/')) return { data: SUGERENCIA }
    return { data: [] }
  })
  const { w } = await montar()
  await consultar(w, 'abc123')
  await w.get('[data-test=registro-placa]').setValue('xy')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(true)
})

test('la respuesta vieja del catálogo no se muestra si se siguió escribiendo', async () => {
  const porQ = { XY: diferido(), XYZ: diferido() }
  porteria.get.mockImplementation(async (url, opciones) => {
    if (url === '/vehiculos-externos') return porQ[opciones.params.q].promesa
    return { data: [] }
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('xy')
  await vi.advanceTimersByTimeAsync(300)
  await w.get('[data-test=registro-placa]').setValue('xyz')
  porQ.XY.resolve({ data: EXTERNOS })
  await flushPromises()
  expect(w.find('[data-test=registro-proveedor]').exists()).toBe(false)
})

test('traslado de seres queridos: asistencia en traslado y destino "otro" escrito', async () => {
  const TRASLADO = { id: 7, codigo: 'TRASLADO_SERES_QUERIDOS', nombre: 'Traslado de seres queridos', tipo_referencia: 'TRASLADO', referencia_obligatoria: true }
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => {
    if (url === '/catalogos/motivos') return { data: [TRASLADO] }
    if (url === '/catalogos/asistencias') {
      return { data: [{ id: 30, codigo: 'H360-30', nombre_ser_querido: 'Luis', estado: 'SALA' }, { id: 31, codigo: 'H360-31', nombre_ser_querido: 'Rosa', estado: 'ENCOFRADO' }] }
    }
    return base(url, cfg)
  })
  porteria.post.mockResolvedValueOnce({ data: { id: 3, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc-123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=buscable-item]').trigger('click')
  await avanzar(w)
  await w.get('[data-test=registro-motivo-7]').trigger('click')
  await avanzar(w)
  expect(w.find('[data-test=paso-referencia]').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  expect(porteria.get).toHaveBeenCalledWith('/catalogos/asistencias', { params: { q: undefined, para: 'TRASLADO' } })
  // Se pueden elegir varios Seres Queridos, como en el motivo de asistencia.
  await w.findAll('[data-test=buscable-item]')[0].trigger('click')
  await w.findAll('[data-test=buscable-item]')[1].trigger('click')
  expect(w.get('[data-test=registro-asistencias-elegidas]').text()).toContain('H360-30 · Luis')
  expect(w.get('[data-test=registro-asistencias-elegidas]').text()).toContain('H360-31 · Rosa')
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Elige el destino')
  await w.get('[data-test=registro-destino-sede-1]').trigger('click')
  expect(w.get('[data-test=registro-destino-sede-1]').attributes('aria-pressed')).toBe('true')
  await w.get('[data-test=registro-destino-otro]').trigger('click')
  expect(w.get('[data-test=registro-destino-sede-1]').attributes('aria-pressed')).toBe('false')
  await w.get('[data-test=registro-destino-texto]').setValue('Cementerio Central')
  await avanzar(w)
  await avanzar(w)
  expect(w.get('[data-test=paso-confirmar]').text()).toContain('Destino: Cementerio Central')
  await avanzar(w)
  expect(porteria.post).toHaveBeenCalledWith('/eventos', expect.objectContaining({
    motivo_id: 7, asistencia_ids: [30, 31], destino_texto: 'Cementerio Central'
  }))
  expect(porteria.post.mock.calls[0][1]).not.toHaveProperty('destino_sede_id')
})

test('motivo con opciones: el guarda elige una y viaja con el registro', async () => {
  const MASCOTAS = { id: 8, codigo: 'MASCOTAS', nombre: 'Mascotas', tipo_referencia: 'NINGUNA', referencia_obligatoria: false, opciones: ['Incineración colectiva', 'Cremación'] }
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => (url === '/catalogos/motivos' ? { data: [MASCOTAS, MOTIVOS[0]] } : base(url, cfg)))
  porteria.post.mockResolvedValueOnce({ data: { id: 4, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w } = await montar()
  await consultar(w)
  await hastaMotivo(w)
  expect(w.find('[data-test=registro-opcion-0]').exists()).toBe(false)
  await w.get('[data-test=registro-motivo-8]').trigger('click')
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Elige una opción')
  await w.get('[data-test=registro-opcion-1]').trigger('click')
  expect(w.get('[data-test=registro-opcion-1]').attributes('aria-pressed')).toBe('true')
  await avanzar(w)
  await avanzar(w)
  expect(w.get('[data-test=paso-confirmar]').text()).toContain('Motivo: Mascotas (Cremación)')
  await avanzar(w)
  expect(porteria.post).toHaveBeenCalledWith('/eventos', expect.objectContaining({ motivo_id: 8, opcion: 'Cremación' }))
})

test('seres queridos: varias asistencias y un segundo conductor', async () => {
  const SERES = { id: 2, codigo: 'SERES_QUERIDOS', nombre: 'Seres queridos', tipo_referencia: 'ASISTENCIA', referencia_obligatoria: true }
  const base = porteria.get.getMockImplementation()
  porteria.get.mockImplementation(async (url, cfg) => {
    if (url === '/catalogos/motivos') return { data: [SERES] }
    if (url === '/catalogos/conductores') return { data: [{ usuario: 'jperez', nombre: 'Juan Pérez' }, { usuario: 'lgomez', nombre: 'Luis Gómez' }] }
    if (url === '/catalogos/asistencias') {
      return { data: [{ id: 50, codigo: 'A-50', nombre_ser_querido: 'Ana' }, { id: 51, codigo: 'A-51', nombre_ser_querido: 'Luis' }] }
    }
    return base(url, cfg)
  })
  porteria.post.mockResolvedValueOnce({ data: { id: 5, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w } = await montar()
  await consultar(w)
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.findAll('[data-test=buscable-item]')[0].trigger('click')
  await w.get('[data-test=registro-agregar-conductor]').trigger('click')
  await avanzar(w)
  expect(w.get('[data-test=registro-error]').text()).toBe('Elige el conductor adicional o quítalo')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  await w.get('[data-test=registro-adicional-0]').findAll('[data-test=buscable-item]')[1].trigger('click')
  await avanzar(w)
  await w.get('[data-test=registro-motivo-2]').trigger('click')
  await avanzar(w)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  const items = () => w.get('[data-test=paso-referencia]').findAll('[data-test=buscable-item]')
  await items()[0].trigger('click')
  await items()[1].trigger('click')
  expect(w.get('[data-test=registro-asistencias-elegidas]').text()).toContain('A-50 · Ana')
  expect(w.get('[data-test=registro-asistencias-elegidas]').text()).toContain('A-51 · Luis')
  await avanzar(w)
  await avanzar(w)
  expect(w.get('[data-test=paso-confirmar]').text()).toContain('Conductores: Juan Pérez, Luis Gómez')
  await avanzar(w)
  expect(porteria.post).toHaveBeenCalledWith('/eventos', expect.objectContaining({
    motivo_id: 2, asistencia_ids: [50, 51],
    conductores_adicionales: [{ conductor_usuario: 'lgomez', conductor_nombre: 'Luis Gómez', conductor_otro: false }]
  }))
})

test('un propio inactivo en H360 muestra el motivo y la fecha, y deja registrar la salida', async () => {
  const inactivo = { ...SUGERENCIA, vehiculo: { id: 9, placa: 'ABC123', activo: false, inactivo_motivo: 'Desinfección vencida', inactivo_desde: '2026-11-28' } }
  porteria.get.mockImplementation(async (url) => {
    if (url.startsWith('/estado/placa/')) return { data: inactivo }
    if (url === '/catalogos/conductores') return { data: [{ usuario: 'jperez', nombre: 'Juan Pérez' }] }
    if (url === '/catalogos/motivos') return { data: MOTIVOS }
    return { data: [] }
  })
  porteria.post.mockResolvedValueOnce({ data: { id: 1, sentido: 'SALIDA', placa: 'ABC123' } })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  const aviso = w.get('[data-test=registro-inactivo]')
  expect(aviso.text()).toBe('Inactivo en H360: Desinfección vencida (desde 28/11/2026)')
  expect(aviso.attributes('role')).toBe('status')
  await llenarHastaConfirmar(w)
  await avanzar(w)
  expect(porteria.post).toHaveBeenCalledWith('/eventos', expect.objectContaining({ sentido: 'SALIDA', placa: 'ABC123' }))
})

test('un propio activo no muestra el aviso de inactivo', async () => {
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('abc123')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  expect(w.find('[data-test=registro-inactivo]').exists()).toBe(false)
})

test('un vehículo de proveedor de la flota de H360 se presenta como proveedor de asistencias, con su empresa y sin preguntar el tipo', async () => {
  const deH360 = {
    ...SUGERENCIA, placa: 'RKK688', tipo_vehiculo: 'PROVEEDOR_ASISTENCIA', vehiculo: null, sentido_sugerido: 'INGRESO',
    vehiculo_externo: { id: null, placa: 'RKK688', tipo: 'PROVEEDOR_ASISTENCIA', empresa: 'Transportes XYZ', descripcion: 'Great Wall Haval', origen: 'H360' }
  }
  porteria.get.mockImplementation(async (url) => {
    if (url.startsWith('/estado/placa/')) return { data: deH360 }
    return { data: [] }
  })
  const { w } = await montar()
  await w.get('[data-test=registro-placa]').setValue('rkk688')
  await w.get('[data-test=registro-consultar]').trigger('click')
  await flushPromises()
  expect(w.text()).toContain('Proveedor de asistencias · Transportes XYZ')
  expect(w.find('[data-test=registro-catalogo]').exists()).toBe(false)
  await avanzar(w)
  expect(w.find('[data-test=paso-tipo]').exists()).toBe(false)
})
