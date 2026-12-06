import { fireEvent, screen } from '@testing-library/react'

/** The where chip, the way a person drives it: open the menu on the chip, then take "A folder I already have". Test-only. */
export function chooseOwnFolder(): void {
  fireEvent.click(screen.getByRole('button', { name: /Change where it is saved|Choose a different folder/ }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: /A folder I already have/ }))
}

/** The button beside a folder of the owner's own that goes back to Sutra's folder. */
export function useSutraFolder(): void {
  fireEvent.click(screen.getByRole('button', { name: "Use Sutra's folder instead" }))
}
