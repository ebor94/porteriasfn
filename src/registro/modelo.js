// Lógica del asistente de registro, sin dependencias de Vue: qué pasos se muestran, qué falta en cada uno y
// qué cuerpo se envía a POST /eventos. El servidor vuelve a validar todo.
import { normalizarPlaca } from '@/utils/placa'
import { horaCorta } from '@/utils/fechas'
import { destinoVacio, destinoDesde, errorDestino, asistenciasDe, asistenciasDeEvento } from '@/utils/referencia'
import { adicionalesDesde, adicionalesACuerpo, errorAdicionales } from '@/utils/conductores'

export const PASOS = ['placa', 'tipo', 'conductor', 'motivo', 'referencia', 'detalles', 'confirmar']

export function etiquetaDestino(d, nombreSede) {
  if (d.sedeId) return nombreSede(d.sedeId) || `Sede #${d.sedeId}`
  return d.otro ? String(d.texto ?? '').trim() : ''
}

export function estadoInicial(sentido = null) {
  return {
    sentido,
    // Fijado: viene de la ruta o lo tocó el guarda. Si no, es el sugerido de cada placa consultada.
    sentidoFijado: Boolean(sentido),
    placa: '',
    sugerencia: null,
    tipo: null,
    tipoConocido: false,
    conductor: { modo: 'ad', usuario: null, nombre: '', documento: '' },
    // Otros conductores del mismo vehículo (hasta 3), con la misma forma que el principal.
    adicionales: [],
    empresa: '',
    guardarEnCatalogo: false,
    motivoId: null,
    // Una de las opciones del motivo, si el motivo tiene (p. ej. Mascotas: incineración colectiva o cremación).
    opcion: null,
    referencia: { asistenciaId: null, exequiaId: null, texto: '', etiqueta: '' },
    // Solo para el motivo de traslado: una sede, u "otro" con el destino escrito.
    destino: destinoVacio(),
    kilometraje: '',
    observaciones: '',
    // Se fija al primer envío y se conserva en los reintentos de ese mismo registro.
    clave: null
  }
}

const etiquetaReferencia = (r) => (r ? [r.codigo, r.nombre_ser_querido].filter(Boolean).join(' · ') : '')

export function aplicarSugerencia(estado, s) {
  estado.sugerencia = s
  estado.placa = s.placa
  estado.tipo = s.tipo_vehiculo
  estado.tipoConocido = Boolean(s.tipo_vehiculo)
  if (!estado.sentidoFijado) estado.sentido = s.sentido_sugerido
  if (s.vehiculo_externo) estado.empresa = s.vehiculo_externo.empresa || ''

  const p = s.propuesta
  if (!p || estado.sentido !== s.sentido_sugerido) return
  if (p.motivo) estado.motivoId = p.motivo.id
  if (s.tipo_vehiculo === 'PROPIO') {
    const asistencias = asistenciasDeEvento(p)
    estado.referencia = {
      asistenciaId: p.asistencia_id ?? null,
      exequiaId: p.exequia_id ?? null,
      texto: p.referencia_texto || '',
      etiqueta: asistencias.length > 1 ? asistencias.map((a) => a.etiqueta).join('; ') : etiquetaReferencia(p.referencia),
      ...(asistencias.length > 1 ? { asistencias } : {})
    }
    estado.destino = destinoDesde(p.referencia)
    estado.conductor = p.conductor_otro
      ? { modo: 'otro', usuario: null, nombre: p.conductor_nombre || '', documento: '' }
      : { modo: 'ad', usuario: p.conductor_usuario || null, nombre: p.conductor_nombre || '', documento: '' }
    estado.adicionales = adicionalesDesde(p.conductores_adicionales, true)
  } else {
    if (p.empresa) estado.empresa = p.empresa
    estado.conductor = { modo: 'ad', usuario: null, nombre: p.conductor_nombre || '', documento: p.conductor_documento || '' }
    estado.adicionales = adicionalesDesde(p.conductores_adicionales, false)
  }
}

// Cambiar de motivo (o quedarse sin él) invalida la referencia elegida para el anterior.
export function elegirMotivo(estado, id) {
  if (estado.motivoId !== id) {
    estado.referencia = { asistenciaId: null, exequiaId: null, texto: '', etiqueta: '' }
    estado.destino = destinoVacio()
    estado.opcion = null
  }
  estado.motivoId = id
}

export const tieneOpciones = (motivo) => Boolean(motivo && Array.isArray(motivo.opciones) && motivo.opciones.length)

const pideReferencia = (motivo) => Boolean(motivo && motivo.tipo_referencia && motivo.tipo_referencia !== 'NINGUNA')

export function pasosPara(estado, motivo) {
  return PASOS.filter((paso) => {
    if (paso === 'tipo') return !estado.tipoConocido
    if (paso === 'referencia') return pideReferencia(motivo)
    return true
  })
}

const texto = (v) => String(v ?? '').trim()
const vacio = (v) => !texto(v)

// Igual que el servidor: sin asistencia vale solo si el motivo no la exige; con asistencia, el destino es obligatorio.
function validarTraslado(estado, motivo) {
  if (!asistenciasDe(estado.referencia).length) return motivo.referencia_obligatoria ? 'Elige la asistencia' : null
  return errorDestino(estado.destino)
}

