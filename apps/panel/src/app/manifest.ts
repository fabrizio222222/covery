import type { MetadataRoute } from 'next';

/**
 * Manifest del panel. Permite instalarlo en la pantalla de inicio, que en
 * iPhone/iPad es requisito para recibir avisos (Web Push en Safari 16.4+).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'COVERY · Panel de comercios',
    short_name: 'COVERY',
    description: 'Pedidos, productos y avisos de tu comercio en COVERY.',
    start_url: '/merchant',
    scope: '/',
    display: 'standalone',
    background_color: '#F0FDF4',
    theme_color: '#14532D',
    lang: 'es-AR',
  };
}
