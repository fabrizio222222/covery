import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'COVERY · Panel',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Leer el nonce que genera src/proxy.ts vuelve dinámicas todas las páginas.
  // Es necesario: una página estática no recibe el nonce y la CSP bloquearía
  // sus scripts. Next aplica el nonce a sus propios <script> automáticamente.
  await headers();
  return (
    <html lang="es-AR">
      <body>{children}</body>
    </html>
  );
}
