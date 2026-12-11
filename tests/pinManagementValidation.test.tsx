// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PinManagementPanel } from '../src/features/maintenance/PinManagementPanel';

const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();
const mockApiFetch = vi.fn();

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('@/features/activity', () => ({
  useActivityLog: () => ({ addLog: vi.fn() }),
}));

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({
    success: mockToastSuccess,
    error: mockToastError,
    warning: vi.fn(),
  }),
}));

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  mockApiFetch.mockResolvedValue({
    ok: true,
    json: async () => [],
  });
});

describe('PinManagementPanel inline validation', () => {
  it('shows red inline field errors underneath invalid PIN and draft item inputs instead of error toasts', async () => {
    render(<PinManagementPanel sidebarCollapsed={false} onToggleSidebar={vi.fn()} />);

    await waitFor(() => expect(mockApiFetch).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /create pin/i }));

    // 1. Click "Add Item to PIN" with empty Items / Description
    fireEvent.click(screen.getByRole('button', { name: /add item to pin/i }));

    const descriptionInput = screen.getByLabelText(/items \/ description/i);
    expect(descriptionInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Items / Description is required.')).toBeTruthy();
    expect(mockToastError).not.toHaveBeenCalled();

    // 2. Typing clears the description error
    fireEvent.change(descriptionInput, { target: { value: 'Vehicle - Commuter Van' } });
    expect(descriptionInput.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByText('Items / Description is required.')).toBeNull();

    // 3. Submit Create PIN with empty Project Name & Pin Number while draft description is pending
    const form = descriptionInput.closest('form')!;
    fireEvent.submit(form);

    const projectNameInput = screen.getByLabelText(/project name/i);
    const pinNumberInput = screen.getByLabelText(/pin number/i);
    expect(projectNameInput.getAttribute('aria-invalid')).toBe('true');
    expect(pinNumberInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Project Name is required.')).toBeTruthy();
    expect(screen.getByText('Pin Number is required.')).toBeTruthy();
    expect(
      screen.getByText(
        'Click "+ Add Item to PIN" to include your pending line item, or clear Items / Description.',
      ),
    ).toBeTruthy();
    expect(mockToastError).not.toHaveBeenCalled();
  });
});
