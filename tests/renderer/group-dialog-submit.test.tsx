// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import './i18n-test';
import {
  AssignGroupDialog,
  GroupNameDialog,
} from '../../src/renderer/components/data-view/group-ui';

afterEach(cleanup);
function setup(kind: 'move' | 'rename') {
  const onSubmit = vi.fn();
  const onOpenChange = vi.fn();
  const dialog = (busy: boolean) =>
    kind === 'move' ? (
      <AssignGroupDialog
        open
        groups={[{ id: 'd', name: 'Daily' }]}
        startNew
        currentGroupId={null}
        busy={busy}
        onOpenChange={onOpenChange}
        onSubmit={onSubmit}
      />
    ) : (
      <GroupNameDialog
        open
        initialName="Prior"
        busy={busy}
        onOpenChange={onOpenChange}
        onSubmit={onSubmit}
      />
    );
  const view = render(dialog(false));
  const input = screen.getByRole('textbox');
  const submit = () => screen.getAllByRole('button').at(-1) as HTMLButtonElement;
  const edit = (value: string) => fireEvent.change(input, { target: { value } });
  const expected = kind === 'move' ? { groupId: null, newGroupName: 'Next' } : 'Next';
  return {
    onSubmit,
    onOpenChange,
    input,
    submit,
    edit,
    expected,
    busy: (flag: boolean) => view.rerender(dialog(flag)),
  };
}
for (const kind of ['move', 'rename'] as const) {
  it(`${kind}: busy dialog rejects Enter and pointer submission, then unlocks`, () => {
    const { onSubmit, onOpenChange, input, edit, submit, busy, expected } = setup(kind);
    edit(' Next ');
    busy(true);
    expect(submit().disabled).toBe(true);
    fireEvent.click(submit());
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    busy(false);
    expect(submit().disabled).toBe(false);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expected);
  });
  it(`${kind}: IME confirmation and held Enter are not a save`, () => {
    const { input, onSubmit, edit, expected } = setup(kind);
    edit(' Next ');
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expected);
  });
  it(`${kind}: whitespace blocks click and Enter; save trims draft`, () => {
    const { input, onSubmit, submit, edit, expected } = setup(kind);
    edit('   ');
    expect(submit().disabled).toBe(true);
    fireEvent.click(submit());
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
    edit(' Next ');
    fireEvent.click(submit());
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expected);
  });
  it(`${kind}: cancellation never submits`, () => {
    const { onSubmit, onOpenChange, edit } = setup(kind);
    edit(' Next ');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });
}
