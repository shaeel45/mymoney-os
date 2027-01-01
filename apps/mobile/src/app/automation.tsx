import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, AppState, Switch } from 'react-native';
import MoneyCapture from '../../modules/money-capture';
import { moneyAccounts } from '../features/options';
import { useRefs } from '../lib/queries';
import { setReminders } from '../lib/reminders';
import { secureJson } from '../lib/session';
import { Body, Button, Card, Chips, Row, Screen, Title } from '../ui/components';

export default function Automation() {
  const refs = useRefs();
  const [reminders, setOn] = useState(false);
  const [granted, setGranted] = useState(false);
  const [apps, setApps] = useState<{ app: string; label: string }[]>([]);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    void secureJson.get<boolean>('reminders').then((v) => setOn(Boolean(v)));
    void secureJson.get<Record<string, string>>('captureAccounts').then((v) => setAccounts(v ?? {}));
    if (!MoneyCapture) return;
    setGranted(MoneyCapture.isAccessGranted());
    setApps(MoneyCapture.getSeenApps());
    setAllowed(MoneyCapture.getAllowedApps());
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      // Coming back from Android settings does not refocus the screen.
      const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
      return () => sub.remove();
    }, [load]),
  );

  const toggle = (app: string, on: boolean) => {
    const next = on ? [...allowed, app] : allowed.filter((a) => a !== app);
    MoneyCapture?.setAllowedApps(next);
    setAllowed(next);
  };

  const setAccount = (app: string, accountId: string) => {
    const next = { ...accounts, [app]: accountId };
    setAccounts(next);
    void secureJson.set('captureAccounts', next);
  };

  return (
    <Screen>
      <Card>
        <Title>Reminders</Title>
        <Row
          label="Remind me on the day something is due"
          right={<Switch value={reminders} onValueChange={(v) => void setReminders(v).then(setOn).catch((e: Error) => Alert.alert('Not done', e.message))} />}
        />
        <Body muted>Reminders never show amounts. They are refreshed each time you open the app.</Body>
      </Card>
      <Card>
        <Title>Payment notifications</Title>
        {!MoneyCapture && <Body muted>This needs the installed APK.</Body>}
        {MoneyCapture && (
          <>
            <Body muted>
              Android lets the app see all notifications once you allow this. It keeps only messages that mention money, from apps you
              switch on below, and drops codes and PINs. They wait for your review; nothing is recorded by itself.
            </Body>
            <Body>{granted ? 'Notification access is on.' : 'Notification access is off.'}</Body>
            <Button title="Open Android settings" kind="secondary" onPress={() => MoneyCapture!.openAccessSettings()} />
            {granted && !apps.length && <Body muted>Apps appear here after they send a message that mentions money.</Body>}
          </>
        )}
      </Card>
      {apps.map((a) => (
        <Card key={a.app}>
          <Row label={a.label} detail={a.app} right={<Switch value={allowed.includes(a.app)} onValueChange={(v) => toggle(a.app, v)} />} />
          {allowed.includes(a.app) && (
            <Chips label="Its messages are about" options={moneyAccounts(refs)} value={accounts[a.app] ?? ''} onChange={(v) => setAccount(a.app, v)} />
          )}
        </Card>
      ))}
    </Screen>
  );
}
