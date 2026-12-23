import { useParams, useLocation } from 'react-router-dom'
import { lazy } from 'react'
import type { Kind } from '../documents'

const Editor = lazy(() => import('../components/Editor'))
const Office = lazy(() => import('../components/Office'))

export default function DocumentPage({ kind }: { kind: Kind }) {
  const { id = '' } = useParams()
  const { hash } = useLocation()
  const key = kind + id + hash
  return kind === 'document' ? (
    <Editor key={key} roomId={id} />
  ) : (
    <Office key={key} roomId={id} kind={kind} />
  )
}
