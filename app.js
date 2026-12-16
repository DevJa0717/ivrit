/* עברית course engine (forked from the Ελληνικά course engine).
   Lessons are JSON in lessons/; grammar and vocabulary come from the shared data/ folder.
   Lesson "blocks" render the Learn tab; "practice" specs are expanded by GENERATORS into exercise items. */
(function () {
  "use strict";

  const $ = (sel, el = document) => el.querySelector(sel);
  // Sticky tabs and toolbars sit just under the header, whose height varies with the safe area and wrapping.
  const bar = document.querySelector(".bar");
  if (bar && window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty("--bar-h", bar.offsetHeight + "px")).observe(bar);
  // Reduce motion (home footer toggle, or the system setting): no smooth scrolling, transitions or heavy blur and shadows.
  const CALM_KEY = "ivrit.calm";
  const calm = () => localStorage.getItem(CALM_KEY) === "1" || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const smooth = () => (calm() ? "auto" : "smooth");
  document.documentElement.classList.toggle("calm", calm());
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const sample = (a, n) => shuffle(a).slice(0, n);
  const uniq = (a) => [...new Set(a)];

  // Minimal inline markup for lesson prose: **bold**, *italic*, and paragraphs.
  const md = (s) => esc(s).replace(/\[([^\]]+)\]\(((?:https?:\/\/|#|pdf\/)[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
  const paras = (s) => String(s).split(/\n\n+/).map((p) => `<p>${md(p)}</p>`).join("");

  /* ---------- storage (per-device progress) ---------- */
  const STORE_KEY = "ivrit.progress.v1";
  function loadProgress() { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; } }
  function saveProgress(p) { try { localStorage.setItem(STORE_KEY, JSON.stringify(p)); } catch (e) { /* storage unavailable */ } }
  let progress = loadProgress();

  /* ---------- data loading ---------- */
  // The app looks for data/ beside itself (published preview) and falls back to ../data/ (project folder layout).
  let DATA_ROOT = null;
  const cache = {};
  async function getJSON(url) {
    if (!cache[url]) cache[url] = fetch(url).then((r) => { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
    return cache[url];
  }
  async function dataRoot() {
    if (DATA_ROOT) return DATA_ROOT;
    for (const root of ["data/", "../data/"]) {
      try { const r = await fetch(root + "grammar/glossary.json", { method: "GET" }); if (r.ok) { DATA_ROOT = root; return root; } } catch (e) { /* try next */ }
    }
    throw new Error("Could not find the data folder");
  }
  // Source refs look like "grammar/nouns-full.json#paradigms[id=m-ος-fixed].sg"
  async function resolve(ref) {
    const [file, path] = ref.split("#");
    let obj = await getJSON((await dataRoot()) + file);
    if (!path) return obj;
    for (const part of path.match(/[^.\[\]]+(\[[^\]]+\])?/g)) {
      const m = part.match(/^([^\[]+)(?:\[([^=\]]+)=([^\]]+)\])?$/);
      obj = obj?.[m[1]];
      if (m[2]) obj = (obj || []).find((x) => String(x[m[2]]) === m[3]);
    }
    return obj;
  }

  // Vocabulary: every core list present, merged by lemma (first file wins).
  const LEX_FILES = ["lexicon/core.json"];
  let lexPromise = null;
  function lexicon() {
    if (!lexPromise) lexPromise = (async () => {
      const root = await dataRoot();
      const out = [], seen = new Set();
      const lists = await Promise.all(LEX_FILES.map((f) => fetch(root + f).then((r) => (r.ok ? r.json() : [])).catch(() => [])));
      for (const d of lists) for (const e of (Array.isArray(d) ? d : d.entries || [])) if (!seen.has(e.lemma)) { seen.add(e.lemma); out.push(e); }
      return out;
    })();
    return lexPromise;
  }

  /* ---------- Hebrew text helpers ---------- */
  // Niqqud (vowel points, dagesh, shin/sin dots) and cantillation. The maqaf (U+05BE) is punctuation and stays.
  const POINTS = /[֑-ׇֽֿׁׂׅׄ]/g;
  const stripNiqqud = (s) => String(s).replace(POINTS, "");
  const hasNiqqud = (s) => /[ְ-ׇּׁׂ]/.test(s);
  const FINAL = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
  const UNFINAL = Object.fromEntries(Object.entries(FINAL).map(([a, b]) => [b, a]));
  const HEB = /[֐-׿יִ-ﭏ]/;
  // One spelling for comparison: NFC, geresh/gershayim as ' and ", no punctuation, single spaces.
  function norm(s) {
    return String(s).normalize("NFC").trim().toLowerCase().replace(/[׳’‘`]/g, "'").replace(/[״“”]/g, '"').replace(/־/g, " ")
      .replace(/[,.;:!?«»()]/g, "").replace(/\s+/g, " ").trim();
  }
  // Final letters written as plain ones (or the other way round): compare with every letter in its plain shape.
  const unfinal = (s) => s.replace(/[ךםןףץ]/g, (c) => UNFINAL[c]);
  // "עובד/עובדת" -> both; "שלום(ם)" style optional parts -> with and without.
  function variants(form) {
    const out = [];
    for (const alt of String(form).split("/")) {
      const a = alt.trim();
      const m = a.match(/^(.*)\(([^)]+)\)(.*)$/);
      if (m) { out.push(m[1] + m[3], m[1] + m[2] + m[3]); } else out.push(a);
    }
    return uniq(out.map((x) => x.trim()).filter(Boolean));
  }
  const accepted = (item) => uniq([item.answer, ...(item.accept || [])].filter((x) => typeof x === "string"));
  // Grade a typed answer: "right"; "almost" (wrong vowel points, or a final letter in the wrong shape); or "wrong".
  // Unpointed answers count as right unless the item asks for the points (points: true), because everyday Hebrew is written without them.
  let lastSlip = "";
  function grade(input, forms, item = {}) {
    lastSlip = "";
    const n = norm(input);
    if (!n) return "wrong";
    const acc = forms.flatMap(variants).map(norm);
    if (acc.includes(n)) return "right";
    const bare = (x) => stripNiqqud(x);
    if (acc.map(bare).includes(bare(n))) {
      if (!hasNiqqud(n) && !item.points) return "right";
      lastSlip = "points"; return "almost";
    }
    if (acc.map((x) => unfinal(bare(x))).includes(unfinal(bare(n)))) { lastSlip = "final"; return "almost"; }
    return "wrong";
  }
  const simpleWord = (w) => typeof w === "string" && /^[א-תְ-ׇ]+$/.test(w);

  if (typeof window !== "undefined") window.__ivrit = { grade, accepted, stripNiqqud };

  /* ---------- exercise generators ---------- */
  // Each returns an array of items: {kind, prompt, big?, options?, answer, accept?, why?}
  const VOCAB_POS = new Set(["noun", "verb", "adjective", "adverb", "conjunction", "preposition", "phrase", "pronoun", "question"]);
  const vstore = () => progress.vocab || (progress.vocab = {});
  // Production interval grows ×2.5 per correct recall (×1.5 if only the points were off); a miss starts over.
  // A word counts as known once its interval reaches KNOWN_DAYS.
  function vocabGrade(lemma, result, mode) {
    const vs = vstore(), now = Date.now();
    const v = vs[lemma] || (vs[lemma] = { ivl: 0, reps: 0, lapses: 0, rec: 0, seen: now });
    if (mode === "rec") { if (result === "right") v.rec++; if (!v.due) v.due = now + 10 * 6e4; }
    else if (result === "wrong") { v.lapses++; v.ivl = 0; v.due = now + 10 * 6e4; }
    else { v.reps++; v.ivl = v.ivl ? Math.round(v.ivl * (result === "almost" ? 1.5 : 2.5)) : 1; v.due = now + v.ivl * 864e5 - 4 * 36e5; v.last = now; }
    saveProgress(progress);
  }

  function mc(prompt, answer, distractors, extra = {}) {
    const opts = shuffle(uniq([answer, ...shuffle(distractors.filter((d) => d !== answer)).slice(0, (extra.nOpts || 4) - 1)]));
    return { kind: "Choose", prompt, options: opts, answer, ...extra };
  }
  const ABC = "grammar/alefbet.json#letters", VOW = "grammar/alefbet.json#vowels";
  const letterBig = (l) => (l.final ? `${l.letter}  ${l.final}` : l.letter);
  const GEN_EN = { m: "masc.", f: "fem.", pl: "plural" };

  const GENERATORS = {
    async "letter-sound"(spec) {
      const abc = (await resolve(ABC)).filter((l) => !spec.only || spec.only.includes(l.letter));
      return sample(abc, spec.n).map((l) => mc("What sound does this letter make?", l.sound, abc.map((x) => x.sound),
        { big: letterBig(l), why: `${l.letter} is called ${l.name} (${l.name_tr}). ${l.note || ""}` }));
    },
    async "letter-name"(spec) {
      const abc = await resolve(ABC);
      return sample(abc, spec.n).map((l) => mc("What is this letter called?", l.name_tr, abc.map((x) => x.name_tr),
        { big: letterBig(l), why: `${l.name} (${l.name_tr}), sound: ${l.sound}.` }));
    },
    async "name-letter"(spec) {
      const abc = await resolve(ABC);
      return sample(abc, spec.n).map((l) => ({ kind: "Type", prompt: `Type the letter called **${l.name_tr}** (${l.name}).`, answer: l.letter,
        accept: [l.letter, ...(l.final ? [l.final] : []), ...(l.alt || [])], why: `${l.name_tr} = ${letterBig(l)}` }));
    },
    async "look-alike"(spec) {
      // Letters that differ by one stroke: ב/כ, ד/ר, ה/ח/ת, ו/ז/ן, ט/מ, ס/ם, ע/צ, ג/נ.
      const abc = await resolve(ABC), by = new Map(abc.map((l) => [l.letter, l]));
      const pairs = [["ב", "כ"], ["ד", "ר"], ["ה", "ח"], ["ח", "ת"], ["ה", "ת"], ["ו", "ז"], ["ט", "מ"], ["ס", "ם"], ["ע", "צ"], ["ג", "נ"], ["ו", "ן"], ["ך", "ר"]];
      return sample(pairs, spec.n).map(([a, b]) => {
        const [t, o] = Math.random() < 0.5 ? [a, b] : [b, a];
        const L = by.get(t) || abc.find((x) => x.final === t), O = by.get(o) || abc.find((x) => x.final === o);
        const nm = (x, ch) => (x.final === ch ? `final ${x.name_tr}` : x.name_tr);
        return mc(`Which letter is **${nm(L, t)}**?`, t, [o], { nOpts: 2, why: `${t} is ${nm(L, t)}; ${o} is ${nm(O, o)}. ${spec.hint?.[t + o] || spec.hint?.[o + t] || ""}` });
      });
    },
    async "final-form"(spec) {
      const abc = (await resolve(ABC)).filter((l) => l.final);
      return shuffle([...abc, ...abc]).slice(0, spec.n).map((l, i) => i % 2
        ? mc(`How is **${l.letter}** (${l.name_tr}) written at the end of a word?`, l.final, abc.map((x) => x.final).concat(["ר", "ו", "ז"]), { why: `Final ${l.name_tr}: ${l.final}. ${l.final_note || ""}` })
        : mc(`Which letter is this?`, `final ${l.name_tr}`, abc.map((x) => `final ${x.name_tr}`).concat(["resh", "vav", "dalet"]), { big: l.final, why: `${l.final} is the final form of ${l.letter} (${l.name_tr}).` }));
    },
    async "niqqud-sound"(spec) {
      const vow = (await resolve(VOW)).filter((v) => !spec.only || spec.only.includes(v.id));
      const carriers = spec.carriers || ["ל", "מ", "ד", "נ", "ר", "ס", "ג", "ז"];
      return sample(vow, Math.min(spec.n, vow.length)).concat(sample(vow, Math.max(0, spec.n - vow.length))).map((v) => {
        const c = pick(carriers);
        const syl = v.full ? v.full.replace("◌", c) : c + v.mark;
        return mc("Read this syllable.", v.read.replace("C", spec.tr?.[c] || DEFAULT_TR[c] || "?"), vow.map((x) => x.read.replace("C", spec.tr?.[c] || DEFAULT_TR[c] || "?")),
          { big: syl, why: `${v.name} (${v.name_tr}) = ${v.sound}. ${v.note || ""}` });
      });
    },
    async "read-word"(spec) {
      // Pointed (or, with spec.plain, unpointed) words from the lexicon: pick the right reading.
      const lex = await lexicon();
      let pool = lex.filter((e) => e.translit && (!spec.maxRank || e.rank <= spec.maxRank) && (!spec.tag || (e.tags || []).includes(spec.tag)) && !/\s/.test(e.lemma));
      // Unpointed, some spellings stand for two words (שם shem / sham): leave those out.
      if (spec.plain) { const n = {}; pool.forEach((e) => { const k = e.plain || stripNiqqud(e.lemma); n[k] = (n[k] || 0) + 1; }); pool = pool.filter((e) => n[e.plain || stripNiqqud(e.lemma)] === 1); }
      return sample(pool, spec.n).map((e) => {
        const near = pool.filter((x) => x !== e && Math.abs(x.translit.length - e.translit.length) <= 2 && x.translit[0] === e.translit[0]);
        const dist = (near.length >= 3 ? near : pool).map((x) => x.translit);
        return mc("Which reading is right?", e.translit, dist, { big: spec.plain ? e.plain || stripNiqqud(e.lemma) : e.lemma, why: `${e.lemma} (${e.translit}): ${e.gloss}` });
      });
    },
    async "write-word"(spec) {
      // From a transliteration to unpointed Hebrew letters.
      const lex = await lexicon();
      const pool = lex.filter((e) => e.translit && (!spec.maxRank || e.rank <= spec.maxRank) && (!spec.tag || (e.tags || []).includes(spec.tag)) && !/\s/.test(e.lemma));
      return sample(pool, spec.n).map((e) => {
        const plain = e.plain || stripNiqqud(e.lemma);
        return { kind: "Type", prompt: `Write in Hebrew letters: **${e.translit}** '${e.gloss}'`, answer: plain, accept: [plain, stripNiqqud(e.lemma), e.lemma], why: `${e.lemma} → without points: ${plain}` };
      });
    },
    async "vocab-recall"(spec) {
      // Spaced English → Hebrew recall. New words are met once as a recognition question, then produced.
      const lex = (await lexicon()).filter((e) => VOCAB_POS.has(e.pos) && e.gloss);
      const byL = new Map(lex.map((e) => [e.lemma, e]));
      const vs = vstore(), now = Date.now();
      const due = Object.entries(vs).filter(([l, v]) => v.due && v.due <= now && byL.has(l)).sort((a, b) => a[1].due - b[1].due).map(([l]) => byL.get(l)).slice(0, spec.n ?? 8);
      const ordered = lex.slice().sort((a, b) => (a.rank || 1e5) - (b.rank || 1e5)).map((e) => e.lemma);
      const fresh = uniq([...(spec.words || []), ...ordered]).filter((l) => byL.has(l) && !vs[l]).slice(0, spec.new ?? 4).map((l) => byL.get(l));
      const tag = (e) => (e.pos === "noun" && GEN_EN[e.gender] ? ` (${GEN_EN[e.gender]})` : "");
      const ex = (e) => (e.example?.he ? `${e.example.he} · *${e.example.en || ""}*` : "");
      const rec = fresh.map((e) => mc("What does it mean?", e.gloss, lex.filter((x) => x.pos === e.pos && x !== e).map((x) => x.gloss), { kind: "New word", big: e.lemma, why: `${e.translit}${tag(e)}. ${ex(e)}`, vocab: { lemma: e.lemma, mode: "rec" } }));
      const prod = [...due, ...fresh].map((e) => {
        const same = lex.filter((x) => x.gloss === e.gloss).flatMap((x) => [x.lemma, x.plain].filter(Boolean));
        const accept = uniq([e.lemma, e.plain, stripNiqqud(e.lemma), ...same, ...(e.accept || [])].filter(Boolean));
        return { kind: "Say it in Hebrew", prompt: `**${e.gloss}** (${e.pos}${tag(e)})`, answer: e.plain || stripNiqqud(e.lemma), accept, why: `${e.lemma} · ${e.translit}. ${ex(e)}`, vocab: { lemma: e.lemma, mode: "prod" } };
      });
      return [...rec, ...prod];
    },
    async "review"(spec) {
      // Spaced review of earlier misses (stored per device).
      const now = Date.now(), due = (progress.review || []).filter((r) => r.due <= now && (!spec.tag || r.tag === spec.tag));
      return due.slice(0, spec.n).map((r) => ({ ...r.item, kind: "Review", reviewId: r.id }));
    },
    async "reading-q"(spec) {
      return spec.questions.map((q) => mc(q.prompt, q.answer, q.options, { kind: "Comprehension", why: q.why, nOpts: q.options.length, comp: true }));
    },
    async "mc"(spec) {
      return (spec.n ? sample(spec.items, spec.n) : spec.items).map((q) => mc(q.prompt, q.answer, q.options, { big: q.big, why: q.why, nOpts: q.options.length }));
    },
    async "listen-word"(spec) {
      // Hear a word from the lexicon (device voice), then pick its meaning or, with spec.write, type it.
      const lex = (await lexicon()).filter((e) => e.gloss && (!spec.tag || (e.tags || []).includes(spec.tag)) && (!spec.maxRank || e.rank <= spec.maxRank));
      return sample(lex, spec.n ?? 8).map((e) => {
        const plain = e.plain || stripNiqqud(e.lemma);
        if (spec.write) return { kind: "Listen and write", prompt: "Write what you hear, without points.", say: e.lemma, answer: plain, accept: uniq([plain, stripNiqqud(e.lemma), e.lemma]), why: `${e.lemma} · ${e.translit} · ${e.gloss}` };
        return mc("Listen. What does it mean?", e.gloss, lex.filter((x) => x !== e && x.pos === e.pos).map((x) => x.gloss), { kind: "Listen", say: e.lemma, why: `${e.lemma} · ${e.translit}` });
      });
    },
    async "dictation"(spec) {
      // Hear a sentence, type it without points. Items: { he, en }.
      return (spec.n ? sample(spec.items, spec.n) : spec.items).map((q) => {
        const plain = q.plain || stripNiqqud(q.he).replace(/[״"]/g, '"');
        return { kind: "Dictation", prompt: "Write what you hear, without points.", say: q.he, answer: plain, accept: uniq([plain, stripNiqqud(q.he), ...(q.accept || [])]), why: `${q.he} · *${q.en}*` };
      });
    },
    async "type"(spec) {
      return (spec.n ? sample(spec.items, spec.n) : spec.items).map((q) => ({ kind: "Type", prompt: q.prompt, big: q.big, answer: q.answer, accept: q.accept || [q.answer], why: q.why, points: q.points }));
    },
  };
  // Romanised consonant for syllable-reading questions (ב with dagesh, כּ, פּ handled by the carrier list).
  const DEFAULT_TR = { "ב": "v", "בּ": "b", "ל": "l", "מ": "m", "ד": "d", "ש": "sh", "שׁ": "sh", "ת": "t", "נ": "n", "ר": "r", "ג": "g", "ק": "k", "ס": "s", "ז": "z" };

  if (typeof window !== "undefined") window.__ivrit.GENERATORS = GENERATORS;

  /* ---------- Learn-tab block renderers ---------- */
  const BLOCKS = {
    async text(b) { return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}${paras(b.text)}`; },
    async callout(b) { return `<div class="callout">${paras(b.text)}</div>`; },
    async culture(b) { return `<div class="culture"><span class="eyebrow"><span lang="he">תַּרְבּוּת</span> · culture</span>${b.title ? `<h3>${esc(b.title)}</h3>` : ""}${paras(b.text)}</div>`; },
    async reading(b) {
      Object.assign(lookCtx, b.gloss || {});
      const text = `<div class="rd-text" lang="he" dir="auto" data-paras="${esc(JSON.stringify(String(b.text).split(/\n\n+/)))}">${paras(b.text)}</div>`;
      // A listening block keeps the text folded away until the learner has listened.
      return `<div class="reading${b.listen ? " listen" : ""}"><span class="eyebrow">${b.listen ? `<span lang="he">הַאֲזָנָה</span> · listening` : `<span lang="he">קְרִיאָה</span> · reading`}</span><h3 lang="he" dir="auto">${esc(b.title)}</h3><div class="dl-ctl rd-ctl"${b.listen ? "" : " hidden"}><button class="btn small rd-play">▶ Listen</button><button class="btn small ghost rd-rate" aria-pressed="false">Slower</button></div>${b.listen ? `<details class="rd-show"><summary>Show the text</summary>${text}</details>` : text}${b.en ? `<details class="rd-en no-look"><summary>English</summary>${paras(b.en)}</details>` : ""}</div>`;
    },
    async video(b) { Object.assign(lookCtx, b.gloss || {}); return videoHTML(b); },
    async dialogue(b) {
      Object.assign(lookCtx, b.gloss || {});
      return `<div class="dialogue"><span class="eyebrow"><span lang="he">שִׂיחָה</span> · dialogue</span><h3 lang="he" dir="auto">${esc(b.title)}</h3>${b.setting ? `<p class="sub">${esc(b.setting)}</p>` : ""}
        <div class="dl-ctl"><button class="btn small dl-play">▶ Play all</button><button class="btn small ghost dl-rate" aria-pressed="false">Slower</button><button class="btn small ghost dl-tr" aria-pressed="false">English</button><button class="btn small ghost dl-shadow" aria-pressed="false" title="Pause after each line so you can repeat it">Repeat after</button><button class="btn small ghost dl-role">Role-play</button><span class="sub dl-note" hidden></span></div>
        <ol class="dl-lines">${b.lines.map((l, i) => `<li class="dl-line${l.voice === "m" ? " m" : ""}" data-i="${i}" data-v="${l.voice === "m" ? "m" : "f"}"><button class="dl-say" aria-label="Play this line">▶</button><div><span class="dl-who">${esc(l.who)}</span><p class="dl-he" lang="he" dir="auto">${esc(l.he)}</p><p class="dl-en ex-en no-look" hidden>${esc(l.en || "")}</p></div></li>`).join("")}</ol></div>`;
    },
    async rules(b) {
      let list = b.items || (await resolve(b.src));
      if (typeof list === "string") list = [list];
      if (b.pick) list = b.pick.map((i) => list[i]).filter(Boolean);
      return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<ul>${list.map((r) => `<li>${ruleItem(r)}</li>`).join("")}</ul>${srcNote(b)}`;
    },
    async examples(b) {
      let list = b.items || (await resolve(b.src));
      if (b.limit) list = list.slice(0, b.limit);
      return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<ul class="ex-list">${list.map((x) => `<li><span class="ex-he" lang="he" dir="auto" data-say="${esc(x.he)}">${esc(x.he)}${x.ipa ? ` <span class="ipa">[${esc(x.ipa)}]</span>` : ""}</span><span class="ex-en">${esc(x.en || x.use || x.function || "")}</span></li>`).join("")}</ul>${srcNote(b)}`;
    },
    async table(b) {
      return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<div class="tbl-wrap"><table${b.head.length >= 3 ? ' class="stack"' : ""}><thead><tr>${b.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c, i) => `<td${i === 0 && b.bigFirst ? ' class="big"' : ""} data-h="${esc(b.head[i] || "")}">${md(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${srcNote(b)}`;
    },
    async alphabet(b) {
      const abc = await resolve(ABC);
      return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<div class="tbl-wrap"><table class="abc"><thead><tr><th>Letter</th><th>Name</th><th>Sound</th></tr></thead><tbody>${abc.map((l) => `<tr><td class="big" lang="he" dir="rtl">${esc(l.letter)}${l.final ? ` <span class="fin" title="final form">${esc(l.final)}</span>` : ""}</td><td><span lang="he" dir="rtl" data-say="${esc(l.name)}">${esc(l.name)}</span> <span class="ipa">${esc(l.name_tr)}</span></td><td>${md(l.sound)}${l.note ? `<br><span class="ipa">${md(l.note)}</span>` : ""}</td></tr>`).join("")}</tbody></table></div><p class="sub">Read right to left. Letters with a second shape after the dot use it at the end of a word.</p>`;
    },
    async niqqud(b) {
      const vow = (await resolve(VOW)).filter((v) => !b.only || b.only.includes(v.id));
      const c = b.carrier || "מ";
      return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<div class="tbl-wrap"><table class="abc"><thead><tr><th>Sign</th><th>Name</th><th>Sound</th></tr></thead><tbody>${vow.map((v) => {
        const syl = v.full ? v.full.replace("◌", c) : c + v.mark;
        return `<tr><td class="big" lang="he" dir="rtl" data-say="${esc(syl)}">${esc(syl)}</td><td><span lang="he" dir="rtl">${esc(v.name)}</span> <span class="ipa">${esc(v.name_tr)}</span></td><td>${md(v.sound)}${v.note ? `<br><span class="ipa">${md(v.note)}</span>` : ""}</td></tr>`;
      }).join("")}</tbody></table></div>`;
    },
    async vocab(b) {
      const lex = await lexicon();
      let list;
      if (b.words) list = b.words.map((w) => lex.find((e) => e.lemma === w || e.plain === w)).filter(Boolean);
      else list = lex.filter((e) => (!b.tag || (e.tags || []).includes(b.tag)) && (!b.pos || e.pos === b.pos)).slice(0, b.limit || 24);
      return `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}<div class="vocab">${list.map((e) => `<div><span class="ex-he" lang="he" dir="rtl" data-say="${esc(e.lemma)}">${esc(e.lemma)}</span><span class="ex-en">${esc(e.translit)} · ${esc(e.gloss)}${e.pos === "noun" && GEN_EN[e.gender] ? ` <span class="ipa">${GEN_EN[e.gender]}</span>` : ""}</span></div>`).join("")}</div>`;
    },
  };
  const srcNote = () => ""; // source citations are kept in the lesson JSON (cite) but not shown

  /* ---------- horizontal pages ---------- */
  const pagerNav = () => `<div class="pager-nav"><button class="btn ghost small" data-dir="-1" aria-label="Previous page">‹ Back</button><div class="slider" role="slider" tabindex="0" aria-label="Pages"><div class="slider-thumb"></div></div><span class="page-count" aria-hidden="true"></span><button class="btn ghost small" data-dir="1" aria-label="Next page">Next ›</button></div>`;
  // A swipeable row of pages with Back / Next and a slider: the thumb follows the swipe, and dragging it scrolls the pages continuously, settling on the nearest page on release.
  function pager(wrap, onChange) {
    const track = wrap.querySelector(".pager"), pages = [...track.children];
    const slider = wrap.querySelector(".slider"), thumb = slider.firstElementChild, count = wrap.querySelector(".page-count");
    const prev = wrap.querySelector('[data-dir="-1"]'), next = wrap.querySelector('[data-dir="1"]');
    const n = pages.length;
    slider.setAttribute("aria-valuemin", 1); slider.setAttribute("aria-valuemax", n);
    thumb.style.width = `${Math.max(100 / n, 12)}%`;
    const step = () => (n > 1 ? pages[1].offsetLeft - pages[0].offsetLeft : 1) || 1;
    const maxLeft = () => (n - 1) * step();
    let cur = -1, dragging = false;
    const set = (i) => {
      if (i === cur) return; cur = i;
      slider.setAttribute("aria-valuenow", i + 1); count.textContent = `${i + 1}/${n}`;
      prev.disabled = i === 0; next.disabled = i === n - 1;
      onChange && onChange(i, dragging);
    };
    // Thumb position as a fraction 0..1 of the way through the pages.
    const place = (f) => { thumb.style.transform = `translateX(${Math.max(0, Math.min(1, f)) * (slider.clientWidth - thumb.offsetWidth)}px)`; };
    const go = (i, instant) => {
      i = Math.max(0, Math.min(n - 1, i));
      track.scrollTo({ left: pages[i].offsetLeft - track.offsetLeft, behavior: instant ? "auto" : smooth() });
      set(i);
      if (instant) place(n > 1 ? i / (n - 1) : 0);
      const top = wrap.getBoundingClientRect().top;
      // Bring the page's top edge back into view below the sticky header (and lesson tabs, when there are any).
      const head = bar.offsetHeight + (wrap.closest("#pane") ? $(".tabs")?.offsetHeight || 0 : 0) + 8;
      if (!instant && top < head) window.scrollBy({ top: top - head, behavior: smooth() });
    };
    let t, raf;
    track.addEventListener("scroll", () => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(track.scrollLeft / (maxLeft() || 1)); });
      if (dragging) return;
      clearTimeout(t); t = setTimeout(() => set(Math.round(track.scrollLeft / step())), 60);
    }, { passive: true });
    // Dragging the slider (or tapping anywhere on it) moves the pages with the finger, with no snapping until release.
    let f = 0;
    const at = (e) => {
      const r = slider.getBoundingClientRect(), w = thumb.offsetWidth;
      f = Math.max(0, Math.min(1, (e.clientX - r.left - w / 2) / ((r.width - w) || 1)));
      track.scrollLeft = f * maxLeft();
      place(f); set(Math.round(f * (n - 1)));
    };
    slider.addEventListener("pointerdown", (e) => {
      if (n < 2) return;
      dragging = true; slider.classList.add("dragging"); track.classList.add("dragging");
      try { slider.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      at(e); e.preventDefault();
    });
    slider.addEventListener("pointermove", (e) => { if (dragging) at(e); });
    const end = () => {
      if (!dragging) return;
      dragging = false; slider.classList.remove("dragging"); track.classList.remove("dragging");
      const i = Math.round(f * (n - 1)); cur = -1; go(i);
    };
    slider.addEventListener("pointerup", end); slider.addEventListener("pointercancel", end); slider.addEventListener("lostpointercapture", end);
    slider.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (d) { e.preventDefault(); go(cur + d); } else if (e.key === "Home") { e.preventDefault(); go(0); } else if (e.key === "End") { e.preventDefault(); go(n - 1); }
    });
    if (window.ResizeObserver) new ResizeObserver(() => place(track.scrollLeft / (maxLeft() || 1))).observe(slider);
    prev.onclick = () => go(cur - 1); next.onclick = () => go(cur + 1);
    set(0); place(0);
    return { go };
  }

  /* ---------- photos (img/manifest.json, optional) ---------- */
  let photos = [];
  const hashStr = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7);
  function photoFor(i) {
    if (!photos.length) return "";
    const p = photos[i % photos.length];
    return `<figure class="photo"><img src="img/${esc(p.file)}" alt="${esc(p.caption_en || p.caption)}" loading="lazy"><figcaption><span lang="he" dir="rtl">${esc(p.caption)}</span>${p.caption_en ? ` · ${esc(p.caption_en)}` : ""} <a class="photo-credit no-look" href="${esc(p.source || "#credits")}" target="_blank" rel="noopener">Photo: ${esc(p.credit || "Wikimedia Commons")}, ${esc(p.license || "")}</a></figcaption></figure>`;
  }

  // The home hero shows a different skyline, city or landscape each day.
  const heroPhoto = () => { const wide = photos.filter((p) => /skyline|city|landscape/.test(p.theme || "")); const l = wide.length ? wide : photos; return l[new Date().getDate() % l.length]; };

  /* ---------- spaced review of misses ---------- */
  const STEPS = [1, 3, 7, 21, 60, 120]; // days
  function schedule(item, right) {
    if (item.fill) return;
    const list = progress.review || (progress.review = []);
    const id = item.reviewId || norm(item.prompt + "|" + item.answer).slice(0, 160);
    let r = list.find((x) => x.id === id);
    if (!r && right) return;
    if (!r) { r = { id, tag: item.tag || "", step: -1, item: { prompt: item.prompt, big: item.big, say: item.say, kind: item.say ? item.kind : undefined, answer: item.answer, accept: item.accept, options: item.options, why: item.why, tag: item.tag } }; list.push(r); }
    r.step = right ? r.step + 1 : 0;
    if (r.step >= STEPS.length) { list.splice(list.indexOf(r), 1); }
    else r.due = Date.now() + STEPS[Math.max(0, r.step)] * 864e5 - 4 * 36e5;
    saveProgress(progress);
  }

  /* ---------- word lookup (tap, or hover with a mouse) ---------- */
  // Built on the page from the lexicon: a word is found by its letters with the points ignored and final letters
  // treated as plain, then again with one to three prefix letters (ו ה ב ל מ ש כ) taken off.
  let lookIdx = null, lookCtx = {};
  const bareKey = (s) => unfinal(stripNiqqud(String(s)).replace(/['"׳״]/g, ""));
  function lookupIndex() {
    if (!lookIdx) lookIdx = (async () => {
      const lex = await lexicon(), m = new Map();
      const add = (k, e) => { k = bareKey(k); if (!k) return; if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(e)) m.get(k).push(e); };
      for (const e of lex) { add(e.lemma, e); if (e.plain) add(e.plain, e); for (const f of e.forms || []) add(f, e); }
      return m;
    })();
    return lookIdx;
  }
  const PREFIX = "והבלמשכ";
  async function lookupWord(word, ctx) {
    if (ctx && ctx[word]) return [{ lemma: word, gloss: ctx[word], how: "ctx" }];
    const idx = await lookupIndex(), w = bareKey(word);
    const hits = (k) => (idx.get(k) || []).map((e) => ({ lemma: e.lemma, pos: e.pos, gloss: e.gloss, entry: e }));
    let h = hits(w);
    if (h.length) return h;
    for (let i = 1; i <= 3 && i < w.length - 1; i++) {
      const pre = w.slice(0, i);
      if (![...pre].every((c) => PREFIX.includes(c))) break;
      h = hits(w.slice(i));
      if (h.length) return h.map((x) => ({ ...x, prefix: pre }));
    }
    return null;
  }
  let warmed = false;
  function warmLookup() { if (warmed) return; warmed = true; (window.requestIdleCallback || ((g) => setTimeout(g, 1200)))(() => lookupIndex(), { timeout: 3000 }); }
  // Hebrew runs (letters, points, and a geresh or gershayim inside a word: צ׳יפס, ת״א) become tappable spans.
  // The spans carry no dir attribute, so the browser's bidi ordering of a phrase is left untouched.
  const HEB_RUN = /[א-תיִ-ﭏ][֑-ׇא-תיִ-ﭏ]*(?:['"׳״][א-ת][֑-ׇא-ת]*)*/g;
  function wrapHebrew(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest("button, input, textarea, summary, .w, .no-look, .eyebrow, .lk-pop, script, style, .q-big, .abc") ? NodeFilter.FILTER_REJECT : HEB.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const s = n.nodeValue, frag = document.createDocumentFragment(); let last = 0;
      for (const m of s.matchAll(HEB_RUN)) {
        if (m.index > last) frag.append(s.slice(last, m.index));
        const sp = document.createElement("span"); sp.className = "w"; sp.textContent = m[0]; frag.append(sp);
        last = m.index + m[0].length;
      }
      if (last < s.length) frag.append(s.slice(last));
      n.replaceWith(frag);
    }
    if (nodes.length) warmLookup();
  }
  const pop = document.createElement("div");
  pop.className = "lk-pop"; pop.hidden = true; pop.setAttribute("role", "dialog");
  document.body.append(pop);
  let popFor = null, hoverT = null;
  const POS_EL = { noun: "noun", verb: "verb", adjective: "adj.", adverb: "adv.", pronoun: "pron.", preposition: "prep.", conjunction: "conj.", article: "article", numeral: "num.", particle: "particle" };
  function vocabState(lemma) {
    const v = progress.vocab?.[lemma];
    if (!v) return `<button class="lk-add" data-lemma="${esc(lemma)}">+ Add to my words</button>`;
    if (v.ivl >= KNOWN_DAYS) return `<span class="lk-state known">Known</span>`;
    const d = Math.round((v.due - Date.now()) / 864e5);
    return `<span class="lk-state">In recall · ${d <= 0 ? "due now" : `next in ${d} day${d > 1 ? "s" : ""}`}</span>`;
  }
  // A word found after taking prefix letters off says so: «בבית» is ב + בית.
  function formNote(word, h) {
    if (!h.prefix) return "";
    return `<div class="lk-form"><span lang="he" dir="rtl">${esc(word)}</span> = <span lang="he" dir="rtl">${esc([...h.prefix].join(" + "))}</span> + <span lang="he" dir="rtl">${esc(h.lemma)}</span></div>`;
  }
  async function showLookup(el) {
    popFor = el;
    const word = el.textContent;
    document.querySelectorAll(".w.on").forEach((x) => x.classList.remove("on")); el.classList.add("on");
    // If the word lists are still loading, open the card at once with the word and fill it in when they arrive.
    const wait = setTimeout(() => { if (popFor === el) { pop.innerHTML = `<div class="lk-word" lang="he" dir="auto">${esc(word)}</div><div class="lk-gloss lk-wait">Looking up…</div>`; placePop(el); } }, 120);
    const hits = await lookupWord(word, lookCtx);
    clearTimeout(wait);
    if (popFor !== el) return;
    const wik = (w) => `<a class="lk-ext" href="https://en.wiktionary.org/wiki/${encodeURIComponent(w.replace(/['’]$/, ""))}#Hebrew" target="_blank" rel="noopener">Wiktionary ↗</a>`;
    pop.innerHTML = `<div class="lk-word" lang="he" dir="auto">${esc(word)}</div>` + (hits ? hits.map((h, i) => `<div class="lk-hit">
        <div><span class="lk-lemma" lang="he" dir="auto">${esc(h.lemma)}</span>${POS_EL[h.pos] ? ` <span class="lk-pos">${POS_EL[h.pos]}</span>` : ""}${h.how === "guess" ? ` <span class="lk-pos">best guess</span>` : ""}</div>
        ${formNote(word, h)}
        <div class="lk-gloss">${esc(h.gloss)}</div>
        ${h.entry?.example?.el ? `<div class="lk-ex" lang="he" dir="auto">${esc(h.entry.example.he)}</div>` : ""}
        ${h.entry && VOCAB_POS.has(h.entry.pos) ? vocabState(h.entry.lemma) : ""}
      </div>`).join("") + wik(hits[0].lemma) : `<div class="lk-gloss">Not in the word list yet.</div>${wik(word)}`);
    placePop(el);
  }
  function placePop(el) {
    pop.hidden = false;
    const r = el.getBoundingClientRect(), pw = Math.min(300, window.innerWidth - 24);
    pop.style.width = pw + "px";
    pop.style.left = Math.max(12, Math.min(window.innerWidth - pw - 12, r.left + r.width / 2 - pw / 2)) + "px";
    const below = r.bottom + 8, h = pop.offsetHeight;
    pop.style.top = (below + h > window.innerHeight - 8 && r.top - h - 8 > 8 ? r.top - h - 8 : below) + "px";
  }
  function hideLookup() { pop.hidden = true; popFor = null; document.querySelectorAll(".w.on").forEach((x) => x.classList.remove("on")); }
  document.addEventListener("click", (e) => {
    const add = e.target.closest(".lk-add");
    if (add) { const v = vstore(); v[add.dataset.lemma] = { ivl: 0, reps: 0, lapses: 0, rec: 1, seen: Date.now(), due: Date.now() }; saveProgress(progress); add.outerHTML = `<span class="lk-state">Added · comes up in your next practice</span>`; return; }
    const w = e.target.closest(".w");
    if (w) { e.preventDefault(); if (popFor === w && !pop.hidden) hideLookup(); else { w.closest(".video")?.__pause?.(); showLookup(w); } return; }
    if (!e.target.closest(".lk-pop")) hideLookup();
  });
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const w = e.target.closest(".w");
    clearTimeout(hoverT);
    if (w) hoverT = setTimeout(() => showLookup(w), 280);
    else if (!e.target.closest(".lk-pop") && popFor && !popFor.dataset.pinned) hoverT = setTimeout(hideLookup, 450);
  });
  window.addEventListener("scroll", () => { if (!pop.hidden) hideLookup(); }, { passive: true });

  /* ---------- videos (embedded from their host, subtitles from lessons/videos.json) ---------- */
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  function videoHTML(v) {
    const start = Math.floor(v.start || 0), end = Math.ceil(v.end || 0);
    const player = v.embed.kind === "youtube"
      ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.embed.src)}?enablejsapi=1&playsinline=1&rel=0&start=${start}${end ? `&end=${end}` : ""}" title="${esc(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>`
      : `<video controls playsinline preload="metadata" crossorigin="anonymous" src="${esc(v.embed.src)}#t=${start}${end ? "," + end : ""}"></video>`;
    return `<div class="video" data-vid="${esc(v.id)}">
      <span class="eyebrow"><span class="eb-el" lang="he">וִידֵאוֹ</span> · ${esc(v.level || "")}</span><h3 lang="he" dir="auto">${esc(v.title)}</h3>
      <div class="vframe">${player}</div>
      <div class="subs"><div class="sub-he" lang="he" dir="auto">&nbsp;</div><div class="sub-en no-look" hidden></div></div>
      <div class="vctl"><button class="btn ghost small" data-act="en">English line</button><button class="btn ghost small" data-act="list">Transcript</button></div>
      <ol class="transcript" hidden>${(v.cues || []).map((c, i) => `<li data-i="${i}"><button class="tc-time" data-i="${i}">${mmss(c.t)}</button><span lang="he" dir="auto">${esc(c.he)}</span></li>`).join("")}</ol>
      <p class="src"><a href="${esc(v.source || "#")}" target="_blank" rel="noopener">${esc(v.credit || "source")}${v.license ? ", " + esc(v.license) : ""}</a></p>
    </div>`;
  }
  /* Dialogues read aloud by the device's Hebrew voice, one line at a time: play all, pause, replay a line, slower, English. */
  // The device's Hebrew voices, remembered once known so later dialogues and dictations start speaking at once.
  // A device found to have none is asked only once per visit, so practice does not wait on it every time.
  let voiceList = null, voicesAsked = false;
  const readVoices = () => { const v = (window.speechSynthesis?.getVoices() || []).filter((x) => /^(he|iw)(-|_|$)/i.test(x.lang)); if (v.length) voiceList = v; return v; };
  window.speechSynthesis?.addEventListener?.("voiceschanged", readVoices);
  readVoices();
  const hebrewVoices = () => new Promise((res) => {
    const ss = window.speechSynthesis; if (!ss) return res([]);
    if (voiceList || readVoices().length || voicesAsked) return res(voiceList || []);
    let done = false; const fin = () => { if (!done) { done = true; voicesAsked = true; res(readVoices()); } };
    ss.addEventListener?.("voiceschanged", fin, { once: true }); setTimeout(fin, 1500);
  });
  /* Recorded clips (audio/index.json lists them; audio/he/<id>.mp3, id = first 12 hex of SHA-1 of the text).
     Generated by tools/audio/generate.py. Text with no clip falls back to the device's Hebrew voice. */
  let audioIdx = null, curClip = null;
  const audioIndex = () => audioIdx || (audioIdx = getJSON("audio/index.json").then((d) => new Set(d.ids || [])).catch(() => new Set()));
  async function clipFor(text) {
    if (!window.crypto?.subtle || !text) return null;
    const [idx, buf] = await Promise.all([audioIndex(), crypto.subtle.digest("SHA-1", new TextEncoder().encode(String(text).normalize("NFC").trim()))]);
    const id = [...new Uint8Array(buf)].slice(0, 6).map((x) => x.toString(16).padStart(2, "0")).join("");
    return idx.has(id) ? `audio/he/${id}.mp3` : null;
  }
  const stopSay = () => { if (curClip) { curClip.pause(); curClip = null; } window.speechSynthesis?.cancel(); };
  // Read Hebrew aloud and resolve when it ends (or is stopped). rate as for the device voice: 0.95 normal, 0.7 slow.
  // Resolves false if neither a clip nor a device voice could read it.
  async function sayHe(text, { rate = 0.95, voice, pitch = 1 } = {}) {
    stopSay();
    const src = await clipFor(text);
    if (src) return new Promise((res) => {
      const a = new Audio(src); curClip = a;
      a.preservesPitch = true; a.playbackRate = Math.min(1.1, rate / 0.95);
      const end = () => { if (curClip === a) curClip = null; res(true); };
      a.onended = a.onerror = a.onpause = end;
      a.play().catch(end);
    });
    const v = await hebrewVoices(), ss = window.speechSynthesis;
    if (!v.length || !ss) return false;
    return new Promise((res) => {
      const u = new SpeechSynthesisUtterance(text); u.lang = "he-IL"; u.voice = voice || v[0]; u.rate = rate; u.pitch = pitch;
      u.onend = u.onerror = () => res(true); ss.speak(u);
    });
  }
  // True when every text has a recorded clip, so no device voice is needed.
  const allClips = async (texts) => (await Promise.all(texts.map(clipFor))).every(Boolean);

  let dlActive = null; // the dialogue currently speaking, so starting another one stops it
  window.addEventListener("hashchange", () => { stopSay(); dlActive?.stop(); rdActive?.(); });
  function wireDialogue(el) {
    const ss = window.speechSynthesis;
    const lines = [...el.querySelectorAll(".dl-line")], play = el.querySelector(".dl-play"), note = el.querySelector(".dl-note");
    // Buttons work straight away; the voices are filled in as soon as the device lists them (until then the default Hebrew voice speaks).
    let fem, mal;
    const useVoices = (voices) => {
      if (!voices.length && !recorded) { el.querySelectorAll(".dl-say").forEach((b) => (b.hidden = true)); play.hidden = true; el.querySelector(".dl-rate").hidden = true; note.textContent = "This device has no Hebrew voice, so the dialogue can't be read aloud here."; note.hidden = false; }
      fem = voices.find((v) => /carmit|female|נקבה/i.test(v.name)) || voices[0]; mal = voices.find((v) => v !== fem) || voices[0];
    };
    let recorded = false;
    allClips(lines.map((l) => l.querySelector(".dl-he").textContent)).then((all) => { recorded = all; if (all) { el.querySelectorAll(".dl-say").forEach((b) => (b.hidden = false)); play.hidden = false; el.querySelector(".dl-rate").hidden = false; note.hidden = true; } });
    if (voiceList) useVoices(voiceList); else hebrewVoices().then(useVoices);
    let rate = 0.95, at = -1, run = 0, shadow = false, role = null; // role: the speaker the learner plays (their lines are hidden and left silent)
    const whos = [...new Set(lines.map((l) => l.querySelector(".dl-who").textContent))];
    const gap = (l) => new Promise((r) => setTimeout(r, 1200 + 75 * l.querySelector(".dl-he").textContent.length / rate));
    const mark = (i) => {
      lines.forEach((l, j) => l.classList.toggle("on", j === i));
      // Keep the line being read on screen as the dialogue moves down the page.
      const r = lines[i]?.getBoundingClientRect();
      if (r && (r.bottom > window.innerHeight - 16 || r.top < bar.offsetHeight + 8)) lines[i].scrollIntoView({ block: "center", behavior: smooth() });
    };
    const say = (i) => {
      const l = lines[i]; mark(i);
      return sayHe(l.querySelector(".dl-he").textContent, { rate, voice: fem && (l.dataset.v === "m" ? mal : fem), pitch: mal === fem ? (l.dataset.v === "m" ? 0.75 : 1.15) : 1 });
    };
    const ctl = { stop: () => { run++; stopSay(); play.textContent = at >= 0 && at < lines.length - 1 ? "▶ Resume" : "▶ Play all"; mark(-1); } };
    const from = async (i) => {
      if (dlActive && dlActive !== ctl) dlActive.stop();
      dlActive = ctl; stopSay(); const my = ++run; play.textContent = "❚❚ Pause";
      for (at = i; at < lines.length; at++) {
        const mine = role && lines[at].querySelector(".dl-who").textContent === role;
        if (mine) { mark(at); await gap(lines[at]); } else { await say(at); if (shadow && my === run) await gap(lines[at]); }
        if (my !== run) return; await new Promise((r) => setTimeout(r, 350)); if (my !== run) return;
      }
      at = -1; ctl.stop();
    };
    play.onclick = () => (play.textContent.startsWith("❚❚") ? ctl.stop() : from(at >= 0 ? at : 0));
    el.querySelectorAll(".dl-say").forEach((b, i) => (b.onclick = () => { if (dlActive && dlActive !== ctl) dlActive.stop(); dlActive = ctl; run++; stopSay(); at = -1; play.textContent = "▶ Play all"; say(i).then(() => mark(-1)); }));
    el.querySelector(".dl-rate").onclick = (e) => { const on = e.target.getAttribute("aria-pressed") !== "true"; e.target.setAttribute("aria-pressed", on); rate = on ? 0.7 : 0.95; e.target.classList.toggle("on", on); };
    el.querySelector(".dl-shadow").onclick = (e) => { shadow = !shadow; e.target.setAttribute("aria-pressed", shadow); e.target.classList.toggle("on", shadow); };
    // Role-play cycles: off → speaker 1 → speaker 2 → off. The chosen speaker's lines blur until tapped; Play all leaves a pause for you to say them.
    el.querySelector(".dl-role").onclick = (e) => {
      role = whos[(whos.indexOf(role) + 2) % (whos.length + 1) - 1] || null;
      e.target.textContent = role ? `Role-play: ${role}` : "Role-play"; e.target.classList.toggle("on", !!role);
      lines.forEach((l) => l.classList.toggle("hide", !!role && l.querySelector(".dl-who").textContent === role));
    };
    lines.forEach((l) => l.querySelector(".dl-he").addEventListener("click", (e) => { if (l.classList.contains("hide")) { e.stopPropagation(); l.classList.remove("hide"); } }, true));
    el.querySelector(".dl-tr").onclick = (e) => { const on = e.target.getAttribute("aria-pressed") !== "true"; e.target.setAttribute("aria-pressed", on); e.target.classList.toggle("on", on); el.querySelectorAll(".dl-en").forEach((x) => (x.hidden = !on)); };
  }

  /* Readings: "Listen" plays the recorded paragraphs in turn, highlighting each. Shown only when every paragraph has a clip. */
  let rdActive = null;
  function wireReading(el) {
    const box = el.querySelector(".rd-text"), ctl = el.querySelector(".rd-ctl"); if (!box || !ctl) return;
    let texts; try { texts = JSON.parse(box.dataset.paras || "[]"); } catch (e) { return; }
    const ps = [...box.querySelectorAll(":scope > p")], play = ctl.querySelector(".rd-play"), slow = ctl.querySelector(".rd-rate");
    if (!el.classList.contains("listen")) allClips(texts).then((all) => { ctl.hidden = !all || ps.length !== texts.length; });
    let run = 0, rate = 0.95;
    const mark = (i) => ps.forEach((p, j) => p.classList.toggle("rd-on", j === i));
    const stop = () => { run++; stopSay(); play.textContent = "▶ Listen"; mark(-1); if (rdActive === stop) rdActive = null; };
    play.onclick = async () => {
      if (play.textContent.startsWith("❚❚")) return stop();
      rdActive?.(); dlActive?.stop(); rdActive = stop;
      const my = ++run; play.textContent = "❚❚ Pause";
      for (let i = 0; i < texts.length; i++) {
        mark(i);
        const r = ps[i].getBoundingClientRect(); if (r.height && (r.top < 0 || r.top > window.innerHeight * 0.7)) ps[i].scrollIntoView({ block: "center", behavior: smooth() });
        await sayHe(texts[i], { rate }); if (my !== run) return;
        await new Promise((r) => setTimeout(r, 450)); if (my !== run) return;
      }
      stop();
    };
    slow.onclick = () => { const on = slow.getAttribute("aria-pressed") !== "true"; slow.setAttribute("aria-pressed", on); slow.classList.toggle("on", on); rate = on ? 0.7 : 0.95; };
  }

  function wireVideo(el, v) {
    if (!v) return;
    const cues = v.cues || [], subEl = el.querySelector(".sub-he"), subEn = el.querySelector(".sub-en");
    const media = el.querySelector("video"), frame = el.querySelector("iframe");
    let ytTime = 0, cur = -2;
    const yt = (func, args = []) => frame?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
    const now = () => (media ? media.currentTime : ytTime);
    el.__pause = () => (media ? media.pause() : yt("pauseVideo"));
    const seek = (t) => { if (media) { media.currentTime = t; media.play(); } else { yt("seekTo", [t, true]); yt("playVideo"); } };
    const tick = () => {
      const t = now(), i = cues.findIndex((c) => t >= c.t && t < c.d);
      if (i === cur) return; cur = i;
      subEl.textContent = i >= 0 ? cues[i].he : " "; wrapHebrew(subEl);
      subEn.textContent = i >= 0 ? cues[i].en || "" : "";
      el.querySelectorAll(".transcript li").forEach((li) => li.classList.toggle("on", +li.dataset.i === i));
    };
    if (media) { media.addEventListener("timeupdate", tick); media.addEventListener("seeked", tick); if (v.end) media.addEventListener("timeupdate", () => { if (media.currentTime > v.end) media.pause(); }); }
    if (frame) {
      // YouTube's embed reports its time by postMessage once told we are listening.
      const listen = () => frame.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: v.id, channel: "widget" }), "*");
      frame.addEventListener("load", () => { listen(); setTimeout(listen, 800); });
      const onMsg = (e) => {
        if (e.source !== frame.contentWindow) return;
        try { const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; if (d?.info?.currentTime != null) { ytTime = d.info.currentTime; tick(); } } catch (err) { /* not ours */ }
      };
      window.addEventListener("message", onMsg);
      const iv = setInterval(() => { if (!document.body.contains(el)) { clearInterval(iv); window.removeEventListener("message", onMsg); } }, 2000);
    }
    el.querySelector('[data-act="en"]').onclick = (e) => { subEn.hidden = !subEn.hidden; e.target.classList.toggle("on", !subEn.hidden); };
    el.querySelector('[data-act="list"]').onclick = (e) => { const ol = el.querySelector(".transcript"); ol.hidden = !ol.hidden; e.target.classList.toggle("on", !ol.hidden); };
    el.querySelectorAll(".tc-time").forEach((b) => (b.onclick = () => seek(cues[+b.dataset.i].t)));
  }

  // All subtitled videos on one page, by level; "#videos.<id>" plays one.
  const allVideos = () => Promise.all(["lessons/videos.json", "lessons/videos-c1.json"].map((f) => getJSON(f).then((d) => d.videos || []).catch(() => []))).then((a) => a.flat());
  async function renderVideos(id) {
    hideLookup(); warmLookup();
    const vids = await allVideos(), lessonTitle = (lid) => course.units.flatMap((u) => u.lessons).find((l) => l.id === lid && l.file);
    const v = id && vids.find((x) => x.id === id);
    if (v) {
      document.title = `${v.title} · Videos`;
      lookCtx = { ...(v.gloss || {}) };
      const rel = (v.lessons || []).map(lessonTitle).filter(Boolean);
      view.innerHTML = `<p class="crumbs"><a href="#videos">← All videos</a></p><section class="block">${videoHTML(v)}</section>
        ${rel.length ? `<section class="block"><h3>Lessons with this video</h3><ul class="vid-rel">${rel.map((l) => `<li><a href="#${l.id}"><span lang="he" dir="auto">${esc(l.he)}</span> · ${esc(l.title)}</a></li>`).join("")}</ul></section>` : ""}`;
      wrapHebrew(view);
      wireVideo(view.querySelector(".video"), v);
      return window.scrollTo(0, 0);
    }
    document.title = "Videos · עברית";
    const levels = [...new Set(vids.map((x) => x.level || "Other"))];
    view.innerHTML = `<p class="crumbs"><a href="#">← Back to the course</a></p>
      <section class="intro"><h1>Videos</h1><p class="sub">${vids.length} videos with synced Hebrew subtitles. Tap any word in the subtitles to look it up.</p></section>
      ${levels.map((lv) => `<section class="block"><h2>${esc(lv)}</h2><ul class="lessons">${vids.filter((x) => (x.level || "Other") === lv).map((x) => `
        <li><a class="lesson-row" href="#videos.${esc(x.id)}"><span class="lr-num">▶</span>
          <span class="lr-main"><span class="lr-title" lang="he" dir="auto">${esc(x.title)}</span><span class="lr-en">${esc(x.title_en || x.credit || "")}${x.cues?.length ? ` · ${mmss((x.end || x.cues[x.cues.length - 1].d || 0) - (x.start || 0))}` : ""}</span></span></a></li>`).join("")}</ul></section>`).join("")}`;
    window.scrollTo(0, 0);
  }

  /* ---------- views ---------- */
  let course = null;
  const view = $("#view");

  function lessonStatus(id) {
    const p = progress[id];
    if (!p) return `<span class="chip new">new</span>`;
    const pct = Math.round(p.best * 100);
    return `<span class="chip${pct >= 85 ? " done" : ""}">${pct}%</span>`;
  }

  // Road to B2: grammar = lessons mastered (85%+), vocabulary = words produced and still recalled 90+ days on, comprehension = readings passed.
  const VOCAB_TARGET = 4000, KNOWN_DAYS = 90;
  function vocabCounts() {
    const vs = Object.values(progress.vocab || {});
    return { known: vs.filter((v) => v.ivl >= KNOWN_DAYS).length, producing: vs.filter((v) => v.reps > 0 && v.ivl > 0).length, seen: vs.length };
  }
  function tracker() {
    const levels = {};
    for (const u of course.units) {
      if (u.daily) continue;
      const lv = u.colloquial ? "Slang" : u.label.split(" ")[0];
      levels[lv] = levels[lv] || { total: 0, done: 0 };
      for (const l of u.lessons) { levels[lv].total++; if (progress[l.id]?.best >= 0.85) levels[lv].done++; }
    }
    const EXTRA_LV = ["C1", "Slang"];
    const all = Object.entries(levels).filter(([lv]) => !EXTRA_LV.includes(lv)).map(([, x]) => x).reduce((a, b) => ({ total: a.total + b.total, done: a.done + b.done }), { total: 0, done: 0 });
    const vc = vocabCounts();
    const reads = course.units.filter((u) => !u.colloquial && !EXTRA_LV.includes(u.label.split(" ")[0])).flatMap((u) => u.lessons).filter((l) => l.reading);
    const readDone = reads.filter((l) => progress.comp?.[l.id]?.best >= 0.75).length;
    const overall = 0.4 * (vc.known / VOCAB_TARGET) + 0.4 * (all.total ? all.done / all.total : 0) + 0.2 * (reads.length ? readDone / reads.length : 0);
    const syl = course.b2_syllabus || { areas: {}, themes: [] };
    const exam = Object.entries(syl.areas).map(([k, label]) => {
      const ls = course.units.flatMap((u) => u.lessons).filter((l) => l.b2 === k);
      return [label, ls.filter((l) => progress[l.id]?.best >= 0.85).length, ls.length];
    });
    if (syl.themes.length) exam.push(["B2 vocabulary themes", syl.themes.filter((t) => progress["theme-" + t.id]?.best >= 0.85).length, syl.themes.length]);
    const bar = (label, done, total, extra) => `<div class="level"><span class="lv">${label}</span><div class="progress"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div><span class="sub">${done}/${total}${extra || ""}</span></div>`;
    return `<section class="tracker" aria-label="Road to B2">
      <div class="unit-head"><h2>Road to B2</h2><span class="sub">${Math.round(overall * 100)}%</span></div>
      <div class="levels">${Object.entries(levels).map(([lv, x]) => bar(lv, x.done, x.total)).join("")}${levels.C1 ? "" : `<div class="level planned"><span class="lv">C1</span><div class="progress"></div><span class="sub">later</span></div>`}</div>
      <div class="levels exam">${bar("Words known", vc.known, VOCAB_TARGET)}${bar("Words in recall", vc.producing, VOCAB_TARGET)}${bar("Reading", readDone, reads.length)}</div>
      ${exam.length ? `<h3>B2 exam syllabus</h3>
      <div class="levels exam">${exam.map((r) => bar(...r)).join("")}</div>` : ""}
    </section>`;
  }

  function renderHome() {
    document.title = "עברית · Hebrew Course";
    const all = course.units.flatMap((u) => u.lessons).filter((l) => l.file);
    const done = all.filter((l) => progress[l.id]?.best >= 0.85).length;
    $("#bar-meta").textContent = `${done} of ${all.length} ready lessons mastered`;
    let n = 0;
    view.innerHTML = `
      <section class="intro hero"${photos.length ? ` style="background-image:url('img/${esc(heroPhoto().file)}')"` : ""}>
        <div class="hero-in"><span class="hero-el" lang="he" dir="rtl">עִבְרִית</span><h1>${esc(course.title)}</h1>
        <div class="meander" aria-hidden="true"></div>
        <div class="hero-stats"><span><b>${vocabCounts().known}</b> words known</span><span><b>${done}</b>/${all.length} lessons</span></div>
        <div class="hero-acts"><a class="btn small" href="#daily-words">Word recall</a><a class="btn small" href="#a1-alefbet">Alef-bet</a><a class="btn small" href="#videos">Videos</a><a class="btn small" href="pdf/ivrit-study-pack.pdf" target="_blank" rel="noopener">Study pack (PDF)</a><a class="btn small" href="#resources">Resources</a></div></div>
      </section>
      ${tracker()}
      <div class="unit-tabs" role="tablist" aria-label="Units">${course.units.map((u, i) => `<button data-i="${i}">${esc(u.label.replace(" · ", " "))}</button>`).join("")}</div>
      <div class="pager-wrap" id="units">
        <div class="pager">${course.units.map((u, ui) => `
        <section class="unit page">
          ${photoFor(ui)}
          <div class="unit-head"><span class="eyebrow">${esc(u.label)}</span><h2>${esc(u.title)}</h2></div>
          <ul class="lessons">${u.lessons.map((l) => { n++; return l.file ? `
            <li><a class="lesson-row" href="#${l.id}">
              <span class="lr-num">${n}</span>
              <span class="lr-main"><span class="lr-title" lang="he" dir="auto">${esc(l.he)}</span><span class="lr-en">${esc(l.title)}</span></span>
              ${lessonStatus(l.id)}
            </a></li>` : `
            <li><div class="lesson-row planned">
              <span class="lr-num">${n}</span>
              <span class="lr-main"><span class="lr-title" lang="he" dir="auto">${esc(l.he)}</span><span class="lr-en">${esc(l.title)}</span></span>
              <span class="chip new">coming</span>
            </div></li>`; }).join("")}</ul>
        </section>`).join("")}</div>
        ${pagerNav()}
      </div>
      <p class="src"><a href="#videos">Videos</a> · <a href="#resources">Resources</a> · <a href="#credits">Credits</a> · <button class="linkish" id="calm-tg" aria-pressed="${calm()}">Reduce motion: ${calm() ? "on" : "off"}</button></p>`;
    $("#calm-tg").onclick = (e) => {
      try { localStorage.setItem(CALM_KEY, calm() ? "0" : "1"); } catch (err) { /* storage unavailable */ }
      document.documentElement.classList.toggle("calm", calm());
      e.target.setAttribute("aria-pressed", calm()); e.target.textContent = `Reduce motion: ${calm() ? "on" : "off"}`;
    };
    // Open on the unit holding the first lesson not yet mastered.
    const firstOpen = course.units.findIndex((u) => u.lessons.some((l) => l.file && !(progress[l.id]?.best >= 0.85)));
    const tabs = [...view.querySelectorAll(".unit-tabs button")];
    // Keep the current unit's tab in view by scrolling the strip itself (scrollIntoView could also move the page).
    const strip = $(".unit-tabs", view);
    const pg = pager($("#units"), (i, dragging) => tabs.forEach((t, k) => {
      t.setAttribute("aria-current", k === i);
      if (k === i) strip.scrollTo({ left: t.offsetLeft - strip.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2, behavior: dragging ? "auto" : smooth() });
    }));
    tabs.forEach((t, k) => (t.onclick = () => pg.go(k)));
    pg.go(Math.max(0, firstOpen), true);
    window.scrollTo(0, 0);
    // While the map is on screen: fetch the video list every lesson checks, and a lesson's file as soon as a finger lands on it.
    // The word-lookup worker too: almost every page reached from here has tappable Hebrew.
    (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => { allVideos(); warmLookup(); }, { timeout: 4000 });
    $("#units").addEventListener("pointerdown", (e) => { const id = e.target.closest(".lesson-row")?.getAttribute("href")?.slice(1); const m = id && course.units.flatMap((u) => u.lessons).find((l) => l.id === id && l.file); if (m) { getJSON(`lessons/${m.file}`).catch(() => {}); warmLookup(); } }, { passive: true });
  }

  async function renderLesson(id, tab) {
    const meta = course.units.flatMap((u) => u.lessons).find((l) => l.id === id && l.file);
    if (!meta) return renderHome();
    const lesson = await getJSON(`lessons/${meta.file}`);
    document.title = `${lesson.he} · עברית`;
    const all = course.units.flatMap((u) => u.lessons).filter((l) => l.file);
    const idx = all.indexOf(meta);
    $("#bar-meta").textContent = `Lesson ${idx + 1} of ${all.length}`;
    view.innerHTML = `
      <div class="lesson-head">
        <h1 lang="he" dir="auto">${esc(lesson.he)}</h1>
        <p class="sub">${esc(lesson.title)}</p>
      </div>
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" id="tab-learn" aria-selected="${tab !== "practice"}">Learn</button>
        <button class="tab" role="tab" id="tab-practice" aria-selected="${tab === "practice"}">Practice</button>
      </div>
      <div id="pane"></div>`;
    lesson.id = id;
    if (!lesson.blocks?.length) { lesson.blocks = []; $("#tab-learn").hidden = true; tab = "practice"; }
    $("#tab-learn").onclick = () => showLearn(lesson, all, idx);
    $("#tab-practice").onclick = () => showPractice(lesson, meta, all, idx);
    if (tab === "practice") showPractice(lesson, meta, all, idx); else showLearn(lesson, all, idx);
    window.scrollTo(0, 0);
  }

  function selectTab(name) {
    $("#tab-learn").setAttribute("aria-selected", name === "learn");
    $("#tab-practice").setAttribute("aria-selected", name === "practice");
  }

  async function showLearn(lesson) {
    selectTab("learn");
    const pane = $("#pane");
    pane.innerHTML = `<p class="loading">Loading…</p>`;
    const html = [];
    lookCtx = {};
    const vids = (await allVideos()).filter((v) => (v.lessons || []).includes(lesson.id));
    // Blocks fetch their data at the same time; the pages keep the lesson's order.
    html.push(...await Promise.all([...lesson.blocks, ...vids.map((v) => ({ ...v, type: "video" }))].map(async (b) => {
      try { return `<section class="block">${await BLOCKS[b.type](b)}</section>`; }
      catch (e) { return `<section class="block"><p class="sub">This part could not load (${esc(e.message)}).</p></section>`; }
    })));
    const pages = html.map((h, i) => `<div class="page">${i === 0 ? photoFor(lesson.photo ?? hashStr(lesson.he)) : ""}${h}${i === html.length - 1 ? `<div class="next-cta"><button class="btn" id="go-practice">Start practice</button></div>` : ""}</div>`);
    pane.innerHTML = `<div class="learn pager-wrap" id="learn"><div class="pager">${pages.join("")}</div>${pagerNav()}</div>`;
    pager($("#learn"));
    wrapHebrew(pane);
    pane.querySelectorAll(".video").forEach((el) => wireVideo(el, vids.find((v) => v.id === el.dataset.vid)));
    pane.querySelectorAll(".dialogue").forEach(wireDialogue);
    pane.querySelectorAll(".reading").forEach(wireReading);
    $("#go-practice").onclick = () => { $("#tab-practice").click(); window.scrollTo(0, 0); };
  }

  /* ---------- practice session ---------- */
  async function buildItems(lesson) {
    const items = (await Promise.all(lesson.practice.map(async (spec) => {
      try { return (await GENERATORS[spec.gen](spec)).map((it) => ({ ...it, why: it.why || spec.why })); }
      catch (e) { console.warn("generator failed", spec.gen, e); return []; }
    }))).flat();
    const tail = [];
    for (const b of lesson.blocks) if ((b.type === "reading" || b.type === "dialogue") && b.questions) tail.push(...(await GENERATORS["reading-q"](b)));
    if (!lesson.practice.some((p) => p.gen === "vocab-recall")) {
      try { tail.push(...(await GENERATORS["vocab-recall"]({ n: 6, new: 4, words: lesson.vocab }))); } catch (e) { console.warn("vocab failed", e); }
    }
    // Dictation from the lesson's dialogues, only where the device has a Hebrew voice.
    const dLines = lesson.blocks.filter((b) => b.type === "dialogue").flatMap((b) => b.lines).filter((l) => { const n = l.he.split(/\s+/).length; return n >= 4 && n <= 12; });
    if (dLines.length && (await hebrewVoices()).length) tail.push(...sample(dLines, 3).map((l) => ({ kind: "Listen and type", prompt: "Type what you hear.", say: l.he, answer: l.he, accept: [l.he, l.he.replace(/[.!;?·…—–]+/g, " ").replace(/[()\/]/g, " ").trim()], why: l.en })));
    const main = items.filter((it) => !it.vocab), voc = items.filter((it) => it.vocab);
    return [...(lesson.shuffle === false ? main : shuffle(main)), ...tail, ...voc];
  }

  async function showPractice(lesson, meta, all, idx) {
    selectTab("practice");
    const pane = $("#pane");
    pane.innerHTML = `<p class="loading">Building exercises…</p>`;
    const queue = await buildItems(lesson);
    const total = queue.length;
    const graded = queue.filter((it) => !it.vocab && !it.comp).length;
    const state = { i: 0, right: 0, missed: [], retry: [], vRight: 0, vTotal: queue.filter((it) => it.vocab).length, cRight: 0, cTotal: queue.filter((it) => it.comp).length };

    function next() {
      if (state.i >= queue.length) return finish();
      const item = queue[state.i];
      const firstPass = state.i < total;
      const done = Math.min(state.i, total);
      pane.innerHTML = `
        <div class="practice">
          <div class="pmeta"><span>${firstPass ? `${state.i + 1} / ${total}` : "Again"}</span><span>${state.right + state.vRight + state.cRight} right</span></div>
          <div class="progress"><i style="width:${(done / total) * 100}%"></i></div>
          <div class="card" id="card">
            <span class="q-kind">${esc(item.kind)}</span>
            <div class="q-prompt">${md(item.prompt)}</div>
            ${item.big ? `<div class="q-big${item.big.length > 8 ? " mid" : ""}" lang="he" dir="auto">${esc(item.big)}</div>` : ""}
            ${item.say ? `<div class="dl-ctl"><button class="btn small" id="say-btn">▶ Listen</button><button class="btn small ghost" id="say-slow">▶ Slower</button></div>` : ""}
            <div id="answer-area"></div>
            <div id="fb"></div>
            <div class="actions" id="acts"></div>
          </div>
        </div>`;
      const area = $("#answer-area"), fb = $("#fb"), acts = $("#acts");
      if (!item.vocab) wrapHebrew($("#card .q-prompt"));
      if (item.say) {
        // Dictation: the device's Hebrew voice reads the line; the learner types it.
        const speak = (rate) => sayHe(item.say, { rate });
        $("#say-btn").onclick = () => speak(0.95); $("#say-slow").onclick = () => speak(0.7); speak(0.95);
        // No Hebrew voice on this device: offer the text so the question can still be done as reading.
        Promise.all([hebrewVoices(), clipFor(item.say)]).then(([v, clip]) => { if (!v.length && !clip && $("#say-btn")) { const b = document.createElement("button"); b.className = "btn small ghost"; b.textContent = "No Hebrew voice here: show the text"; b.onclick = () => { b.outerHTML = `<div class="q-big mid" lang="he" dir="auto">${esc(item.say)}</div>`; }; $("#say-btn").parentElement.append(b); } });
      }
      const record = (result, shown) => {
        let snap = null;
        if (firstPass && item.vocab) {
          snap = JSON.stringify(vstore()[item.vocab.lemma] || null);
          vocabGrade(item.vocab.lemma, result, item.vocab.mode);
          if (result !== "wrong") state.vRight++;
          else if (item.vocab.mode === "prod") { state.missed.push({ item, given: shown }); queue.push(item); }
        } else if (firstPass && item.comp) {
          if (result === "right") state.cRight++;
        } else if (firstPass) {
          schedule(item, result === "right");
          if (result === "right") state.right++;
          else { state.missed.push({ item, given: shown }); queue.push(item); }
        }
        const label = { right: "נָכוֹן! Correct.", almost: lastSlip === "final" ? "Almost: check the final letter (ך ם ן ף ץ at the end of a word)." : "Almost: check the vowel points.", wrong: "Not quite." }[result];
        fb.innerHTML = `<div class="feedback ${result}"><strong>${label}</strong>${result !== "right" ? `<span>Answer: <span lang="he" dir="auto">${esc(item.answer)}</span></span>` : ""}${item.why ? `<span class="why">${md(item.why)}</span>` : ""}</div>`;
        wrapHebrew(fb);
        acts.innerHTML = `${snap && result === "wrong" && item.vocab.mode === "prod" ? `<button class="kbd-toggle" id="override">I was right</button>` : "<span></span>"}<button class="btn" id="next">${state.i + 1 >= queue.length ? "See results" : "Next"}</button>`;
        const ov = $("#override");
        if (ov) ov.onclick = () => {
          // A synonym or variant the list does not know: undo the miss and count it as recalled.
          const vs = vstore(), prevV = JSON.parse(snap); if (prevV) vs[item.vocab.lemma] = prevV; else delete vs[item.vocab.lemma];
          vocabGrade(item.vocab.lemma, "right", "prod");
          state.vRight++; state.missed.pop(); queue.pop();
          ov.remove(); fb.querySelector(".feedback").className = "feedback right";
        };
        const nb = $("#next"); nb.focus({ preventScroll: true }); nb.onclick = () => { state.i++; next(); };
        acts.scrollIntoView({ block: "nearest", behavior: smooth() }); // feedback and the Next button, without a manual scroll
      };

      if (item.options) {
        area.innerHTML = `<div class="options">${item.options.map((o, k) => `<button class="opt" data-k="${k}" lang="he" dir="auto">${esc(o)}</button>`).join("")}</div>`;
        area.querySelectorAll(".opt").forEach((btn) => btn.onclick = () => {
          const chosen = item.options[+btn.dataset.k];
          area.querySelectorAll(".opt").forEach((b) => { b.disabled = true; if (item.options[+b.dataset.k] === item.answer) b.classList.add("right"); });
          if (chosen !== item.answer) btn.classList.add("wrong");
          record(chosen === item.answer ? "right" : "wrong", chosen);
        });
        hideKeypad();
      } else if (item.fill) {
        area.innerHTML = `<div class="grid-fill">${item.fill.map((r, k) => `<label for="f${k}" lang="he" dir="auto">${esc(r.label)}</label><input id="f${k}" lang="he" dir="auto" autocomplete="off" autocapitalize="off" spellcheck="false" ${r.given ? `value="${esc(variants(r.form)[0])}" readonly` : ""}>`).join("")}</div>`;
        acts.innerHTML = `<button class="kbd-toggle" id="kbd">Hebrew keyboard</button><button class="btn" id="check">Check</button>`;
        $("#kbd").onclick = toggleKeypad;
        $("#check").onclick = () => {
          let worst = "right";
          item.fill.forEach((r, k) => {
            const inp = $("#f" + k); if (r.given) return;
            const g = grade(inp.value, [r.form]);
            inp.classList.add(g); inp.readOnly = true;
            if (g !== "right") { inp.insertAdjacentHTML("afterend", `<span class="fix" lang="he" dir="auto">${esc(r.form)}</span>`); }
            if (g === "wrong" || (g === "almost" && worst === "right")) worst = g;
          });
          hideKeypad();
          record(worst, "");
        };
        const first = item.fill.findIndex((r) => !r.given); if (first >= 0) $("#f" + first).focus({ preventScroll: true });
      } else {
        area.innerHTML = `<div class="answer-row"><input id="ans" lang="he" dir="rtl" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type in Hebrew" enterkeyhint="done"><button class="btn" id="check">Check</button></div>`;
        acts.innerHTML = `<button class="kbd-toggle" id="kbd">Hebrew keyboard</button><span></span>`;
        $("#kbd").onclick = toggleKeypad;
        const inp = $("#ans");
        const check = () => {
          if (inp.readOnly) return;
          const g = grade(inp.value, accepted(item), item);
          inp.classList.add(g); inp.readOnly = true; $("#check").disabled = true;
          hideKeypad();
          record(g, inp.value);
        };
        $("#check").onclick = check;
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (inp.readOnly) $("#next")?.click(); else check(); } });
        inp.focus({ preventScroll: true });
      }
    }

    function finish() {
      hideKeypad();
      const score = graded ? state.right / graded : 0;
      const prev = progress[meta.id];
      if (graded) progress[meta.id] = { best: Math.max(score, prev?.best || 0), last: score, at: new Date().toISOString(), runs: (prev?.runs || 0) + 1 };
      if (state.cTotal) { const c = state.cRight / state.cTotal, pc = (progress.comp || (progress.comp = {}))[meta.id]; progress.comp[meta.id] = { best: Math.max(c, pc?.best || 0), last: c }; }
      saveProgress(progress);
      const nextL = all[idx + 1];
      pane.innerHTML = `
        <div class="card result">
          <span class="q-kind">Result</span>
          ${graded ? `<div class="score">${Math.round(score * 100)}%</div>
          <p class="sub">Grammar ${state.right}/${graded}${score >= 0.85 ? " · mastered" : " · 85% to master"}</p>` : ""}
          ${state.cTotal ? `<p class="sub">Reading ${state.cRight}/${state.cTotal}</p>` : ""}
          ${state.vTotal ? `<p class="sub">Words ${state.vRight}/${state.vTotal} · ${vocabCounts().known} known, ${vocabCounts().producing} in recall</p>` : ""}
          ${state.missed.length ? `<div class="missed"><h3>To review</h3><ul class="ex-list">${state.missed.map((m) => `<li><span class="ex-he">${md(m.item.prompt)} ${m.item.big ? `<span lang="he" dir="auto">${esc(m.item.big)}</span>` : ""}</span><span class="ex-en">Answer: <span lang="he" dir="auto">${esc(m.item.answer)}</span>${m.given ? ` · you wrote ${esc(m.given)}` : ""}</span></li>`).join("")}</ul></div>` : ""}
          <div class="actions" style="width:100%">
            <button class="btn ghost" id="again">Practise again</button>
            <button class="btn ghost" id="quit">Save &amp; quit</button>
            ${nextL ? `<a class="btn" href="#${nextL.id}">Next lesson</a>` : `<a class="btn" href="#">Course map</a>`}
          </div>
        </div>`;
      $("#again").onclick = () => showPractice(lesson, meta, all, idx);
      // Quit writes the save file to the chosen destination (profiles.js), then returns to the course map.
      $("#quit").onclick = async (e) => { e.target.disabled = true; e.target.textContent = "Saving…"; await window.IvritProfiles?.saveNow?.(); location.hash = ""; };
    }
    next();
  }

  /* ---------- on-screen Hebrew keypad (Israeli layout) with niqqud keys ---------- */
  const keypad = $("#keypad");
  const ROWS = ["קראטוןםפ", "שדגכעיחלךף", "זסבהנמצתץ"];
  const MARKS = [["ַ", "patah a"], ["ָ", "kamats a"], ["ֶ", "segol e"], ["ֵ", "tsere e"], ["ִ", "hirik i"], ["ֹ", "holam o"], ["ֻ", "kubuts u"], ["ְ", "shva"], ["ּ", "dagesh"], ["ׁ", "shin dot"], ["ׂ", "sin dot"]];
  function buildKeypad() {
    keypad.setAttribute("dir", "rtl");
    keypad.innerHTML = ROWS.map((r, i) => `<div class="krow">${[...r].map((c) => `<button data-k="${c}">${c}</button>`).join("")}${i === 2 ? `<button class="wide" data-k="bs" aria-label="delete">⌫</button>` : ""}</div>`).join("")
      + `<div class="krow pts" hidden>${MARKS.map(([m, lab]) => `<button data-k="${m}" aria-label="${lab}" title="${lab}">◌${m}</button>`).join("")}</div>`
      + `<div class="krow"><button class="wide" data-k="pts" aria-pressed="false">נִקּוּד</button><button class="wide" data-k="'">׳</button><button class="wide" data-k=" " style="max-width:12rem">space</button><button class="wide" data-k="hide">done</button></div>`;
    keypad.addEventListener("pointerdown", (e) => e.preventDefault());
    keypad.addEventListener("click", (e) => {
      const b = e.target.closest("button"), k = b?.dataset.k; if (!k) return;
      if (k === "hide") return hideKeypad();
      if (k === "pts") { const row = keypad.querySelector(".pts"); row.hidden = !row.hidden; b.setAttribute("aria-pressed", !row.hidden); document.body.style.paddingBottom = row.hidden ? "220px" : "270px"; return; }
      const inp = document.activeElement?.tagName === "INPUT" ? document.activeElement : (lastInput && !lastInput.readOnly ? lastInput : null);
      if (!inp || inp.readOnly) return;
      const v = inp.value;
      if (k === "bs") inp.value = [...v].slice(0, -1).join("");
      else inp.value = v + k;
      inp.focus({ preventScroll: true });
    });
  }
  let lastInput = null;
  document.addEventListener("focusin", (e) => { if (e.target.tagName === "INPUT") lastInput = e.target; });
  function toggleKeypad() { if (!keypad.innerHTML) buildKeypad(); keypad.hidden = !keypad.hidden; document.body.style.paddingBottom = keypad.hidden ? "" : "220px"; }
  function hideKeypad() { keypad.hidden = true; document.body.style.paddingBottom = ""; }

  // Anything marked data-say is read aloud by the device's Hebrew voice when tapped (letters, syllables, words).
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-say]"); if (!t) return;
    sayHe(t.dataset.say, { rate: 0.85 });
  });

  async function renderResources() {
    const r = await getJSON("data/resources.json");
    view.innerHTML = `<p class="crumbs"><a href="#">← Back to the course</a></p><h2>Resources</h2><p class="sub">${md(r.intro || "")}</p>` +
      r.sections.map((sec) => `<section class="block"><h3>${esc(sec.title)}</h3><ul class="res-list">${sec.items.map((it) => `<li><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.name)}</a><br><span class="sub">${md(it.note || "")}</span></li>`).join("")}</ul></section>`).join("");
    document.title = "Resources · עברית"; window.scrollTo(0, 0);
  }
  function renderCredits() {
    view.innerHTML = `<h2>Credits</h2>
      <p class="sub">The course engine and design come from the Ελληνικά course. Hebrew grammar follows Glinert, <em>Modern Hebrew: An Essential Grammar</em> (Routledge) and Coffin &amp; Bolozky, <em>A Reference Grammar of Modern Hebrew</em> (Cambridge). Letter names, vowel names and transliteration follow the Academy of the Hebrew Language's usage where it is standard, simplified for learners: stress is marked with an acute accent (shalóm), ח and כ without dagesh are both written kh. Progress is saved on this device.</p>
      <p class="sub"><strong>Audio.</strong> The recorded Hebrew (words, dialogue lines, examples, dictations and readings) is generated with the Phonikud text-to-speech voice “Shaul” (VITS; models by thewh1teagle on Hugging Face, non-commercial licence), used here for free, non-commercial study. Where there is no recording, the device's own Hebrew voice reads.</p>
      <div id="credits-media"><p class="sub">Loading photo and video credits…</p></div>
      <p><a href="#">← Back to the course</a></p>`;
    window.scrollTo(0, 0);
    Promise.all([getJSON("img/manifest.json").catch(() => ({ photos: [] })), allVideos()]).then(([m, vids]) => {
      const box = $("#credits-media"); if (!box) return;
      const li = (name, who, lic, url) => `<li><a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a> · ${esc(who || "unknown")} · ${esc(lic || "")}</li>`;
      box.innerHTML = `<h3>Photos</h3><p class="sub">From Wikimedia Commons, cropped to 16:9. CC BY-SA photos stay under the same licence.</p><ul class="res-list">${(m.photos || []).map((p) => li(p.caption_en || p.caption, p.credit, p.license, p.source)).join("")}</ul>` +
        (vids.length ? `<h3>Videos</h3><ul class="res-list">${vids.map((v) => li(v.title_en || v.title, v.credit, v.license, v.source)).join("")}</ul>` : "");
    });
  }
  function ruleItem(r) {
    if (r == null) return "";
    if (typeof r !== "object") return md(String(r));
    const text = r.rule || r.text || r.note || r.description || r.en || "";
    const ex = [].concat(r.examples || r.example || []).map((x) => typeof x === "object" && x
      ? `<span lang="he" dir="auto">${esc(x.he || x.form || "")}</span>${x.ipa ? ` [${esc(x.ipa)}]` : ""}${x.en || x.gloss ? ` <span class="ex-en">${esc(x.en || x.gloss)}</span>` : ""}`
      : `<span lang="he" dir="auto">${esc(x)}</span>`);
    const head = text ? md(String(text)) : r.he ? `<span lang="he" dir="auto">${esc(r.he)}</span>${r.en ? ` <span class="ex-en">${esc(r.en)}</span>` : ""}` : "";
    return head + (ex.length ? `<br>${ex.join(" · ")}` : "");
  }

  /* ---------- add-on hook: library.js and later modules register routes in window.IvritAddons ---------- */
  window.Ivrit = { $, esc, md, paras, getJSON, resolve, dataRoot, lexicon, wrapHebrew, hideLookup, view, setGloss: (g) => { lookCtx = g || {}; }, get progress() { return progress; }, saveProgress: () => saveProgress(progress) };

  /* ---------- routing ---------- */
  function route() {
    hideKeypad();
    const h = location.hash.replace(/^#/, "");
    if (!h) return renderHome();
    if (h === "credits") return renderCredits();
    if (h === "resources") return renderResources();
    if (h === "videos" || h.startsWith("videos.")) return renderVideos(h.split(".")[1]);
    const [id, tab] = h.split(".");
    const addon = (window.IvritAddons || {})[id];
    if (addon) { hideLookup(); return addon(tab); }
    renderLesson(id, tab);
  }
  document.addEventListener("touchstart", () => {}, { passive: true }); // lets iOS Safari show :active press states
  $("#brand").onclick = (e) => { e.preventDefault(); if (location.hash) location.hash = ""; else renderHome(); };
  window.addEventListener("hashchange", route);

  dataRoot().catch(() => {}); // find the data folder while the course loads
  Promise.all([getJSON("lessons/course.json"), getJSON("img/manifest.json").then((m) => { photos = m.photos || []; }).catch(() => {})])
    .then(([c]) => { course = c; route(); })
    .catch((e) => { view.innerHTML = `<p>The course could not load: ${esc(e.message)}. Open the app from its folder over http (for example <code>python3 -m http.server</code> in the project folder) so it can read the lesson files.</p>`; });
})();
