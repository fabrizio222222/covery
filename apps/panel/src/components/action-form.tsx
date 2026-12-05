'use client';

import { type ReactNode, useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { ActionResult } from '@/lib/actions';

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

/**
 * Formulario que ejecuta una Server Action y muestra su resultado.
 * Los mensajes vienen siempre del catálogo de errores (nunca texto interno).
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  variant = 'primary',
  className,
  confirmText,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel: string;
  variant?: 'primary' | 'secondary' | 'danger';
  className?: string;
  /** Si se indica, pide confirmación antes de enviar. */
  confirmText?: string;
}) {
  const [state, formAction] = useActionState(action, { status: 'idle' } as ActionResult);

  return (
    <form
      action={formAction}
      className={className ?? 'form'}
      onSubmit={(e) => {
        if (confirmText && !window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {children}
      <SubmitButton label={submitLabel} variant={variant} />
      {state.status !== 'idle' && (
        <p role="status" className={state.status === 'error' ? 'msg msg-error' : 'msg msg-ok'}>
          {state.message}
        </p>
      )}
    </form>
  );
}

function SubmitButton({ label, variant }: { label: string; variant: 'primary' | 'secondary' | 'danger' }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn btn-${variant}`} disabled={pending}>
      {pending ? 'Procesando…' : label}
    </button>
  );
}
