'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/browser';

/**
 * El login se hace desde el navegador para que Supabase Auth aplique sus
 * límites por IP real del usuario (y el CAPTCHA, cuando se active).
 */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(e.currentTarget);
    const supabase = createClient();

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: String(form.get('email') ?? '').trim(),
      password: String(form.get('password') ?? ''),
    });

    if (signInError) {
      setPending(false);
      // Mensaje genérico: no revelar si el email existe.
      setError(
        signInError.status === 429
          ? 'Demasiados intentos. Probá de nuevo en unos minutos.'
          : 'Email o contraseña incorrectos, o el email todavía no fue confirmado.',
      );
      return;
    }

    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const target = aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2' ? `/mfa?next=${encodeURIComponent(next)}` : next;
    router.replace(target);
    router.refresh();
  }

  return (
    <form className="form" onSubmit={onSubmit}>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required maxLength={254} />
      </label>
      <label>
        Contraseña
        <input name="password" type="password" autoComplete="current-password" required maxLength={128} />
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Ingresando…' : 'Ingresar'}
      </button>
      {error && (
        <p role="alert" className="msg msg-error">
          {error}
        </p>
      )}
    </form>
  );
}
