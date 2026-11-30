'use client'

// The dimmed "Save" of a form that has not changed from its last save (BR-31b, CN-86, B82). A form
// gives a key of what its fields show, as typed; "Save" is dimmed while that key is the one of the
// last save, also right after saving, and lights up when a field changes, until the field shows
// its old text again ("45000" where "45.000" was saved is a change, and saves 45,000 as AC202).
// After a successful Save the form passes `markSaved` the key of what it sent (as the server
// answered it), not of what the fields show then: something typed while saving stays a change.
// A form with nothing saved yet passes `saved: false`: its Save stays lit, so tapping it shows the
// messages of the empty fields. A form showing a message (`showsError`, for example a photo that
// could not be uploaded, AC211) keeps Save lit too, so it can be tapped again (PR #80, CN-76).
import { useState } from 'react'

export function useUnchanged(key: string, saved = true, showsError = false): { unchanged: boolean; markSaved: (savedKey: string) => void } {
  const [base, setBase] = useState<string | null>(saved ? key : null)
  return { unchanged: !showsError && key === base, markSaved: setBase }
}
