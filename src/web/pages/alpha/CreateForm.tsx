// ALPHA: design a form on a canvas and create it in Apricot through the Form Designer's own calls.
// Left: field types to drag in. Middle: the form as Apricot lays it out, sections of rows with up to 9
// fields side by side. Right: the selected field, section or form. Sending is in send.tsx.
// The design is saved in the toolkit as it changes (server/form_designs.go); FormsPage.tsx lists them.
//
// Dragging: the canvas always shows the form as it would be if you dropped now. The dragged field is a
// dashed slot in that picture and the other fields slide aside (FLIP animation). Drop places are
// worked out against the form *without* the dragged field ("base"), so the picture moving under the
// pointer never changes where the drop goes.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlignLeft, ArrowDown, ArrowUp, AtSign, Calculator, Calendar, CalendarClock, ChevronDown, CircleDot, Clock, Code, Copy, DollarSign, FileText, Files, FlaskConical,
  Globe, GraduationCap, Hash, History, Image as ImageIcon, Link2, ListChecks, ListOrdered, Lock, Mail, MapPin, PenLine, Paperclip, Phone, Plus, Redo2, Rocket,
  Shield, SlidersHorizontal, Sparkles, SquareCheck, Target, Trash2, Type, Undo2, User, UserPlus, Users, Wand2,
  ChevronLeft, Check as CheckIcon, CloudOff, CopyPlus, StickyNote,
} from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Chip, cx, Fact, Input, OrgBadge, plural, Spinner } from "../../components/ui";
import { Combobox } from "../../components/Combobox";
import { Modal, SidePanel } from "../../components/Overlay";
import { useConfirm } from "../../components/Dialog";
import { FromTab, FromToolkit, learnScript } from "./send";
import { BUILTIN_CATALOG, EXTRA_SETTINGS } from "./builtin-catalog";
import {
  CALC_INPUTS, calcSlots, canDrop, copyField, isCalcInput, defaultSettings, FIELD_TYPES, findField, hasOptions, holdsValue, LOOKUP_PARTS, MAX_COLUMNS, newField, newId, noRequiredParts, optionStyle, place, REF_TYPES, removeField, startOptions,
  publishChecklist, toRequestSections, typeName, canDuplicate, type ChecklistItem, FORM_SETTINGS, RECORD_NAME_SYSTEM, RECORD_NAME_TYPES,
  updateField, withNewGuids, isTier2, liveRules, toRequestRules, type Design, type DRule, type FormSettingDef, type DField, type Drop, type DSection,
} from "./layout";
import type { AlphaCatalog, AlphaFieldSettings, AlphaPropDef, AlphaRule, Connection, FormDesign, FormSummary } from "../../../shared/types";
import { ruleIssues } from "../../../formkit/rules";
import { FormPreview } from "../../../formkit/FormPreview";
import { FormLogic, rulesUsing, shownByRules } from "./FormLogic";

/** Lists read live from the connection: null while loading. */
interface OrgLists {
  users: { id: number; name: string; username: string; type: string }[] | null;
  programs: { id: number; name: string }[] | null;
}

type Selection = { kind: "field"; id: string } | { kind: "section"; id: string } | null;

interface DragState {
  field: DField;
  fromPalette: boolean;
  /** The form without the dragged field. Drops refer to it. */
  base: DSection[];
  /** Where a canvas field came from, in base terms: dropping it there changes nothing. */
  origin: Drop | null;
  drop: Drop | null;
  /** landed: the chip has arrived and fades out over the real field, already in place. */
  phase: "drag" | "settle" | "cancel" | "landed";
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * The chip in your hand, moved once per frame outside React. While dragging it's always the size of a
 * palette item; a field picked up from the canvas shrinks into it, and on release it grows into the
 * slot and fades into the real field.
 */
interface Motion {
  x: number;
  y: number;
  /** Pointer last frame, smoothed horizontal speed, and the tilt it gives. */
  px: number;
  vx: number;
  tilt: number;
  pickedAt: number;
  /** Where it was picked up: the card or palette item, and the grab point inside it. */
  from: Box & { offX: number; offY: number };
  /** The chip's last drawn box, for landing from there. */
  drawn: Box;
  land?: { at: number; from: Box; to?: Box; tries: number; committed?: boolean; fadeAt?: number };
}

const CHIP = { w: 232, h: 46, offX: 28, offY: 23 };
const MORPH_MS = 170;
const LAND_MS = 220;
const FADE_MS = 120;
const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const TYPE_ICONS: Record<number, typeof Type> = {
  1: Type, 4: AlignLeft, 2: Hash, 13: Hash, 14: DollarSign, 11: AtSign, 19: Phone, 7: Globe, 16: Shield, 17: Calendar, 30: Clock, 5: User,
  6: MapPin, 69: MapPin, 8: GraduationCap, 9: MapPin, 22: ChevronDown, 23: ListChecks, 24: CircleDot, 26: SquareCheck, 27: FileText, 29: Paperclip, 72: ImageIcon,
  3: History, 28: Code, 31: Target, 32: CalendarClock, 38: Link2, 40: Mail, 45: Calculator, 46: Calculator, 47: Calculator, 48: Calculator, 68: Calculator,
  56: Calculator, 57: Calculator, 58: Calculator, 93: Calculator, 49: Sparkles, 50: Sparkles, 89: Sparkles, 91: Sparkles, 61: PenLine, 62: SlidersHorizontal,
  64: Wand2, 67: UserPlus, 70: Lock, 75: Globe, 100: Globe, 76: ChevronDown, 77: CircleDot, 88: Users, 92: Calendar, 101: ListOrdered, 102: Files,
};
const TypeIcon = ({ type, className }: { type: number; className?: string }) => {
  const I = TYPE_ICONS[type] ?? Type;
  return <I className={className ?? "size-3.5"} />;
};

const effectiveDefault = (_type: number, d: AlphaPropDef) => d.default;

/** The designer leaves some labels as raw names ("link to"): capitalize those that are all lowercase. */
const niceLabel = (label: string) =>
  label === label.toLowerCase() ? label.replace(/\b(id|ids)\b/g, (m) => m.toUpperCase()).replace(/\b\w/g, (c) => c.toUpperCase()) : label;
const withNiceLabels = (defs?: AlphaPropDef[]) => defs?.map((d) => ({ ...d, label: niceLabel(d.label) }));

/** The learned settings, for previews that depend on them (Address Lookup's parts). */
const CatalogContext = createContext<AlphaCatalog | null>(null);
/** Every field's label by GUID, for previews that name other fields (calculations, Auto Populate). */
const LabelsContext = createContext<Map<string, string>>(new Map());
/** The form is Tier 2: some types can't have a duplicate check. */
const Tier2Context = createContext(false);
/** Fields (by GUID) and sections (by id) a rule shows: they start hidden. */
const ShownContext = createContext<Set<string>>(new Set());

const firstDesign = (): Design => ({ name: "", parentId: 0, sections: [{ id: newId("s"), name: "Main", rows: [] }] });
/** A saved design, with anything missing filled in. */
const readDesign = (d: unknown): Design => {
  const x = (d ?? {}) as Partial<Design>;
  return { name: x.name ?? "", parentId: x.parentId ?? 0, sections: x.sections?.length ? x.sections : firstDesign().sections, formProps: x.formProps ?? {}, tier2: x.tier2 ?? (x.parentId ?? 0) > 0, ...(x.rules?.length ? { rules: x.rules } : {}) };
};

/** Undo and redo. Typing into one box counts as one change until you pause. */
function useHistory(initial: Design) {
  const [state, setState] = useState({ past: [] as Design[], present: initial, future: [] as Design[] });
  const last = useRef<{ key: string; at: number } | null>(null);
  const commit = (next: Design, typingKey?: string) => {
    const now = Date.now();
    const merge = !!typingKey && last.current?.key === typingKey && now - last.current.at < 1200;
    last.current = typingKey ? { key: typingKey, at: now } : null;
    setState((h) => (merge ? { ...h, present: next } : { past: [...h.past, h.present].slice(-100), present: next, future: [] }));
  };
  const undo = () => setState((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] } : h));
  const redo = () => setState((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) } : h));
  return { design: state.present, commit, undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

type SaveState = "saved" | "waiting" | "saving" | "failed";

/**
 * The designer for a new form (no designId) or a saved one. A new form is saved the first time it
 * changes; onSaved then gets its ID, for the page's address.
 */
export function CreateFormAlpha({ connection, designId, onSaved, onBack, onOpen, backLabel = "Forms", notes }: {
  connection: Connection;
  designId?: string;
  onSaved: (id: string) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  /** Where the way back goes: the Forms page, or another module that opens the canvas. */
  backLabel?: string;
  /** Notes that came with the design (what a translation changed or left out), shown in a side panel. */
  notes?: { title: string; items: string[] };
}) {
  const [loaded, setLoaded] = useState<{ design: Design; saved: FormDesign | null } | null>(designId ? null : { design: firstDesign(), saved: null });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (designId) api.design(designId).then((d) => setLoaded({ design: readDesign(d.design), saved: d })).catch((e) => setError((e as Error).message));
  }, []);
  if (error) {
    return (
      <div className="max-w-xl mx-auto py-10 space-y-4">
        <Callout tone="red">{error}</Callout>
        <Button variant="secondary" icon={<ChevronLeft className="size-4" />} onClick={onBack}>{backLabel}</Button>
      </div>
    );
  }
  if (!loaded) return <div className="py-16 grid place-items-center"><Spinner label="Opening the form…" /></div>;
  return <Designer connection={connection} initial={loaded.design} initialSaved={loaded.saved} onSaved={onSaved} onBack={onBack} onOpen={onOpen} backLabel={backLabel} notes={notes} />;
}

/** The last save of any designer, so the Forms page can wait for a save made on the way out. */
let lastSave: Promise<unknown> = Promise.resolve();
export const afterSaves = () => lastSave;

/** Saves the design a moment after each change, one save at a time, and once more when the page closes. */
function useAutosave(design: Design, connectionId: string, initialSaved: FormDesign | null, onSaved: (id: string) => void) {
  const [saved, setSaved] = useState<FormDesign | null>(initialSaved);
  const [state, setState] = useState<SaveState>("saved");
  const id = useRef(initialSaved?.id ?? null);
  const queued = useRef<Design>(design);
  const pending = useRef<Design | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);

  const flush = () => {
    clearTimeout(timer.current);
    const d = pending.current;
    if (!d) return chain.current;
    pending.current = null;
    setState("saving");
    chain.current = chain.current
      .then(async () => {
        const r = id.current ? await api.saveDesign(id.current, d) : await api.addDesign(connectionId, d);
        if (!id.current) {
          id.current = r.id;
          if (mounted.current) onSaved(r.id);
        }
        setSaved(r);
        if (!pending.current) setState("saved");
      })
      .catch(() => {
        pending.current ??= d;
        setState("failed");
      });
    lastSave = chain.current;
    return chain.current;
  };

  useEffect(() => {
    if (design === queued.current) return;
    queued.current = design;
    pending.current = design;
    setState("waiting");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  }, [design]);

  useEffect(() => {
    // Closing the tab with a change not yet saved: the browser asks first.
    const away = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", away);
    return () => {
      window.removeEventListener("beforeunload", away);
      mounted.current = false;
      flush();
    };
  }, []);

  /** Saves now; the saved design's ID, once there is one. */
  const saveNow = async () => {
    await flush();
    return id.current;
  };
  return { saved, setSaved, state, retry: () => void flush(), saveNow };
}

