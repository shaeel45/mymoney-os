import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, queryClient } from '../lib/client';
import { useGet } from '../lib/queries';
import { Banner, Body, Button, Caption, Card, Field, IconBadge, Screen, SectionHeader, Status } from '../ui/components';
import { colors, radius, space } from '../ui/theme';

interface Reply { answer: string; unverified: string[]; used: string[]; proposals: number }
interface Message { role: 'user' | 'assistant'; content: string; reply?: Reply }

const EXAMPLES = ['How much money do I have?', 'Where did my salary go?', 'Who owes me money?'];

export default function Assistant() {
  const status = useGet<{ enabled: boolean; provider: string | null }>('/assistant/status');
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(question: string) {
    const next: Message[] = [...messages, { role: 'user', content: question }];
    setBusy(true);
    setError('');
    try {
      const reply = await api<Reply>('POST', '/assistant/messages', {
        body: { messages: next.slice(-10).map((m) => ({ role: m.role, content: m.content.slice(0, 8000) })) },
        timeoutMs: 180_000,
      });
      setMessages([...next, { role: 'assistant', content: reply.answer, reply }]);
      setText('');
      if (reply.proposals) await queryClient.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Status loading={status.isLoading} error={status.error} onRetry={() => void status.refetch()} />
      {status.data && !status.data.enabled && (
        <Banner icon="sparkles-outline" tone="warning">
          The assistant is off. Add an AI provider in the server’s .env file; see the README.
        </Banner>
      )}
      {status.data?.enabled && (
        <>
          <Body muted>{`Answers by ${status.data.provider}. The records needed for a question are sent to it.`}</Body>
          {!messages.length && (
            <>
              <SectionHeader title="Try asking" detail="It reads your books; it never posts anything" />
              {EXAMPLES.map((q) => (
                <Button key={q} title={q} kind="secondary" icon="chatbubble-ellipses-outline" disabled={busy} onPress={() => void send(q)} />
              ))}
            </>
          )}
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <View key={i} style={styles.userBubble}>
                <Body>{m.content}</Body>
              </View>
            ) : (
              <Card key={i} style={{ gap: space.m }}>
                <View style={styles.assistantHead}>
                  <IconBadge name="sparkles-outline" tone="info" size={32} />
                  <Caption>Assistant</Caption>
                </View>
                <Body>{m.content}</Body>
                {m.reply?.unverified.length ? (
                  <Banner icon="warning-outline" tone="warning">
                    {`Check these figures, they are not in your records: ${m.reply.unverified.join(', ')}`}
                  </Banner>
                ) : null}
                {m.reply?.used.length ? (
                  <Caption>{`Looked at: ${m.reply.used.map((u) => u.replace(/^get_/, '').replace(/_/g, ' ')).join(', ')}`}</Caption>
                ) : null}
                {m.reply && !m.reply.used.length ? <Caption>Answered without looking at your records.</Caption> : null}
                {m.reply?.proposals ? <Button title="Review in inbox" kind="secondary" compact icon="file-tray-full-outline" onPress={() => router.push('/inbox')} /> : null}
              </Card>
            ),
          )}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Card style={{ gap: space.m }}>
            <Field label="Your question" value={text} onChangeText={setText} maxLength={2000} multiline placeholder="Ask about balances, spending, or who owes you…" />
            <Button title="Ask" icon="send-outline" busy={busy} disabled={!text.trim()} onPress={() => void send(text.trim())} />
          </Card>
          <Caption style={{ textAlign: 'center' }}>Questions and answers stay in this screen only.</Caption>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  userBubble: { alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: radius.lg, paddingHorizontal: space.l, paddingVertical: space.m },
  assistantHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
});
