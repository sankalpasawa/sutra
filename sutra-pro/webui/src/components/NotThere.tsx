import type { ReactElement, ReactNode } from 'react'
import { LinkButton } from './ui/Button'
import { Failed, Nothing, Waiting } from './ui/States'

/** A page that holds only one thing: what is awaited, missing or broken. */
export const Whole = ({ children }: { children: ReactNode }): ReactElement => <div className="run-whole">{children}</div>

/** The page of a team or a project while it is read, when it could not be, and when there is none (`none` says so). */
export function NotThere({ read, none = 'There is no such project', onRetry }: { read: { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string }; none?: string; onRetry: () => void }): ReactElement {
  return (
    <Whole>
      {read.status === 'loading' ? (
        <Waiting rows={6} label="Loading the project…" />
      ) : read.status === 'missing' ? (
        <Nothing title={none} text="It may have been deleted, or the link is out of date.">
          <LinkButton to="/work">See all projects</LinkButton>
        </Nothing>
      ) : (
        <Failed title="This project could not be read" text={read.message} onRetry={onRetry} />
      )}
    </Whole>
  )
}
