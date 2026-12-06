import { driverUsernameFromEmail, updateProfileInput } from '@covery/shared';
import { useEffect, useState } from 'react';
import { parseAuthCallback } from '../auth.ts';
import { friendlyMessage } from '../errors.ts';
import { useProfile, useSession } from './session.tsx';
import { Body, Button, Card, Field, Loading, Muted, Notice, Screen, Subtitle, Title } from './ui.tsx';

/**
 * Destino del link de confirmación de email (covery://auth/callback?code=...).
 * Canjea el código PKCE; solo funciona en el teléfono que hizo el registro.
 */
export function AuthCallbackScreen({
  params,
  onDone,
}: {
  params: Record<string, string | string[] | undefined>;
  onDone: () => void;
}) {
  const { supabase } = useSession();
  const [failed, setFailed] = useState(false);
  const parsed = parseAuthCallback(params);
  const code = parsed.kind === 'code' ? parsed.code : null;

  useEffect(() => {
    if (!code) {
      setFailed(true);
      return;
    }
    let active = true;
    supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
      if (!active) return;
      if (error) setFailed(true);
      else onDone();
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, supabase]);

  if (!failed) return <Loading />;
  return (
    <Screen>
      <Title>No pudimos validar el link</Title>
      <Body>
        Puede que haya vencido o que lo hayas abierto en otro teléfono. Si ya confirmaste tu email, iniciá sesión
        normalmente.
      </Body>
      <Button label="Ir a iniciar sesión" onPress={onDone} />
    </Screen>
  );
}

/** Nombre y teléfono propios (las únicas columnas que el GRANT deja editar). */
export function ProfileSection({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { supabase, session } = useSession();
  const profile = useProfile();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (profile.data) {
      setFullName(profile.data.full_name);
      setPhone(profile.data.phone ?? '');
    }
  }, [profile.data]);

  async function save() {
    setMessage(null);
    const parsed = updateProfileInput.safeParse({ fullName, phone: phone.trim() === '' ? null : phone.trim() });
    if (!parsed.success) {
      return setMessage({ tone: 'error', text: 'Revisá los datos. El teléfono va con código de país, sin espacios.' });
    }
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: parsed.data.fullName, phone: parsed.data.phone ?? null })
      .eq('id', session?.user.id ?? '');
    setSaving(false);
    setMessage(error ? { tone: 'error', text: friendlyMessage(error) } : { tone: 'ok', text: 'Datos guardados.' });
    if (!error) profile.reload();
  }

  async function signOut() {
    setLeaving(true);
    try {
      await onSignOut();
    } finally {
      setLeaving(false);
    }
  }

  if (profile.loading) return <Loading />;
  return (
    <Screen>
      <Title>Mi cuenta</Title>
      {/* Repartidores con usuario: mostrar el usuario, no el email interno. */}
      <Muted>
        {driverUsernameFromEmail(session?.user.email) ? `Usuario: ${driverUsernameFromEmail(session?.user.email)}` : session?.user.email}
      </Muted>
      <Card>
        <Subtitle>Datos personales</Subtitle>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        <Field label="Nombre" value={fullName} onChangeText={setFullName} autoComplete="name" />
        <Field
          label="Teléfono (ej.: +5492944123456)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
        />
        <Button label="Guardar" onPress={save} loading={saving} />
      </Card>
      <Button label="Cerrar sesión" variant="secondary" onPress={signOut} loading={leaving} />
    </Screen>
  );
}
