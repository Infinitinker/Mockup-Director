/**
 * What the interface says about an error (`errorMessage`): a UserError's own message, a general
 * message with the raw text as detail for anything else.
 */
import { describe, expect, it } from 'vitest';
import { UserError } from '../../src/core/errors.ts';
import { NewerLooksError } from '../../src/project/looks.ts';
import { errorMessage } from '../../src/ui/errors.ts';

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
