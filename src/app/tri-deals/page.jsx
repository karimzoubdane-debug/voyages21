import TriClient from './TriClient'

// Page interne, protégée par mot de passe, reliée à aucune navigation et jamais indexée.
export const metadata = {
  title: 'Tri des deals — Voyages21',
  robots: { index: false, follow: false },
}

export default function TriDealsPage() {
  return <TriClient />
}
