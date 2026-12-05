import Link from 'next/link';
import { SignUpForm } from './signup-form';

export default function SignUpPage() {
  return (
    <main className="narrow">
      <div className="card">
        <h1>Crear cuenta</h1>
        <p className="muted">
          Después de confirmar tu email vas a poder enviar la solicitud para dar de alta tu comercio. Un administrador la
          revisa antes de habilitarlo.
        </p>
        <SignUpForm />
        <p className="muted">
          ¿Ya tenés cuenta? <Link href="/login">Ingresá</Link>
        </p>
      </div>
    </main>
  );
}