export function validarPaso(paso, estado, motivo) {
  switch (paso) {
    case 'placa':
      if (!normalizarPlaca(estado.placa)) return 'Escribe la placa'
      if (!estado.sugerencia || normalizarPlaca(estado.placa) !== estado.sugerencia.placa) return 'Consulta la placa'
      if (!estado.sentido) return 'Elige si es ingreso o salida'
      return null
    case 'tipo':
      return estado.tipo ? null : 'Elige el tipo de vehículo'
    case 'conductor': {
      const c = estado.conductor
      if (estado.tipo !== 'PROPIO') {
        if (vacio(estado.empresa) || vacio(c.nombre) || vacio(c.documento)) return 'Escribe la empresa, el nombre y el documento del conductor'
        return errorAdicionales(estado.adicionales, { ...c, modo: 'proveedor' })
      }
      if (c.modo === 'otro') {
        if (vacio(c.nombre)) return 'Escribe el nombre del conductor'
      } else if (!c.usuario) {
        return 'Elige el conductor'
      }
      return errorAdicionales(estado.adicionales, c)
    }
    case 'motivo':
      if (!estado.motivoId) return 'Elige el motivo'
      return tieneOpciones(motivo) && !motivo.opciones.includes(estado.opcion) ? 'Elige una opción' : null
    case 'referencia': {
      if (motivo && motivo.tipo_referencia === 'TRASLADO') return validarTraslado(estado, motivo)
      if (!motivo || !motivo.referencia_obligatoria) return null
      const r = estado.referencia
      if (motivo.tipo_referencia === 'ASISTENCIA') return asistenciasDe(r).length ? null : 'Elige la asistencia'
      if (motivo.tipo_referencia === 'EXEQUIA') return r.exequiaId ? null : 'Elige la exequia'
      if (motivo.tipo_referencia === 'TEXTO') return vacio(r.texto) ? 'Escribe la referencia' : null
      return null
    }
    case 'detalles':
      if (estado.kilometraje === '') return null
      return /^\d{1,7}$/.test(String(estado.kilometraje)) && Number(estado.kilometraje) <= 5000000 ? null : 'Kilometraje inválido'
    default:
      return null
  }
}

export function construirCuerpo(estado, motivo, { forzar = false } = {}) {
  const cuerpo = { sentido: estado.sentido, placa: normalizarPlaca(estado.placa), motivo_id: estado.motivoId }
  if (!(estado.sugerencia && estado.sugerencia.vehiculo)) cuerpo.tipo_vehiculo = estado.tipo
  const c = estado.conductor
  if (estado.tipo === 'PROPIO') {
    if (c.modo === 'otro') {
      cuerpo.conductor_otro = true
      cuerpo.conductor_nombre = texto(c.nombre)
      if (!vacio(c.documento)) cuerpo.conductor_documento = texto(c.documento)
    } else {
      // El nombre viaja por si el AD no responde en el servidor (lo acepta con la lista incompleta).
      cuerpo.conductor_usuario = c.usuario
      cuerpo.conductor_nombre = texto(c.nombre)
    }
    if (estado.kilometraje !== '') cuerpo.kilometraje = Number(estado.kilometraje)
  } else {
    cuerpo.empresa = texto(estado.empresa)
    cuerpo.conductor_nombre = texto(c.nombre)
    cuerpo.conductor_documento = texto(c.documento)
    if (estado.guardarEnCatalogo && !(estado.sugerencia && estado.sugerencia.vehiculo_externo)) cuerpo.guardar_en_catalogo = true
  }
  if (tieneOpciones(motivo) && estado.opcion) cuerpo.opcion = estado.opcion
  if (estado.adicionales.length) cuerpo.conductores_adicionales = adicionalesACuerpo(estado.adicionales)
  const r = estado.referencia
  // Seres queridos (asistencia o traslado): uno va en asistencia_id; varios, en asistencia_ids.
  if (motivo && (motivo.tipo_referencia === 'ASISTENCIA' || motivo.tipo_referencia === 'TRASLADO')) {
    const ids = asistenciasDe(r).map((a) => a.id)
    if (ids.length > 1) cuerpo.asistencia_ids = ids
    else if (ids.length === 1) cuerpo.asistencia_id = ids[0]
  }
  if (motivo && motivo.tipo_referencia === 'EXEQUIA' && r.exequiaId) cuerpo.exequia_id = r.exequiaId
  if (motivo && motivo.tipo_referencia === 'TEXTO' && !vacio(r.texto)) cuerpo.referencia_texto = texto(r.texto)
  if (motivo && motivo.tipo_referencia === 'TRASLADO' && asistenciasDe(r).length) {
    if (estado.destino.sedeId) cuerpo.destino_sede_id = estado.destino.sedeId
    else if (estado.destino.otro && !vacio(estado.destino.texto)) cuerpo.destino_texto = texto(estado.destino.texto)
  }
  if (!vacio(estado.observaciones)) cuerpo.observaciones = texto(estado.observaciones)
  if (estado.clave) cuerpo.clave_cliente = estado.clave
  if (forzar) cuerpo.forzar = true
  return cuerpo
}

/** Texto bajo el mensaje del servidor en el diálogo de "registrar igual". */
export function detalleInconsistencia(e, nombreSede) {
  if (!e) return ''
  if (e.sin_historial) return 'Es el primer registro de esta placa en el sistema.'
  if (e.otra_sede) return `Figura dentro de la sede ${nombreSede(e.sede_id)}.`
  if (e.dentro) {
    const donde = e.sede_id ? ` de ${nombreSede(e.sede_id)}` : ''
    const desde = e.desde ? ` desde las ${horaCorta(e.desde)}` : ''
    return `Figura dentro${donde}${desde}.`
  }
  return 'Figura fuera.'
}
