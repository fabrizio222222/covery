import type { ReactNode } from 'react';
import { Nav } from '@/components/nav';
import { requireRole } from '@/lib/session';

export default async function MerchantLayout({ children }: { children: ReactNode }) {
  const session = await requireRole(['merchant']);
  return (
    // Paleta verde bosque del panel de comercios (ver globals.css).
    <div className="merchant-theme">
      <Nav
        title="Comercio"
        userName={session.fullName}
        links={[
          { href: '/merchant', label: 'Pedidos' },
          { href: '/merchant/productos', label: 'Productos' },
          { href: '/merchant/comercio', label: 'Mi comercio' },
        ]}
      />
      <main>{children}</main>
    </div>
  );
}
