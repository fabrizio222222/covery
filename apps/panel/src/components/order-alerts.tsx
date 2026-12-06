'use client';

import { useEffect, useState, useTransition } from 'react';
import { registerWebPush, unregisterWebPush } from '@/app/merchant/actions';

type State =
  | 'checking'
  /** El navegador no soporta Web Push (o en iPhone falta instalar el panel). */
  | 'unsupported'
  /** Falta NEXT_PUBLIC_VAPID_PUBLIC_KEY en el servidor. */
  | 'not-configured'
  | 'denied'
  | 'off'
  | 'on';

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
}

/**
 * "Activar avisos": suscribe este navegador a Web Push para recibir una
 * notificación cuando entra un pedido nuevo, aunque la pestaña esté cerrada.
 */
export function OrderAlerts({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const [state, setState] = useState<State>('checking');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        if (active) setState('unsupported');
        return;
      }
      if (!vapidPublicKey) {
        if (active) setState('not-configured');
        return;
      }
      if (Notification.permission === 'denied') {
        if (active) setState('denied');
        return;
      }
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === 'granted') {
        // Re-sincroniza: asocia la suscripción a la cuenta que inició sesión ahora.
        const res = await registerWebPush({ ...sub.toJSON(), userAgent: navigator.userAgent.slice(0, 300) });
        if (active) setState(res.status === 'ok' ? 'on' : 'off');
      } else if (active) {
        setState('off');
      }
    })().catch(() => active && setState('off'));
    return () => {
      active = false;
    };
  }, [vapidPublicKey]);

  const enable = () =>
    startTransition(async () => {
      setMessage(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setState(permission === 'denied' ? 'denied' : 'off');
          return;
        }
        const reg = await registration();
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey!),
          }));
        const res = await registerWebPush({ ...sub.toJSON(), userAgent: navigator.userAgent.slice(0, 300) });
        if (res.status === 'ok') {
          setState('on');
          setMessage({ tone: 'ok', text: res.message });
        } else if (res.status === 'error') {
          await sub.unsubscribe().catch(() => undefined);
          setMessage({ tone: 'error', text: res.message });
        }
      } catch {
        setMessage({ tone: 'error', text: 'No pudimos activar los avisos en este navegador. Probá de nuevo.' });
      }
    });

  const disable = () =>
    startTransition(async () => {
      setMessage(null);
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const res = await unregisterWebPush(sub.endpoint);
        await sub.unsubscribe().catch(() => undefined);
        if (res.status === 'error') setMessage({ tone: 'error', text: res.message });
      }
      setState('off');
    });

  const test = () =>
    startTransition(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/');
      await reg?.showNotification('Prueba de avisos · COVERY', {
        body: 'Así vas a ver cada pedido nuevo.',
        tag: 'covery-test',
        lang: 'es-AR',
        data: { url: '/merchant' },
      });
    });

  return (
    <section className="card alerts" aria-live="polite">
      <div className="card-head">
        <strong>Avisos de pedidos nuevos</strong>
        <span className={`badge ${state === 'on' ? 'badge-approved' : state === 'denied' ? 'badge-suspended' : 'badge-pending'}`}>
          {state === 'on' ? 'Activados' : state === 'checking' ? 'Revisando…' : 'Desactivados'}
        </span>
      </div>

      {state === 'off' && (
        <p className="muted">
          Recibí una notificación en este navegador cada vez que entra un pedido, aunque tengas la pestaña cerrada.
        </p>
      )}
      {state === 'on' && (
        <p className="muted">Este navegador te avisa de cada pedido nuevo. Activalo en cada computadora o celular que uses.</p>
      )}
      {state === 'denied' && (
        <p className="msg msg-error">
          Bloqueaste las notificaciones para este sitio. Habilitalas desde el candado de la barra de direcciones y recargá.
        </p>
      )}
      {state === 'unsupported' && (
        <p className="muted">
          {typeof navigator !== 'undefined' && isIos()
            ? 'En iPhone/iPad: tocá Compartir → "Agregar a inicio", abrí COVERY desde ese ícono y activá los avisos ahí.'
            : 'Este navegador no admite avisos. Usá Chrome, Edge, Firefox o Safari actualizados.'}
        </p>
      )}
      {state === 'not-configured' && (
        <p className="muted">Los avisos todavía no están configurados en el servidor (falta la clave VAPID).</p>
      )}

      <div className="row">
        {state === 'off' && (
          <button type="button" className="btn btn-primary" onClick={enable} disabled={pending}>
            {pending ? 'Activando…' : 'Activar avisos'}
          </button>
        )}
        {state === 'on' && (
          <>
            <button type="button" className="btn btn-secondary" onClick={test} disabled={pending}>
              Probar aviso
            </button>
            <button type="button" className="btn btn-secondary" onClick={disable} disabled={pending}>
              {pending ? 'Desactivando…' : 'Desactivar'}
            </button>
          </>
        )}
      </div>
      {message && <p className={`msg msg-${message.tone}`}>{message.text}</p>}
    </section>
  );
}
