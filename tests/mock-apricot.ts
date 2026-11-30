// A stand-in for the Apricot API, for testing big runs without touching a real organization.
// Mimics the behaviour verified against the real API: the multipart part must be named
// field_<id>, single-record GETs show field_<id>_name/_size, the list endpoint omits them,
// several filter[...] params AND together, dates are YYYY-MM-DD.
//
//   bun tests/mock-apricot.ts            (listens on :4999, 5,000 records)
//   MOCK_RECORDS=20000 MOCK_LATENCY=150 bun tests/mock-apricot.ts
//
// Form 901 "Mock Students (create test)" takes new records, with the rules verified on form 118
// (2026-11-29): Apricot's duplicate check, strict options, US phone and SSN checks, required
// address parts, and the gaps (a missing required date is stored as 0000-00-00, "2:30 PM" loses its
// PM, locked fields are written). A create with files (multipart) fails like the real one.
//   MOCK_LOSE_ANSWER=0.05   creates the record but answers 502, for 5% of creates
//
// Controls:  POST /__mock/outage?seconds=30   every API call returns 503 for a while
//            GET  /__mock/stats               uploads received, duplicates, etc.
//            POST /__mock/reset               forget all uploaded files

const PORT = Number(process.env.MOCK_PORT) || 4999;
const RECORDS = Number(process.env.MOCK_RECORDS) || 5000;
const LATENCY = Number(process.env.MOCK_LATENCY) || 120;
const ERROR_RATE = Number(process.env.MOCK_ERROR_RATE ?? 0.01); // 429s and 502s, which the client should retry
const FORM = 900;
const F = { name: 10, dob: 11, client: 12, consent: 20, intake: 21, photo: 22 };
const LOAD_FORM = 901;
const LOSE_ANSWER = Number(process.env.MOCK_LOSE_ANSWER ?? 0);
const L = { name: 30, dob: 31, sport: 32, lang: 33, radio: 34, check: 35, phone: 36, addr: 37, email: 38, ssn: 39, time: 40, attach: 41, notes: 42, studentId: 43 };
const loadFields = () => {
  const f = (id: number, label: string, type: number, order: number, more: Record<string, unknown> = {}, options: string[] = [], props: Record<string, string> = {}) => ({
    id,
    type: "fields",
    attributes: {
      label, field_type_id: type, active: 1, is_hidden: 0, is_readonly: 0, is_required: 0, is_duplicate: 0, sort_order: order,
      section_id: order <= 6 ? 1 : order <= 11 ? 2 : 3, ...more,
      field_options: options.map((value, i) => ({ id: id * 100 + i, value, sort_order: i })),
      field_properties: Object.entries(props).map(([type, value]) => ({ type, value })),
    },
  });
  return [
    f(L.name, "Name", 5, 1, { is_required: 1, is_duplicate: 1 }),
    f(L.dob, "Date of Birth", 17, 2, { is_required: 1, is_duplicate: 1 }, [], { latest_allowed: "today" }),
    f(L.sport, "Sport Preference", 23, 3, { is_required: 1 }, ["Football", "Soccer", "Rowing", "Tennis", "Cross Country"]),
    f(L.lang, "Preferred Language", 22, 4, {}, ["English", "Spanish", "Hmong", "Chinese (Mandarin, Cantonese, etc)"], { allow_other: "1" }),
    f(L.radio, "Grade Band", 24, 5, {}, ["Elementary", "Middle", "High"]),
    f(L.check, "Services", 26, 6, {}, ["Tutoring", "Mentoring", "Meals"]),
    f(L.phone, "Phone Number", 19, 7, {}, [], { phone_type: "US" }),
    f(L.addr, "Address", 69, 8, {}, [], { require_line1: "1", require_city: "1", require_zip: "1" }),
    f(L.email, "Email", 11, 9),
    f(L.ssn, "Social Security Number", 16, 10, {}, [], { secure_field: "1" }),
    f(L.time, "Pickup Time", 30, 11, {}, [], { time_type: "12" }),
    f(L.attach, "Release Form", 29, 12),
    f(L.notes, "Notes", 4, 13, {}, [], { char_limit: "500" }),
    f(L.studentId, "Student ID", 91, 14, { is_readonly: 1 }),
  ];
};

