// Small helpers shared by the cloud stores.

/** Retries when a service asks us to slow down (HTTP 429 or 503), waiting as long as it says. */
export async function withRetry(send: () => Promise<Response>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await send();
    if (res.status !== 429 && res.status !== 503) return res;
    if (attempt >= 5) return res;
    const wait = Number(res.headers.get("Retry-After") ?? 0) * 1000 || 1000 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, wait));
  }
}

export class CloudError extends Error {
  constructor(
    service: string,
    public status: number,
    body: string,
  ) {
    super(`${service} error ${status}: ${body.slice(0, 300)}`);
  }
}

/** Splits "a/b/c.md" into its folder ("a/b") and name ("c.md"). */
export function splitPath(path: string): { folder: string; name: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { folder: "", name: path } : { folder: path.slice(0, i), name: path.slice(i + 1) };
}

/** "x/Title.md" → "x/Title (2).md", for when a name is taken. */
export function numbered(path: string, n: number): string {
  return path.replace(/(\.[^./]+)?$/, (ext) => ` (${n})${ext}`);
}
