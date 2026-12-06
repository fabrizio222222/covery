import { driverLoginEmail } from '@covery/shared';
import { useState } from 'react';
import { signInInput, signUpInput, usernameSignInInput } from '../auth.ts';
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

/**
 * Login con NOMBRE DE USUARIO (repartidores creados por un admin). Arma el
 * email interno y usa el mismo signInWithPassword que LoginForm: mismas
 * contraseñas, límites de intentos y sesión de Supabase Auth.
 */
export function UsernameLoginForm() {
  const { supabase } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setMessage(null);
    const parsed = usernameSignInInput.safeParse({ username, password });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: driverLoginEmail(parsed.data.username),
      password: parsed.data.password,
    });
    setLoading(false);
    if (error) setMessage(usernameLoginMessage(error));
  }

  return (
    <>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <Field
        label="Usuario"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        error={errors.username}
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

/**
 * Mensaje del login con usuario. Los casos conocidos se traducen; cualquier
 * otro muestra el código y el HTTP exactos de Supabase Auth (nunca el texto
 * crudo) para poder diagnosticarlo.
 */
function usernameLoginMessage(error: { code?: string | undefined; status?: number | undefined; message?: string }): string {
  if (error.code === 'invalid_credentials') return 'Usuario o contraseña incorrectos.';
  // Clave pública (EXPO_PUBLIC_SUPABASE_ANON_KEY) inválida o de otro proyecto.
  if (error.status === 401 && !error.code) {
    return 'La app no pudo conectarse con COVERY: la clave de Supabase configurada no es válida (HTTP 401). Avisá al administrador.';
  }
  const known = authMessage(error);
  if (known !== 'No pudimos completar la operación.') return known;
  console.warn('[login-usuario]', { code: error.code, status: error.status });
  return `No pudimos iniciar sesión (código ${error.code ?? 'sin código'} · HTTP ${error.status ?? '-'}).`;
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
