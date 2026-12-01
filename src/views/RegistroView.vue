<script setup>
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { useToast } from 'vue-toastification'
import MarcoGuarda from '@/components/MarcoGuarda.vue'
import ListaBuscable from '@/components/ListaBuscable.vue'
import DialogoInconsistencia from '@/components/DialogoInconsistencia.vue'
import { useAuthStore } from '@/stores/auth'
import { confirmar } from '@/composables/confirmar'
import { useCatalogosStore } from '@/stores/catalogos'
import { useEstadoStore } from '@/stores/estado'
import { useEventosStore } from '@/stores/eventos'
import { normalizarPlaca } from '@/utils/placa'
import { nuevaClave } from '@/utils/clave'
import { esNavegacionDeHistorial } from '@/utils/rutas'
import { estadoInicial, aplicarSugerencia, elegirMotivo, pasosPara, validarPaso, construirCuerpo, detalleInconsistencia, etiquetaDestino, tieneOpciones } from '@/registro/modelo'
import { motivoLegible, alternarAsistencia, asistenciasDe } from '@/utils/referencia'
import { conductorVacio, MAX_ADICIONALES } from '@/utils/conductores'
import { fechaCorta } from '@/utils/fechas'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const auth = useAuthStore()
const catalogos = useCatalogosStore()
const estadoStore = useEstadoStore()
const eventos = useEventosStore()

const sentidoInicial = ['INGRESO', 'SALIDA'].includes(route.params.sentido) ? route.params.sentido : null
const estado = reactive(estadoInicial(sentidoInicial))
const indice = ref(0)
const error = ref('')
const enviando = ref(false)
let registrado = false
const motivos = ref([])
const inconsistencia = ref(null)

const motivo = computed(() => motivos.value.find((m) => m.id === estado.motivoId) || null)
const pasos = computed(() => pasosPara(estado, motivo.value))
const paso = computed(() => pasos.value[indice.value])
const esPropio = computed(() => estado.tipo === 'PROPIO')
const TIPOS = [{ valor: 'PROVEEDOR', texto: 'Proveedor' }, { valor: 'PROVEEDOR_ASISTENCIA', texto: 'Proveedor de asistencias' }]

const motivosError = ref('')
const motivosListos = ref(false)
const errorVisible = computed(() => error.value || (paso.value === 'motivo' ? motivosError.value : ''))
let peticionMotivos = 0
let peticionPlaca = 0

// Autocompletar: con 2+ caracteres y 300 ms sin escribir se ofrecen placas del catálogo de proveedores.
const proveedoresSugeridos = ref([])
let peticionProveedores = 0
let temporizadorProveedores = null

function descartarProveedores() {
  clearTimeout(temporizadorProveedores)
  peticionProveedores += 1
  proveedoresSugeridos.value = []
}

watch(() => estado.placa, (valor) => {
  descartarProveedores()
  const placa = normalizarPlaca(valor)
  if (placa.length < 2 || (estado.sugerencia && estado.sugerencia.placa === placa)) return
  const numero = peticionProveedores
  temporizadorProveedores = setTimeout(async () => {
    try {
      const lista = await catalogos.vehiculosExternos(placa)
      if (numero === peticionProveedores) proveedoresSugeridos.value = lista.slice(0, 5)
    } catch {
      // Es una ayuda: si falla, el guarda escribe la placa completa.
    }
  }, 300)
}, { flush: 'sync' })

onBeforeUnmount(descartarProveedores)

function usarProveedor(v) {
  estado.placa = v.placa
  consultarPlaca()
}

