// Referencia de un movimiento en una línea: la foto de la asistencia o exequia que guardó el servidor
// al registrar (referencia), o el texto que escribió el guarda (referencia_texto).
const unir = (partes) => partes.filter(Boolean).join(' · ')

export function referenciaLegible(e) {
  const r = e.referencia
  if (r && r.tipo === 'ASISTENCIA') return `Asistencia ${unir([r.codigo, r.nombre_ser_querido])}`
  if (r && r.tipo === 'EXEQUIA') {
    return `Exequia ${unir([r.codigo, r.nombre_ser_querido, r.tipo_exequia, [r.fecha, r.hora].filter(Boolean).join(' ')])}`
  }
  if (r && r.tipo === 'TRASLADO') {
    const base = `Traslado ${unir([r.codigo, r.nombre_ser_querido])}`
    return r.destino ? `${base} → ${r.destino}` : base
  }
  return (e.referencia_texto || '').trim()
}

export const destinoVacio = () => ({ sedeId: null, otro: false, texto: '' })

/** Destino guardado en el snapshot de un traslado, como lo editan los formularios: una sede u "otro" escrito. */
export function destinoDesde(ref) {
  if (!ref || ref.tipo !== 'TRASLADO') return destinoVacio()
  if (ref.destino_sede_id) return { sedeId: ref.destino_sede_id, otro: false, texto: '' }
  return ref.destino ? { sedeId: null, otro: true, texto: ref.destino } : destinoVacio()
}

/** Error del destino de un traslado ya con asistencia, o null. */
export function errorDestino(d) {
  if (d.sedeId) return null
  if (!d.otro) return 'Elige el destino'
  return String(d.texto ?? '').trim() ? null : 'Escribe el destino'
}

/** Nombre del motivo de un movimiento con la opción elegida, si la tiene: "Mascotas (Cremación)". */
export function motivoLegible(e) {
  const nombre = e.motivo ? e.motivo.nombre : ''
  return nombre && e.opcion ? `${nombre} (${e.opcion})` : nombre
}
