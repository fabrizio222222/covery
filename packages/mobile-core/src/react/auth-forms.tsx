import { useState } from 'react';
import { signInInput, signUpInput } from '../auth.ts';
import { useSession } from './session.tsx';
import { Button, Field, Notice } from './ui.tsx';

type FieldErrors = Partial<Record<string, string>>;

function issuesToErrors(issues: readonly { path: PropertyKey[]; message: string }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? '');
    out[k] ??= i.message;
  }
  return out;
}

/** Mensajes de Supabase Auth traducidos por código; nunca el texto crudo. */
function authMessage(error: { code?: string | undefined; status?: number | undefined }): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'Email o contraseña incorrectos.';
    case 'email_not_confirmed':
      return 'Todavía no confirmaste tu email. Revisá tu casilla.';
    case 'weak_password':
      return 'La contraseña es muy débil. Probá con otra.';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Demasiados intentos. Esperá unos minutos.';
    default:
      return error.status === 0 ? 'Sin conexión. Revisá tu internet.' : 'No pudimos completar la operación.';
  }
}

export function LoginForm() {
  const { supabase } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setMessage(null);
    const parsed = signInInput.safeParse({ email, password });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    setLoading(false);
    // Al iniciar sesión, el layout raíz cambia de pantalla solo.
    if (error) setMessage(authMessage(error));
  }

  return (
    <>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        error={errors.email}
      />
      <Field
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        error={errors.password}
      />
      <Button label="Ingresar" onPress={submit} loading={loading} />
    </>
  );
}

export function SignUpForm({ redirectTo }: { redirectTo: string }) {
  const { supabase } = useSession();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setMessage(null);
    const parsed = signUpInput.safeParse({ fullName, email, password });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      // El rol NO se manda: la base crea toda cuenta como cliente.
      options: { data: { full_name: parsed.data.fullName }, emailRedirectTo: redirectTo },
    });
    setLoading(false);
    if (error) return setMessage({ tone: 'error', text: authMessage(error) });
    // Mismo mensaje exista o no la cuenta (no revela qué emails están registrados).
    setMessage({ tone: 'ok', text: 'Listo. Te enviamos un email para confirmar tu cuenta desde este teléfono.' });
    setPassword('');
  }

  return (
    <>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <Field label="Nombre" value={fullName} onChangeText={setFullName} autoComplete="name" error={errors.fullName} />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        error={errors.email}
      />
      <Field
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        error={errors.password}
      />
      <Button label="Crear cuenta" onPress={submit} loading={loading} />
    </>
  );
}
