import { destinoDesde, errorDestino, asistenciasDe, asistenciasDeEvento } from '@/utils/referencia'
import { adicionalesDesde, adicionalesACuerpo, errorAdicionales } from '@/utils/conductores'

// Corrección completa de un evento por el admin, sin Vue. El servidor vuelve a validar todo; esto evita
// enviar cuerpos que sabe que va a rechazar y arma el conductor y la referencia como los espera.
const texto = (v) => {
  const t = String(v ?? '').trim()
  return t === '' ? null : t
}
const etiquetaReferencia = (r) => (r ? [r.codigo, r.nombre_ser_querido].filter(Boolean).join(' · ') : '')

export function formularioCorreccion(e) {
  const propio = e.tipo_vehiculo === 'PROPIO'
  const asistencias = asistenciasDeEvento(e)
  const referencia = { asistenciaId: e.asistencia_id ?? null, exequiaId: e.exequia_id ?? null, texto: e.referencia_texto || '', etiqueta: etiquetaReferencia(e.referencia) }
  if (asistencias.length > 1) Object.assign(referencia, { etiqueta: asistencias.map((a) => a.etiqueta).join('; '), asistencias })
  return {
    motivoId: e.motivo_id,
    referencia,
    destino: destinoDesde(e.referencia),
    opcion: e.opcion ?? null,
    adicionales: adicionalesDesde(e.conductores_adicionales, propio),
    conductor: {
      modo: propio ? (e.conductor_otro ? 'otro' : 'ad') : 'proveedor',
      usuario: propio && !e.conductor_otro ? e.conductor_usuario : null,
      nombre: e.conductor_nombre || '',
      documento: e.conductor_documento || ''
    },
    empresa: e.empresa || '',
    kilometraje: e.kilometraje === null || e.kilometraje === undefined ? '' : String(e.kilometraje),
    observaciones: e.observaciones || ''
  }
}

function principalDe(f, e) {
  const c = f.conductor
  if (e.tipo_vehiculo !== 'PROPIO') {
    return { conductor_otro: false, conductor_usuario: null, conductor_nombre: texto(c.nombre), conductor_documento: texto(c.documento), empresa: texto(f.empresa) }
  }
  if (c.modo === 'otro') {
    return { conductor_otro: true, conductor_usuario: null, conductor_nombre: texto(c.nombre), conductor_documento: texto(c.documento), empresa: null }
  }
  return { conductor_otro: false, conductor_usuario: c.usuario, conductor_nombre: texto(c.nombre), conductor_documento: null, empresa: null }
}

// Con cualquier cambio de conductores viaja todo el bloque: el principal y la lista completa de adicionales.
const conductorDe = (f, e) => ({ ...principalDe(f, e), conductores_adicionales: adicionalesACuerpo(f.adicionales || []) })

const conductorActual = (e) => ({
  conductor_otro: Boolean(e.conductor_otro),
  conductor_usuario: e.conductor_usuario ?? null,
  conductor_nombre: e.conductor_nombre ?? null,
  conductor_documento: e.conductor_documento ?? null,
  empresa: e.empresa ?? null,
  conductores_adicionales: adicionalesACuerpo(adicionalesDesde(e.conductores_adicionales, e.tipo_vehiculo === 'PROPIO'))
})

const conOpciones = (m) => Boolean(m && Array.isArray(m.opciones) && m.opciones.length)

const destinoACuerpo = (d) => ({
  destino_sede_id: d.sedeId || null,
  destino_texto: !d.sedeId && d.otro ? texto(d.texto) : null
})

