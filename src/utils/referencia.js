// Referencia de un movimiento en una línea: la foto de la asistencia o exequia que guardó el servidor
// al registrar (referencia), o el texto que escribió el guarda (referencia_texto).
const unir = (partes) => partes.filter(Boolean).join(' · ')

export function referenciaLegible(e) {
  const r = e.referencia
  if (r && r.tipo === 'ASISTENCIA') return `Asistencia ${unir([r.codigo, r.nombre_ser_querido])}`
  if (r && r.tipo === 'EXEQUIA') {
    return `Exequia ${unir([r.codigo, r.nombre_ser_querido, r.tipo_exequia, [r.fecha, r.hora].filter(Boolean).join(' ')])}`
  }
  return (e.referencia_texto || '').trim()
}
