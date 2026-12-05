import { redirect } from 'next/navigation';
import { safeNextPath } from '@/lib/format';
import { getSession } from '@/lib/session';
import { MfaForm } from './mfa-form';

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.aal === 'aal2') redirect(safeNextPath((await searchParams).next));

  return (
    <main className="narrow">
      <div className="card">
        <h1>Verificación en dos pasos</h1>
        <p className="muted">
          {session.role === 'admin'
            ? 'Las cuentas de administración requieren un código de una app autenticadora (Google Authenticator, Authy, 1Password, etc.).'
            : 'Ingresá el código de tu app autenticadora.'}
        </p>
        <MfaForm next={safeNextPath((await searchParams).next)} />
      </div>
    </main>
  );
}
