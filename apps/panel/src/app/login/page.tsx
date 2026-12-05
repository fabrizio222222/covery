import Link from 'next/link';
import { safeNextPath } from '@/lib/format';
import { LoginForm } from './login-form';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <main className="narrow">
      <div className="card">
        <h1>Ingresar al panel</h1>
        {error === 'link' && <p className="msg msg-error">El enlace no es válido o venció. Ingresá de nuevo.</p>}
        <LoginForm next={safeNextPath(next)} />
        <p className="muted">
          ¿Tenés un comercio y no tenés cuenta? <Link href="/registro">Registrate</Link>
        </p>
      </div>
    </main>
  );
}