async function cargarMotivos() {
  const numero = ++peticionMotivos
  const { tipo, sentido } = estado
  motivosError.value = ''
  motivosListos.value = false
  if (!tipo || !sentido) {
    motivos.value = []
    return
  }
  try {
    const lista = await catalogos.motivos(tipo, sentido)
    if (numero !== peticionMotivos) return
    motivos.value = lista
    motivosListos.value = true
    if (error.value && error.value === motivosError.value) error.value = ''
    // El motivo propuesto por la salida abierta puede no aplicar al nuevo sentido.
    if (estado.motivoId && !lista.some((m) => m.id === estado.motivoId)) elegirMotivo(estado, null)
  } catch (e) {
    if (numero !== peticionMotivos) return
    motivos.value = []
    motivosError.value = e.message
    error.value = e.message
  }
}

watch(() => [estado.tipo, estado.sentido], cargarMotivos)

// Si cambian los pasos (p. ej. el motivo ya no pide referencia), el índice no puede quedar fuera.
watch(pasos, (lista) => {
  if (indice.value > lista.length - 1) indice.value = lista.length - 1
})

onMounted(async () => {
  auth.cargarSedes().catch(() => {})
  if (typeof route.query.placa === 'string' && route.query.placa) {
    estado.placa = route.query.placa
    await consultarPlaca()
  }
})

async function consultarPlaca() {
  descartarProveedores()
  error.value = ''
  const placa = normalizarPlaca(estado.placa)
  if (!placa) {
    error.value = 'Escribe la placa'
    return
  }
  const numero = ++peticionPlaca
  try {
    // Solo el sentido fijado se conserva; el sugerido se renueva con la nueva placa.
    const sentido = estado.sentidoFijado ? estado.sentido : null
    Object.assign(estado, estadoInicial(sentido), { placa })
    // Asignar la placa arma el autocompletar; mientras dura la consulta no debe ofrecer nada.
    descartarProveedores()
    const sugerencia = await estadoStore.sugerir(placa)
    if (numero !== peticionPlaca) return
    aplicarSugerencia(estado, sugerencia)
    descartarProveedores()
  } catch (e) {
    if (numero !== peticionPlaca) return
    descartarProveedores()
    error.value = e.message
  }
}

function fijarSentido(s) {
  estado.sentido = s
  estado.sentidoFijado = true
}

function siguiente() {
  const falta = validarPaso(paso.value, estado, motivo.value)
  if (falta) {
    error.value = falta
    return
  }
  error.value = ''
  if (paso.value === 'confirmar') return enviar(false)
  indice.value += 1
}

function atras() {
  error.value = ''
  if (indice.value > 0) indice.value -= 1
  else router.back()
}

async function enviar(forzar) {
  enviando.value = true
  error.value = ''
  if (!estado.clave) estado.clave = nuevaClave()
  try {
    const ev = await eventos.registrar(construirCuerpo(estado, motivo.value, { forzar }))
    toast.success(`${ev.sentido === 'INGRESO' ? 'Ingreso' : 'Salida'} de ${ev.placa} ${ev.sentido === 'INGRESO' ? 'registrado' : 'registrada'}`)
    registrado = true
    router.replace('/inicio')
  } catch (e) {
    if (e.status === 409 && e.motivo === 'SENTIDO_INCOHERENTE') {
      inconsistencia.value = { mensaje: e.message, detalle: detalleInconsistencia(e.errors && e.errors.estado, auth.nombreSede) }
    } else if (e.motivo === 'SIN_CONEXION') {
      error.value = 'Sin conexión: no se pudo confirmar el registro. Revisa los movimientos antes de reintentar.'
    } else {
      error.value = e.message
    }
  } finally {
    enviando.value = false
  }
}

// Un "atrás" de historial retrocede un paso del asistente; una navegación explícita (enlaces, push) sale,
// con confirmación si hay placa escrita.
onBeforeRouteLeave((to) => {
  if (registrado || !auth.token) return true
  if (enviando.value) return false
  if (indice.value > 0 && esNavegacionDeHistorial(to)) {
    error.value = ''
    indice.value -= 1
    return false
  }
  return !normalizarPlaca(estado.placa) || confirmar('¿Salir sin registrar?', { aceptar: 'Salir', peligro: true })
})

