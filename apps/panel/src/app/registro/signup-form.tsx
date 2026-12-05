'use client';

import { useState } from 'react';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/browser';

const signUpSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  // Mismo criterio que supabase/config.jsonc (10+ caracteres, mayúscula, minúscula y número).
  password: z
    .string()
    .min(10)
    .max(128)
    .regex(/[a-z]/)
    .regex(/[A-Z]/)
    .regex(/[0-9]/),
});

export function SignUpForm() {
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage(null);
    const form = new FormData(e.currentTarget);
    const parsed = signUpSchema.safeParse({
      fullName: form.get('fullName'),
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      setMessage({
        kind: 'error',
        text: 'Revisá los datos. La contraseña necesita 10 caracteres o más, con mayúscula, minúscula y número.',
      });
      return;
    }

    setPending(true);
    const { error } = await createClient().auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        // Solo el nombre visible: el rol lo decide la base (siempre "client").
        data: { full_name: parsed.data.fullName },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/solicitud`,
      },
    });
    setPending(false);

    if (error) {
      const text =
        error.status === 429
          ? 'Demasiados intentos. Probá de nuevo en unos minutos.'
          : error.code === 'weak_password'
            ? 'La contraseña es demasiado débil o aparece en filtraciones conocidas. Elegí otra.'
            : 'No pudimos crear la cuenta. Revisá los datos y probá de nuevo.';
      setMessage({ kind: 'error', text });
      return;
    }
    // Con confirmación de email activa, Supabase responde igual si el email ya
    // existe: el mensaje no revela qué cuentas están registradas.
    setMessage({ kind: 'ok', text: 'Te enviamos un email para confirmar la cuenta. Revisá tu bandeja de entrada.' });
  }

  return (
    <form className="form" onSubmit={onSubmit}>
      <label>
        Nombre y apellido
        <input name="fullName" required maxLength={100} autoComplete="name" />
      </label>
      <label>
        Email
        <input name="email" type="email" required maxLength={254} autoComplete="email" />
      </label>
      <label>
        Contraseña
        <input name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Creando…' : 'Crear cuenta'}
      </button>
      {message && (
        <p role="status" className={`msg msg-${message.kind}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}
