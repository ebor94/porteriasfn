import { defineStore } from 'pinia'
import { porteria } from '@/services/api'
import { hoyLocal } from '@/utils/fechas'

export const useEventosStore = defineStore('eventos', {
  // delDia: los movimientos del rango consultado (por defecto, hoy).
  state: () => ({ delDia: [], total: 0, pagina: 1, desde: null, hasta: null, sinMas: false }),
  actions: {
    async registrar(cuerpo) {
      return (await porteria.post('/eventos', cuerpo)).data
    },
    cargarDelDia(hoy = hoyLocal()) {
      return this.cargarRango(hoy, hoy)
    },
    // Primera página (50) del rango, siempre de la sede del guarda (lo limita el servidor).
    async cargarRango(desde, hasta) {
      const { data } = await porteria.get('/eventos', { params: { desde, hasta } })
      this.desde = desde
      this.hasta = hasta
      this.delDia = data.items
      this.total = data.total
      this.pagina = data.pagina ?? 1
      this.sinMas = false
    },
    // Si entraron registros nuevos mientras tanto, la página siguiente puede repetir filas: se omiten.
    async cargarMas() {
      const { data } = await porteria.get('/eventos', { params: { desde: this.desde, hasta: this.hasta, pagina: this.pagina + 1 } })
      const vistos = new Set(this.delDia.map((e) => e.id))
      const nuevos = data.items.filter((e) => !vistos.has(e.id))
      this.delDia.push(...nuevos)
      this.sinMas = !nuevos.length
      this.total = data.total
      this.pagina = data.pagina ?? this.pagina + 1
    },
    async corregir(id, cambios) {
      const { data } = await porteria.patch(`/eventos/${id}`, cambios)
      this.reemplazar(data)
      return data
    },
    async anular(id, motivo) {
      const { data } = await porteria.post(`/eventos/${id}/anular`, { motivo })
      this.reemplazar(data)
      return data
    },
    reemplazar(evento) {
      const i = this.delDia.findIndex((e) => e.id === evento.id)
      if (i >= 0) this.delDia.splice(i, 1, evento)
    }
  }
})