// Bloque de referencia a enviar, o null si no cambió. El servidor conserva la referencia del evento sin
// volver a resolverla cuando no llega ningún campo de referencia, así que solo se valida si viaja.
function referenciaACambiar(f, e, motivo) {
  const r = f.referencia
  const tipoRef = motivo ? motivo.tipo_referencia : 'NINGUNA'
  const conAsistencia = tipoRef === 'ASISTENCIA' || tipoRef === 'TRASLADO'
  // Seres queridos: el detalle elige una sola; asistencia_ids queda para un evento antiguo con la lista guardada.
  const idsNuevos = tipoRef === 'ASISTENCIA' ? asistenciasDe(r).map((a) => a.id) : []
  const idsActuales = tipoRef === 'ASISTENCIA' ? asistenciasDeEvento(e).map((a) => a.id) : []
  const referencia = {
    motivo_id: f.motivoId,
    asistencia_id: tipoRef === 'ASISTENCIA' ? idsNuevos[0] ?? null : conAsistencia ? r.asistenciaId : null,
    ...(idsNuevos.length > 1 ? { asistencia_ids: idsNuevos } : {}),
    exequia_id: tipoRef === 'EXEQUIA' ? r.exequiaId : null,
    referencia_texto: tipoRef === 'TEXTO' ? texto(r.texto) : null,
    ...(tipoRef === 'TRASLADO' ? destinoACuerpo(f.destino) : {}),
    ...(conOpciones(motivo) ? { opcion: f.opcion ?? null } : {})
  }
  const refActual = {
    motivo_id: e.motivo_id,
    asistencia_id: conAsistencia ? e.asistencia_id ?? null : null,
    ...(idsActuales.length > 1 ? { asistencia_ids: idsActuales } : {}),
    exequia_id: tipoRef === 'EXEQUIA' ? e.exequia_id ?? null : null,
    referencia_texto: tipoRef === 'TEXTO' ? e.referencia_texto ?? null : null,
    ...(tipoRef === 'TRASLADO' ? destinoACuerpo(destinoDesde(e.referencia)) : {}),
    ...(conOpciones(motivo) ? { opcion: e.opcion ?? null } : {})
  }
  return JSON.stringify(referencia) !== JSON.stringify(refActual) ? referencia : null
}

export function validarCorreccion(f, e, motivo) {
  if (!f.motivoId || !motivo) return 'Elige el motivo'
  const r = f.referencia
  if (motivo.referencia_obligatoria && referenciaACambiar(f, e, motivo)) {
    if (motivo.tipo_referencia === 'ASISTENCIA' && !asistenciasDe(r).length) return 'Selecciona la asistencia'
    if (motivo.tipo_referencia === 'TRASLADO' && !r.asistenciaId) return 'Selecciona la asistencia'
    if (motivo.tipo_referencia === 'EXEQUIA' && !r.exequiaId) return 'Selecciona la exequia'
    if (motivo.tipo_referencia === 'TEXTO' && !texto(r.texto)) return 'Escribe la referencia'
  }
  if (motivo.tipo_referencia === 'TRASLADO' && r.asistenciaId && referenciaACambiar(f, e, motivo)) {
    const errorDeDestino = errorDestino(f.destino)
    if (errorDeDestino) return errorDeDestino
  }
  if (conOpciones(motivo) && referenciaACambiar(f, e, motivo) && !motivo.opciones.includes(f.opcion)) return 'Elige una opción'
  const c = f.conductor
  if (e.tipo_vehiculo !== 'PROPIO') {
    if (!texto(f.empresa) || !texto(c.nombre) || !texto(c.documento)) return 'Escribe la empresa, el nombre y el documento del conductor'
  } else if (c.modo === 'otro') {
    if (!texto(c.nombre)) return 'Escribe el nombre del conductor'
  } else if (!c.usuario) {
    return 'Selecciona el conductor'
  }
  const errorDeAdicionales = errorAdicionales(f.adicionales || [], e.tipo_vehiculo === 'PROPIO' ? c : { ...c, modo: 'proveedor' })
  if (errorDeAdicionales) return errorDeAdicionales
  if (f.kilometraje.trim() !== '' && !(/^\d{1,7}$/.test(f.kilometraje.trim()) && Number(f.kilometraje) <= 5000000)) return 'Kilometraje inválido'
  if (e.inconsistente && !texto(f.observaciones)) return 'El registro forzado necesita una observación'
  return null
}

export function cambiosCorreccion(f, e, motivo) {
  const cambios = {}
  const referencia = referenciaACambiar(f, e, motivo)
  if (referencia) Object.assign(cambios, referencia)

  const conductor = conductorDe(f, e)
  if (JSON.stringify(conductor) !== JSON.stringify(conductorActual(e))) Object.assign(cambios, conductor)

  if (e.tipo_vehiculo === 'PROPIO') {
    const km = f.kilometraje.trim() === '' ? null : Number(f.kilometraje)
    if (km !== (e.kilometraje ?? null)) cambios.kilometraje = km
  }
  const obs = texto(f.observaciones)
  if (obs !== (e.observaciones ?? null)) cambios.observaciones = obs
  return Object.keys(cambios).length ? cambios : null
}
