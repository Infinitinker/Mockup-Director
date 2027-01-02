/** Checks README.md and README.pl.md against the code they describe: the number of models they state. */
import { describe, expect, it } from 'vitest';
import readme from '../README.md?raw';
import polishReadme from '../README.pl.md?raw';
import { MODELS } from '../src/models/registry.ts';

describe.each([
  {
    file: 'README.md',
    text: readme,
    sentence: 'Shows your artwork on N models',
    pattern: /Shows your artwork on (?<count>\d+) models/u,
  },
  {
    file: 'README.pl.md',
    text: polishReadme,
    sentence: 'Pokazuje Twoją grafikę na N modelach',
    pattern: /Pokazuje Twoją grafikę na (?<count>\d+) modelach/u,
  },
])('$file', ({ file, text, sentence, pattern }) => {
  it('states the number of models in MODELS', () => {
    const count = pattern.exec(text)?.groups?.count;
    if (count === undefined) {
      throw new Error(
        `${file} no longer says "${sentence}": update this test to the sentence that states the number of models.`,
      );
    }
    expect(Number(count), `the number of models in ${file}`).toBe(MODELS.length);
  });
});
