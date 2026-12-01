// Conductores adicionales de un registro (además del principal), sin Vue. Los usan el registro y la corrección.
// En el formulario cada uno es { modo: 'ad' | 'otro' | 'proveedor', usuario, nombre, documento }.
const texto = (v) => String(v ?? '').trim()

export const MAX_ADICIONALES = 3

export const conductorVacio = (propio) => ({ modo: propio ? 'ad' : 'proveedor', usuario: null, nombre: '', documento: '' })

/** Lo guardado en el evento (conductores_adicionales) como lo edita el formulario. */
export function adicionalesDesde(lista, propio) {
  return (lista || []).map((c) => ({
    modo: !propio ? 'proveedor' : c.conductor_otro ? 'otro' : 'ad',
    usuario: propio && !c.conductor_otro ? c.conductor_usuario ?? null : null,
    nombre: c.conductor_nombre || '',
    documento: c.conductor_documento || ''
  }))
}

export function adicionalesACuerpo(lista) {
  return lista.map((c) => {
    if (c.modo === 'ad') return { conductor_usuario: c.usuario, conductor_nombre: texto(c.nombre), conductor_otro: false }
    if (c.modo === 'otro') {
      const cuerpo = { conductor_otro: true, conductor_nombre: texto(c.nombre) }
      if (texto(c.documento)) cuerpo.conductor_documento = texto(c.documento)
      return cuerpo
    }
    return { conductor_nombre: texto(c.nombre), conductor_documento: texto(c.documento) }
  })
}

const clave = (c) => (c.modo === 'ad' && c.usuario ? `u:${c.usuario}`
  : texto(c.documento) ? `d:${texto(c.documento)}` : `n:${texto(c.nombre).toLocaleLowerCase('es')}`)

/** Igual que el servidor: cada adicional completo y ninguno repetido (tampoco con el principal). */
export function errorAdicionales(lista, principal) {
  for (const c of lista) {
    if (c.modo === 'ad' && !c.usuario) return 'Elige el conductor adicional o quítalo'
    if (c.modo === 'otro' && !texto(c.nombre)) return 'Escribe el nombre del conductor adicional'
    if (c.modo === 'proveedor' && (!texto(c.nombre) || !texto(c.documento))) return 'Escribe el nombre y el documento de cada conductor'
  }
  const claves = [principal, ...lista].map(clave)
  return new Set(claves).size !== claves.length ? 'Un conductor está repetido' : null
}

/** "Juan Pérez, Ana Ruiz": el principal y los adicionales de un evento. */
export function nombresConductores(e) {
  return [e.conductor_nombre, ...(e.conductores_adicionales || []).map((c) => c.conductor_nombre)].filter(Boolean).join(', ')
}
