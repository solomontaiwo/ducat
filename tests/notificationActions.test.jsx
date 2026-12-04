import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NotificationProvider, useNotification } from '../src/utils/notificationUtils.jsx';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));

let api;
const Probe = () => { api = useNotification(); return null; };
const setup = () => render(<NotificationProvider><Probe /></NotificationProvider>);

afterEach(cleanup);

it('runs a toast action and then closes the toast', async () => {
  const onClick = vi.fn();
  setup();

  act(() => { api.success('Movimento eliminato', { action: { label: 'Annulla', onClick } }); });

  fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

  expect(onClick).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByText('Movimento eliminato')).toBeNull());
});

it('suppresses duplicate plain toasts but keeps identical actionable ones', async () => {
  setup();

  act(() => {
    api.error('Errore di rete');
    api.error('Errore di rete');
  });
  expect(screen.getAllByText('Errore di rete')).toHaveLength(1);

  act(() => {
    api.success('Movimento eliminato', { action: { label: 'Annulla', onClick: vi.fn() } });
    api.success('Movimento eliminato', { action: { label: 'Annulla', onClick: vi.fn() } });
  });
  expect(screen.getAllByText('Movimento eliminato')).toHaveLength(2);
});

it('closes a toast pushed out of the stack so deferred work still runs', () => {
  const onClose = vi.fn();
  setup();

  act(() => {
    api.success('uno', { onClose });
    api.info('due');
    api.info('tre');
    api.info('quattro');
  });

  expect(onClose).toHaveBeenCalledOnce();
  expect(screen.queryByText('uno')).toBeNull();
  expect(screen.getByText('quattro')).toBeTruthy();
});

it('pauses and resumes auto-dismiss on hover without polling intervals', () => {
  vi.useFakeTimers();
  try {
    const onClose = vi.fn();
    setup();

    act(() => { api.success('Salvato', { duration: 1000, onClose }); });
    const toast = screen.getByRole('status');
    const bar = toast.querySelector('.toast-timer');
    expect(bar).not.toBeNull();
    expect(bar.style.animationPlayState).toBe('running');

    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.mouseEnter(toast);
    expect(bar.style.animationPlayState).toBe('paused');

    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByText('Salvato')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseLeave(toast);
    expect(bar.style.animationPlayState).toBe('running');
    act(() => { vi.advanceTimersByTime(600 + 150); });
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByText('Salvato')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