const first = ["Jane", "Sam", "Maria", "Ahmed", "Li", "Olu", "Priya", "Tom", "Ana", "Kofi", "Mei", "Jose", "Fatima", "Ivan", "Grace"];
const last = ["Doe", "Lee", "Garcia", "Khan", "Wong", "Adeyemi", "Patel", "Smith", "Silva", "Mensah", "Chen", "Lopez", "Ali", "Petrov", "Okafor"];

export function mockPeople(n = RECORDS) {
  return Array.from({ length: n }, (_, i) => {
    const y = 1950 + (i % 55);
    const m = 1 + (i % 12);
    const d = 1 + (i % 28);
    return {
      id: 100_000 + i,
      first: first[i % first.length]!,
      last: `${last[Math.floor(i / first.length) % last.length]}${i >= 225 ? Math.floor(i / 225) : ""}`,
      dob: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      client: `C-${String(i + 1).padStart(5, "0")}`,
    };
  });
}

if (import.meta.main) {
  const people = new Map(mockPeople().map((p) => [p.id, p]));
  const files = new Map<string, { name: string; size: number }>(); // `${record}:${field}`
  const created = new Map<number, Record<string, unknown>>(); // records created on LOAD_FORM
  const createdKeys = new Set<string>(); // for the duplicate check, so it stays fast with many records
  let nextCreated = 500_000;
  const createStats = { creates: 0, refusedDuplicates: 0, lostAnswers: 0, refused: 0, multipart: 0, updates: 0 };
  const uploads = new Map<string, number>();
  let outageUntil = 0;
  let requests = 0;
  let maxConcurrent = 0;
  let concurrent = 0;

  const attrs = (id: number, withFiles: boolean) => {
    const p = people.get(id)!;
    const a: Record<string, unknown> = {
      form_id: FORM,
      parent_id: 0,
      [`field_${F.name}_first`]: p.first,
      [`field_${F.name}_last`]: p.last,
      [`field_${F.dob}`]: p.dob,
      [`field_${F.client}`]: p.client,
    };
    if (withFiles)
      for (const fid of [F.consent, F.intake, F.photo]) {
        const f = files.get(`${id}:${fid}`);
        a[`field_${fid}_name`] = f?.name ?? "";
        a[`field_${fid}_size`] = f?.size ?? 0;
      }
    return a;
  };

  const err = (status: number, detail: string) => Response.json({ errors: [{ status, detail }] }, { status });

  const createdAttrs = (id: number, withFiles: boolean) => {
    const a: Record<string, unknown> = { ...created.get(id)! };
    delete a[`field_${L.ssn}`]; // secure: the API user can't read it back
    if (withFiles) {
      const f = files.get(`${id}:${L.attach}`);
      a[`field_${L.attach}_name`] = f?.name ?? "";
      a[`field_${L.attach}_size`] = f?.size ?? 0;
    }
    return a;
  };

  // PUT /records/{id} like the real API (form 118, 2026-11-29): only the fields sent change, "" clears,
  // null is ignored, form_id must be the record's own (else a 500 QueryError), required fields and
  // options are checked. Works on records created on LOAD_FORM.
  async function updateRecord(id: number, req: Request) {
    const rec = created.get(id);
    if (!rec) return err(404, "Validation error: Invalid Record ID");
    const a = ((await req.json()) as { attributes?: Record<string, unknown> }).attributes ?? {};
    if (typeof a.form_id !== "number") return err(400, "Internal Error: attributes.form_id in body should be integer");
    if (a.form_id !== LOAD_FORM) return Response.json({ errors: [{ status: 500, code: "INTERNAL_SERVER_ERROR", detail: "QueryError: Please try again. If this problem persists, contact Support for further assistance." }] }, { status: 500 });
    const fields = loadFields();
    const opts = (fid: number) => fields.find((f) => f.id === fid)!.attributes.field_options.map((o) => o.value);
    const problems: { status: number; detail: string; meta: { field_id: number } }[] = [];
    if (a[`field_${L.name}_last`] === "" && a[`field_${L.name}_first`] === "") problems.push({ status: 400, detail: "BadRequest: Missing information for Required Field: Name", meta: { field_id: L.name } });
    if (a[`field_${L.dob}`] === "") problems.push({ status: 400, detail: "BadRequest: Missing value for field: Date of Birth", meta: { field_id: L.dob } });
    if (a[`field_${L.sport}`] === "") problems.push({ status: 400, detail: "BadRequest: Missing value for field: Sport Preference", meta: { field_id: L.sport } });
    for (const fid of [L.sport, L.radio, L.check]) {
      const v = a[`field_${fid}`];
      if (typeof v === "string" && v) for (const part of v.split("|")) if (!opts(fid).includes(part)) problems.push({ status: 500, detail: `Error: '${part}' Not a valid option`, meta: { field_id: fid } });
    }
    if (problems.length) return Response.json({ errors: problems }, { status: problems.some((x) => x.status === 500) ? 500 : 400 });
    for (const [k, v] of Object.entries(a)) if (v !== null && /^field_\d+/.test(k) && fields.some((f) => k.startsWith(`field_${f.id}`))) rec[k] = v;
    createStats.updates++;
    return Response.json({ data: [{ id, type: "records", attributes: createdAttrs(id, false) }] });
  }

  // POST /records with the behaviour of the real API (form 118, 2026-11-29).
  async function createRecord(req: Request) {
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/")) {
      createStats.multipart++;
      return Response.json({ errors: [{ status: 500, detail: "Error: Unexpected end of form" }] }, { status: 500 });
    }
    const body = (await req.json()) as { attributes?: Record<string, unknown> };
    const a = body.attributes ?? {};
    if (Number(a.form_id) !== LOAD_FORM) return err(400, "BadRequest: This form doesn't take records in the mock");
    const problems: { status: number; detail: string; meta?: { field_id: number }; code?: string }[] = [];
    const s = (k: string) => String(a[k] ?? "").trim();
    const fail = (status: number, id: number, detail: string) => problems.push({ status, detail, meta: { field_id: id } });
    const fields = loadFields();
    const opts = (id: number) => fields.find((f) => f.id === id)!.attributes.field_options.map((o) => o.value);
    if (!s(`field_${L.name}_first`) && !s(`field_${L.name}_middle`) && !s(`field_${L.name}_last`)) fail(400, L.name, "BadRequest: Missing information for Required Field: Name");
    if (!s(`field_${L.sport}`)) fail(400, L.sport, "BadRequest: Missing value for field: Sport Preference");
    for (const id of [L.sport, L.radio, L.check]) for (const part of s(`field_${id}`) ? s(`field_${id}`).split("|") : []) if (!opts(id).includes(part)) fail(500, id, `Error: '${part}' Not a valid option`);
    const phone = s(`field_${L.phone}`);
    if (phone && !/^(\(\d{3}\) ?|\d{3}[-.]?)\d{3}[-.]?\d{4}$/.test(phone)) fail(500, L.phone, "ValidationError: Invalid US phone format");
    const email = s(`field_${L.email}`);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(500, L.email, "ValidationError: E-mail must be in valid e-mail format");
    const ssn = s(`field_${L.ssn}`);
    if (ssn && !/^\d{3}-?\d{2}-?\d{4}$/.test(ssn)) fail(500, L.ssn, "ValidationError: Not a valid Social Security Number");
    const addr = ["line1", "city", "zip"].map((part) => s(`field_${L.addr}_${part}`));
    if (["line1", "line2", "city", "state", "zip"].some((part) => s(`field_${L.addr}_${part}`))) {
      if (!addr[1]) fail(500, L.addr, "ValidationError: Please provide a city");
      if (addr[2] && !/^\d{5}(-\d{4})?$/.test(addr[2])) fail(500, L.addr, "ValidationError: Please provide a valid ZIP code (##### or #####-####)");
    }
    if (problems.length) {
      createStats.refused++;
      return Response.json({ errors: problems }, { status: problems.some((x) => x.status === 500) ? 500 : 400 });
    }
    const key = ["first", "middle", "last"].map((part) => s(`field_${L.name}_${part}`).toLowerCase()).join("|") + "|" + (s(`field_${L.dob}`) || "0000-00-00");
    if (createdKeys.has(key)) {
        createStats.refusedDuplicates++;
        return Response.json({ errors: [{ status: 400, code: "VALIDATION_ERROR", detail: `Validation error: is_duplicate field_${L.name}_first, field_${L.name}_middle, field_${L.name}_last, field_${L.dob} failed duplicate check` }] }, { status: 400 });
      }
    const rec: Record<string, unknown> = { form_id: LOAD_FORM, parent_id: 0 };
    for (const [k, v] of Object.entries(a)) if (/^field_\d+/.test(k) && fields.some((f) => k.startsWith(`field_${f.id}`))) rec[k] = v;
    if (!rec[`field_${L.dob}`]) rec[`field_${L.dob}`] = "0000-00-00"; // the real API doesn't enforce the required date
    const t = s(`field_${L.time}`).match(/^(\d{1,2}):(\d{2})/);
    if (t) rec[`field_${L.time}`] = `${t[1]!.padStart(2, "0")}:${t[2]}:00`; // "2:30 PM" loses its PM, like the real API
    const id = nextCreated++;
    created.set(id, rec);
    createdKeys.add(key);
    createStats.creates++;
    if (Math.random() < LOSE_ANSWER) {
      createStats.lostAnswers++;
      return err(502, "Bad Gateway");
    }
    return Response.json({ data: [{ id, type: "records", attributes: createdAttrs(id, false) }] }, { status: 201 });
  }
  const field = (id: number, label: string, type: number, order: number) => ({ id, type: "fields", attributes: { label, field_type_id: type, active: 1, is_hidden: 0, sort_order: order } });

  Bun.serve({
    port: PORT,
    idleTimeout: 120,
    async fetch(req) {
      const url = new URL(req.url);
      const p = url.pathname;
      if (p === "/__mock/outage") {
        outageUntil = Date.now() + Number(url.searchParams.get("seconds") ?? 30) * 1000;
        return Response.json({ ok: true });
      }
      if (p === "/__mock/reset") {
        files.clear();
        uploads.clear();
        return Response.json({ ok: true });
      }
      if (p === "/__mock/stats") {
        const dup = [...uploads.values()].filter((n) => n > 1).length;
        return Response.json({ requests, maxConcurrent, attachedFiles: files.size, uploadCalls: [...uploads.values()].reduce((a, b) => a + b, 0), recordsWithRepeatUploads: dup, createdRecords: created.size, ...createStats });
      }

      requests++;
      concurrent++;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      try {
        await Bun.sleep(LATENCY * (0.5 + Math.random()));
        if (Date.now() < outageUntil) return err(503, "Service Unavailable");
        if (p === "/v1/oauth/token") return Response.json({ access_token: `mock-${Date.now()}`, expires_in: 3600 });
        if (!req.headers.get("authorization")?.startsWith("Bearer mock-")) return err(401, "Unauthorized");
        if (Math.random() < ERROR_RATE) return Math.random() < 0.5 ? err(429, "Too Many Requests") : err(502, "Bad Gateway");

        if (p === "/v1/apricot/users/info") return Response.json({ data: [{ id: 1, attributes: { org_id: 9999, name_first: "Mock", name_last: "Admin" } }] });
        if (p === "/v1/apricot/forms")
          return Response.json({
            data: [
              { id: FORM, attributes: { name: "Mock Clients (test)", parent_id: 0, active: 1 } },
              { id: LOAD_FORM, attributes: { name: "Mock Students (create test)", parent_id: 0, active: 1, can_create: 1, program_assignment_type: 1, programs: [] } },
            ],
            meta: { "total-pages": 1 },
          });
        if (p === `/v1/apricot/forms/${LOAD_FORM}/fields`) return Response.json({ data: loadFields(), meta: { "total-pages": 1 } });
        if (p === `/v1/apricot/forms/${LOAD_FORM}`)
          return Response.json({ data: [{ id: LOAD_FORM, attributes: { name: "Mock Students (create test)", sections: [{ id: 1, name: "Student Information", sort_order: 1 }, { id: 2, name: "Contact Information", sort_order: 2 }, { id: 3, name: "Documents", sort_order: 3 }] } }] });
        if (p === `/v1/apricot/forms/${LOAD_FORM}/userPrograms` || p === `/v1/apricot/forms/${FORM}/userPrograms`) return Response.json({ meta: { count: 0 }, data: [] });

        if (p === "/v1/apricot/records" && req.method === "POST") return createRecord(req);
        const upd = p.match(/^\/v1\/apricot\/records\/(\d+)$/);
        if (upd && req.method === "PUT") return updateRecord(Number(upd[1]), req);
        if (p === `/v1/apricot/forms/${FORM}/fields`)
          return Response.json({
            data: [
              field(F.name, "Name", 5, 1),
              field(F.dob, "Date of Birth", 17, 2),
              field(F.client, "Client Number", 1, 3),
              field(F.consent, "Consent Form", 29, 4),
              field(F.intake, "Intake Form", 29, 5),
              field(F.photo, "Photo", 72, 6),
            ],
            meta: { "total-pages": 1 },
          });

        const one = p.match(/^\/v1\/apricot\/records\/(\d+)$/);
        if (one && req.method === "GET") {
          const id = Number(one[1]);
          if (created.has(id)) return Response.json({ data: [{ id, type: "records", attributes: createdAttrs(id, true) }] });
          if (!people.has(id)) return err(404, "Not found");
          return Response.json({ data: [{ id, type: "records", attributes: attrs(id, true) }] });
        }

        if (p === "/v1/apricot/records" && req.method === "GET") {
          const filters = [...url.searchParams].filter(([k]) => k.startsWith("filter[")).map(([k, v]) => [k.slice(7, -1), v.toLowerCase()] as const);
          const out = [];
          if (url.searchParams.get("form_id") === String(LOAD_FORM)) {
            for (const id of created.keys()) {
              const a = createdAttrs(id, false);
              if (filters.every(([k, v]) => String(a[k] ?? "").toLowerCase() === v)) out.push({ id, type: "records", attributes: a });
              if (out.length >= 25) break;
            }
            return Response.json({ data: out, meta: { count: out.length } });
          }
          for (const id of people.keys()) {
            const a = attrs(id, false);
            if (filters.every(([k, v]) => String(a[k] ?? "").toLowerCase() === v)) out.push({ id, type: "records", attributes: a });
            if (out.length >= 25) break;
          }
          return Response.json({ data: out, meta: { count: out.length } });
        }

        const up = p.match(/^\/v1\/apricot\/records\/(\d+)\/attachment\/(\d+)$/);
        if (up && req.method === "POST") {
          const [id, fid] = [Number(up[1]), Number(up[2])];
          if (!people.has(id) && !created.has(id)) return err(404, "Not found");
          const form = await req.formData();
          const part = form.get(`field_${fid}`);
          if (!(part instanceof Blob)) return Response.json({ data: [] }); // like the real API: 200, nothing attached
          const name = (part as File).name;
          if (/\.(exe|heic)$/i.test(name)) return err(400, `FilesError: field_${fid} File type application/octet-stream not allowed`);
          if (part.size > 10_485_760) return err(413, "Request Entity Too Large");
          // Like the real API (verified 2026-11-26): an upload saves the whole record as it was when
          // the upload began, so a simultaneous upload to another field on the same record is lost.
          const snapshot = [F.consent, F.intake, F.photo].map((f) => [f, files.get(`${id}:${f}`)] as const);
          await Bun.sleep(LATENCY + part.size / 50_000);
          for (const [f, v] of snapshot) {
            if (f === fid) continue;
            if (v) files.set(`${id}:${f}`, v);
            else files.delete(`${id}:${f}`);
          }
          files.set(`${id}:${fid}`, { name, size: part.size });
          uploads.set(`${id}:${fid}`, (uploads.get(`${id}:${fid}`) ?? 0) + 1);
          return Response.json({ data: [{ id, type: "records" }] });
        }
        return err(404, `Mock doesn't know ${req.method} ${p}`);
      } finally {
        concurrent--;
      }
    },
  });
  console.log(`Mock Apricot API on http://127.0.0.1:${PORT} with ${RECORDS} records (form ${FORM})`);
}
