// A small Apricot API client for developer scripts (test data). The toolkit itself uses the
// Go client in server/apricot.go.

const API_BASE = process.env.APRICOT_API_BASE || "https://api.bonterra.network";

export interface FieldInfo {
  id: number;
  label: string;
  typeId: number;
  required: boolean;
  active: boolean;
  hidden: boolean;
  readonly: boolean;
  sectionId: number | null;
  order: number;
}

const attrsOf = (r: any): Record<string, any> => (Array.isArray(r?.attributes) ? (r.attributes[0] ?? {}) : (r?.attributes ?? {}));
const firstResource = (body: any) => (Array.isArray(body?.data) ? (body.data[0] ?? null) : (body?.data ?? null));

export class ApricotClient {
  private tokenValue: { token: string; expiresAt: number } | null = null;

  constructor(
    private name: string,
    private clientId: string,
    private clientSecret: string,
  ) {}

  private async token(): Promise<string> {
    if (this.tokenValue && this.tokenValue.expiresAt > Date.now() + 60_000) return this.tokenValue.token;
    const res = await fetch(`${API_BASE}/v1/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: this.clientId, client_secret: this.clientSecret, audience: "https://api.bonterra.network" }),
    });
    if (!res.ok) throw new Error(`Token request failed (${res.status}): ${await res.text()}`);
    const j = (await res.json()) as { access_token: string; expires_in?: number };
    this.tokenValue = { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
    return j.access_token;
  }

  async request(method: string, path: string, opts: { query?: Record<string, string | number>; json?: unknown } = {}): Promise<any> {
    const qs = new URLSearchParams(Object.entries(opts.query ?? {}).map(([k, v]) => [k, String(v)]));
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${API_BASE}/v1/apricot${path}${qs.size ? `?${qs}` : ""}`, {
        method,
        headers: { Authorization: `Bearer ${await this.token()}`, ...(opts.json !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
      });
      if ([429, 502, 503, 504].includes(res.status) && attempt < 3) {
        await Bun.sleep(1000 * 2 ** attempt);
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw Object.assign(new Error(`${method} ${path} failed (${res.status}): ${text.slice(0, 300)}`), { status: res.status });
      return text ? JSON.parse(text) : {};
    }
  }

  async fields(formId: number): Promise<FieldInfo[]> {
    const body = await this.request("GET", `/forms/${formId}/fields`, { query: { "page[size]": 100, "page[number]": 1 } });
    const flag = (v: unknown) => v === 1 || v === true || v === "1";
    return (body.data ?? []).map((f: any) => {
      const a = attrsOf(f);
      return {
        id: Number(f.id),
        label: String(a.label ?? `Field ${f.id}`),
        typeId: Number(a.field_type_id ?? a.field_type ?? 0),
        required: flag(a.is_required ?? a.required),
        active: a.active === undefined ? true : flag(a.active),
        hidden: flag(a.is_hidden),
        readonly: flag(a.is_readonly),
        sectionId: a.section_id != null ? Number(a.section_id) : null,
        order: Number(a.sort_order ?? a.order ?? 0),
      };
    });
  }

  async getRecord(id: number): Promise<{ id: number; attributes: Record<string, any> } | null> {
    try {
      const r = firstResource(await this.request("GET", `/records/${id}`));
      return r ? { id: Number(r.id), attributes: attrsOf(r) } : null;
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  }
}
