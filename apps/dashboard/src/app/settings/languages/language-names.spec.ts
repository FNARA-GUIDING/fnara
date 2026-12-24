import { directionOf, languageName } from './language-names';

describe('languages', () => {
  it('knows which are written from right to left', () => {
    expect(['ar', 'AR-tn', 'he', 'fa'].map(directionOf)).toEqual(['rtl', 'rtl', 'rtl', 'rtl']);
    expect(['en', 'fr', 'pt-BR'].map(directionOf)).toEqual(['ltr', 'ltr', 'ltr']);
  });

  it('names them, or shows the code', () => {
    expect(languageName('fr')).toBe('French');
    expect(languageName('qqq')).toBe('qqq');
    expect(languageName('en-x')).toBe('en-x');
  });
});
