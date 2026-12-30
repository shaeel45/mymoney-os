import { useState } from 'react';
import { KeyboardAvoidingView } from 'react-native';
import { signIn } from '../lib/client';
import { normalizeServerUrl } from '../lib/api';
import { useSession } from '../lib/session';
import { Body, Button, Card, Field, Screen, Title } from '../ui/components';

export default function Login() {
  const saved = useSession();
  const [url, setUrl] = useState(saved.baseUrl);
  const [email, setEmail] = useState(saved.email);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setBusy(true);
    try {
      await signIn(normalizeServerUrl(url, __DEV__), email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen>
        <Title>MyMoney OS</Title>
        <Body muted>Sign in to your own server.</Body>
        <Card>
          <Field label="Server address" value={url} onChangeText={setUrl} placeholder="https://…" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" error={error} />
          <Button title="Sign in" busy={busy} disabled={!url || !email || !password} onPress={() => void submit()} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}
