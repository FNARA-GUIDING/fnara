import express from 'express';
import type { AddressInfo } from 'node:net';
import { csvLine, sendCsv } from './csv.js';

describe('csvLine', () => {
  it('quotes what would break the columns', () => {
    expect(csvLine(['a,b', 'say "hi"', 'two\nlines', 'plain', 3, true, null, undefined])).toBe('"a,b","say ""hi""","two\nlines",plain,3,true,,\r\n');
  });

  it('keeps a spreadsheet from running a text as a formula, and leaves numbers alone', () => {
    expect(csvLine(['=HYPERLINK("x")', '+1', '-1', '@a', -5])).toBe(`"'=HYPERLINK(""x"")",'+1,'-1,'@a,-5\r\n`);
  });

  it.each(['=1+1', '@SUM(A1)', '  =1+1', '＝1+1', '＋1', '－1', '＠a', '\t1', '\t=1'])('keeps %j from being a formula', (text) => {
    expect(csvLine([text])).toBe(`'${text.replace('\t=', "\t'=")}\r\n`);
  });

  it('keeps a formula out of the cells that a spreadsheet makes when it splits at semicolons or tabs', () => {
    expect(csvLine(['a;=1+1', 'a; @b;c', 'a\t+1'])).toBe("a;'=1+1,a;' @b;c,a\t'+1\r\n");
    expect(csvLine(['a\n=1+1;'])).toBe(`"a\n'=1+1;"\r\n`);
  });

  it('keeps other text as it is', () => {
    expect(csvLine(['a=b', 'fine ;-)', 'a;b', '1-2', 'سلام'])).toBe('a=b,fine ;-),a;b,1-2,سلام\r\n');
  });

  it('cannot be left to become a formula', () => {
    expect(csvLine(['x","=1+1'])).toBe('"x"",""=1+1"\r\n');
  });
});

it('a file that fails halfway does not look complete', async () => {
  const app = express().get('/', (_, response) => {
    const parts = async function* () {
      yield 'one\r\n';
      await new Promise((resolve) => setTimeout(resolve, 50));
      throw new Error('The database is away');
    };
    // The API logs it.
    sendCsv(response, 'a.csv', parts()).catch(() => {});
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow();
  } finally {
    server.close();
  }
});
