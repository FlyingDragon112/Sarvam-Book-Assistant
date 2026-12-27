import { useEffect, useState, type ReactNode } from 'react'
import MisoSprite from './MisoSprite'
import './MisoNotebook.css'

const notebookTips = {
  Notes: { text: 'Jot down anything you want to remember.', pose: 'note-buddy' },
  Highlights: { text: 'Select any text to highlight it.', pose: 'highlight-buddy' },
  Words: { text: "Save a word and I'll keep it here.", pose: 'word-buddy' },
} as const

type NotebookTab = keyof typeof notebookTips

const dismissedTips = new Set<NotebookTab>()

function tipIsDismissed(tab: NotebookTab) {
  if (dismissedTips.has(tab)) return true
  try {
    return localStorage.getItem(`pageling:miso-tip:${tab}`) === 'dismissed'
  } catch {
    return false
  }
}

export default function MisoNotebook({ tab, hasItems, happy = false, children, footer }: {
  tab: NotebookTab
  hasItems: boolean
  happy?: boolean
  children?: ReactNode
  footer?: ReactNode
}) {
  const [showTip, setShowTip] = useState(() => !tipIsDismissed(tab))
  const tip = notebookTips[tab]

  useEffect(() => {
    if (!showTip) return
    function dismiss() {
      dismissedTips.add(tab)
      try {
        localStorage.setItem(`pageling:miso-tip:${tab}`, 'dismissed')
      } catch {
        // The tip stays dismissed for this session when storage is unavailable.
      }
      setShowTip(false)
    }

    document.addEventListener('click', dismiss, { capture: true, once: true })
    return () => document.removeEventListener('click', dismiss, true)
  }, [showTip, tab])

  const companion = (
    <>
      {showTip && <p className="miso-notebook-bubble">{tip.text}</p>}
      <MisoSprite size={128} pose={happy ? 'happy' : tip.pose} />
    </>
  )

  return (
    <div className="miso-notebook">
      <div className="miso-notebook-scroll">
        {hasItems ? children : <div className="miso-notebook-empty">{companion}</div>}
      </div>
      {hasItems && <div className="miso-notebook-perch">{companion}</div>}
      {footer && <div className="miso-notebook-footer">{footer}</div>}
    </div>
  )
}
