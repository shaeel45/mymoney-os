import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView } from 'react-native';
import { api, queryClient } from '../lib/client';
import { useGet } from '../lib/queries';
import { Body, Button, Card, Field, Screen, Status } from '../ui/components';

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
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen>
        <Status loading={status.isLoading} error={status.error} onRetry={() => void status.refetch()} />
        {status.data && !status.data.enabled && (
          <Card>
            <Body>The assistant is off. Add an AI provider in the server’s .env file; see the README.</Body>
          </Card>
        )}
        {status.data?.enabled && (
          <>
            <Body muted>{`Answers by ${status.data.provider}. The records needed for a question are sent to it.`}</Body>
            {!messages.length && EXAMPLES.map((q) => <Button key={q} title={q} kind="secondary" disabled={busy} onPress={() => void send(q)} />)}
            {messages.map((m, i) => (
              <Card key={i}>
                <Body muted={m.role === 'user'}>{m.content}</Body>
                {m.reply?.unverified.length ? (
                  <Body>{`Check these figures, they are not in your records: ${m.reply.unverified.join(', ')}`}</Body>
                ) : null}
                {m.reply?.used.length ? <Body muted>{`Looked at: ${m.reply.used.map((u) => u.replace(/^get_/, '').replace(/_/g, ' ')).join(', ')}`}</Body> : null}
                {m.reply && !m.reply.used.length ? <Body muted>Answered without looking at your records.</Body> : null}
                {m.reply?.proposals ? <Button title="Review in inbox" kind="secondary" onPress={() => router.push('/inbox')} /> : null}
              </Card>
            ))}
            {error ? <Body>{error}</Body> : null}
            <Field label="Your question" value={text} onChangeText={setText} maxLength={2000} multiline />
            <Button title="Ask" busy={busy} disabled={!text.trim()} onPress={() => void send(text.trim())} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
