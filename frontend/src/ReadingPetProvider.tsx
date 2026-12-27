import { useState, type ReactNode } from 'react'
import { petAccessories, PetContext, type PetAccessory, type PetId, type PetOutfits } from './petContext'

function loadPet(key: string): PetId {
  try {
    return localStorage.getItem(key) === 'fluffy' ? 'fluffy' : 'miso'
  } catch {
    return 'miso'
  }
}

function loadOutfits(key: string): PetOutfits {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    const readOutfit = (pet: PetId) => petAccessories
      .filter(({ id }) => Array.isArray(saved?.[pet]) && saved[pet].includes(id))
      .map(({ id }) => id)
    return { miso: readOutfit('miso'), fluffy: readOutfit('fluffy') }
  } catch {
    return { miso: [], fluffy: [] }
  }
}

export default function ReadingPetProvider({ owner, children }: { owner: string; children: ReactNode }) {
  const storageKey = `pageling:profile:pet:${owner}`
  const outfitKey = `pageling:profile:pet-outfits:${owner}`
  const [petId, setPetId] = useState(() => loadPet(storageKey))
  const [outfits, setOutfits] = useState(() => loadOutfits(outfitKey))

  function selectPet(id: PetId) {
    localStorage.setItem(storageKey, id)
    setPetId(id)
  }

  function toggleAccessory(id: PetAccessory) {
    const outfit = outfits[petId]
    const updated = { ...outfits, [petId]: outfit.includes(id) ? outfit.filter((item) => item !== id) : [...outfit, id] }
    localStorage.setItem(outfitKey, JSON.stringify(updated))
    setOutfits(updated)
  }

  return <PetContext.Provider value={{ petId, selectPet, outfits, toggleAccessory }}>{children}</PetContext.Provider>
}
