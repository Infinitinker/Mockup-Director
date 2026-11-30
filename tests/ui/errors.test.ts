/**
 * What the interface says about an error (`errorMessage`): a UserError's own message, a general
 * message with the raw text as detail for anything else; and `showError`, which toasts and logs it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/core/errors.ts';
import { log } from '../../src/platform/log.ts';
import { NewerLooksError } from '../../src/project/looks.ts';
import { errorMessage, showError } from '../../src/ui/errors.ts';
import { notify } from '../../src/ui/toast.ts';

vi.mock('../../src/ui/toast', () => ({
  notify: { error: vi.fn(), warning: vi.fn(), info: vi.fn(), success: vi.fn() },
}));
vi.mock('../../src/platform/log', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

const unexpected = (detail: string): string =>
  `Something unexpected went wrong: ${detail}. If it keeps happening, report it at github.com/Infinitinker/Mockup-Director/issues.`;

describe('errorMessage', () => {
  it('shows the message of a UserError and its subclasses as it is', () => {
    const message = 'Not enough memory to load artwork this large. Choose a smaller artwork file.';
    expect(errorMessage(new UserError(message))).toBe(message);
    expect(errorMessage(new NewerLooksError(message))).toBe(message);
  });

  it('names a UserError', () => {
    expect(new UserError('x').name).toBe('UserError');
  });

  it('wraps the message of any other error, without its final period', () => {
    expect(errorMessage(new Error('Image element failed to load'))).toBe(unexpected('Image element failed to load'));
    expect(errorMessage(new TypeError('x is not a function.'))).toBe(unexpected('x is not a function'));
  });

  it('wraps a DOMException, by its name when it has no message', () => {
    expect(errorMessage(new DOMException('The quota has been exceeded.', 'QuotaExceededError'))).toBe(
      unexpected('The quota has been exceeded'),
    );
    expect(errorMessage(new DOMException('', 'AbortError'))).toBe(unexpected('AbortError'));
  });

  it('wraps strings and other values', () => {
    expect(errorMessage('session save failed')).toBe(unexpected('session save failed'));
    expect(errorMessage({ code: 7 })).toBe(unexpected('{"code":7}'));
    expect(errorMessage(42)).toBe(unexpected('42'));
    expect(errorMessage(undefined)).toBe(unexpected('undefined'));
  });

  it('leaves out an empty detail', () => {
    // biome-ignore lint/suspicious/useErrorMessage: tests the fallback for an empty message
    expect(errorMessage(new Error(''))).toBe(unexpected('Error'));
    expect(errorMessage('  ')).toBe(
      'Something unexpected went wrong. If it keeps happening, report it at github.com/Infinitinker/Mockup-Director/issues.',
    );
  });

  it('falls back to String() for a value JSON cannot write', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(errorMessage(cyclic)).toBe(unexpected('[object Object]'));
  });
});

describe('showError', () => {
  it('toasts a UserError with its message and logs it as a warning, under one title', () => {
    const e = new UserError('The file “x.png” is damaged. Choose another file.');
    showError('Could not load “x.png”', e);
    expect(notify.error).toHaveBeenCalledWith(
      'Could not load “x.png”',
      'The file “x.png” is damaged. Choose another file.',
    );
    expect(log.warn).toHaveBeenCalledWith('Could not load “x.png”', e);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('toasts any other error with the general message and logs it as an error', () => {
    const e = new TypeError('x is undefined');
    showError('Could not save the project', e);
    expect(notify.error).toHaveBeenCalledWith('Could not save the project', unexpected('x is undefined'));
    expect(log.error).toHaveBeenCalledWith('Could not save the project', e);
    expect(log.warn).not.toHaveBeenCalled();
  });
});
