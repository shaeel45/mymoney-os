import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { normalizeServerUrl } from '../lib/api';
import { signIn } from '../lib/client';
import { useSession } from '../lib/session';
import { BrandMark, Body, Button, Caption, Card, Field, Screen } from '../ui/components';
import { colors, space } from '../ui/theme';

const HIGHLIGHTS = [
  { icon: 'shield-checkmark-outline' as const, text: 'Your books live on your own server' },
  { icon: 'receipt-outline' as const, text: 'Every entry balances and is never edited' },
  { icon: 'cloud-offline-outline' as const, text: 'Add entries offline; they send when you are back' },
];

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
    <Screen topInset contentStyle={{ gap: space.xl, paddingTop: 48 }}>
      <View style={{ alignItems: 'center', gap: space.m }}>
        <BrandMark size={64} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Text style={{ color: colors.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.8 }}>MyMoney OS</Text>
          <Caption>Private accounting for your money in Pakistan</Caption>
        </View>
      </View>

      <View style={{ gap: space.m }}>
        {HIGHLIGHTS.map((h) => (
          <View key={h.text} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={h.icon} size={17} color={colors.accent} />
            </View>
            <Body muted style={{ flex: 1 }}>{h.text}</Body>
          </View>
        ))}
      </View>

      <Card style={{ gap: space.m }}>
        <Field
          label="Server address"
          leadingIcon="globe-outline"
          value={url}
          onChangeText={setUrl}
          placeholder="https://…"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Field
          label="Email"
          leadingIcon="mail-outline"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
        />
        <Field
          label="Password"
          leadingIcon="lock-closed-outline"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          error={error}
          onSubmitEditing={() => void submit()}
        />
        <Button title="Sign in" icon="log-in-outline" busy={busy} disabled={!url || !email || !password} onPress={() => void submit()} />
      </Card>

      <Caption style={{ textAlign: 'center' }}>You need the server address you set up for your household.</Caption>
    </Screen>
  );
}
