import type { ReactNode } from 'react';
import { Nav } from '@/components/nav';
import { requireRole } from '@/lib/session';

/** Exige rol admin y MFA verificado en esta sesión (aal2). */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireRole(['admin']);
  return (
    <>
      <Nav
        title="Administración"
        userName={session.fullName}
        links={[
          { href: '/admin', label: 'Resumen' },
          { href: '/admin/comercios', label: 'Comercios' },
          { href: '/admin/repartidores', label: 'Repartidores' },
          { href: '/admin/pedidos', label: 'Pedidos' },
          { href: '/admin/zonas', label: 'Zonas' },
        ]}
      />
      <main>{children}</main>
    </>
  );
}
