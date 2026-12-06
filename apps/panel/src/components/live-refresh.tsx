'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';

/** true si hay un campo de formulario con foco (no interrumpir a quien escribe). */
function isEditing(): boolean {
  const el = document.activeElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable);
}

/**
 * Mantiene la página al día con la base: vuelve a pedir los datos del
 * servidor (router.refresh) cada `intervalSec` mientras la pestaña está
 * visible, y al volver a ella. Conserva el estado del navegador (scroll,
 * formularios). Muestra cuándo fue la última actualización.
 */
export function LiveRefresh({ intervalSec = 15, renderedAt }: { intervalSec?: number; renderedAt: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [now, setNow] = useState(() => Date.now());
  const last = useRef(0);

  const refresh = useCallback(
    (force = false) => {
      if (document.visibilityState !== 'visible') return;
      if (!force && isEditing()) return;
      last.current = Date.now();
      startTransition(() => router.refresh());
    },
    [router],
  );

  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - last.current >= intervalSec * 1000) refresh();
    }, 1000);
    const onVisible = () => {
      // Al volver a la pestaña, si pasó al menos un intervalo, actualizar ya.
      if (document.visibilityState === 'visible' && Date.now() - last.current >= intervalSec * 1000) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    last.current = Date.now();
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [intervalSec, refresh]);

  const ago = Math.max(0, Math.round((now - new Date(renderedAt).getTime()) / 1000));
  return (
    <p className="live-refresh muted" aria-live="off">
      <span className={`live-dot${pending ? ' live-dot-busy' : ''}`} aria-hidden="true" />
      {pending ? 'Actualizando…' : `Actualizado hace ${ago < 5 ? 'instantes' : ago < 60 ? `${ago} s` : `${Math.floor(ago / 60)} min`}`}
      {' · '}
      <button type="button" className="link-button" onClick={() => refresh(true)} disabled={pending}>
        Actualizar ahora
      </button>
    </p>
  );
}
