import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Switch } from 'react-native';
import MoneyCapture from '../../modules/money-capture';
import { moneyAccounts } from '../features/options';
import { pushNativeCapture } from '../lib/capture-config';
import { useRefs } from '../lib/queries';
import { setReminders } from '../lib/reminders';
import { secureJson } from '../lib/session';
import { Body, Button, Caption, Card, Chips, IconBadge, Pill, Row, Screen, SectionHeader } from '../ui/components';
import { colors } from '../ui/theme';
import { toast } from '../ui/toast';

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
    const label = apps.find((a) => a.app === app)?.label ?? app;
    if (on) toast.info(`${label} added`, 'Matching payment messages post automatically. Unclear ones go to Review inbox.');
    else toast.info(`${label} removed`, 'Its notifications are ignored again.');
  };

  const setAccount = (app: string, accountId: string) => {
    const next = { ...accounts, [app]: accountId };
    setAccounts(next);
    void secureJson.set('captureAccounts', next).then(() => pushNativeCapture());
  };

  const changeReminders = (v: boolean) => {
    void setReminders(v)
      .then((on) => {
        setOn(on);
        toast.success(on ? 'Reminders on' : 'Reminders off', on ? 'You will be reminded on the day something is due.' : 'No due-day reminders will be sent.');
      })
      .catch((e: Error) => toast.error('Reminders not changed', e.message));
  };

  return (
    <Screen>
      <Caption>Bank and wallet alerts from apps you choose post automatically. Unclear alerts wait in Review inbox.</Caption>
      <Card>
        <Row
          leading={<IconBadge name="alarm-outline" tone="accent" size={36} />}
          label="Remind me on the day something is due"
          detail={reminders ? 'Reminders are on' : 'Reminders are off'}
          right={
            <Switch
              value={reminders}
              onValueChange={changeReminders}
              trackColor={{ false: colors.raisedHigh, true: colors.accentDim }}
              thumbColor={reminders ? colors.onAccent : colors.textDim}
            />
          }
        />
        <Body muted>Reminders never show amounts. They are refreshed each time you open the app.</Body>
      </Card>

      <Card>
        <SectionHeader title="Payment notifications" detail="Automatic posting from bank or wallet alerts" />
        {!MoneyCapture && <Body muted>This needs the installed APK.</Body>}
        {MoneyCapture && (
          <>
            <Body muted>
              Android lets the app see all notifications once you allow this. Matching messages from the apps you switch on below are
              posted straight away, even when this app is closed. Codes and PINs are dropped, account numbers are masked, and alerts
              the server cannot read go to Review inbox.
            </Body>
            <Row
              leading={<IconBadge name="shield-checkmark-outline" tone={granted ? 'accent' : 'warn'} size={34} />}
              label="Notification access"
              right={<Pill label={granted ? 'On' : 'Off'} tone={granted ? 'positive' : 'negative'} />}
              style={{ minHeight: 38 }}
            />
            <Button title="Open Android settings" kind="secondary" icon="settings-outline" onPress={() => MoneyCapture!.openAccessSettings()} />
            {granted && !apps.length && <Body muted>Apps appear here after they send a message that mentions money.</Body>}
          </>
        )}
      </Card>

      {apps.length > 0 && <SectionHeader title="Apps" detail="Choose which apps and which account" />}
      {apps.map((a) => {
        const on = allowed.includes(a.app);
        return (
          <Card key={a.app}>
            <Row
              leading={<IconBadge name="notifications-outline" tone={on ? 'accent' : 'neutral'} size={36} />}
              label={a.label}
              detail={a.app}
              right={
                <Switch
                  value={on}
                  onValueChange={(v) => toggle(a.app, v)}
                  trackColor={{ false: colors.raisedHigh, true: colors.accentDim }}
                  thumbColor={on ? colors.onAccent : colors.textDim}
                />
              }
            />
            {on && (
              <Chips label="Its messages are about" options={moneyAccounts(refs)} value={accounts[a.app] ?? ''} onChange={(v) => setAccount(a.app, v)} />
            )}
          </Card>
        );
      })}
    </Screen>
  );
}
