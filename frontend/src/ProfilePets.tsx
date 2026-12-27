import { useState } from 'react'
import MisoSprite from './MisoSprite'
import pingu from './assets/pingu-profile.png'
import { petAccessories, readingPets, useReadingPet, type PetId } from './petContext'
import './ProfilePets.css'

const petIds = Object.keys(readingPets) as PetId[]

export default function ProfilePets({ finishedBooks, bestStreak }: { finishedBooks: number; bestStreak: number }) {
  const { petId, pet, selectPet, outfits, toggleAccessory } = useReadingPet()
  const [error, setError] = useState('')

  function saveChoice(save: () => void) {
    try {
      save()
      setError('')
    } catch {
      setError('Couldn’t save your pet preferences in this browser.')
    }
  }

  return (
    <section className="library-card profile-panel profile-pets" aria-labelledby="profile-pets">
      <div>
        <header className="profile-section-heading"><h2 id="profile-pets">My pets</h2></header>
        <div className="profile-pet-options">
          {petIds.map((id) => (
            <button key={id} className="profile-pet-option" type="button" data-pet={id}
              aria-pressed={id === petId} onClick={() => { if (id !== petId) saveChoice(() => selectPet(id)) }}>
              <span className="profile-pet-portrait" aria-hidden="true">
                <MisoSprite pet={id} pose="librarian" size={96} trackCursor={false} reactToHover={false} />
              </span>
              <strong>{readingPets[id].name}</strong>
              <span>Free</span>
            </button>
          ))}
          <article className="profile-pet-option profile-pet-locked" aria-label="Pingu">
            <span className="profile-pet-portrait" aria-hidden="true">
              <img src={pingu} alt="" width={96} height={96} />
            </span>
            <strong>Pingu</strong>
            <span>Locked until you make progress</span>
          </article>
        </div>
        {error && <p className="feedback feedback-error" role="alert">{error}</p>}
      </div>
      <div className="profile-pet-accessories">
        <h3>Accessories for {pet.name}</h3>
        <ul>
          {petAccessories.map(({ id, name, condition, goal, metric }, index) => {
            const value = metric === 'books' ? finishedBooks : bestStreak
            const equipped = outfits[petId].includes(id)
            const unlocked = value >= goal
            return (
              <li key={id}>
                <span className={`profile-pet-item profile-pet-item-${index}`} aria-hidden="true" />
                <div>
                  <strong>{name}</strong>
                  <small>{condition}</small>
                </div>
                {unlocked || equipped
                  ? <button type="button" className="profile-pet-equip" aria-label={`Wear ${name.toLowerCase()}`}
                      aria-pressed={equipped} onClick={() => saveChoice(() => toggleAccessory(id))}>
                      {equipped ? 'Equipped' : 'Equip'}
                    </button>
                  : <span className="profile-pet-unlock">{value}/{goal} · Locked</span>}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
