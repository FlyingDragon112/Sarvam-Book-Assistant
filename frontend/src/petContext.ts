import { createContext, useContext } from 'react'

export const readingPets = {
  miso: { name: 'Miso' },
  fluffy: { name: 'Fluffy' },
} as const

export type PetId = keyof typeof readingPets

// Order matches the rows in both wearable sprite sheets.
export const petAccessories = [
  { id: 'glasses', name: 'Reading glasses', condition: 'Finish 3 books', goal: 3, metric: 'books' },
  { id: 'hat', name: 'Santa hat', condition: 'Reach a 3-day best streak', goal: 3, metric: 'streak' },
  { id: 'blanket', name: 'Cosy blanket', condition: 'Reach a 7-day best streak', goal: 7, metric: 'streak' },
] as const

export type PetAccessory = typeof petAccessories[number]['id']
export type PetOutfits = Record<PetId, PetAccessory[]>

export const PetContext = createContext<{
  petId: PetId
  selectPet: (id: PetId) => void
  outfits: PetOutfits
  toggleAccessory: (id: PetAccessory) => void
}>({
  petId: 'miso',
  selectPet: () => {},
  outfits: { miso: [], fluffy: [] },
  toggleAccessory: () => {},
})

export function useReadingPet() {
  const context = useContext(PetContext)
  return { ...context, pet: readingPets[context.petId] }
}
