// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LovProvider, useLov } from '../src/features/lov';

const apiFetchMock = vi.fn();

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'admin-1', name: 'Admin', role: 'admin' } }),
}));

afterEach(cleanup);

describe('LOV writes (R8)', () => {
  it('refuses edits while the server is unreachable and leaves the list unchanged', async () => {
    apiFetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    let lov: ReturnType<typeof useLov> | null = null;
    function Probe() {
      lov = useLov();
      return null;
    }
    render(
      <LovProvider>
        <Probe />
      </LovProvider>,
    );
    await waitFor(() => expect(lov?.syncError).toBeTruthy());

    const before = lov!.getItems('DEPARTMENTS').length;
    await expect(
      lov!.addItem('DEPARTMENTS', { code: 'NEW', label: 'New', status: 'active', attrs: {} }),
    ).rejects.toThrow(/server is unreachable/);
    expect(lov!.getItems('DEPARTMENTS').length).toBe(before);
  });
});
