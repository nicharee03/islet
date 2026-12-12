import { api } from '../../shared/api/client'

/** Moves an Item to a Stage. Returns the moved Item, or undefined if the move failed. */
export async function moveItem(item: number, stage: number) {
  try {
    const { data } = await api.POST('/api/items/{id}/move/', {
      params: { path: { id: item } },
      body: { stage },
    })
    return data
  } catch {
    return undefined
  }
}
