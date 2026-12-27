# Reusing Miso

Use the shared component wherever the mascot is needed:

```tsx
import MisoSprite from './MisoSprite'

<MisoSprite />
<MisoSprite pose="listening" size={96} />
<MisoSprite pose="celebrating" size={128} />
<MisoSprite pose="reading" trackCursor={false} />
<MisoSprite reactToHover={false} />
```

The default is a 128px reading cat with cursor tracking and hover reactions enabled. Existing Miso
placements in the library, chat, and notebook use the same behavior. The happy
and celebrating poses preserve their closed-eye expressions instead of drawing
tracking eyes over them. Eye positions are configured per pose and scale with
the component size.

Hovering over Miso gives her a short, silent giggle animation and pink cheeks.
The giggle plays once on entry with a cooldown rather than looping while the
pointer stays over her. Moving away restores the requested pose. Hover bounds
scale with her size and exclude the sprite's transparent outer margins. The
reaction preserves click-through behavior and uses the same shared pointer
listener as eye tracking. Set `reactToHover={false}` to disable only this reaction.

Pages control placement using a wrapper or the optional `className` prop. They
should not add cursor listeners, draw pupils, or override sprite frames. An
optional `label` supplies a custom accessible description.

- `misoConfig.ts`: shared defaults, pose frames, eye geometry, and gaze limits.
- `misoPointer.ts`: a single shared pointer listener and animation-frame update,
  with reduced-motion preferences, touch handling, and automatic cleanup.
- `useMisoBehavior.ts`: applies gaze relative to each avatar's own location.
- `../MisoSprite.tsx` and `../MisoSprite.css`: reusable rendering and animations.

Cursor movement updates CSS properties without rerendering the React tree.
Resizing and scrolling recalculate gaze, and hidden or unmounted avatars do not
leave behind their own global listeners. All motion respects reduced-motion
preferences. No provider or page-specific initialization is required.
