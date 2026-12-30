import { zodResolver } from '@hookform/resolvers/zod';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Alert, KeyboardAvoidingView } from 'react-native';
import { buildPayload, emptyForm, formSchema, FORM_TYPES, type FormValues } from '../features/transaction-form';
import { queue } from '../lib/client';
import { today } from '../lib/dates';
import { useRefs } from '../lib/queries';
import { useSession } from '../lib/session';
import { Body, Button, Chips, Field, Screen } from '../ui/components';

const TYPE_LABEL = { EXPENSE: 'Expense', INCOME: 'Income', TRANSFER: 'Transfer', REFUND: 'Refund', ADJUSTMENT: 'Adjust' };

export default function Add() {
  const params = useLocalSearchParams<{
    type?: string; accountId?: string; amount?: string; direction?: string; occurredOn?: string; description?: string;
  }>();
  const lastUsed = useSession((s) => s.lastUsed);
  const refs = useRefs().filter((r) => !r.archived);
  const [failure, setFailure] = useState('');
  const { control, handleSubmit, watch, setValue, getValues, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyForm(params.occurredOn ?? today(), {
      type: FORM_TYPES.find((t) => t === params.type) ?? 'EXPENSE',
      accountId: params.accountId ?? lastUsed.accountId ?? '',
      amount: params.amount ?? '',
      direction: params.direction === 'DECREASE' ? 'DECREASE' : 'INCREASE',
      description: params.description ?? '',
    }),
  });
  const type = watch('type');
  const from = watch('accountId');
  const categoryType = type === 'INCOME' ? 'INCOME' : 'EXPENSE';
  // Committee money moves from the committee screen, which keeps the installments straight.
  const accounts = refs.filter((r) => (r.type === 'ASSET' || r.type === 'LIABILITY') && r.kind !== 'COMMITTEE');
  // Income can only land in an asset account.
  const sources = type === 'INCOME' ? accounts.filter((a) => a.type === 'ASSET') : accounts;
  const categories = refs.filter((r) => r.type === categoryType);
  const remembered = categoryType === 'INCOME' ? lastUsed.income : lastUsed.expense;

  // Preselect the last used category, so most entries need only an amount.
  useEffect(() => {
    if (categories.some((c) => c.id === getValues('categoryId'))) return;
    setValue('categoryId', categories.some((c) => c.id === remembered) ? remembered! : '');
  }, [type, categories.length, remembered, getValues, setValue]);

  async function save(values: FormValues) {
    setFailure('');
    try {
      const category = refs.find((r) => r.id === values.categoryId);
      const feeCategory = refs.find((r) => r.type === 'EXPENSE' && r.name === 'Bank charges')
        ?? refs.find((r) => r.type === 'EXPENSE');
      const fallback = values.type === 'TRANSFER' ? 'Transfer' : values.type === 'ADJUSTMENT' ? 'Balance adjustment' : category?.name ?? 'Entry';
      const payload = buildPayload(values, fallback, feeCategory?.id);
      const result = await queue.submit(payload, Crypto.randomUUID(), `${TYPE_LABEL[values.type]} Rs ${payload.amount} · ${payload.description}`);
      // Remembering the choice must never turn a saved entry into an error.
      await useSession.getState().update({
        lastUsed: {
          ...lastUsed,
          accountId: values.accountId,
          ...(values.type === 'INCOME' && { income: values.categoryId }),
          ...(values.type === 'EXPENSE' && { expense: values.categoryId }),
        },
      }).catch(() => {});
      if (result === 'queued') Alert.alert('Saved on this phone', 'It will be sent when the server is reachable.');
      router.back();
    } catch (e) {
      setFailure((e as Error).message);
    }
  }

  const choice = (name: 'accountId' | 'toAccountId' | 'categoryId', label: string, list: typeof refs) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Chips label={label} options={list.map((r) => ({ value: r.id, label: r.name }))} value={field.value} onChange={field.onChange} error={errors[name]?.message} />
      )}
    />
  );
  const text = (name: 'amount' | 'fee' | 'description' | 'counterparty' | 'occurredOn', label: string, extra: object = {}) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field label={label} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors[name]?.message} {...extra} />
      )}
    />
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen>
        <Controller
          control={control}
          name="type"
          render={({ field }) => (
            <Chips options={FORM_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} value={field.value} onChange={field.onChange} />
          )}
        />
        {text('amount', 'Amount (Rs)', { keyboardType: 'decimal-pad', autoFocus: !params.amount, style: { fontSize: 28 } })}
        {choice('accountId', type === 'TRANSFER' ? 'From' : 'Account', sources)}
        {type === 'TRANSFER' && choice('toAccountId', 'To', accounts.filter((a) => a.id !== from))}
        {type !== 'TRANSFER' && type !== 'ADJUSTMENT' && choice('categoryId', 'Category', categories)}
        {type === 'ADJUSTMENT' && (
          <Controller
            control={control}
            name="direction"
            render={({ field }) => (
              <Chips label="Balance should" options={[{ value: 'INCREASE', label: 'Go up' }, { value: 'DECREASE', label: 'Go down' }]} value={field.value} onChange={field.onChange} />
            )}
          />
        )}
        {type === 'TRANSFER' && text('fee', 'Fee (optional)', { keyboardType: 'decimal-pad' })}
        {text('description', 'Description (optional)')}
        {text('counterparty', 'Person or shop (optional)')}
        {text('occurredOn', 'Date (YYYY-MM-DD)')}
        {refs.length === 0 && <Body muted>Connect once while signed in so accounts can be saved on this phone.</Body>}
        {failure ? <Body>{failure}</Body> : null}
        <Button title="Save" busy={isSubmitting} onPress={() => void handleSubmit(save)()} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
