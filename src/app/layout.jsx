import './globals.css'
import SiteChrome from '@/components/SiteChrome'
import ScrollToTop from '@/components/ScrollToTop'
import Script from 'next/script'

export const metadata = {
  metadataBase: new URL('https://www.voyages21.com'),
  title: 'Voyages21 — Agence de voyages à Marrakech depuis 2000',
  description: 'Agence de voyages à Marrakech depuis 2000 : voyages à l’étranger, Omra, Hajj et voyages sur mesure au Maroc.',
  keywords: 'agence de voyages Marrakech, voyages à l’étranger, Omra Maroc, Hajj Maroc, circuits Maroc',
  // Canonique relative : chaque page se déclare elle-même (./ = l'adresse de la page).
  // Avec '/', toutes les pages (mice, marhaba, partenaires, contact…) se déclaraient
  // copies de l'accueil et Google ne les indexait pas — relevé de l'audit 212 (07/10/2026),
  // vérifié en ligne le 08/11/2026.
  alternates: { canonical: './' },
  openGraph: {
    title: 'Voyages21 — Agence de voyages à Marrakech',
    description: 'Voyages à l’étranger, Omra, Hajj et voyages sur mesure au Maroc.',
    siteName: 'Voyages21',
    locale: 'fr_FR',
    type: 'website',
    images: [
      {
        url: '/logo-voyages21.png',
        width: 512,
        height: 512,
        alt: 'Voyages21 — Agence de voyages à Marrakech',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Voyages21 — Agence de voyages à Marrakech',
    description: 'Voyages à l’étranger, Omra, Hajj et voyages sur mesure au Maroc.',
    images: ['/logo-voyages21.png'],
  },
}

// Données structurées Schema.org : identité de l'agence pour le Knowledge Graph Google.
const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'TravelAgency',
  name: 'Voyages21',
  description: 'Agence de voyages à Marrakech depuis 2000 : voyages à l’étranger, Omra, Hajj et voyages sur mesure au Maroc.',
  url: 'https://www.voyages21.com',
  logo: 'https://www.voyages21.com/logo-voyages21.png',
  image: 'https://www.voyages21.com/logo-voyages21.png',
  foundingDate: '2000',
  founder: { '@type': 'Person', name: 'Karim Zoubdane' },
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Marrakech',
    addressCountry: 'MA',
  },
  areaServed: { '@type': 'Country', name: 'Maroc' },
  knowsLanguage: ['fr', 'en', 'de', 'es'],
}

export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <head>
        {/* Cookieyes — Banniere RGPD obligatoire (visiteurs europeens) */}
        {/* IMPORTANT : remplacer VOTRE_CLE_COOKIEYES par votre ID apres inscription sur cookieyes.com */}
        <Script
          id="cookieyes"
          src="https://cdn-cookieyes.com/client_data/VOTRE_CLE_COOKIEYES/script.js"
          strategy="afterInteractive"
        />
      </head>
      <body>
        {/* Donnees structurees Schema.org — identite de l'agence */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        <SiteChrome>{children}</SiteChrome>

        {/* Scroll to top */}
        <ScrollToTop />
      </body>
    </html>
  )
}
