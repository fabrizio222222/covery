'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';

type Step =
  | { kind: 'loading' }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string }
  | { kind: 'verify'; factorId: string }
  | { kind: 'failed' };

/**
 * Alta (si no hay factor verificado) o verificación de TOTP. Al verificar,
 * la sesión pasa a aal2, que es lo que la base exige para permisos de admin.
 */
export function MfaForm({ next }: { next: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) return setStep({ kind: 'failed' });

      const verified = data.totp.find((f) => f.status === 'verified');
      if (verified) return setStep({ kind: 'verify', factorId: verified.id });

      // Limpiar altas a medio terminar antes de crear una nueva.
      for (const f of data.all.filter((f) => f.factor_type === 'totp' && f.status === 'unverified')) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'COVERY panel',
      });
      if (enrollError || !enrolled) return setStep({ kind: 'failed' });
      setStep({ kind: 'enroll', factorId: enrolled.id, qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
    })();
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step.kind !== 'enroll' && step.kind !== 'verify') return;
    const code = String(new FormData(e.currentTarget).get('code') ?? '').replace(/\s/g, '');
    if (!/^[0-9]{6}$/.test(code)) {
      setError('El código tiene 6 dígitos.');
      return;
    }
    setPending(true);
    setError(null);
    const { error: verifyError } = await createClient().auth.mfa.challengeAndVerify({ factorId: step.factorId, code });
    setPending(false);
    if (verifyError) {
      setError(verifyError.status === 429 ? 'Demasiados intentos. Esperá unos minutos.' : 'Código incorrecto o vencido.');
      return;
    }
    router.replace(next);
    router.refresh();
  }

  if (step.kind === 'loading') return <p className="muted">Cargando…</p>;
  if (step.kind === 'failed') return <p className="msg msg-error">No pudimos iniciar la verificación. Recargá la página.</p>;

  return (
    <form className="form" onSubmit={onSubmit}>
      {step.kind === 'enroll' && (
        <>
          <p>1. Escaneá este código con tu app autenticadora:</p>
          <img className="qr" src={step.qr} alt="Código QR para configurar la app autenticadora" />
          <p className="muted">
            ¿No podés escanear? Ingresá esta clave: <code>{step.secret}</code>
          </p>
          <p>2. Ingresá el código de 6 dígitos que muestra la app:</p>
        </>
      )}
      <label>
        Código
        <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required />
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Verificando…' : 'Verificar'}
      </button>
      {error && (
        <p role="alert" className="msg msg-error">
          {error}
        </p>
      )}
    </form>
  );
}
