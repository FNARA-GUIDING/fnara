/** For tests: answers from `files` by address. An `Error` is thrown, a missing address is a 404. */
export function fakeFetch(files: Record<string, unknown>) {
  const calls: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    calls.push(url);
    const body = files[url];
    if (body instanceof Error) throw body;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: body === undefined ? 404 : 200 });
  };
  return { fetch, calls };
}