function Designer({ connection, initial, initialSaved, onSaved, onBack, onOpen, backLabel, notes }: {
  connection: Connection;
  initial: Design;
  initialSaved: FormDesign | null;
  onSaved: (id: string) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  backLabel: string;
  notes?: { title: string; items: string[] };
}) {
  const [showNotes, setShowNotes] = useState(false);
  const { design, commit, undo, redo, canUndo, canRedo } = useHistory(initial);
  const autosave = useAutosave(design, connection.id, initialSaved, onSaved);
  const [copying, setCopying] = useState(false);
  const [selected, setSelected] = useState<Selection>(null);
  const [forms, setForms] = useState<FormSummary[]>([]);
  // Learned settings, if any, over the ones built in.
  const [learned, setLearned] = useState<AlphaCatalog | null>(null);
  const catalog: AlphaCatalog = { learnedAt: learned?.learnedAt ?? BUILTIN_CATALOG.learnedAt, types: { ...BUILTIN_CATALOG.types, ...(learned?.types ?? {}) }, queries: learned?.queries };
  // Users and programs, live from the connection, for settings that pick one.
  const [org, setOrg] = useState<OrgLists>({ users: null, programs: null });
  const hasLearned = !!learned && Object.keys(learned.types).length > 0;
  const [learning, setLearning] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const motion = useRef<Motion | null>(null);
  const [sending, setSending] = useState(false);
  /** Design: the canvas. Preview: the form as people will fill it in, with form logic working. */
  const [mode, setMode] = useState<"design" | "preview">("design");
  // The organization's forms again when the Create window opens (and closes, above), so a name taken since the
  // page opened is caught.
  useEffect(() => {
    if (sending) api.forms(connection.id).then(setForms).catch(() => {});
  }, [sending, connection.id]);
  // The field or section being renamed in place on the canvas.
  const [renaming, setRenaming] = useState<string | null>(null);
  /** Label and Label (HTML) have their text in the panel: double-clicking one goes there instead. */
  const rename = (f: DField) => {
    setSelected({ kind: "field", id: f.id });
    if (f.type === 27 || f.type === 28) setTimeout(() => document.querySelector<HTMLElement>("[data-label-input]")?.focus(), 0);
    else setRenaming(f.id);
  };
  const confirm = useConfirm();
  const canvas = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  useEffect(() => {
    api.forms(connection.id).then(setForms).catch(() => {});
    api.alphaCatalog().then(setLearned).catch(() => {});
    api.alphaUsers(connection.id).then((users) => setOrg((o) => ({ ...o, users }))).catch(() => setOrg((o) => ({ ...o, users: [] })));
    api.alphaPrograms(connection.id).then((programs) => setOrg((o) => ({ ...o, programs }))).catch(() => setOrg((o) => ({ ...o, programs: [] })));
  }, [connection.id]);

  const sections = design.sections;
  const setSections = (next: DSection[], typingKey?: string) => commit({ ...design, sections: next }, typingKey);
  const rules = design.rules ?? [];
  const setRules = (next: DRule[], typingKey?: string) => commit({ ...design, rules: next.length ? next : undefined }, typingKey);
  const issues = useMemo(() => ruleIssues(design.rules, sections), [design.rules, sections]);
  const shown = useMemo(() => shownByRules(design.rules), [design.rules]);
  const toLogic = () => document.getElementById("form-logic")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const selectedField = selected?.kind === "field" ? findField(sections, selected.id) : null;
  const selectedSection = selected?.kind === "section" ? sections.find((s) => s.id === selected.id) ?? null : null;

  // ── What the canvas shows ────────────────────────────────────────────────
  const live = drag && drag.phase !== "landed" ? drag : null;
  const shownDrop = live ? live.drop ?? (live.fromPalette ? null : live.origin) : null;
  const view = live ? (shownDrop ? place(live.base, live.field, shownDrop) : live.base) : sections;
  const slotId = live && shownDrop ? live.field.id : null;
  /** Each field's place in the form the drop refers to (base while dragging). */
  const coords = new Map<string, { row: number; col: number }>();
  for (const s of live ? live.base : sections) s.rows.forEach((r, ri) => r.forEach((f, ci) => coords.set(f.id, { row: ri, col: ci })));

  // After each change: where every drop place sits once things stop moving, and FLIP, so fields glide
  // from where they were drawn to where they now belong. Drops are worked out from these final
  // places, never from what's under the pointer mid-animation.
  const zones = useRef<{ type: "cell" | "slot" | "gap" | "empty"; d: DOMStringMap; l: number; t: number; r: number; b: number }[]>([]);
  const rects = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const root = canvas.current;
    if (!root) return;
    const flips = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
    const drawnAt = new Map(flips.map((el) => [el, el.getBoundingClientRect()]));
    for (const el of flips) {
      el.style.transition = "none";
      el.style.transform = "";
    }
    const o = root.getBoundingClientRect();
    zones.current = [...root.querySelectorAll<HTMLElement>("[data-cell], [data-slot], [data-gap], [data-empty]")].map((el) => {
      const r = el.getBoundingClientRect();
      const type = el.dataset.slot !== undefined ? "slot" : el.dataset.cell !== undefined ? "cell" : el.dataset.gap !== undefined ? "gap" : "empty";
      return { type, d: el.dataset, l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top };
    });
    const next = new Map<string, { x: number; y: number }>();
    for (const el of flips) {
      const id = el.dataset.flip!;
      const now = el.getBoundingClientRect();
      const pos = { x: now.left - o.left, y: now.top - o.top };
      next.set(id, pos);
      // Glide from where it was drawn: this element's spot mid-animation, or the field's last spot.
      const seen = drawnAt.get(el)!;
      const before = rects.current.get(id);
      const from = seen.left !== now.left || seen.top !== now.top ? { x: seen.left - o.left, y: seen.top - o.top } : before;
      if (from && (Math.abs(from.x - pos.x) > 1 || Math.abs(from.y - pos.y) > 1)) {
        el.style.transform = `translate(${from.x - pos.x}px, ${from.y - pos.y}px)`;
        void el.offsetWidth;
        el.style.transition = "transform 200ms cubic-bezier(.2,.8,.2,1)";
        el.style.transform = "";
      }
    }
    rects.current = next;
  });

  // ── Dragging ─────────────────────────────────────────────────────────────
  const dropAt = (x: number, y: number, d: DragState): Drop | null | "keep" => {
    const o = canvas.current?.getBoundingClientRect();
    if (!o) return null;
    const px = x - o.left;
    const py = y - o.top;
    if (px < 0 || py < 0 || px > o.width || py > o.height) return null; // off the canvas
    const z = zones.current.find((z) => px >= z.l && px <= z.r && py >= z.t && py <= z.b);
    // Over the slot itself, or between places: stay where it is.
    if (!z || z.type === "slot") return "keep";
    const section = z.d.section!;
    let drop: Drop;
    if (z.type === "cell") {
      const row = Number(z.d.row);
      const col = Number(z.d.col);
      const ry = (py - z.t) / (z.b - z.t);
      if (ry < 0.25) drop = { section, kind: "newRow", row };
      else if (ry > 0.75) drop = { section, kind: "newRow", row: row + 1 };
      else drop = { section, kind: "row", row, col: px < (z.l + z.r) / 2 ? col : col + 1 };
    } else {
      drop = { section, kind: "newRow", row: Number(z.d.gap ?? z.d.empty ?? 0) };
    }
    return canDrop(d.base, drop) ? drop : null;
  };

  const startDrag = (e: React.PointerEvent, field: DField, fromPalette: boolean) => {
    if (e.button !== 0 || (e.target instanceof HTMLElement && e.target.closest("input, textarea"))) return;
    const card = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    let started = false;
    let raf = 0;
    let moved = true;

    const begin = () => {
      const from = fromPalette ? null : findField(sections, field.id);
      const base = fromPalette ? sections : removeField(sections, field.id);
      const origin: Drop | null = from
        ? from.section.rows[from.row]!.length === 1
          ? { section: from.section.id, kind: "newRow", row: from.row }
          : { section: from.section.id, kind: "row", row: from.row, col: from.col }
        : null;
      const pick = { x: card.left, y: card.top, w: card.width, h: card.height, offX: startX - card.left, offY: startY - card.top };
      motion.current = { x: startX, y: startY, px: startX, vx: 0, tilt: 0, pickedAt: performance.now(), from: pick, drawn: pick };
      setDrag({ field: fromPalette ? newField(field.type) : field, fromPalette, base, origin, drop: origin, phase: "drag" });
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      raf = requestAnimationFrame(frame);
    };

    // A new drop place counts once the pointer rests on it briefly, so passing over a gap on the
    // way somewhere else doesn't open a row there and push the rest of the form away.
    const DWELL = 90;
    let pending: { key: string; since: number } | null = null;
    const retarget = (x: number, y: number) => {
      const d = dragRef.current;
      if (!d || d.phase !== "drag") return;
      const t = dropAt(x, y, d);
      let drop = t === "keep" ? d.drop : t;
      const key = JSON.stringify(drop);
      if (key !== JSON.stringify(d.drop) && d.drop !== null && drop !== null) {
        const now = performance.now();
        if (pending?.key !== key) pending = { key, since: now };
        if (now - pending.since < DWELL) drop = d.drop; // checked again next frame
      } else {
        pending = null;
      }
      // React only hears about it when the drop place changes: the chip itself moves outside React.
      if (JSON.stringify(drop) !== JSON.stringify(d.drop)) setDrag({ ...d, drop });
    };

    const draw = (b: Box, tilt: number, scale: number, opacity: number, lifted: number) => {
      const g = ghostRef.current;
      const m = motion.current;
      if (!g || !m) return;
      m.drawn = b;
      g.style.width = `${b.w}px`;
      g.style.height = `${b.h}px`;
      g.style.opacity = String(opacity);
      g.style.transform = `translate3d(${b.x}px, ${b.y}px, 0) rotate(${tilt}deg) scale(${scale})`;
      g.style.setProperty("--lift", String(lifted));
    };

    // Near the top or bottom of the page, scroll it, faster the closer you are.
    const autoScroll = (y: number) => {
      const box = scrollParent(canvas.current);
      if (!box) return false;
      const r = box.getBoundingClientRect();
      const edge = 80;
      const v = y < r.top + edge ? -(r.top + edge - y) / 4 : y > r.bottom - edge ? (y - (r.bottom - edge)) / 4 : 0;
      if (v) box.scrollTop += v;
      return v !== 0;
    };

    const frame = (now: number) => {
      const m = motion.current;
      const d = dragRef.current;
      if (!m) return;
      if (!m.land) {
        // Dragging: shrink from where it was picked up into the chip, follow the pointer, tilt with speed.
        const k = easeOut((now - m.pickedAt) / MORPH_MS);
        m.vx = m.vx * 0.7 + (m.x - m.px) * 0.3;
        m.px = m.x;
        m.tilt = m.tilt * 0.82 + Math.max(-7, Math.min(7, m.vx * 0.45)) * 0.18;
        const w = lerp(m.from.w, CHIP.w, k);
        const h = lerp(m.from.h, CHIP.h, k);
        draw({ x: m.x - lerp(m.from.offX, CHIP.offX, k), y: m.y - lerp(m.from.offY, CHIP.offY, k), w, h }, m.tilt - 1.2 * k, 1 + 0.03 * k, 1, k);
        const scrolled = autoScroll(m.y);
        if (moved || scrolled || pending) retarget(m.x, m.y);
        moved = false;
      } else {
        // Landing: fly into the slot (or back), grow to its size, then fade into the real field.
        const l = m.land;
        if (!l.to && d && d.drop) {
          const o = canvas.current?.getBoundingClientRect();
          const z = o && zones.current.find((z) => z.type === "slot" && z.d.flip);
          if (o && z) l.to = { x: o.left + z.l, y: o.top + z.t, w: z.r - z.l, h: z.b - z.t };
          else if (++l.tries > 3) l.to = { ...l.from, x: l.from.x + l.from.w / 2 - 20, y: l.from.y + l.from.h / 2 - 10, w: 40, h: 20 };
        }
        const to = l.to ?? (d && !d.drop ? { ...l.from, x: l.from.x + l.from.w / 2 - 30, y: l.from.y + l.from.h / 2 - 12, w: 60, h: 24 } : null);
        if (to) {
          const k = easeOut((now - l.at) / LAND_MS);
          const b = { x: lerp(l.from.x, to.x, k), y: lerp(l.from.y, to.y, k), w: lerp(l.from.w, to.w, k), h: lerp(l.from.h, to.h, k) };
          const gone = d && !d.drop; // a new field let go off the form: it shrinks away
          if (k >= 1 && !l.committed) {
            l.committed = true;
            l.fadeAt = now;
            if (d && d.phase === "settle" && d.drop) {
              setSections(place(d.base, d.field, d.drop));
              setSelected({ kind: "field", id: d.field.id });
            }
            // From here the canvas shows the form as it now is, so the chip fades out over the real field.
            if (d && d.drop) setDrag((cur) => (cur ? { ...cur, phase: "landed" } : cur));
          }
          const fade = l.fadeAt ? Math.min(1, (now - l.fadeAt) / FADE_MS) : 0;
          draw(b, lerp(m.tilt, 0, k), lerp(1.03, 1, k), gone ? 1 - k : 1 - fade, 1 - k);
          if (fade >= 1 || (gone && k >= 1)) {
            motion.current = null;
            setDrag(null);
            return;
          }
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        started = true;
        begin();
      }
      const m = motion.current;
      if (m && !m.land) {
        m.x = ev.clientX;
        m.y = ev.clientY;
        moved = true;
      }
    };
    const end = (cancel: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      if (!started) {
        cancelAnimationFrame(raf);
        if (!fromPalette) setSelected({ kind: "field", id: field.id });
        return;
      }
      const d = dragRef.current;
      const m = motion.current;
      if (!d || !m) return;
      // Where you let go wins at once, without waiting for the pause.
      const t = cancel ? null : dropAt(m.x, m.y, d);
      const drop = cancel || t === null ? null : t === "keep" ? d.drop : t;
      // No drop: a canvas field goes back where it came from; a new one shrinks away.
      setDrag({ ...d, drop: drop ?? (d.fromPalette ? null : d.origin), phase: drop ? "settle" : "cancel" });
      m.land = { at: performance.now(), from: m.drawn, tries: 0 };
    };
    const up = () => end(false);
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && end(true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
  };

  // ── Editing ──────────────────────────────────────────────────────────────
  const addSection = () => {
    const s: DSection = { id: newId("s"), name: `Section ${sections.length + 1}`, rows: [] };
    setSections([...sections, s]);
    setSelected({ kind: "section", id: s.id });
    setRenaming(s.id);
  };
  const moveSection = (id: string, by: number) => {
    const i = sections.findIndex((s) => s.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setSections(next);
  };
  const removeSection = async (id: string) => {
    const s = sections.find((x) => x.id === id);
    if (!s || sections.length === 1) return;
    const n = s.rows.flat().length;
    if (n > 0 && !(await confirm({ title: `Remove ${s.name || "this section"}?`, body: `Its ${n === 1 ? "field goes" : `${n} fields go`} too.`, confirmLabel: "Remove", tone: "danger" }))) return;
    setSections(sections.filter((x) => x.id !== id));
    setSelected(null);
  };
  const duplicateField = (id: string) => {
    const at = findField(sections, id);
    if (!at) return;
    const copy = copyField(at.field, `${at.field.label} (copy)`);
    const full = at.section.rows[at.row]!.length >= MAX_COLUMNS;
    setSections(place(sections, copy, full ? { section: at.section.id, kind: "newRow", row: at.row + 1 } : { section: at.section.id, kind: "row", row: at.row, col: at.col + 1 }));
    setSelected({ kind: "field", id: copy.id });
  };

  // Keyboard: Delete removes the selected field, Esc deselects, ⌘Z / ⌘⇧Z undo and redo, ⌘D duplicates.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dragRef.current || mode === "preview") return;
      const typing = e.target instanceof HTMLElement && (e.target.closest("input, textarea, select, [contenteditable=true]") || e.target.closest("[role=dialog]"));
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.key === "Enter" || e.key === "F2") && selected && !typing && !mod && !(e.target instanceof HTMLElement && e.target.closest("button, a"))) {
        e.preventDefault();
        const f = selected.kind === "field" ? findField(sections, selected.id)?.field : null;
        if (f) rename(f);
        else if (selected.kind === "section") setRenaming(selected.id);
      } else if (mod && e.key.toLowerCase() === "d" && selected?.kind === "field" && !typing) {
        e.preventDefault();
        duplicateField(selected.id);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selected?.kind === "field" && !typing) {
        e.preventDefault();
        setSections(removeField(sections, selected.id));
        setSelected(null);
      } else if (e.key === "Escape" && !typing) {
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // What's missing before it can go to Apricot.
  const allFields = sections.flatMap((s) => s.rows.flat());
  // Apricot's publish checklist, on a copy: the form as it's sent may get Quick View or Searchable turned on.
  const toSend = structuredClone(sections);
  const checklist = publishChecklist(toSend, !!(design.tier2 || design.parentId));
  const checklistHint: Record<ChecklistItem["key"], string> = {
    label: "Change one of the labels.",
    name: "Rename one of the sections.",
    options: "Change the option values.",
    duplicate: "Tick Duplicate check on the fields that identify a record, such as Name and Date of Birth.",
    required: "Tick Required on the field every record must have, usually the name.",
  };
  // Forms already in this organization with the same name (case and spaces ignored). Creating another would give
  // Apricot two forms of one name, and name lookups (Tier 2 parents, links) couldn't tell them apart.
  const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
  const taken = design.name.trim() ? forms.filter((f) => sameName(f.name, design.name)) : [];
  const madeHere = new Set((autosave.saved?.made ?? []).filter((m) => m.connectionId === connection.id).map((m) => m.formId));
  const takenText = !taken.length
    ? ""
    : taken.every((f) => madeHere.has(f.id))
      ? `You created this form in ${connection.name} (form ${taken.map((f) => f.id).join(", ")}). To create it again, give it another name.`
      : `A form named "${design.name.trim()}" is already in ${connection.name} (form ${taken.map((f) => f.id).join(", ")}). Give this one another name.`;
  const problems = [
    !design.name.trim() && "Give the form a name.",
    takenText,
    design.tier2 && !design.parentId && "Pick the Tier 1 form this Tier 2 form goes under, or switch back to Tier 1.",
    allFields.length === 0 && "Add at least one field.",
    ...allFields.filter((f) => !f.label.trim()).map(() => "A field has no label."),
    ...allFields.filter((f) => optionStyle(f.type) === "plain" && !(f.options ?? []).some((o) => o.trim())).map((f) => `${f.label} needs at least one option.`),
    ...allFields
      .filter((f) => optionStyle(f.type) === "paired" && (f.options ?? []).some((o) => { const [l = "", v = ""] = o.split("|"); return !!l.trim() !== !!v.trim(); }))
      .map((f) => `Each option of ${f.label} needs a label and a value.`),
    ...allFields.filter((f) => optionStyle(f.type) === "paired" && !(f.options ?? []).some((o) => o.split("|")[0]?.trim())).map((f) => `${f.label} needs at least one option.`),
    // Calculations need their inputs, and every field they point at must still be on the form.
    ...allFields
      .filter((f) => CALC_INPUTS[f.type] && calcSlots(f.type, catalog.types[String(f.type)]).some((x) => !f.props[x.key]))
      .map((f) => `Pick the fields ${f.label} is calculated from.`),
    ...allFields
      .filter((f) => Object.entries(f.props).some(([k, v]) => (isCalcInput(k) || k === "linking_field_guid") && v && !allFields.some((g) => g.guid === v)))
      .map((f) => `${f.label} points at a field that's no longer on the form.`),
    // Older Apricot forms name the copied field by ID only.
    ...allFields.filter((f) => f.type === 64 && (!f.props.linking_field_guid || !(f.props.linked_field_guid || f.props.linked_field_id))).map((f) => `Pick the Link and the field ${f.label} copies.`),
    ...allFields.filter((f) => f.type === 38 && !f.props.link_to).map((f) => `Pick the form ${f.label} links to.`),
    // The Record Name Field must be a required field Apricot offers for it.
    (() => {
      const g = design.formProps?.record_name_field_guid;
      if (!g || typeof g !== "string" || g.startsWith("system:")) return false;
      const f = allFields.find((x) => x.guid === g);
      return !f ? "The Record Name Field is no longer on the form. Pick another in the form's settings." : !f.required ? `${f.label} is the Record Name Field, so it must be required.` : false;
    })(),
    ...checklist.items.map((i) => (i.key === "duplicate" && i.level === "error" ? `${i.message} Untick Duplicate check on some fields.` : `${i.message} ${checklistHint[i.key]}`)),
    ...issues.flatMap((list, i) => (list.length ? [`Form logic, ${rules[i]!.name.trim() || `rule ${i + 1}`}: ${list.join(" ")} Finish or remove the rule under Form logic.`] : [])),
  ].filter(Boolean) as string[];

  // The chip in your hand. Its box and motion are set every frame by the drag loop, not by React.
  const ghost = drag && (
    <div ref={ghostRef} className="fixed left-0 top-0 z-50 pointer-events-none will-change-transform" style={{ width: CHIP.w, height: CHIP.h, opacity: 0, transformOrigin: "28px 23px" }}>
      <div
        className="h-full w-full rounded-xl bg-white ring-1 ring-brand-300 flex items-center gap-2.5 px-3 overflow-hidden"
        style={{ boxShadow: "0 calc(4px + 14px * var(--lift, 0)) calc(10px + 30px * var(--lift, 0)) -8px rgba(28,25,23,calc(.12 + .18 * var(--lift, 0))), 0 2px 6px rgba(28,25,23,.08)" }}
      >
        <span className="size-7 rounded-lg bg-brand-50 text-brand-700 grid place-items-center shrink-0"><TypeIcon type={drag.field.type} /></span>
        <div className="min-w-0 leading-tight">
          <div className="text-sm font-medium text-stone-800 truncate">
            {drag.field.type === 28 ? plain(drag.field.label) || "Label" : drag.field.label || typeName(drag.field.type)}
            {drag.field.required && <span className="text-red-600"> *</span>}
          </div>
          {/* The type under the label, unless the label is just the type's name. */}
          {drag.phase === "drag" && !drag.drop && drag.fromPalette ? (
            <div className="text-[11px] text-stone-400 truncate">Drop it on the form</div>
          ) : (
            drag.field.label.trim() !== typeName(drag.field.type) && <div className="text-[11px] text-stone-400 truncate">{typeName(drag.field.type)}</div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <CatalogContext.Provider value={catalog}>
    <LabelsContext.Provider value={new Map(sections.flatMap((x) => x.rows.flat().map((g) => [g.guid, g.label] as [string, string])))}>
    <Tier2Context.Provider value={isTier2(design)}>
    <ShownContext.Provider value={shown}>
    <div className="animate-fade-up">
      {/* Top bar */}
      <div className="flex items-center gap-3 mb-4 min-w-0">
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 cursor-pointer whitespace-nowrap">
          <ChevronLeft className="size-4" /> {backLabel}
        </button>
        <span className="text-stone-300">/</span>
        <h1 className="text-xl font-semibold tracking-tight text-stone-900 truncate">{design.name.trim() || "New form"}</h1>
        <Badge tone="amber"><FlaskConical className="size-3" /> Alpha</Badge>
        <SaveStatus state={autosave.state} saved={!!autosave.saved} onRetry={autosave.retry} />
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <div role="group" aria-label="Design or preview" className="mr-2 flex rounded-lg bg-stone-100 p-0.5 ring-1 ring-stone-200">
            {(["design", "preview"] as const).map((m) => (
              <button
                key={m}
                aria-pressed={mode === m}
                onClick={() => { setMode(m); setSelected(null); }}
                title={m === "preview" ? "See the form as people will fill it in" : undefined}
                className={cx("rounded-md px-3 py-1 text-sm cursor-pointer transition", mode === m ? "bg-white text-stone-900 shadow-sm ring-1 ring-stone-200" : "text-stone-500 hover:text-stone-900")}
              >
                {m === "design" ? "Design" : "Preview"}
              </button>
            ))}
          </div>
          {notes && notes.items.length > 0 && (
            <Button variant="ghost" size="sm" icon={<StickyNote className="size-4" />} onClick={() => setShowNotes(true)} title={notes.title}>
              Notes ({notes.items.length})
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon={<CopyPlus className="size-4" />}
            loading={copying}
            disabled={!autosave.saved && autosave.state === "saved"}
            title="Save a copy of this form and open it"
            onClick={async () => {
              setCopying(true);
              try {
                const id = await autosave.saveNow();
                if (id) onOpen((await api.copyDesign(id)).id);
              } finally {
                setCopying(false);
              }
            }}
          >
            Make a copy
          </Button>
          <Button variant="ghost" size="sm" icon={<Undo2 className="size-4" />} disabled={!canUndo} onClick={undo} title="Undo (⌘Z)">Undo</Button>
          <Button variant="ghost" size="sm" icon={<Redo2 className="size-4" />} disabled={!canRedo} onClick={redo} title="Redo (⌘⇧Z)">Redo</Button>
          <Button size="sm" className="whitespace-nowrap" icon={<Rocket className="size-4" />} onClick={() => setSending(true)}>Create in Apricot</Button>
        </div>
      </div>

      {mode === "preview" ? (
        <FormPreview
          design={{ ...design, rules: rules.filter((_, i) => !issues[i]?.length) }}
          caption={design.parentId ? `Tier 2 form under ${forms.find((f) => f.id === design.parentId)?.name ?? `form ${design.parentId}`}` : design.tier2 ? "Tier 2 form" : "Tier 1 form"}
        />
      ) : (
      <div className="grid grid-cols-[13rem_minmax(0,1fr)_20rem] gap-4 items-start">
        {/* Palette */}
        <aside className="sticky top-4 rounded-2xl bg-white ring-1 ring-stone-200 p-3 max-h-[calc(100vh-7rem)] overflow-y-auto">
          <div className="text-xs font-medium text-stone-500 px-1 mb-2">Drag onto the form</div>
          {[...new Set(FIELD_TYPES.map((t) => t.group))].map((g) => (
            <div key={g} className="mb-3">
              <div className="text-[11px] uppercase tracking-wide text-stone-400 px-1 mb-1">{g}</div>
              {FIELD_TYPES.filter((t) => t.group === g).map((t) => (
                <div
                  key={t.id}
                  onPointerDown={(e) => startDrag(e, newField(t.id), true)}
                  className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-stone-700 cursor-grab active:cursor-grabbing select-none touch-none transition hover:bg-stone-50 hover:ring-1 hover:ring-stone-200 hover:shadow-sm active:scale-[.98]"
                >
                  <span className="size-6 rounded-md bg-stone-100 text-stone-500 grid place-items-center group-hover:bg-brand-50 group-hover:text-brand-700 transition-colors">
                    <TypeIcon type={t.id} />
                  </span>
                  {t.label}
                </div>
              ))}
            </div>
          ))}
        </aside>

        {/* Canvas */}
        <main
          ref={canvas}
          className="min-w-0 rounded-2xl bg-stone-100/70 ring-1 ring-stone-200 p-6 min-h-[calc(100vh-7rem)]"
          style={{ backgroundImage: "radial-gradient(rgba(120,113,108,.18) 1px, transparent 1px)", backgroundSize: "16px 16px" }}
          onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}
        >
          <input
            className="w-full bg-transparent text-2xl font-semibold text-stone-900 placeholder:text-stone-400 focus:outline-none mb-1"
            placeholder="Form name"
            value={design.name}
            onChange={(e) => commit({ ...design, name: e.target.value }, "form-name")}
          />
          {takenText && <div className="text-sm text-amber-700 mb-1" role="status">{takenText}</div>}
          {typeof design.formProps?.description === "string" && design.formProps.description.trim() && (
            <div className="text-sm text-stone-600 mb-1 whitespace-pre-line">{design.formProps.description}</div>
          )}
          <div className="text-xs text-stone-500 mb-5">
            {design.parentId ? `Tier 2 under ${forms.find((f) => f.id === design.parentId)?.name ?? `form ${design.parentId}`}` : design.tier2 ? "Tier 2, parent form not picked yet" : "Tier 1"} · {plural(allFields.length, "field")} ·{" "}
            <button className="text-brand-700 hover:underline cursor-pointer" onClick={toLogic}>Form logic{rules.length ? ` (${rules.length})` : ""}</button>
            {issues.some((x) => x.length) && <span className="text-amber-700"> · a rule isn't finished</span>}
          </div>
          {autosave.saved && autosave.saved.connectionId && autosave.saved.connectionId !== connection.id && (
            <div className="mb-5 -mt-2">
              <Callout tone="amber">
                This form was designed with {autosave.saved.connectionName || "a connection that was removed"}. The forms, users and programs its settings point at may not be in {connection.name}.
              </Callout>
            </div>
          )}

          <div className="space-y-5">
            {view.map((s, si) => {
              const base = live ? live.base.find((b) => b.id === s.id) : s;
              const targeted = !!live && shownDrop?.section === s.id && live.phase === "drag";
              return (
                <section
                  key={s.id}
                  className={cx(
                    "rounded-xl bg-white ring-1 shadow-sm transition-shadow",
                    selected?.kind === "section" && selected.id === s.id ? "ring-2 ring-brand-600" : targeted ? "ring-brand-300 shadow-md" : "ring-stone-200",
                  )}
                >
                  <header className="flex items-center gap-2 px-4 py-2.5 border-b border-stone-100 cursor-pointer" onClick={() => setSelected({ kind: "section", id: s.id })}>
                    {renaming === s.id ? (
                      <InlineName
                        value={s.name}
                        placeholder="Section name"
                        className="font-medium text-stone-900"
                        onChange={(name) => setSections(sections.map((x) => (x.id === s.id ? { ...x, name } : x)), `section-${s.id}`)}
                        onDone={() => setRenaming(null)}
                      />
                    ) : (
                      <span
                        className="font-medium text-stone-900 rounded px-1 -mx-1 hover:bg-stone-100 cursor-text"
                        title="Double-click to rename"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setSelected({ kind: "section", id: s.id });
                          setRenaming(s.id);
                        }}
                      >
                        {s.name || "Untitled section"}
                      </span>
                    )}
                    <span className="text-xs text-stone-400">{plural(s.rows.flat().filter((f) => f.id !== slotId || !live?.fromPalette).length, "field")}</span>
                    {shown.has(s.id) && <span className="text-[10px] rounded bg-violet-50 text-violet-700 px-1" title="Starts hidden. A rule under Form logic shows it.">Shown by a rule</span>}
                    <div className="ml-auto flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <IconButton label="Move section up" disabled={si === 0} onClick={() => moveSection(s.id, -1)}><ArrowUp className="size-3.5" /></IconButton>
                      <IconButton label="Move section down" disabled={si === view.length - 1} onClick={() => moveSection(s.id, 1)}><ArrowDown className="size-3.5" /></IconButton>
                      {view.length > 1 && <IconButton label="Remove section" onClick={() => removeSection(s.id)}><Trash2 className="size-3.5" /></IconButton>}
                    </div>
                  </header>
                  <div className="px-4 py-2">
                    {s.rows.length === 0 ? (
                      <div
                        data-empty="0"
                        data-section={s.id}
                        className={cx("my-2 rounded-lg border-2 border-dashed py-8 text-center text-sm transition-colors", live ? "border-brand-300 text-brand-700 bg-brand-50/40" : "border-stone-200 text-stone-400")}
                      >
                        Drag fields here
                      </div>
                    ) : (
                      s.rows.map((row, ri) => {
                        const slotRow = row.length === 1 && row[0]!.id === slotId && shownDrop?.kind === "newRow";
                        const baseRow = slotRow ? -1 : coords.get(row.find((f) => f.id !== slotId)!.id)?.row ?? ri;
                        return (
                          <div key={row.map((f) => f.id).join("|")}>
                            {slotRow ? <div data-slot="" className="h-3" /> : <Gap section={s.id} row={baseRow} />}
                            <div className="flex gap-3">
                              {row.map((f) => {
                                const c = coords.get(f.id);
                                return f.id === slotId ? (
                                  <Slot key={f.id} field={f} />
                                ) : (
                                  <FieldCard
                                    key={f.id}
                                    field={f}
                                    section={s.id}
                                    row={c?.row ?? ri}
                                    col={c?.col ?? 0}
                                    selected={selected?.kind === "field" && selected.id === f.id}
                                    onPointerDown={(e) => startDrag(e, f, false)}
                                    renaming={renaming === f.id}
                                    onRename={() => rename(f)}
                                    onRenaming={(label) => setSections(updateField(sections, f.id, { label }), `label-${f.id}`)}
                                    onRenamed={() => setRenaming(null)}
                                  />
                                );
                              })}
                            </div>
                            {ri === s.rows.length - 1 && <Gap section={s.id} row={base?.rows.length ?? 0} last />}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
          <div className="mt-5 flex items-center gap-3">
            <Button variant="secondary" size="sm" className="whitespace-nowrap shrink-0" icon={<Plus className="size-4" />} onClick={addSection}>Add a section</Button>
            <span className="text-xs text-stone-500">The System Fields section (Record ID, dates, users, programs) is added at the end.</span>
          </div>
          <FormLogic rules={rules} sections={sections} issues={issues} onChange={setRules} onFocus={() => setSelected(null)} />
        </main>

        {/* Properties */}
        <aside className="sticky top-4 rounded-2xl bg-white ring-1 ring-stone-200 max-h-[calc(100vh-7rem)] overflow-y-auto">
          {selectedField ? (
            <FieldProperties
              key={selectedField.field.id}
              field={selectedField.field}
              defs={withNiceLabels(catalog?.types[String(selectedField.field.type)])}
              where={`${selectedField.section.name || "Untitled section"} · row ${selectedField.row + 1}, column ${selectedField.col + 1}`}
              onChange={(patch, typingKey) => setSections(updateField(sections, selectedField.field.id, patch), typingKey)}
              onDuplicate={() => duplicateField(selectedField.field.id)}
              onRemove={() => {
                setSections(removeField(sections, selectedField.field.id));
                setSelected(null);
              }}
              onLearn={() => setLearning(true)}
              others={sections.flatMap((x) => x.rows.flat().map((g) => ({ field: g, section: x.name }))).filter((x) => x.field.id !== selectedField.field.id)}
              forms={forms}
              connectionId={connection.id}
              org={org}
              queries={catalog.queries}
              rules={rulesUsing(design.rules, selectedField.field.guid)}
              onShowRules={toLogic}
            />
          ) : selectedSection ? (
            <div className="p-4 space-y-4">
              <PanelTitle>Section</PanelTitle>
              <dl className="space-y-3 text-sm">
                <Fact label="Name" labelWidth="4.5rem">
                  <Input className="h-9" value={selectedSection.name} onChange={(e) => setSections(sections.map((x) => (x.id === selectedSection.id ? { ...x, name: e.target.value } : x)), `section-${selectedSection.id}`)} />
                </Fact>
                <Fact label="Fields" labelWidth="4.5rem">{plural(selectedSection.rows.flat().length, "field")} in {plural(selectedSection.rows.length, "row")}</Fact>
              </dl>
              {sections.length > 1 && <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={() => removeSection(selectedSection.id)}>Remove section</Button>}
            </div>
          ) : (
            <div className="p-4 space-y-4">
              <PanelTitle>Form</PanelTitle>
              <dl className="space-y-3 text-sm">
                <Fact label="Name" labelWidth="4.5rem">
                  <Input className="h-9" value={design.name} placeholder="Form name" onChange={(e) => commit({ ...design, name: e.target.value }, "form-name")} />
                </Fact>
              </dl>
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1 text-sm" role="radiogroup" aria-label="Tier">
                  {([["Tier 1", false], ["Tier 2", true]] as const).map(([label, two]) => {
                    const chosen = two === isTier2(design);
                    return (
                      <button
                        key={label}
                        role="radio"
                        aria-checked={chosen}
                        className={cx("rounded-md py-1.5 cursor-pointer transition", chosen ? "bg-white shadow-sm font-medium text-stone-900" : "text-stone-500 hover:text-stone-800")}
                        onClick={() => {
                          if (two !== isTier2(design)) commit({ ...design, tier2: two, parentId: two ? design.parentId : 0 });
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                {isTier2(design) && (
                  <div>
                    <div className="text-xs text-stone-500 mb-1">Goes under</div>
                    <Combobox
                      value={design.parentId ? String(design.parentId) : ""}
                      placeholder="Pick a Tier 1 form"
                      searchable
                      noun="form"
                      options={forms.filter((f) => f.parentFormId === 0).map((f) => ({ value: String(f.id), label: f.name }))}
                      onChange={(v) => commit({ ...design, parentId: Number(v) || 0 })}
                    />
                  </div>
                )}
              </div>
              <FormSettings design={design} fields={allFields} onChange={(formProps, typingKey) => commit({ ...design, formProps }, typingKey)} />
              <MadeList saved={autosave.saved} connection={connection} />
              <div className="rounded-xl bg-stone-50 p-3 space-y-1.5 text-xs text-stone-600">
                <div className="font-medium text-stone-700">Field settings</div>
                <div>
                  {hasLearned
                    ? `Learned from your Apricot ${new Date(learned!.learnedAt!).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}: ${Object.keys(learned!.types).length} field types.`
                    : `Built in, from Apricot's designer on ${new Date(BUILTIN_CATALOG.learnedAt!).toLocaleDateString(undefined, { dateStyle: "medium" })}. Learn again after an Apricot upgrade, or for Address Lookup.`}
                </div>
                <Button variant="secondary" size="sm" onClick={() => setLearning(true)}>Learn them again</Button>
              </div>
              <div className="rounded-xl bg-stone-50 p-3 space-y-1.5 text-xs text-stone-600">
                <div className="font-medium text-stone-700">On the canvas</div>
                <div>Drop on a field's left or right side: same row. On its top or bottom edge, or between rows: a new row.</div>
                <div>Up to {MAX_COLUMNS} fields in a row.</div>
                <div>Double-click a field or section name to rename it, or select it and press Enter.</div>
                <div className="pt-1 flex flex-wrap gap-1"><Chip mono={false}>Delete</Chip> remove <Chip mono={false}>⌘D</Chip> duplicate <Chip mono={false}>⌘Z</Chip> undo <Chip mono={false}>Esc</Chip> cancel or deselect</div>
              </div>
            </div>
          )}
        </aside>
      </div>
      )}

      {/* On <body>: the page's fade-in transform would otherwise move a fixed element. */}
      {ghost && createPortal(ghost, document.body)}

      {sending && (
        <SendWindow
          connection={connection}
          request={{ name: design.name, parentId: design.parentId, sections: toRequestSections(toSend), formProps: design.formProps, ...(liveRules(design).live.length ? { rules: toRequestRules(design) } : {}) }}
          problems={problems}
          changes={checklist.changes.map((c) => c.message)}
          parentName={forms.find((f) => f.id === design.parentId)?.name}
          onClose={() => {
            setSending(false);
            api.forms(connection.id).then(setForms).catch(() => {});
          }}
          onCreated={async (formId, formGuid) => {
            // Noted on the saved form. Creating the form doesn't depend on it.
            const id = await autosave.saveNow();
            if (id) autosave.setSaved(await api.designMade(id, { connectionId: connection.id, formId, formGuid }).catch(() => autosave.saved));
          }}
        />
      )}
      {learning && <LearnWindow onClose={() => setLearning(false)} onLearned={(c) => setLearned(c)} />}
      {showNotes && notes && (
        <SidePanel title={notes.title} onClose={() => setShowNotes(false)}>
          <ul className="space-y-3 text-sm text-stone-700 leading-relaxed">
            {notes.items.map((n, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-stone-400" />
                <span>{n}</span>
              </li>
            ))}
          </ul>
        </SidePanel>
      )}
    </div>
    </ShownContext.Provider>
    </Tier2Context.Provider>
    </LabelsContext.Provider>
    </CatalogContext.Provider>
  );
}

/** The thin strip between rows: a drop place for a new row. */
function Gap({ section, row, last }: { section: string; row: number; last?: boolean }) {
  return <div data-gap={row} data-section={section} className={last ? "h-4" : "h-3"} />;
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className="p-1.5 rounded-md text-stone-400 hover:text-stone-800 hover:bg-stone-100 disabled:opacity-30 disabled:pointer-events-none cursor-pointer">
      {children}
    </button>
  );
}

const PanelTitle = ({ children }: { children: React.ReactNode }) => <div className="text-xs font-semibold uppercase tracking-wide text-stone-400">{children}</div>;

function CardBody({ field: f, name }: { field: DField; name?: React.ReactNode }) {
  const tier2 = useContext(Tier2Context);
  const shown = useContext(ShownContext);
  return (
    <>
      {f.type !== 27 && f.type !== 28 && (
        <div className="flex items-baseline gap-1 mb-1.5">
          {name ?? <span className="text-sm font-medium text-stone-800 truncate">{f.label || <span className="text-stone-400">No label</span>}</span>}
          {f.required && <span className="text-red-600">*</span>}
          {f.duplicate && canDuplicate(f.type, tier2) && <span className="text-[10px] rounded bg-sky-50 text-sky-700 px-1">Duplicate check</span>}
          {f.settings.hidden && <span className="text-[10px] rounded bg-stone-100 text-stone-500 px-1">Hidden</span>}
          {shown.has(f.guid) && <span className="text-[10px] rounded bg-violet-50 text-violet-700 px-1 whitespace-nowrap" title="Starts hidden. A rule under Form logic shows it.">Shown by a rule</span>}
        </div>
      )}
      <Preview field={f} />
    </>
  );
}

function FieldCard({ field, section, row, col, selected, onPointerDown, renaming, onRename, onRenaming, onRenamed }: {
  field: DField;
  section: string;
  row: number;
  col: number;
  selected: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  renaming: boolean;
  onRename: () => void;
  onRenaming: (label: string) => void;
  onRenamed: () => void;
}) {
  return (
    <div
      data-cell=""
      data-flip={field.id}
      data-section={section}
      data-row={row}
      data-col={col}
      onPointerDown={onPointerDown}
      onDoubleClick={onRename}
      title={renaming ? undefined : "Double-click to rename"}
      className={cx(
        "relative flex-1 min-w-0 rounded-lg p-3 cursor-grab active:cursor-grabbing select-none touch-none transition-[box-shadow,background-color]",
        selected ? "ring-2 ring-brand-600 bg-brand-50/40" : "ring-1 ring-transparent hover:ring-stone-300 hover:shadow-sm",
      )}
    >
      <CardBody
        field={field}
        name={renaming ? <InlineName value={field.label} placeholder="Label" className="text-sm font-medium text-stone-800" onChange={onRenaming} onDone={onRenamed} /> : undefined}
      />
    </div>
  );
}

/**
 * A name edited in place on the canvas: the name itself becomes editable, no box around it, as wide as
 * its text. Every keystroke goes to the form (the panel shows it too); Enter or clicking away finishes,
 * Esc puts the name back as it was.
 */
function InlineName({ value, placeholder, className, onChange, onDone }: {
  value: string;
  placeholder: string;
  className?: string;
  onChange: (value: string) => void;
  onDone: () => void;
}) {
  const before = useRef(value);
  const done = useRef(false);
  const finish = (cancel: boolean) => {
    if (done.current) return;
    done.current = true;
    if (cancel && value !== before.current) onChange(before.current);
    onDone();
  };
  return (
    // The hidden copy of the text sizes the input to fit it.
    <span className={cx("inline-grid min-w-0 max-w-full", className)}>
      <span aria-hidden className="invisible whitespace-pre col-start-1 row-start-1 pr-0.5 overflow-hidden">{value || placeholder}</span>
      <input
        autoFocus
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        size={1}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") finish(false);
          else if (e.key === "Escape") finish(true);
        }}
        onBlur={() => finish(false)}
        className="col-start-1 row-start-1 w-full min-w-0 p-0 m-0 border-0 bg-transparent font-[inherit] text-inherit outline-none caret-brand-800 placeholder:text-stone-400 select-text"
      />
    </span>
  );
}

/** Where the dragged field will land: the same size as the card, dashed. */
function Slot({ field }: { field: DField }) {
  return (
    <div data-slot="" data-flip={field.id} className="flex-1 min-w-0 rounded-lg p-3 border-2 border-dashed border-brand-400 bg-brand-50/60 animate-slot-in">
      <div className="invisible"><CardBody field={field} /></div>
    </div>
  );
}

/** A rough picture of the field as Apricot shows it. */
function Preview({ field: f }: { field: DField }) {
  const box = "h-8 rounded-md ring-1 ring-stone-200 bg-white px-2 flex items-center text-xs text-stone-400";
  const opts = (f.options ?? []).filter((o) => o.trim());
  switch (f.type) {
    case 27:
      return <div className="text-sm text-stone-700">{f.label || "Label text"}</div>;
    case 4:
      return <div className="h-14 rounded-md ring-1 ring-stone-200 bg-white" />;
    case 5:
      return <div className="flex gap-1.5">{["First", "Middle", "Last"].map((p) => <div key={p} className={cx(box, "flex-1")}>{p}</div>)}</div>;
    case 6:
      // Address is the street lines only; Address Lookup has city, state, zip and the rest.
      return (
        <div className="space-y-1.5">
          <div className={box}>Address line 1</div>
          <div className={box}>Address line 2</div>
        </div>
      );
    case 69:
      return <LookupPreview field={f} box={box} />;
    case 8:
    case 22:
      return <div className={cx(box, "justify-between")}><span className="truncate">{f.type === 8 ? "State" : opts[0] ?? "Select"}</span><ChevronDown className="size-3.5" /></div>;
    case 23:
      return <div className={cx(box, "gap-1 overflow-hidden")}>{opts.slice(0, 3).map((o) => <span key={o} className="rounded bg-stone-100 px-1.5 text-stone-600 whitespace-nowrap">{o}</span>)}</div>;
    case 24:
    case 26:
      return (
        <div className="space-y-1">
          {(opts.length ? opts : ["Option"]).slice(0, 4).map((o) => (
            <div key={o} className="flex items-center gap-2 text-xs text-stone-600">
              <span className={cx("size-3.5 ring-1 ring-stone-300 bg-white", f.type === 24 ? "rounded-full" : "rounded-sm")} /> <span className="truncate">{o}</span>
            </div>
          ))}
          {opts.length > 4 && <div className="text-[11px] text-stone-400">+{opts.length - 4} more</div>}
        </div>
      );
    case 17:
      return <div className={cx(box, "justify-between")}>mm/dd/yyyy <Calendar className="size-3.5" /></div>;
    case 30:
      return <div className={cx(box, "justify-between")}>--:-- <Clock className="size-3.5" /></div>;
    case 29:
    case 72:
      return <div className="h-8 rounded-md border border-dashed border-stone-300 flex items-center justify-center gap-1.5 text-xs text-stone-400"><Paperclip className="size-3.5" /> {f.type === 72 ? "Image" : "File"}</div>;
    default:
      return <MorePreview field={f} box={box} opts={opts} />;
  }
}

const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const CALC_SIGN: Record<number, string> = { 45: "+", 46: "−", 47: "×", 48: "÷" };

/** Previews of the less common types. */
function MorePreview({ field: f, box, opts }: { field: DField; box: string; opts: string[] }) {
  const labels = useContext(LabelsContext);
  const name = (guid: unknown) => (typeof guid === "string" && labels.get(guid)) || "?";
  const catalog = useContext(CatalogContext);
  // The inputs in the panel's order, then any extra ones (Add and Multiply take more).
  const slots = calcSlots(f.type, catalog?.types[String(f.type)]);
  const extra = Object.keys(f.props).filter((k) => /^calc_field_\d+$/.test(k) && !slots.some((x) => x.key === k)).sort((a, b) => Number(a.slice(11)) - Number(b.slice(11)));
  const inputs = [...slots.map((x) => x.key), ...extra.filter((k) => f.props[k])].map((k) => (f.props[k] ? name(f.props[k]) : "?"));
  const note = (icon: React.ReactNode, text: string) => (
    <div className="h-8 rounded-md bg-stone-50 border border-dashed border-stone-300 px-2 flex items-center gap-1.5 text-xs text-stone-500">{icon} <span className="truncate">{text}</span></div>
  );
  const readOnly = (text: string) => <div className={cx(box, "bg-stone-50 gap-1.5")}><Calculator className="size-3" /> <span className="truncate">{text}</span></div>;
  switch (f.type) {
    case 3:
      return (
        <div className="space-y-1">
          <div className="h-10 rounded-md ring-1 ring-stone-200 bg-stone-50 px-2 py-1 text-[11px] text-stone-400">Earlier entries stay; new text is added below</div>
          <div className={box}>Add text</div>
        </div>
      );
    case 28:
      return <div className="text-sm text-stone-700">{plain(f.label) || "Label text"}</div>;
    case 31:
      return (
        <div className="space-y-1">
          {/* Numbered before empty levels are dropped: level i is worth 10 - i. */}
          {(f.options ?? []).map((o, i) => ({ o, v: 10 - i })).filter((x) => x.o.split("|")[0]?.trim()).reverse().slice(0, 4).map((x) => (
            <div key={x.v} className="flex items-center gap-2 text-xs text-stone-600"><span className="size-3.5 rounded-full ring-1 ring-stone-300 bg-white" /> {x.o.split("|")[0]} <span className="text-stone-400">{x.v}</span></div>
          ))}
        </div>
      );
    case 32:
      return <div className={cx(box, "justify-between")}>Date, time and length <CalendarClock className="size-3.5" /></div>;
    case 38:
      return <div className={cx(box, "gap-1.5 text-brand-700")}><Link2 className="size-3.5" /> Linked records</div>;
    case 40:
      return note(<Mail className="size-3.5" />, "Sends an email when records are saved (not shown on the record)");
    case 45:
    case 46:
    case 47:
    case 48:
      return readOnly(`= ${inputs.length ? inputs.join(` ${CALC_SIGN[f.type]} `) : "pick the fields"}`);
    case 68:
      return readOnly(`= round(${inputs[0] ?? "?"})`);
    case 56:
    case 57:
      return readOnly(`= ${inputs[0] ?? "?"} ${f.type === 56 ? "+" : "−"} ${inputs[1] ?? "?"} ${String(f.props.interval ?? "Days").toLowerCase()}`);
    case 58:
      return readOnly(`= ${inputs[0] ?? "?"} to ${inputs[1] ?? "?"}, in ${String(f.props.interval ?? "Days").toLowerCase()}`);
    case 93:
      return readOnly(`= ${inputs[0] ?? "?"} to ${inputs[1] ?? "?"}`);
    case 49:
    case 89:
    case 91:
      return <div className={cx(box, "bg-stone-50 gap-1.5")}><Sparkles className="size-3" /> {f.type === 49 ? "Choices from a query" : "Value from a query"}</div>;
    case 50:
      return note(<Sparkles className="size-3.5" />, "Checkboxes from a query");
    case 61:
      return <div className="h-12 rounded-md ring-1 ring-stone-200 bg-white flex items-end px-2 pb-1.5 text-xs text-stone-400"><PenLine className="size-3.5 mr-1" /> Sign here</div>;
    case 62:
    case 77:
      return (
        <div className={cx("flex flex-wrap gap-x-3 gap-y-1", f.type === 77 && "flex-col")}>
          {opts.slice(0, 5).map((o) => (
            <span key={o} className="flex items-center gap-1.5 text-xs text-stone-600"><span className="size-3.5 rounded-full ring-1 ring-stone-300 bg-white" /> {o.split("|")[0] || "?"}</span>
          ))}
        </div>
      );
    case 64:
      return <div className={cx(box, "bg-stone-50 gap-1.5")}><Wand2 className="size-3" /> {f.props.linked_field_guid ? "Copied through " + name(f.props.linking_field_guid) : "Copied from a linked record"}</div>;
    case 67:
      return note(<UserPlus className="size-3.5" />, "Creates an Apricot user from this record");
    case 70:
      return note(<Lock className="size-3.5" />, "Locks the record");
    case 75:
    case 100:
      return (
        <div className="space-y-1.5">
          <div className={box}>{f.type === 75 ? "Search for an address anywhere" : "Address"}</div>
          <div className="flex gap-1.5"><div className={cx(box, "flex-[2]")}>{f.type === 75 ? "Postal code" : "Locality"}</div><div className={cx(box, "flex-1")}>Country</div></div>
        </div>
      );
    case 76:
    case 101:
    case 88:
      return <div className={cx(box, "justify-between")}><span className="truncate">{f.type === 76 ? opts[0]?.split("|")[0] ?? "Select" : f.type === 88 ? "Select a user" : "Select from the list"}</span><ChevronDown className="size-3.5" /></div>;
    case 92:
      return <div className="flex gap-1.5">{["Month", "Day", "Year"].map((p) => <div key={p} className={cx(box, "flex-1 justify-between")}>{p} <ChevronDown className="size-3" /></div>)}</div>;
    case 102:
      return <div className="h-8 rounded-md border border-dashed border-stone-300 flex items-center justify-center gap-1.5 text-xs text-stone-400"><Files className="size-3.5" /> Files</div>;
  }
  return <div className={cx(box, "gap-1.5")}><TypeIcon type={f.type} className="size-3" /> {typeName(f.type)}</div>;
}

/** Address Lookup: line 1, line 2, city, state, zip and county, plus country, neighborhood and the map as its settings say. */
function LookupPreview({ field: f, box }: { field: DField; box: string }) {
  const catalog = useContext(CatalogContext);
  const defs = catalog?.types["69"];
  const value = (p: string) => String(f.props[p] ?? defs?.find((d) => d.property === p)?.default ?? "0");
  // Same as the Required parts group: with Required on and no choice made, all but line 2, country and neighborhood.
  const req = (part: string) =>
    String(f.props[`require_${part}`] ?? (f.required ? (["line2", "country", "neighborhood"].includes(part) ? 0 : 1) : value(`require_${part}`))) === "1";
  const cell = (part: string, label: string, w = "flex-1") => (
    <div key={part} className={cx(box, w)}>
      {label}
      {req(part) && <span className="text-red-500 ml-0.5">*</span>}
    </div>
  );
  return (
    <div className="space-y-1.5">
      {cell("line1", "Address line 1")}
      {cell("line2", "Address line 2")}
      <div className="flex gap-1.5">
        {cell("city", "City", "flex-[2]")}
        {cell("state", "State")}
        {cell("zip", "Zip")}
      </div>
      <div className="flex gap-1.5">
        {cell("county", "County")}
        {value("show_country") === "1" && cell("country", "Country")}
        {value("show_neighborhood") === "1" && cell("neighborhood", "Neighborhood")}
      </div>
      {value("hide_map") !== "1" && <div className="h-12 rounded-md bg-stone-100 ring-1 ring-stone-200 grid place-items-center text-[11px] text-stone-400"><MapPin className="size-3.5" /></div>}
    </div>
  );
}

// ── Properties of a field ───────────────────────────────────────────────────

function Group({ title, children, open: initial = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="border-t border-stone-100">
      <button className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-stone-600 cursor-pointer hover:bg-stone-50" onClick={() => setOpen(!open)}>
        {title}
        <ChevronDown className={cx("size-3.5 text-stone-400 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </div>
  );
}

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx("flex items-center gap-2 text-sm", disabled ? "text-stone-300" : "text-stone-700")}>
      <input type="checkbox" className="accent-brand-800 size-4" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

const textBox = "w-full rounded-lg ring-1 ring-stone-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600";

function FieldProperties({
  field: f,
  defs,
  where,
  onChange,
  onDuplicate,
  onRemove,
  onLearn,
  others,
  forms,
  connectionId,
  org,
  queries,
  rules,
  onShowRules,
}: {
  field: DField;
  defs?: AlphaPropDef[];
  where: string;
  onChange: (patch: Partial<DField>, typingKey?: string) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onLearn: () => void;
  /** The form's other fields, for settings that point at one (calculations, Auto Populate). */
  others: { field: DField; section: string }[];
  forms: FormSummary[];
  connectionId: string;
  org: OrgLists;
  queries?: Record<string, { value: string; label: string }[]>;
  /** The names of the rules that test or change this field. */
  rules: string[];
  onShowRules: () => void;
}) {
  const holds = holdsValue(f.type);
  const tier2 = useContext(Tier2Context);
  const dupeOK = canDuplicate(f.type, tier2);
  const set = (patch: Partial<AlphaFieldSettings>, typingKey?: string) => onChange({ settings: { ...f.settings, ...patch } }, typingKey);
  const prop = (d: AlphaPropDef) => f.props[d.property] ?? effectiveDefault(f.type, d) ?? "";
  const setProp = (d: AlphaPropDef, v: string | number, typingKey?: string) => {
    const props = { ...f.props };
    if (String(v) === String(effectiveDefault(f.type, d) ?? "")) delete props[d.property];
    else props[d.property] = v;
    onChange({ props }, typingKey);
  };
  // The type's own settings, without the ones shown elsewhere and the hidden ones.
  // Shared lookup lists (lookuplist_id) are left out until choosing one is worked out: it also needs the list's hidden ID.
  // Shown in their own groups: calculation inputs, Auto Populate's fields, and Address Lookup's parts.
  const ownGroup = (p: string) => isCalcInput(p) || p === "linking_field_guid" || p.startsWith("linked_field_") || p.startsWith("dynamic_value_field_");
  const all = (defs ?? []).filter(
    (d, i, list) =>
      d.kind !== "hidden" && d.property !== "restricted_description" && !d.property.startsWith("lookuplist") && !ownGroup(d.property) && list.findIndex((x) => x.property === d.property) === i,
  );
  // Address Lookup's required parts get their own group; ticking one makes the field required (field.js).
  const parts = f.type === 69 ? all.filter((d) => d.property.startsWith("require_")) : [];
  const own = all.filter((d) => !parts.includes(d));
  /** Required on: the designer's rule picks the parts (alpha_forms.go requireParts). Off: no part required. */
  const setRequired = (v: boolean) => {
    const props = { ...f.props };
    for (const p of LOOKUP_PARTS) delete props[`require_${p}`];
    onChange({ required: v, props: v ? props : { ...props, ...noRequiredParts(f.type) } });
  };
  const restrictedDef = defs?.find((d) => d.property === "restricted_description");

  /** A setting whose choices come from somewhere live: users, programs, forms, or a form's queries. */
  const pick = (d: AlphaPropDef, options: { value: string; label: string }[], placeholder: string, note?: string, change?: (v: string) => void) => (
    <div key={d.property}>
      <div className="text-xs text-stone-500 mb-1">{d.label}</div>
      <Combobox ariaLabel={d.label} value={String(prop(d))} placeholder={placeholder} searchable={options.length > 7} options={options} onChange={change ?? ((v) => setProp(d, v))} />
      {note && <div className="text-[11px] text-stone-500 mt-1">{note}</div>}
    </div>
  );
  const setting = (d: AlphaPropDef): React.ReactNode => {
    if (d.property === "link_to") {
      // Learned choices when they list forms; otherwise this connection's forms.
      const options = d.choices?.some((c) => c.value)
        ? d.choices.filter((c) => c.value)
        : forms.map((x) => ({ value: String(x.id), label: x.parentFormId ? `${x.name} (Tier 2)` : x.name }));
      // A Dynamic field's queries belong to its form, so a new form clears the query.
      return pick(d, options, "Select a form", undefined, (v) => {
        const props: Record<string, string | number> = { ...f.props, link_to: v };
        if (f.type === 49 || f.type === 50) delete props.query_id;
        onChange({ props });
      });
    }
    if (d.property === "generic_user") {
      // Apricot offers only Guest users to copy (as its own panel does).
      const guests = (org.users ?? []).filter((u) => u.type === "Guest");
      return pick(
        d,
        guests.map((u) => ({ value: String(u.id), label: u.name || u.username })),
        org.users === null ? "Getting the users…" : guests.length ? "Select a user" : "This organization has no Guest users",
      );
    }
    if (/^(locking|unlocking)_program_\d+$/.test(d.property)) {
      return pick(d, (org.programs ?? []).map((p) => ({ value: String(p.id), label: p.name })), org.programs === null ? "Getting the programs…" : "Select a program");
    }
    if (d.property === "query_id" && (f.type === 49 || f.type === 50)) {
      // This type's queries depend on the form it links to (learned per form).
      const form = String(f.props.link_to ?? "");
      const known = form ? queries?.[form] : undefined;
      return pick(
        d,
        known ?? [],
        !form ? "Pick Link To first" : known?.length ? "Select a query" : "No queries for this form",
        form && !known ? "Learn the field settings again to get this form's queries." : undefined,
      );
    }
    return <PropControl key={d.property} def={d} value={prop(d)} onChange={(v, k) => setProp(d, v, k)} id={f.id} />;
  };

  return (
    <div>
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <span className="size-7 rounded-md bg-brand-50 text-brand-700 grid place-items-center"><TypeIcon type={f.type} /></span>
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wide text-stone-400">{typeName(f.type)}</div>
            <div className="text-xs text-stone-500 truncate">{where}</div>
          </div>
        </div>
        {rules.length > 0 && (
          <div className="text-xs text-stone-600">
            In form logic: {rules.join(", ")}.{" "}
            <button className="text-brand-700 hover:underline cursor-pointer" onClick={onShowRules}>See the rules</button>
          </div>
        )}
        <dl className="space-y-3 text-sm">
          <Fact label={f.type === 27 || f.type === 28 ? "Text" : "Label"} labelWidth="3.5rem">
            {f.type === 28 ? (
              <textarea data-label-input className={cx(textBox, "h-24 font-mono text-xs")} value={f.label} onChange={(e) => onChange({ label: e.target.value }, `label-${f.id}`)} />
            ) : (
              <Input data-label-input className="h-9" value={f.label} onChange={(e) => onChange({ label: e.target.value }, `label-${f.id}`)} />
            )}
          </Fact>
          <Fact label="Type" labelWidth="3.5rem">
            <div className="w-full">
              <Combobox
                ariaLabel="Field type"
                value={String(f.type)}
                placeholder="Text"
                searchable
                options={FIELD_TYPES.map((t) => ({ value: String(t.id), label: t.label }))}
                onChange={(v) => {
                  const type = Number(v) || 1;
                  onChange({
                    type,
                    props: noRequiredParts(type),
                    options: optionStyle(type) === optionStyle(f.type) && f.options?.length ? f.options : startOptions(type),
                    label: type === 28 && f.type !== 28 ? `<p>${f.label}</p>` : f.label,
                    settings: holdsValue(type) ? f.settings : { ...defaultSettings(type), tooltip: f.settings.tooltip },
                    ...(holdsValue(type) ? {} : { required: false, duplicate: false }),
                  });
                }}
              />
            </div>
          </Fact>
        </dl>
      </div>

      {hasOptions(f.type) && (
        <Group title="Options">
          <OptionsEditor field={f} onChange={(options, k) => onChange({ options }, k)} />
        </Group>
      )}

      {CALC_INPUTS[f.type] && (
        <Group title="Calculated from">
          <CalcInputs field={f} defs={defs} others={others} onChange={(props) => onChange({ props })} />
        </Group>
      )}

      {f.type === 64 && (
        <Group title="Copied from">
          <AutoPopulate field={f} others={others} forms={forms} connectionId={connectionId} onChange={(props) => onChange({ props })} />
        </Group>
      )}

      <Group title="Rules">
        <div className="grid grid-cols-2 gap-y-2">
          <Check label="Required" checked={f.required} disabled={!holds} onChange={setRequired} />
          <Check label="Duplicate check" checked={f.duplicate && dupeOK} disabled={!dupeOK} onChange={(v) => onChange({ duplicate: v })} />
          {holds && !dupeOK && <div className="col-span-2 text-xs text-stone-500">Apricot doesn't allow a duplicate check on this type in a Tier 2 form.</div>}
          <Check label="Searchable" checked={f.settings.searchable} disabled={!holds} onChange={(v) => set({ searchable: v })} />
          <Check label="Quick view" checked={f.settings.quickView} disabled={!holds} onChange={(v) => set({ quickView: v })} />
          <Check label="Read only" checked={f.settings.readOnly} onChange={(v) => set({ readOnly: v })} />
          <Check label="Hidden" checked={f.settings.hidden} onChange={(v) => set({ hidden: v })} />
          <Check label="Clear on copy" checked={f.settings.clearOnCopy} onChange={(v) => set({ clearOnCopy: v })} />
          <Check label="Restricted" checked={f.settings.restricted} onChange={(v) => set({ restricted: v })} />
        </div>
        {f.settings.restricted && (
          <textarea
            className={cx(textBox, "h-16")}
            placeholder="Why it's restricted"
            value={String(f.props.restricted_description ?? restrictedDef?.default ?? "")}
            onChange={(e) => onChange({ props: { ...f.props, restricted_description: e.target.value } }, `restricted-${f.id}`)}
          />
        )}
      </Group>

      {parts.length > 0 && (
        <Group title="Required parts">
          <div className="grid grid-cols-2 gap-y-2">
            {parts.map((d) => {
              const part = d.property.slice("require_".length);
              // With Required on and no choice made, the designer requires all but line 2, country and neighborhood.
              const auto = f.required && !["line2", "country", "neighborhood"].includes(part) ? 1 : 0;
              const on = String(f.props[d.property] ?? (f.required ? auto : d.default)) === "1";
              return (
                <Check
                  key={d.property}
                  label={d.label}
                  checked={on}
                  onChange={(v) => onChange({ required: v ? true : f.required, props: { ...f.props, [d.property]: v ? 1 : 0, ...(v && (part === "country" || part === "neighborhood") ? { [`show_${part}`]: 1 } : {}) } })}
                />
              );
            })}
          </div>
          <div className="text-[11px] text-stone-500">A required part is always shown. Ticking one makes the field required.</div>
        </Group>
      )}

      <Group title={`${typeName(f.type)} settings`}>
        {!defs ? (
          <div className="space-y-2">
            <div className="text-xs text-stone-500">Apricot's own settings for this type, like a hint, a default value or a character limit. The toolkit learns them from your Apricot once.</div>
            <Button size="sm" variant="secondary" onClick={onLearn}>Learn field settings</Button>
          </div>
        ) : own.length === 0 ? (
          <div className="text-xs text-stone-500">This type has no settings of its own.</div>
        ) : (
          own
            // A custom date box only when its "allowed" setting is Custom, as in Apricot.
            .filter((d) => {
              const m = d.property.match(/^(earliest|latest)_custom_date$/);
              const allowed = m && own.find((x) => x.property === `${m[1]}_allowed`);
              return !allowed || String(prop(allowed)) === "custom";
            })
            .map((d) => setting(d))
        )}
      </Group>

      {EXTRA_SETTINGS[String(f.type)] && (
        <Group title="More settings (untested)" open={false}>
          <div className="text-[11px] text-stone-500">Apricot stores these on {typeName(f.type)} fields, but its panel doesn't show them. They may not take effect.</div>
          {EXTRA_SETTINGS[String(f.type)]!.map((d) => setting(d))}
        </Group>
      )}

      <Group title="Help and IDs" open={false}>
        <dl className="space-y-3 text-sm">
          <Fact label="Tooltip" labelWidth="5.5rem"><Input className="h-9" value={f.settings.tooltip} onChange={(e) => set({ tooltip: e.target.value }, `tooltip-${f.id}`)} /></Fact>
          <Fact label="Reference tag" labelWidth="5.5rem"><Input className="h-9" value={f.settings.referenceTag} onChange={(e) => set({ referenceTag: e.target.value }, `ref-${f.id}`)} /></Fact>
          <Fact label="External ID" labelWidth="5.5rem"><Input className="h-9" value={f.settings.externalId} onChange={(e) => set({ externalId: e.target.value }, `ext-${f.id}`)} /></Fact>
        </dl>
      </Group>

      <div className="flex gap-2 p-4 border-t border-stone-100">
        <Button variant="secondary" size="sm" icon={<Copy className="size-3.5" />} onClick={onDuplicate}>Duplicate</Button>
        <Button variant="ghost" size="sm" icon={<Trash2 className="size-3.5" />} onClick={onRemove}>Remove</Button>
      </div>
    </div>
  );
}

/** One of the type's own settings, drawn the way the designer's panel draws it. */
function PropControl({ def: d, value, onChange, id }: { def: AlphaPropDef; value: string | number; onChange: (v: string | number, typingKey?: string) => void; id: string }) {
  const key = `${id}-${d.property}`;
  switch (d.kind) {
    case "checkbox":
      return <Check label={d.label} checked={String(value) === "1"} onChange={(v) => onChange(v ? 1 : 0)} />;
    case "select":
    case "radio":
      return (
        <div>
          <div className="text-xs text-stone-500 mb-1">{d.label}</div>
          <Combobox ariaLabel={d.label} value={String(value)} placeholder="Select" options={(d.choices ?? []).map((c) => ({ value: c.value, label: c.label || c.value || "(none)" }))} onChange={(v) => onChange(v)} />
        </div>
      );
    case "textarea":
      return (
        <div>
          <div className="text-xs text-stone-500 mb-1">{d.label}</div>
          <textarea className={cx(textBox, "h-16")} value={String(value)} onChange={(e) => onChange(e.target.value, key)} />
        </div>
      );
    default:
      return (
        <div>
          <div className="text-xs text-stone-500 mb-1">{d.label}</div>
          <Input className="h-9" type={d.kind === "number" ? "number" : "text"} value={String(value)} onChange={(e) => onChange(e.target.value, key)} />
        </div>
      );
  }
}

// ── Options, calculation inputs and Auto Populate ───────────────────────────

/** A field's options, in its type's style: plain lines, label and value pairs, or Milestones/Goals' ten. */
function OptionsEditor({ field: f, onChange }: { field: DField; onChange: (options: string[], typingKey?: string) => void }) {
  const opts = f.options ?? [];
  const style = optionStyle(f.type);
  if (style === "plain") {
    return (
      <>
        <textarea className={cx(textBox, "h-28")} value={opts.join("\n")} placeholder="One option per line" onChange={(e) => onChange(e.target.value.split("\n"), `options-${f.id}`)} />
        <div className="text-[11px] text-stone-500">One option per line.</div>
      </>
    );
  }
  if (style === "milestones") {
    const ten = Array.from({ length: 10 }, (_, i) => opts[i] ?? "");
    return (
      <div className="space-y-1.5">
        {ten.map((o, i) => (
          <div key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-2">
            <span className="text-xs text-stone-400 tabular-nums text-right">{10 - i}</span>
            <Input className="h-8" value={o} placeholder="No label" onChange={(e) => onChange(ten.map((x, j) => (j === i ? e.target.value : x)), `options-${f.id}`)} />
          </div>
        ))}
        <div className="text-[11px] text-stone-500">Always 10 levels, valued 10 down to 1. Empty ones have no label.</div>
      </div>
    );
  }
  // Label and the value Apricot stores ("Agree|3").
  const pairs = opts.map((o) => {
    const [label = "", value = ""] = o.split("|");
    return { label, value };
  });
  const write = (next: { label: string; value: string }[], k?: string) => onChange(next.map((p) => `${p.label}|${p.value}`), k);
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[minmax(0,1fr)_5rem_1.25rem] gap-2 text-[11px] text-stone-500">
        <span>Label</span>
        <span>Value</span>
        <span />
      </div>
      {pairs.map((p, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_5rem_1.25rem] items-center gap-2">
          <Input className="h-8" value={p.label} onChange={(e) => write(pairs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)), `options-${f.id}`)} />
          <Input className="h-8" value={p.value} onChange={(e) => write(pairs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)), `options-${f.id}`)} />
          <button className="text-stone-400 hover:text-stone-700 cursor-pointer" aria-label="Remove option" onClick={() => write(pairs.filter((_, j) => j !== i))}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <Button variant="ghost" size="sm" icon={<Plus className="size-3.5" />} onClick={() => write([...pairs, { label: "", value: String(pairs.length + 1) }])}>Add an option</Button>
      <div className="text-[11px] text-stone-500">The value is what Apricot stores{f.type === 62 ? " and scores" : ""}.</div>
    </div>
  );
}

const refKindName: Record<string, string> = { numeric: "number", date: "date", time: "time", link: "Link" };

/** Which fields a calculation reads, picked from the form's own fields of the right kind. */
function CalcInputs({
  field: f,
  defs,
  others,
  onChange,
}: {
  field: DField;
  defs?: AlphaPropDef[];
  others: { field: DField; section: string }[];
  onChange: (props: Record<string, string | number>) => void;
}) {
  const slots = calcSlots(f.type, defs);
  const more = !!CALC_INPUTS[f.type]?.more;
  // Add and Multiply: extra inputs calc_field_2, calc_field_3 … after the panel's own.
  const numbered = Object.keys(f.props).filter((k) => /^calc_field_\d+$/.test(k)).map((k) => Number(k.slice(11)));
  const firstExtra = slots.length;
  const lastExtra = Math.max(firstExtra - 1, ...numbered);
  const all = [...slots, ...Array.from({ length: Math.max(0, lastExtra - firstExtra + 1) }, (_, i) => ({ key: `calc_field_${firstExtra + i}`, ref: slots[slots.length - 1]?.ref ?? "numeric", label: `Field ${firstExtra + i + 1}` }))];
  const set = (key: string, guid: string) => onChange({ ...f.props, [key]: guid });
  const remove = (key: string) => {
    // Later extra inputs move up one, so the numbers stay in a row.
    const props = { ...f.props };
    const from = Number(key.slice(11));
    for (let j = from; j <= lastExtra; j++) {
      const next = props[`calc_field_${j + 1}`];
      if (next === undefined) delete props[`calc_field_${j}`];
      else props[`calc_field_${j}`] = next;
    }
    onChange(props);
  };
  return (
    <div className="space-y-2">
      {all.map((slot, i) => {
        const choices = others.filter((o) => REF_TYPES[slot.ref]!.includes(o.field.type));
        return (
          <div key={slot.key}>
            <div className="text-xs text-stone-500 mb-1">{slot.label}</div>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <Combobox
                  ariaLabel={slot.label}
                  value={String(f.props[slot.key] ?? "")}
                  placeholder={choices.length ? `Select a ${refKindName[slot.ref]} field` : `No ${refKindName[slot.ref]} field on the form yet`}
                  options={choices.map((o) => ({ value: o.field.guid, label: `${o.field.label}${o.section ? ` · ${o.section}` : ""}` }))}
                  onChange={(v) => set(slot.key, v)}
                />
              </div>
              {more && i >= slots.length && (
                <button className="text-stone-400 hover:text-stone-700 cursor-pointer" aria-label="Remove input" onClick={() => remove(slot.key)}>
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
      {more && <Button variant="ghost" size="sm" icon={<Plus className="size-3.5" />} onClick={() => set(`calc_field_${lastExtra + 1}`, "")}>Add another field</Button>}
    </div>
  );
}

/** Auto Populate: a Link field on this form, and the field on the linked form to copy. */
function AutoPopulate({
  field: f,
  others,
  forms,
  connectionId,
  onChange,
}: {
  field: DField;
  others: { field: DField; section: string }[];
  forms: FormSummary[];
  connectionId: string;
  onChange: (props: Record<string, string | number>) => void;
}) {
  const links = others.filter((o) => o.field.type === 38);
  const link = links.find((o) => o.field.guid === f.props.linking_field_guid)?.field;
  const formId = Number(link?.props.link_to ?? 0);
  const [targets, setTargets] = useState<{ id: number; guid: string; label: string; type: number }[] | null>(null);
  useEffect(() => {
    setTargets(null);
    if (formId) api.alphaFormFields(connectionId, formId).then(setTargets).catch(() => setTargets([]));
  }, [formId]);
  const system = [34, 35, 36, 95];
  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs text-stone-500 mb-1">Link field on this form</div>
        <Combobox
          ariaLabel="Link field"
          value={String(f.props.linking_field_guid ?? "")}
          placeholder={links.length ? "Select a Link field" : "Add a Link field to the form first"}
          options={links.map((o) => ({ value: o.field.guid, label: o.field.label }))}
          onChange={(v) => onChange({ ...f.props, linking_field_guid: v, linked_field_guid: "", linked_field_id: "", linked_field_type_id: "" })}
        />
      </div>
      {link && (
        <div>
          <div className="text-xs text-stone-500 mb-1">Field to copy, on {forms.find((x) => x.id === formId)?.name ?? "the linked form"}</div>
          {!formId ? (
            <div className="text-xs text-amber-700">Choose the form on {link.label} first.</div>
          ) : (
            <Combobox
              ariaLabel="Field to copy"
              value={String(f.props.linked_field_guid ?? "")}
              placeholder={targets ? "Select a field" : "Getting the fields…"}
              searchable
              options={(targets ?? []).filter((t) => !system.includes(t.type)).map((t) => ({ value: t.guid, label: `${t.label} · ${typeName(t.type)}` }))}
              onChange={(v) => {
                const t = targets?.find((x) => x.guid === v);
                if (t) onChange({ ...f.props, linked_field_guid: t.guid, linked_field_id: t.id, linked_field_type_id: t.type });
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ── Learning field settings ─────────────────────────────────────────────────

function LearnWindow({ onClose, onLearned }: { onClose: () => void; onLearned: (c: AlphaCatalog) => void }) {
  const [way, setWay] = useState<"tab" | "cookie">("tab");
  const [pasted, setPasted] = useState("");
  const [cookie, setCookie] = useState("");
  const [base, setBase] = useState("https://apricot.socialsolutions.com");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<AlphaCatalog | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const script = learnScript(FIELD_TYPES.map((t) => t.id).sort((a, b) => a - b));
  useEffect(() => {
    if (link.current) link.current.setAttribute("href", "javascript:" + encodeURIComponent(script));
  });

  const finish = (c: AlphaCatalog) => {
    setDone(c);
    onLearned(c);
  };
  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      finish(await api.alphaSaveCatalog(JSON.parse(pasted)));
    } catch (e) {
      setError(e instanceof SyntaxError ? "That isn't the text the script showed. Copy it again." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const learn = async () => {
    setError(null);
    setBusy(true);
    try {
      finish((await api.alphaLearnCatalog(base, cookie)).catalog);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Learn field settings" subtitle="Asks your Apricot for each field type's settings. It opens one draft and never saves it, so no form is made." onClose={onClose} width="44rem">
      {done ? (
        <div className="space-y-3">
          <Callout tone="green" title={`Learned ${Object.keys(done.types).length} field types`}>Select a field on the canvas to see all of its settings.</Callout>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["tab", "From your Apricot tab"],
                ["cookie", "From the toolkit"],
              ] as const
            ).map(([id, t]) => (
              <button key={id} onClick={() => setWay(id)} className={cx("rounded-xl p-3 text-left text-sm font-medium ring-1 cursor-pointer", way === id ? "ring-2 ring-brand-700 bg-brand-50" : "ring-stone-200 hover:ring-stone-300")}>{t}</button>
            ))}
          </div>
          {way === "tab" ? (
            <dl className="space-y-3 text-sm">
              <Fact label="1. Run" labelWidth="4rem">
                <span>Drag</span>
                <a ref={link} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-800 text-white px-3 py-1.5 text-sm font-medium cursor-grab" onClick={(e) => e.preventDefault()}>Learn field settings</a>
                <span>to the bookmarks bar and click it in a signed-in Apricot tab, or</span>
                <Button size="sm" variant="secondary" icon={<Copy className="size-3.5" />} onClick={async () => { await navigator.clipboard.writeText(script); setCopied(true); }}>{copied ? "Copied" : "Copy the script"}</Button>
                <span>for that tab's console.</span>
              </Fact>
              <Fact label="2. Copy" labelWidth="4rem">A box opens in the Apricot tab. Select Copy there.</Fact>
              <Fact label="3. Paste" labelWidth="4rem">
                <div className="w-full space-y-2">
                  <textarea className={cx(textBox, "h-20 font-mono text-xs")} placeholder="Paste what the box copied" value={pasted} onChange={(e) => setPasted(e.target.value)} />
                  <Button size="sm" disabled={!pasted.trim()} loading={busy} onClick={save}>Save the settings</Button>
                </div>
              </Fact>
            </dl>
          ) : (
            <dl className="space-y-3 text-sm">
              <Fact label="Apricot" labelWidth="4rem"><Input className="h-9" value={base} onChange={(e) => setBase(e.target.value)} /></Fact>
              <Fact label="Cookie" labelWidth="4rem">
                <textarea className={cx(textBox, "h-16 font-mono text-xs")} placeholder="The Cookie header of a request to Apricot. Used once, not kept." value={cookie} onChange={(e) => setCookie(e.target.value)} spellCheck={false} />
              </Fact>
              <Button size="sm" disabled={!cookie.trim()} loading={busy} onClick={learn}>Learn the settings</Button>
            </dl>
          )}
          {error && <Callout tone="red">{error}</Callout>}
        </div>
      )}
    </Modal>
  );
}

// ── Sending ─────────────────────────────────────────────────────────────────

function SendWindow({
  connection,
  request: asDesigned,
  problems,
  changes,
  onClose,
  onCreated,
  parentName,
}: {
  connection: Connection;
  request: { name: string; parentId: number; sections: ReturnType<typeof toRequestSections>; formProps?: Record<string, string | number>; rules?: AlphaRule[] };
  problems: string[];
  /** Settings turned on for Apricot's publish checklist, in the form as it's sent. */
  changes: string[];
  onClose: () => void;
  onCreated: (formId: number, formGuid: string) => void;
  parentName?: string;
}) {
  // New field GUIDs for each form made, so a saved form can be created again (or in another
  // organization). They stay the same while the design doesn't change, so a made script stays valid.
  const designed = JSON.stringify(asDesigned);
  const request = useMemo(() => ({ ...asDesigned, ...withNewGuids(asDesigned.sections, asDesigned.formProps, asDesigned.rules) }), [designed]);
  const [way, setWay] = useState<"tab" | "cookie">("tab");
  const [publish, setPublish] = useState(true);
  const [minimal, setMinimal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSent, setShowSent] = useState<unknown>(null);
  const full = { ...request, publish, minimal };
  const ready = problems.length === 0;

  return (
    <Modal title={`Create ${request.name || "the form"} in Apricot`} subtitle={`In ${connection.name}${connection.orgId ? ` (organization ${connection.orgId})` : ""}. Forms can't be deleted through the API, so try it in a test organization first.`} onClose={onClose} width="60rem">
      <div className="space-y-5">
        {request.parentId > 0 && (
          <Callout tone="neutral" title={`Tier 2 under ${parentName ?? `form ${request.parentId}`}`}>
            The draft is opened under the parent form, and used only if Apricot's designer page says so. If it doesn't, nothing is saved or published,
            and the steps show what Apricot answered. Creating Tier 2 forms is new and not yet tested in Apricot.
          </Callout>
        )}
        {problems.length > 0 && (
          <Callout tone="amber" title="Before it can go to Apricot">
            {[...new Set(problems)].map((p) => <div key={p}>{p}</div>)}
          </Callout>
        )}
        {changes.length > 0 && (
          <Callout tone="neutral" title="Changed for Apricot's publish checklist">
            {changes.map((c) => <div key={c}>{c}</div>)}
          </Callout>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-stone-700">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="accent-brand-800 size-4" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish
            <span className="text-xs text-stone-500">Off: only a draft, no form</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="accent-brand-800 size-4" checked={minimal} onChange={(e) => setMinimal(e.target.checked)} /> Minimal calls
            <span className="text-xs text-stone-500">No addfield or draft save. Fields go without Apricot's default settings.</span>
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {(
            [
              ["tab", "From your Apricot tab", "A script runs in a signed-in Apricot tab, with your own session. No cookie passes through the toolkit."],
              ["cookie", "From the toolkit", "The toolkit's server makes the calls with a Cookie header you paste. It's used for this one request and not kept."],
            ] as ["tab" | "cookie", string, string][]
          ).map(([id, title, text]) => (
            <button key={id} onClick={() => setWay(id)} className={cx("rounded-xl p-4 text-left ring-1 transition cursor-pointer bg-white", way === id ? "ring-2 ring-brand-700 bg-brand-50" : "ring-stone-200 hover:ring-stone-300")}>
              <div className="font-medium text-sm">{title}</div>
              <div className="text-xs text-stone-500 mt-0.5">{text}</div>
            </button>
          ))}
        </div>
        {error && <Callout tone="red">{error}</Callout>}
        {way === "tab" ? (
          <FromTab connection={connection} request={full} ready={ready} onError={setError} onShowSent={setShowSent} onCreated={onCreated} />
        ) : (
          <FromToolkit connection={connection} request={full} ready={ready} onError={setError} onShowSent={setShowSent} onCreated={onCreated} />
        )}
        {showSent !== null && (
          <div>
            <div className="text-xs text-stone-500 mb-1">form_data as sent</div>
            <pre className="text-xs bg-stone-50 rounded-lg p-4 overflow-auto max-h-80">{JSON.stringify(showSent, null, 2)}</pre>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SaveStatus({ state, saved, onRetry }: { state: SaveState; saved: boolean; onRetry: () => void }) {
  if (state === "failed") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-red-700 whitespace-nowrap">
        <CloudOff className="size-3.5" /> Not saved.
        <button className="underline cursor-pointer" onClick={onRetry}>Try again</button>
      </span>
    );
  }
  if (state === "waiting" || state === "saving") return <span className="text-xs text-stone-400 whitespace-nowrap">Saving…</span>;
  if (!saved) return <span className="text-xs text-stone-400 whitespace-nowrap hidden lg:inline">Saved in the toolkit when you change it</span>;
  return <span className="flex items-center gap-1 text-xs text-stone-400 whitespace-nowrap"><CheckIcon className="size-3.5" /> Saved</span>;
}

/** The forms created in Apricot from this design. */
function MadeList({ saved, connection }: { saved: FormDesign | null; connection: Connection }) {
  if (!saved?.made.length) return null;
  return (
    <div className="rounded-xl bg-stone-50 p-3 space-y-1.5 text-xs text-stone-600">
      <div className="font-medium text-stone-700">Created in Apricot</div>
      {saved.made.map((m) => (
        <div key={`${m.connectionId}-${m.formId}`} className="flex items-center gap-2 flex-wrap">
          <span>Form <Chip>{m.formId}</Chip></span>
          <span className={cx(m.connectionId === connection.id ? "text-stone-700" : "text-stone-500")}>{m.connectionName}</span>
          <OrgBadge orgId={m.orgId} />
          <span className="text-stone-400">{new Date(m.at).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The form's own settings, as in Apricot's Form Properties panel. Only changes from Apricot's defaults
 * are kept. Settings that weren't seen in the panel (Tier 2 ones and a few others) come from the
 * designer's code and are marked as not tested.
 */
function FormSettings({ design, fields, onChange }: { design: Design; fields: DField[]; onChange: (props: Record<string, string | number>, typingKey?: string) => void }) {
  const props = design.formProps ?? {};
  const tier2 = isTier2(design);
  const value = (d: FormSettingDef) => props[d.key] ?? d.default;
  const set = (patch: Record<string, string | number>, typingKey?: string) => {
    const next = { ...props, ...patch };
    // Keep only what differs from Apricot's default.
    for (const [k, v] of Object.entries(patch)) {
      const d = FORM_SETTINGS.find((x) => x.key === k);
      if ((d && String(v) === String(d.default)) || (!d && v === "")) delete next[k];
    }
    onChange(next, typingKey);
  };
  const control = (d: FormSettingDef) => {
    if (d.kind === "flag") {
      return (
        <div key={d.key}>
          <Check
            label={d.label}
            checked={Number(value(d)) === 1}
            disabled={d.key === "allow_draft_records" && Number(props.is_visible_in_mobile) === 1}
            onChange={(on) => set(d.key === "is_visible_in_mobile" && on ? { [d.key]: 1, allow_draft_records: 1 } : { [d.key]: on ? 1 : 0 })}
          />
          {d.note && <div className="text-xs text-stone-500 ml-6">{d.note}</div>}
        </div>
      );
    }
    if (d.kind === "choice") {
      return (
        <div key={d.key}>
          <div className="text-xs text-stone-500 mb-1">{d.label}</div>
          <Combobox size="sm" value={String(value(d))} options={d.choices ?? []} placeholder={d.label} onChange={(v) => set({ [d.key]: v })} />
        </div>
      );
    }
    return (
      <div key={d.key}>
        <div className="text-xs text-stone-500 mb-1">{d.label}</div>
        <Input
          className="h-8 w-28"
          type="number"
          min={0}
          value={String(value(d))}
          onChange={(e) => set({ [d.key]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }, `form-${d.key}`)}
        />
        {d.note && <span className="text-xs text-stone-500 ml-2">{d.note}</span>}
      </div>
    );
  };

  const hasLink = fields.some((f) => f.type === 38);
  const shown = FORM_SETTINGS.filter((d) => d.verified && d.kind === "flag" && (d.key !== "use_linked_search" || hasLink));
  const untested = FORM_SETTINGS.filter((d) => !d.verified && (!d.tier2 || tier2));
  // Required fields Apricot offers as the Record Name Field, and the system fields.
  const nameField = String(props.record_name_field_guid ?? "");
  const nameOptions = [
    ...RECORD_NAME_SYSTEM,
    ...fields.filter((f) => f.required && RECORD_NAME_TYPES.includes(f.type)).map((f) => ({ value: f.guid, label: f.label || typeName(f.type) })),
  ];
  if (nameField && !nameOptions.some((o) => o.value === nameField)) nameOptions.push({ value: nameField, label: "A field that isn't required or isn't on the form" });
  const noDupes = tier2 && (Number(props.can_copy) === 1 || Number(props.is_bulk) === 1) && fields.some((f) => f.duplicate);

  return (
    <div className="-mx-4">
      <Group title="Description">
        <textarea
          className={cx(textBox, "h-20 resize-y")}
          value={String(props.description ?? "")}
          placeholder="Shown with the form in Apricot"
          onChange={(e) => set({ description: e.target.value }, "form-description")}
        />
      </Group>
      <Group title="Settings">
        {shown.map(control)}
        {noDupes && <Callout tone="amber">A Tier 2 form that allows copies or batch records has no duplicate checks. The fields' duplicate checks are left off when it's created.</Callout>}
      </Group>
      <Group title="Records">
        {FORM_SETTINGS.filter((d) => d.key === "program_assignment_type").map(control)}
        <div>
          <div className="text-xs text-stone-500 mb-1">Record Name Field</div>
          <Combobox size="sm" value={nameField} options={nameOptions} placeholder="Record ID" onChange={(v) => set({ record_name_field_guid: v })} />
          <div className="text-xs text-stone-500 mt-1">A field must be required to be offered here.</div>
        </div>
      </Group>
      <Group title={tier2 ? "Tier 2 and more (not tested)" : "More (not tested)"} open={untested.some((d) => props[d.key] !== undefined)}>
        <div className="text-xs text-stone-500">These come from the Form Designer's code. Their labels in Apricot may differ.</div>
        {untested.map(control)}
      </Group>
    </div>
  );
}
