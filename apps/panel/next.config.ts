import type { NextConfig } from 'next';

/**
 * Cabeceras de seguridad estáticas. La Content-Security-Policy, que necesita
 * un nonce por solicitud, se arma en src/proxy.ts.
 */
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@covery/shared'],
  experimental: {
    serverActions: {
      // Por defecto 1 MB. El formulario de logo + portada puede llevar dos
      // imágenes de hasta 2 MB (MEDIA_MAX_BYTES) más el overhead multipart.
      bodySizeLimit: '5mb',
    },
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // Service Worker de avisos: siempre la última versión y CSP estricta propia.
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