function registrarIgual(observacion) {
  estado.observaciones = observacion
  inconsistencia.value = null
  enviar(true)
}

const buscarConductor = async (q) => {
  const lista = await catalogos.conductores()
  const t = q.toLowerCase()
  const tiene = (x) => String(x ?? '').toLowerCase().includes(t)
  return t ? lista.filter((c) => tiene(c.nombre) || tiene(c.usuario)) : lista
}
function elegirConductor(c) {
  estado.conductor = { modo: 'ad', usuario: c.usuario, nombre: c.nombre, documento: '' }
}
function usarOtro() {
  estado.conductor = { modo: 'otro', usuario: null, nombre: '', documento: '' }
}
const buscarAsistencia = (q) => catalogos.asistencias(q || undefined)
const buscarAsistenciaTraslado = (q) => catalogos.asistencias(q || undefined, 'TRASLADO')
function elegirDestinoSede(id) {
  estado.destino = { sedeId: id, otro: false, texto: '' }
}
function elegirDestinoOtro() {
  estado.destino = { sedeId: null, otro: true, texto: estado.destino.otro ? estado.destino.texto : '' }
}
const destino = computed(() => etiquetaDestino(estado.destino, auth.nombreSede))
// Las sedes del destino: ya vienen del login; si no, se piden una vez al entrar al paso.
watch(() => motivo.value && motivo.value.tipo_referencia === 'TRASLADO', (traslado) => {
  if (traslado) auth.cargarSedes().catch(() => {})
}, { immediate: true })
const buscarExequia = (q) => catalogos.exequias({ q: q || undefined, placa: estado.placa })
// Seres queridos: se pueden elegir varios; tocar uno ya elegido lo quita.
function elegirAsistencia(a) {
  estado.referencia = alternarAsistencia(estado.referencia, a)
}
function elegirAsistenciaTraslado(a) {
  estado.referencia = { asistenciaId: a.id, exequiaId: null, texto: '', etiqueta: `${a.codigo} · ${a.nombre_ser_querido}` }
}
function elegirAdicionalDeLista(a, c) {
  Object.assign(a, { modo: 'ad', usuario: c.usuario, nombre: c.nombre, documento: '' })
}
const nombresConfirmar = computed(() => [estado.conductor.nombre || estado.conductor.usuario, ...estado.adicionales.map((a) => a.nombre)].filter(Boolean).join(', '))
// Si cambia el tipo de vehículo, los adicionales que ya había no sirven (propio y proveedor se piden distinto).
watch(() => estado.tipo, (nuevo, anterior) => {
  if (anterior && nuevo !== anterior) estado.adicionales = []
})
function elegirExequia(x) {
  estado.referencia = { asistenciaId: null, exequiaId: x.id, texto: '', etiqueta: `${x.asistencia_codigo} · ${x.nombre_ser_querido}` }
}
const etiquetaExequia = (x) => `${x.es_de_la_placa ? '★ ' : ''}${x.tipo || 'Exequia'} ${x.fecha}${x.hora ? ` ${x.hora}` : ''} · ${x.nombre_ser_querido}${x.lugar ? ` · ${x.lugar}` : ''}`
</script>

