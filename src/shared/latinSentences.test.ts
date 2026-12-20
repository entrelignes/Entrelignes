import { describe, expect, it } from 'vitest';
import { splitLatinSentences } from './latinSentences';

describe('splitLatinSentences', () => {
  it('does not split after Mr.', () => {
    const chunks = splitLatinSentences(
      'Mr. Utterson the lawyer was a man of a rugged countenance. He was austere with himself.',
    );
    expect(chunks).toHaveLength(2);
    expect(chunks[0].text.startsWith('Mr. Utterson')).toBe(true);
    expect(chunks[0].type).toBe('narration');
  });

  it('keeps a quoted sentence together when followed by lowercase', () => {
    const chunks = splitLatinSentences(
      '"Did you ever remark that door?" he asked; and when his companion had replied in the affirmative, "It is connected in my mind," added he, "with a very odd story."',
    );
    expect(chunks).toHaveLength(1);
    expect(chunks[0].type).toBe('dialogue');
  });

  it('does not split numbers or initials', () => {
    const chunks = splitLatinSentences('It cost 3.50 dollars. Then J. K. Smith came in.');
    expect(chunks).toHaveLength(2);
    expect(chunks[0].text).toBe('It cost 3.50 dollars.');
    expect(chunks[1].text).toBe('Then J. K. Smith came in.');
  });

  it('splits French sentences and marks dialogue', () => {
    const chunks = splitLatinSentences('« Bonjour, dit M. Dupont. » Elle sourit. Puis elle partit…');
    expect(chunks.map((c) => c.text)).toEqual([
      '« Bonjour, dit M. Dupont. »',
      'Elle sourit.',
      'Puis elle partit…',
    ]);
    expect(chunks[0].type).toBe('dialogue');
    expect(chunks[1].type).toBe('narration');
  });

  it('splits Spanish sentences', () => {
    const chunks = splitLatinSentences('¿Vienes? ¡Claro que sí! Dijo la Sra. García.');
    expect(chunks.map((c) => c.text)).toEqual([
      '¿Vienes?',
      '¡Claro que sí!',
      'Dijo la Sra. García.',
    ]);
  });

  it('splits German sentences and ignores z.B.', () => {
    const chunks = splitLatinSentences('Er kam z.B. um 3 Uhr. Dann ging er.');
    expect(chunks.map((c) => c.text)).toEqual(['Er kam z.B. um 3 Uhr.', 'Dann ging er.']);
  });

  it('does not swallow an opening quote as a closing quote', () => {
    const chunks = splitLatinSentences('It ended. "Hello," she said. Then she left.');
    expect(chunks.map((c) => c.text)).toEqual([
      'It ended.',
      '"Hello," she said.',
      'Then she left.',
    ]);
    expect(chunks[0].type).toBe('narration');
    expect(chunks[1].type).toBe('dialogue');
    expect(chunks[2].type).toBe('narration');
  });

  it('splits consecutive quoted utterances', () => {
    const chunks = splitLatinSentences('"Go away!" "I will not." He stayed.');
    expect(chunks.map((c) => c.text)).toEqual([
      '"Go away!"',
      '"I will not."',
      'He stayed.',
    ]);
    expect(chunks[0].type).toBe('dialogue');
    expect(chunks[1].type).toBe('dialogue');
    expect(chunks[2].type).toBe('narration');
  });

  it('treats the pronoun I. as a sentence end', () => {
    const chunks = splitLatinSentences('I said I. Then I left.');
    expect(chunks.map((c) => c.text)).toEqual(['I said I.', 'Then I left.']);
  });
});
