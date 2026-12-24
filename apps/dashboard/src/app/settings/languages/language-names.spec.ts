import { directionOf, languageName, usualCode } from './language-names';

describe('languages', () => {
  it('knows which are written from right to left', () => {
    expect(['ar', 'AR-tn', 'he', 'fa'].map(directionOf)).toEqual(['rtl', 'rtl', 'rtl', 'rtl']);
    expect(['en', 'fr', 'pt-BR'].map(directionOf)).toEqual(['ltr', 'ltr', 'ltr']);
  });

  it('writes codes the usual way, and leaves alone what it does not know', () => {
    expect(['FR', 'PT-br', 'en-x'].map(usualCode)).toEqual(['fr', 'pt-BR', 'en-x']);
  });

  it('names them, or shows the code', () => {
    expect(languageName('fr')).toBe('French');
    expect(languageName('qqq')).toBe('qqq');
    expect(languageName('en-x')).toBe('en-x');
  });
});