<template>
  <MarcoGuarda :titulo="estado.sentido === 'INGRESO' ? 'Registrar ingreso' : estado.sentido === 'SALIDA' ? 'Registrar salida' : 'Registrar'">
    <div class="space-y-4">
      <section v-if="paso === 'placa'" class="space-y-3" data-test="paso-placa">
        <label class="etiqueta" for="placa">Placa</label>
        <div class="flex gap-2">
          <input id="placa" v-model="estado.placa" class="campo uppercase text-2xl tracking-widest" maxlength="20" autocapitalize="characters" data-test="registro-placa" @keyup.enter="consultarPlaca" />
          <button type="button" class="btn-secundario" data-test="registro-consultar" @click="consultarPlaca">Consultar</button>
        </div>
        <ul v-if="proveedoresSugeridos.length" class="tarjeta divide-y p-0" data-test="registro-proveedores">
          <li v-for="v in proveedoresSugeridos" :key="v.id">
            <button type="button" class="w-full text-left px-4 min-h-tactil text-lg" data-test="registro-proveedor" @click="usarProveedor(v)">
              <span class="font-bold tracking-wider">{{ v.placa }}</span> · {{ v.empresa }}
            </button>
          </li>
        </ul>
        <div v-if="estado.sugerencia" class="tarjeta space-y-2">
          <p class="text-xl font-bold">{{ estado.sugerencia.placa }}</p>
          <p v-if="estado.sugerencia.vehiculo">Vehículo de la empresa · {{ estado.sugerencia.vehiculo.marca }} {{ estado.sugerencia.vehiculo.modelo }}</p>
          <!-- Solo informa: un propio inactivo en H360 (p. ej. desinfección vencida) se registra igual. -->
          <p
            v-if="estado.sugerencia.vehiculo && estado.sugerencia.vehiculo.activo === false"
            class="rounded-xl bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 font-semibold" role="status" data-test="registro-inactivo"
          >Inactivo en H360: {{ estado.sugerencia.vehiculo.inactivo_motivo || 'sin motivo registrado' }}{{ estado.sugerencia.vehiculo.inactivo_desde ? ` (desde ${fechaCorta(estado.sugerencia.vehiculo.inactivo_desde)})` : '' }}</p>
          <p v-else-if="estado.sugerencia.vehiculo_externo">
            {{ estado.sugerencia.vehiculo_externo.origen === 'H360' ? 'Proveedor de asistencias' : 'Proveedor' }} · {{ estado.sugerencia.vehiculo_externo.empresa }}
          </p>
          <p v-else>Placa nueva</p>
          <p v-if="estado.sugerencia.estado" class="text-gray-700">
            {{ estado.sugerencia.estado.dentro ? 'Figura dentro' : 'Figura fuera' }}{{ estado.sugerencia.estado.sede_id ? ` · ${auth.nombreSede(estado.sugerencia.estado.sede_id)}` : '' }}
          </p>
          <div class="grid grid-cols-2 gap-3 pt-2">
            <button
              v-for="s in ['INGRESO', 'SALIDA']" :key="s" type="button" class="btn border-2"
              :class="estado.sentido === s ? 'bg-primary-700 text-white border-primary-700' : 'bg-white border-gray-300'"
              :aria-pressed="String(estado.sentido === s)" :data-test="`registro-sentido-${s}`" @click="fijarSentido(s)"
            >{{ s === 'INGRESO' ? 'Ingreso' : 'Salida' }}</button>
          </div>
        </div>
      </section>

      <section v-else-if="paso === 'tipo'" class="space-y-3" data-test="paso-tipo">
        <p class="etiqueta">¿Qué tipo de vehículo es?</p>
        <button
          v-for="t in TIPOS" :key="t.valor" type="button" class="btn btn-grande w-full border-2"
          :class="estado.tipo === t.valor ? 'bg-primary-700 text-white border-primary-700' : 'bg-white border-gray-300'"
          :aria-pressed="String(estado.tipo === t.valor)" :data-test="`registro-tipo-${t.valor}`" @click="estado.tipo = t.valor"
        >{{ t.texto }}</button>
      </section>

      <section v-else-if="paso === 'conductor'" class="space-y-3" data-test="paso-conductor">
        <template v-if="esPropio">
          <p class="etiqueta">Conductor</p>
          <template v-if="estado.conductor.modo === 'ad'">
            <ListaBuscable
              :buscar="buscarConductor" :etiqueta="(c) => c.nombre" :clave="(c) => c.usuario"
              :seleccionado="estado.conductor.usuario" placeholder="Buscar conductor" inmediata @elegir="elegirConductor"
            />
            <button type="button" class="btn-secundario w-full" data-test="registro-conductor-otro" @click="usarOtro">Otro (no está en la lista)</button>
          </template>
          <template v-else>
            <input v-model="estado.conductor.nombre" class="campo" maxlength="150" placeholder="Nombre del conductor" data-test="registro-conductor-nombre" />
            <button type="button" class="btn-secundario w-full" @click="estado.conductor = { modo: 'ad', usuario: null, nombre: '', documento: '' }">Elegir de la lista</button>
          </template>
        </template>
        <template v-else>
          <div><label class="etiqueta" for="empresa">Empresa</label><input id="empresa" v-model="estado.empresa" class="campo" maxlength="150" data-test="registro-empresa" /></div>
          <div><label class="etiqueta" for="cnombre">Nombre del conductor</label><input id="cnombre" v-model="estado.conductor.nombre" class="campo" maxlength="150" data-test="registro-conductor-nombre" /></div>
          <div><label class="etiqueta" for="cdoc">Documento del conductor</label><input id="cdoc" v-model="estado.conductor.documento" class="campo" maxlength="30" inputmode="numeric" data-test="registro-conductor-documento" /></div>
          <label v-if="!estado.sugerencia || !estado.sugerencia.vehiculo_externo" class="flex items-center gap-3 min-h-tactil">
            <input v-model="estado.guardarEnCatalogo" type="checkbox" class="w-6 h-6" data-test="registro-catalogo" />
            Guardar esta placa para la próxima vez
          </label>
        </template>
        <div v-for="(a, i) in estado.adicionales" :key="i" class="tarjeta space-y-2" :data-test="`registro-adicional-${i}`">
          <div class="flex items-center justify-between gap-3">
            <p class="etiqueta">Conductor {{ i + 2 }}</p>
            <button type="button" class="btn-secundario" :data-test="`registro-adicional-quitar-${i}`" @click="estado.adicionales.splice(i, 1)">Quitar</button>
          </div>
          <template v-if="a.modo === 'ad'">
            <ListaBuscable
              :buscar="buscarConductor" :etiqueta="(c) => c.nombre" :clave="(c) => c.usuario"
              :seleccionado="a.usuario" placeholder="Buscar conductor" inmediata @elegir="(c) => elegirAdicionalDeLista(a, c)"
            />
            <button type="button" class="btn-secundario w-full" :data-test="`registro-adicional-otro-${i}`" @click="Object.assign(a, { modo: 'otro', usuario: null, nombre: '' })">Otro (no está en la lista)</button>
          </template>
          <template v-else>
            <input v-model="a.nombre" class="campo" maxlength="150" placeholder="Nombre del conductor" :data-test="`registro-adicional-nombre-${i}`" />
            <input v-if="a.modo === 'proveedor'" v-model="a.documento" class="campo" maxlength="30" inputmode="numeric" placeholder="Documento del conductor" :data-test="`registro-adicional-documento-${i}`" />
            <button v-if="a.modo === 'otro'" type="button" class="btn-secundario w-full" @click="Object.assign(a, { modo: 'ad', usuario: null, nombre: '' })">Elegir de la lista</button>
          </template>
        </div>
        <button
          v-if="estado.adicionales.length < MAX_ADICIONALES" type="button" class="btn-secundario w-full" data-test="registro-agregar-conductor"
          @click="estado.adicionales.push(conductorVacio(esPropio))"
        >Agregar otro conductor</button>
      </section>

      <section v-else-if="paso === 'motivo'" class="space-y-3" data-test="paso-motivo">
        <p class="etiqueta">Motivo</p>
        <button
          v-for="m in motivos" :key="m.id" type="button" class="btn w-full justify-start border-2"
          :class="estado.motivoId === m.id ? 'bg-primary-700 text-white border-primary-700' : 'bg-white border-gray-300'"
          :aria-pressed="String(estado.motivoId === m.id)" :data-test="`registro-motivo-${m.id}`" @click="elegirMotivo(estado, m.id)"
        >{{ m.nombre }}</button>
        <template v-if="tieneOpciones(motivo)">
          <p class="etiqueta">{{ motivo.nombre }}: elige una opción</p>
          <div class="grid grid-cols-2 gap-3">
            <button
              v-for="(o, i) in motivo.opciones" :key="o" type="button" class="btn border-2"
              :class="estado.opcion === o ? 'bg-primary-700 text-white border-primary-700' : 'bg-white border-gray-300'"
              :aria-pressed="String(estado.opcion === o)" :data-test="`registro-opcion-${i}`" @click="estado.opcion = o"
            >{{ o }}</button>
          </div>
        </template>
        <p v-if="motivosListos && !motivos.length" class="tarjeta" data-test="registro-sin-motivos">No hay motivos para este vehículo y sentido. Avisa al administrador.</p>
        <button v-if="motivosError" type="button" class="btn-secundario w-full" data-test="registro-motivos-reintentar" @click="cargarMotivos">Reintentar</button>
      </section>

      <section v-else-if="paso === 'referencia'" class="space-y-3" data-test="paso-referencia">
        <p v-if="estado.referencia.etiqueta && motivo.tipo_referencia !== 'ASISTENCIA'" class="tarjeta">Elegida: {{ estado.referencia.etiqueta }}</p>
        <template v-if="motivo.tipo_referencia === 'ASISTENCIA'">
          <ul v-if="asistenciasDe(estado.referencia).length" class="tarjeta space-y-2" data-test="registro-asistencias-elegidas">
            <li v-for="a in asistenciasDe(estado.referencia)" :key="a.id" class="flex items-center justify-between gap-3">
              <span>{{ a.etiqueta }}</span>
              <button type="button" class="btn-secundario" :data-test="`registro-asistencia-quitar-${a.id}`" @click="elegirAsistencia(a)">Quitar</button>
            </li>
          </ul>
          <p class="etiqueta">Asistencias (puedes elegir uno o más seres queridos)</p>
          <ListaBuscable
            :buscar="buscarAsistencia" :etiqueta="(a) => `${asistenciasDe(estado.referencia).some((x) => x.id === a.id) ? '✓ ' : ''}${a.codigo} · ${a.nombre_ser_querido}`" :clave="(a) => a.id"
            placeholder="Código, ser querido o contrato" inmediata @elegir="elegirAsistencia"
          />
        </template>
        <template v-else-if="motivo.tipo_referencia === 'EXEQUIA'">
          <p class="etiqueta">Exequia</p>
          <ListaBuscable
            :buscar="buscarExequia" :etiqueta="etiquetaExequia" :clave="(x) => x.id"
            :seleccionado="estado.referencia.exequiaId" placeholder="Código o ser querido" inmediata @elegir="elegirExequia"
          />
        </template>
        <template v-else-if="motivo.tipo_referencia === 'TRASLADO'">
          <p class="etiqueta">Asistencia (encofrado, encuentro o velación)</p>
          <ListaBuscable
            :buscar="buscarAsistenciaTraslado" :etiqueta="(a) => `${a.codigo} · ${a.nombre_ser_querido}`" :clave="(a) => a.id"
            :seleccionado="estado.referencia.asistenciaId" placeholder="Código, ser querido o contrato" inmediata @elegir="elegirAsistenciaTraslado"
          />
          <p class="etiqueta pt-2">Destino</p>
          <div class="grid grid-cols-2 gap-2" data-test="registro-destinos">
            <button
              v-for="s in auth.sedes" :key="s.id" type="button" class="btn border-2"
              :class="estado.destino.sedeId === s.id ? 'bg-primary-700 text-white border-primary-700' : 'bg-white border-gray-300'"
              :aria-pressed="String(estado.destino.sedeId === s.id)" :data-test="`registro-destino-sede-${s.id}`" @click="elegirDestinoSede(s.id)"
            >{{ s.nombre }}</button>
            <button
              type="button" class="btn border-2"
              :class="estado.destino.otro ? 'bg-primary-700 text-white border-primary-700' : 'bg-white border-gray-300'"
              :aria-pressed="String(estado.destino.otro)" data-test="registro-destino-otro" @click="elegirDestinoOtro"
            >Otro</button>
          </div>
          <div v-if="estado.destino.otro">
            <label class="etiqueta" for="destinotexto">¿A dónde va?</label>
            <input id="destinotexto" v-model="estado.destino.texto" class="campo" maxlength="150" data-test="registro-destino-texto" />
          </div>
        </template>
        <template v-else>
          <label class="etiqueta" for="reftexto">Referencia</label>
          <input id="reftexto" v-model="estado.referencia.texto" class="campo" maxlength="255" data-test="registro-referencia-texto" />
        </template>
      </section>

      <section v-else-if="paso === 'detalles'" class="space-y-3" data-test="paso-detalles">
        <div v-if="esPropio">
          <label class="etiqueta" for="km">Kilometraje (opcional)</label>
          <input id="km" v-model="estado.kilometraje" class="campo" inputmode="numeric" data-test="registro-km" />
        </div>
        <div>
          <label class="etiqueta" for="obs">Observaciones (opcional)</label>
          <textarea id="obs" v-model="estado.observaciones" rows="3" class="campo py-2" maxlength="500" data-test="registro-observaciones" />
        </div>
      </section>

      <section v-else-if="paso === 'confirmar'" class="tarjeta space-y-1" data-test="paso-confirmar">
        <p class="text-xl font-bold">{{ estado.sentido === 'INGRESO' ? 'Ingreso' : 'Salida' }} · {{ estado.placa }}</p>
        <p>{{ estado.adicionales.length ? 'Conductores' : 'Conductor' }}: {{ nombresConfirmar }}</p>
        <p v-if="!esPropio">Empresa: {{ estado.empresa }}</p>
        <p>Motivo: {{ motivo ? motivoLegible({ motivo, opcion: tieneOpciones(motivo) ? estado.opcion : null }) : '' }}</p>
        <p v-if="motivo && motivo.tipo_referencia !== 'NINGUNA' && (estado.referencia.etiqueta || estado.referencia.texto)">Referencia: {{ estado.referencia.etiqueta || estado.referencia.texto }}</p>
        <p v-if="motivo && motivo.tipo_referencia === 'TRASLADO' && destino">Destino: {{ destino }}</p>
        <p v-if="estado.kilometraje">Kilometraje: {{ estado.kilometraje }}</p>
        <p v-if="estado.observaciones">Observaciones: {{ estado.observaciones }}</p>
      </section>

      <p v-if="errorVisible" class="aviso-error" role="alert" data-test="registro-error">{{ errorVisible }}</p>

      <div class="grid grid-cols-2 gap-3 pt-2">
        <button type="button" class="btn-secundario" data-test="registro-atras" :disabled="enviando" @click="atras">Atrás</button>
        <button type="button" class="btn-primario" :disabled="enviando" data-test="registro-siguiente" @click="siguiente">
          {{ paso === 'confirmar' ? (enviando ? 'Registrando…' : 'Registrar') : 'Siguiente' }}
        </button>
      </div>
    </div>

    <DialogoInconsistencia
      v-if="inconsistencia" :mensaje="inconsistencia.mensaje" :detalle="inconsistencia.detalle" :observacion-inicial="estado.observaciones"
      @registrar-igual="registrarIgual" @cancelar="inconsistencia = null"
    />
  </MarcoGuarda>
</template>
