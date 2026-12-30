import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './client';
import { secureJson } from './session';
import type { Account, AccountRef, Entry, MonthReport, NetWorthHistory, Reconciliation, Summary, Validation } from './types';

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => api<Account[]>('GET', '/accounts') });
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => api<Account[]>('GET', '/categories') });
export const useSummary = () => useQuery({ queryKey: ['summary'], queryFn: () => api<Summary>('GET', '/accounts/summary') });
export const useMonthReport = (month: string) =>
  useQuery({ queryKey: ['month', month], queryFn: () => api<MonthReport>('GET', `/reports/monthly?month=${month}`) });
export const useNetWorth = (months = 12) =>
  useQuery({ queryKey: ['net-worth', months], queryFn: () => api<NetWorthHistory>('GET', `/reports/net-worth?months=${months}`) });
export const useReconciliations = (accountId: string) =>
  useQuery({ queryKey: ['reconciliations', accountId], queryFn: () => api<Reconciliation[]>('GET', `/reconciliations?accountId=${accountId}`) });
export const useValidation = () =>
  useQuery({ queryKey: ['validation'], queryFn: () => api<Validation>('GET', '/reports/validation') });
export const useBackupStatus = () =>
  useQuery({
    queryKey: ['backup'],
    queryFn: () => api<{ lastSucceededAt: string | null }>('GET', '/backups/latest'),
  });
export const useEntry = (id: string) => useQuery({ queryKey: ['entry', id], queryFn: () => api<Entry>('GET', `/transactions/${id}`) });

export const useEntries = (accountId?: string, range: { from?: string; to?: string; enabled?: boolean } = {}) =>
  useInfiniteQuery({
    queryKey: ['entries', accountId ?? 'all', range.from ?? '', range.to ?? ''],
    enabled: range.enabled ?? true,
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ items: Entry[]; nextCursor: string | null }>(
        'GET',
        `/transactions?limit=30${accountId ? `&accountId=${accountId}` : ''}${range.from ? `&from=${range.from}` : ''}${range.to ? `&to=${range.to}` : ''}${pageParam ? `&cursor=${pageParam}` : ''}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });

/** Names of accounts and categories, kept on the phone (without balances) so entries can be added offline. */
export function useRefs(): AccountRef[] {
  const accounts = useAccounts();
  const categories = useCategories();
  const [cached, setCached] = useState<AccountRef[]>([]);

  useEffect(() => {
    void secureJson.get<AccountRef[]>('refs').then((r) => r && setCached(r));
  }, []);

  useEffect(() => {
    if (!accounts.data || !categories.data) return;
    const refs = [...accounts.data, ...categories.data].map(({ balance: _, ...ref }) => ref);
    setCached(refs);
    void secureJson.set('refs', refs);
  }, [accounts.data, categories.data]);

  return cached;
}

/** Any read endpoint. Every change invalidates all queries, so screens stay current. */
export const useGet = <T>(path: string) => useQuery({ queryKey: ['get', path], queryFn: () => api<T>('GET', path) });
