<script setup>
import { ref, computed, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import MarcoGuarda from '@/components/MarcoGuarda.vue'
import DialogoTexto from '@/components/DialogoTexto.vue'
import { useEventosStore } from '@/stores/eventos'
import { useAuthStore } from '@/stores/auth'
import { horaCorta, hoyLocal, fechaCorta } from '@/utils/fechas'
import { puedeEditar } from '@/utils/permisos'
import { referenciaLegible, motivoLegible } from '@/utils/referencia'
import { nombresConductores } from '@/utils/conductores'

const eventos = useEventosStore()
const auth = useAuthStore()
const toast = useToast()
const error = ref('')
const cargando = ref(true)
const procesando = ref(new Set())
const dialogo = ref(null) // { tipo: 'anular' | 'km', evento }
const cargandoMas = ref(false)
const desde = ref(hoyLocal())
const hasta = ref(hoyLocal())
// Lo consultado (no lo que está escrito en los campos todavía sin consultar).
const soloHoy = computed(() => eventos.desde === hoyLocal() && eventos.hasta === hoyLocal())
const cuando = (valor) => (soloHoy.value ? horaCorta(valor) : `${fechaCorta(hoyLocal(new Date(valor)))} ${horaCorta(valor)}`)

onMounted(cargar)

async function cargar() {
  error.value = ''
  if (!desde.value || !hasta.value) {
    error.value = 'Indica las dos fechas'
    return
  }
  if (desde.value > hasta.value) {
    error.value = 'La fecha inicial es posterior a la final'
    return
  }
  cargando.value = true
  try {
    await eventos.cargarRango(desde.value, hasta.value)
  } catch (e) {
    error.value = e.message
  } finally {
    cargando.value = false
  }
}

async function cargarMas() {
  error.value = ''
  cargandoMas.value = true
  try {
    await eventos.cargarMas()
  } catch (e) {
    error.value = e.message
  } finally {
    cargandoMas.value = false
  }
}

function abrir(tipo, evento) {
  if (procesando.value.has(evento.id)) return
  dialogo.value = { tipo, evento }
}

async function aceptar(valor) {
  const { tipo, evento } = dialogo.value
  dialogo.value = null
  if (procesando.value.has(evento.id)) return
  error.value = ''
  procesando.value = new Set(procesando.value).add(evento.id)
  try {
    if (tipo === 'anular') {
      await eventos.anular(evento.id, valor)
      toast.success(`Registro de ${evento.placa} anulado`)
    } else {
      await eventos.corregir(evento.id, { kilometraje: Number(valor) })
      toast.success(`Kilometraje de ${evento.placa} corregido`)
    }
  } catch (e) {
    const mensaje = e.motivo === 'SIN_CONEXION'
      ? 'Sin conexión: no se pudo confirmar. Revisa la lista antes de reintentar.'
      : e.message
    // 409 MODIFICADO/ANULADO o corte de red: los datos en pantalla pueden no ser los del servidor.
    if (e.status === 409 || e.motivo === 'SIN_CONEXION') await cargar()
    error.value = mensaje
  } finally {
    const resto = new Set(procesando.value)
    resto.delete(evento.id)
    procesando.value = resto
  }
}
</script>

<template>
  <MarcoGuarda titulo="Movimientos">
    <form class="tarjeta mb-3 grid grid-cols-2 gap-3 items-end" data-test="movimientos-filtro" @submit.prevent="cargar">
      <div>
        <label class="etiqueta" for="mov-desde">Desde</label>
        <input id="mov-desde" v-model="desde" type="date" class="campo" :max="hoyLocal()" data-test="movimientos-desde" />
      </div>
      <div>
        <label class="etiqueta" for="mov-hasta">Hasta</label>
        <input id="mov-hasta" v-model="hasta" type="date" class="campo" :max="hoyLocal()" data-test="movimientos-hasta" />
      </div>
      <button type="button" class="btn-primario col-span-2" :disabled="cargando" data-test="movimientos-consultar" @click="cargar">
        {{ cargando ? 'Consultando…' : 'Consultar' }}
      </button>
    </form>
    <p v-if="error" class="aviso-error mb-3" role="alert" data-test="movimientos-error">{{ error }}</p>
    <p v-if="cargando && !eventos.delDia.length" class="text-gray-600">Cargando…</p>
    <p v-else-if="!eventos.delDia.length && !error" class="text-gray-600">{{ soloHoy ? 'Sin movimientos hoy.' : 'Sin movimientos en esas fechas.' }}</p>
    <p v-if="eventos.total > eventos.delDia.length" class="text-gray-600 mb-3" data-test="movimientos-parcial">Mostrando {{ eventos.delDia.length }} de {{ eventos.total }}</p>
    <ul class="space-y-3">
      <li v-for="e in eventos.delDia" :key="e.id" class="tarjeta space-y-2" :class="e.anulado ? 'opacity-60' : ''" data-test="movimiento-fila">
        <div class="flex items-center justify-between gap-2">
          <p class="text-lg font-bold">
            {{ cuando(e.registrado_at) }} · {{ e.sentido === 'INGRESO' ? 'Ingreso' : 'Salida' }} · <span class="tracking-wider">{{ e.placa }}</span>
          </p>
          <span v-if="e.anulado" class="rounded-lg bg-gray-200 px-2 py-1 text-sm" data-test="movimiento-anulado">Anulado</span>
          <span v-else-if="e.inconsistente" class="rounded-lg bg-amber-100 text-amber-900 px-2 py-1 text-sm" data-test="movimiento-inconsistente">Inconsistente</span>
        </div>
        <p class="text-gray-700">{{ motivoLegible(e) }} · {{ nombresConductores(e) }}<template v-if="e.kilometraje !== null && e.kilometraje !== undefined"> · {{ e.kilometraje }} km</template></p>
        <p v-if="referenciaLegible(e)" class="text-gray-700 break-words" data-test="movimiento-referencia"><span class="font-semibold">Referencia:</span> {{ referenciaLegible(e) }}</p>
        <p v-if="e.observaciones" class="text-gray-700 whitespace-pre-line break-words" data-test="movimiento-observaciones"><span class="font-semibold">Observaciones:</span> {{ e.observaciones }}</p>
        <p v-if="e.anulado && e.anulado_motivo" class="text-gray-700 break-words" data-test="movimiento-anulado-motivo"><span class="font-semibold">Motivo de la anulación:</span> {{ e.anulado_motivo }}</p>
        <div v-if="puedeEditar(e, auth.usuario)" class="flex gap-2">
          <button v-if="e.tipo_vehiculo === 'PROPIO'" type="button" class="btn-secundario" data-test="movimiento-km" :disabled="procesando.has(e.id)" @click="abrir('km', e)">Corregir km</button>
          <button type="button" class="btn-peligro" data-test="movimiento-anular" :disabled="procesando.has(e.id)" @click="abrir('anular', e)">Anular</button>
        </div>
      </li>
    </ul>
    <button
      v-if="eventos.total > eventos.delDia.length && !eventos.sinMas" type="button" class="btn-secundario w-full mt-3"
      :disabled="cargandoMas" data-test="movimientos-mas" @click="cargarMas"
    >{{ cargandoMas ? 'Cargando…' : 'Cargar más' }}</button>
    <DialogoTexto
      v-if="dialogo"
      :titulo="dialogo.tipo === 'anular' ? `Anular registro de ${dialogo.evento.placa}` : `Kilometraje de ${dialogo.evento.placa}`"
      :etiqueta="dialogo.tipo === 'anular' ? 'Motivo de la anulación' : 'Kilometraje'"
      :valor-inicial="dialogo.tipo === 'km' ? (dialogo.evento.kilometraje ?? '') : ''"
      :numerico="dialogo.tipo === 'km'"
      @aceptar="aceptar" @cancelar="dialogo = null"
    />
  </MarcoGuarda>
</template>
