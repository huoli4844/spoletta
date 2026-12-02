// A key pressed while an input method is composing belongs to that input
// method. Some browsers report 229 even for the key ending composition.
export function composing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229
}
