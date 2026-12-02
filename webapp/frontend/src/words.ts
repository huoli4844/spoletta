import { uiText } from './i18n.ts'
import type { LinkRole } from './api'

// OPM's words, said plainly. Where the UI names a link's role or a kind of
// flow it says what it does first and OPM's term after, such as "uses
// (instrument)", so a newcomer reads what it does and someone who knows OPM
// knows it; a kind of flow keeps its name, with what it is after, such as
// "procedure (reused flow)". docs/FLOWS.md's glossary lists them all. OPL,
// the API and the setup file keep OPM's words as they are.

// How an input link's process takes its object: the picker's label, the
// short word a link shows, and what it means.
export const ROLE_WORDS: Record<LinkRole, { label: string; short: string; title: string }> = {
  '': { label: uiText('takes'), short: uiText('takes'), title: uiText('Takes the object and leaves it for other processes') },
  instrument: {
    label: uiText('uses (instrument)'),
    short: uiText('uses'),
    title: uiText('Uses the object as a reference, without changing it: an instrument link, in OPM'),
  },
  consumption: {
    label: uiText('uses up (consumption)'),
    short: uiText('uses up'),
    title: uiText('Uses the object up: once taken, it is gone. A consumption link, in OPM'),
  },
}

// When a link from a state runs its process.
export const EVENT_WORDS = {
  label: uiText('when it enters (event)'),
  title: uiText('The process runs when the object enters the state: an event, in OPM'),
}

export const CONDITION_WORDS = {
  label: uiText('only if in it (condition)'),
  title: uiText('The process runs only if the object is in the state once it is ready, and is skipped otherwise: a condition, in OPM'),
}

// The kinds of flow other flows reuse, one and many, and what they are
// after a list's name.
export const PROCEDURE_WORDS = { one: uiText('Procedure (reused flow)'), many: uiText('Procedures (reused flows)'), gloss: uiText('reused flows') }
export const STRUCT_WORDS = { one: uiText('Struct (reused object)'), many: uiText('Structs (reused objects)'), gloss: uiText('reused objects') }
