import type {
  ActionCard,
  AgentArtifactsOutput,
  KabirPack,
  LilicOutput,
  MaterialTuple,
  PersonaId,
  RouteResult,
  StudentDatabase,
  StudentProfile,
  StudentProgressOutput,
  StudyPlanOutput,
  Subject,
  ToolName,
  ToolOutputs,
  UziOutput,
  WeakTopicsOutput,
} from '@/types/bhai';

export const cloneDeep = <T>(obj: T): T => JSON.parse(JSON.stringify(obj)) as T;

export const escHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const pct = (m: MaterialTuple): number => Math.round((m[1] / m[2]) * 100);

export const pickSubjects = (p: StudentProfile, code?: string): Subject[] =>
  code ? p.subs.filter((s) => s.code === code) : p.subs;

export const getLevel = (xp: number): number => 1 + Math.floor(xp / 200);

export const getExamSubject = (p: StudentProfile): Subject =>
  p.subs.find((s) => s.code === p.exam.sub) ?? p.subs[0]!;

export const getReadiness = (p: StudentProfile): number => {
  const s = getExamSubject(p);
  const matAvg =
    s.mats.reduce((acc, m) => acc + pct(m), 0) / Math.max(1, s.mats.length);
  const quizAvg =
    s.modules.reduce((acc, m) => acc + m.quiz, 0) /
    Math.max(1, s.modules.length);
  return Math.round((matAvg + quizAvg) / 2);
};

export const dayName = (d: number, nowMs?: number | null): string => {
  if (d < 0) return `Overdue ${-d}d`;
  if (d === 0) return 'Today';
  if (nowMs == null) return `In ${d}d`;
  return new Date(nowMs + d * 864e5).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
};

export function getStudentProgress(
  db: StudentDatabase,
  id: PersonaId,
  subject?: string,
): StudentProgressOutput {
  const p = db[id];
  return {
    studyHours: p.hours,
    streak: p.streak,
    subjects: pickSubjects(p, subject).map((s) => ({
      subject: s.code,
      materials: s.mats.map((m) => ({
        type: m[0],
        pct: pct(m),
        left: m[2] - m[1],
        unit: m[3],
        done: m[1],
        total: m[2],
      })),
    })),
  };
}

export function getWeakTopics(
  db: StudentDatabase,
  id: PersonaId,
  subject?: string,
): WeakTopicsOutput {
  const p = db[id];
  return {
    weakest: pickSubjects(p, subject)
      .flatMap((s) =>
        s.modules.map((m) => ({
          subject: s.code,
          module: m.name,
          quiz: m.quiz,
          lab: m.lab,
          score: Math.round(m.lab == null ? m.quiz : (m.quiz + m.lab) / 2),
        })),
      )
      .sort((a, b) => a.score - b.score),
  };
}

export function getAgentArtifacts(
  db: StudentDatabase,
  id: PersonaId,
  subject?: string,
): AgentArtifactsOutput {
  const p = db[id];
  const filterSub = <T extends { sub: string }>(arr: T[]): T[] =>
    arr.filter((x) => !subject || x.sub === subject);
  return {
    pluto: filterSub(p.notes),
    kabir: filterSub(p.packs),
    lilic: filterSub(p.doubts),
  };
}

export function getStudyPlan(
  db: StudentDatabase,
  id: PersonaId,
  range: 'today' | '3days' | 'week',
): StudyPlanOutput {
  const p = db[id];
  const max = { today: 0, '3days': 2, week: 6 }[range];
  const active = p.plan.filter((x) => !x.done);
  return {
    exam: p.exam,
    overdue: active.filter((x) => x.day < 0),
    upcoming: active.filter((x) => x.day >= 0 && x.day <= max),
  };
}

export function askUzi(db: StudentDatabase, id: PersonaId): UziOutput {
  return {
    backlogs: db[id].atkt,
    note: 'Demo rule data. Passing marks, grace marks and ATKT limits differ by university and scheme, so confirm the latest circular.',
    checklist: [
      'Internal and external passing heads are checked separately',
      'Exam form for the ATKT attempt must be filled before the last date',
      'Grace marks are never guaranteed, so aim well above passing',
    ],
  };
}

export function askKabir(
  db: StudentDatabase,
  id: PersonaId,
  subject?: string,
): KabirPack {
  const w = getWeakTopics(db, id, subject).weakest[0];
  const topicName = w?.module.split(': ')[1] ?? w?.module ?? 'Core Concepts';
  return {
    title: `${topicName} IMP pack`,
    sub: subject ?? w?.subject ?? db[id].exam.sub,
    type: 'QBank',
    qs: [
      `Define the key terms of ${topicName}.`,
      `Solve one numerical or worked example from ${topicName}.`,
      `Compare the main methods used in ${topicName}.`,
    ],
  };
}

export function askLilic(
  db: StudentDatabase,
  id: PersonaId,
  subject?: string,
): LilicOutput {
  const topic = getWeakTopics(db, id, subject).weakest[0]!;
  return {
    topic,
    steps: [
      'Say the idea in one line in your own words',
      'Work one small example by hand',
      'List where it can go wrong, then answer one PYQ on it',
    ],
  };
}

export function runTool(
  name: ToolName,
  db: StudentDatabase,
  id: PersonaId,
  subject?: string,
): unknown {
  switch (name) {
    case 'get_student_progress':
      return getStudentProgress(db, id, subject);
    case 'get_weak_topics':
      return getWeakTopics(db, id, subject);
    case 'get_agent_artifacts':
      return getAgentArtifacts(db, id, subject);
    case 'get_study_plan':
      return getStudyPlan(db, id, '3days');
    case 'ask_uzi':
      return askUzi(db, id);
    case 'ask_kabir':
      return askKabir(db, id, subject);
    case 'ask_lilic':
      return askLilic(db, id, subject);
  }
}

const SUBJECT_ALIASES: Record<string, RegExp> = {
  OS: /\bos\b|operating/,
  CN: /\bcn\b|network/,
  TCS: /\btcs\b|computation/,
  DS: /\bds\b|data struct/,
  DBMS: /dbms|database/,
  AOA: /aoa|algorithm/,
  M4: /maths|math/,
};

const INTENT_TOOLS: Record<RouteResult['intent'], ToolName[]> = {
  rules: ['get_student_progress', 'ask_uzi'],
  kabir: ['get_weak_topics', 'get_agent_artifacts', 'ask_kabir'],
  lilic: ['get_weak_topics', 'get_agent_artifacts', 'ask_lilic'],
  artifacts: ['get_agent_artifacts'],
  weak: ['get_weak_topics', 'get_student_progress', 'get_study_plan'],
  howmuch: ['get_student_progress', 'get_study_plan'],
  atkt: [
    'get_student_progress',
    'get_weak_topics',
    'get_agent_artifacts',
    'get_study_plan',
    'ask_uzi',
  ],
  plan: [
    'get_student_progress',
    'get_weak_topics',
    'get_agent_artifacts',
    'get_study_plan',
  ],
  what: ['get_student_progress', 'get_weak_topics', 'get_agent_artifacts'],
  help: [],
};

export function routeQuery(q: string, p: StudentProfile): RouteResult {
  const t = q.toLowerCase();
  let subject =
    p.subs.find((s) => t.includes(s.name.toLowerCase()))?.code ??
    p.subs.find((s) => SUBJECT_ALIASES[s.code]?.test(t))?.code;

  const intent: RouteResult['intent'] =
    /eligib|rule|grace|passing|how many atkt/.test(t)
      ? 'rules'
      : /\bqb\b|qbank|generate|make.*(qbank|imp)|bana.*(qbank|imp)/.test(t)
        ? 'kabir'
        : /explain|samjha|concept|what is|why does/.test(t)
          ? 'lilic'
          : /notes|kabir|pack|made|banaya/.test(t)
            ? 'artifacts'
            : /weak/.test(t)
              ? 'weak'
              : /how much|kitna/.test(t)
                ? 'howmuch'
                : /atkt|backlog|clear/.test(t)
                  ? 'atkt'
                  : /plan|next 3/.test(t)
                    ? 'plan'
                    : /study|padh/.test(t)
                      ? 'what'
                      : 'help';

  if (!subject && !['weak', 'rules', 'help'].includes(intent)) {
    subject = p.exam.sub;
  }

  return { intent, subject, tools: INTENT_TOOLS[intent] };
}

export function composeAnswer(
  r: RouteResult,
  o: ToolOutputs,
  p: StudentProfile,
): { html: string; cards: ActionCard[]; newPack?: KabirPack } {
  const s = p.subs.find((x) => x.code === r.subject);
  let html = '';
  const cards: ActionCard[] = [];
  let newPack: KabirPack | undefined;

  const li = (a: string[]) => `<ul>${a.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  const prog = o.get_student_progress;
  const weak = o.get_weak_topics?.weakest;
  const art = o.get_agent_artifacts;
  const pl = o.get_study_plan;
  const mat = prog && s ? prog.subjects[0]?.materials : undefined;

  const matLine = (m: { type: string; pct: number; left: number; unit: string }) =>
    `<b>${m.type}</b>: ${m.pct}% done, ${m.left} ${m.unit} left`;

  const wLine = (w: {
    module: string;
    subject: string;
    score: number;
    quiz: number;
    lab: number | null;
  }) =>
    `<b>${w.module}</b> (${w.subject}): ${w.score}% combined, quiz ${w.quiz}%${w.lab != null ? `, lab ${w.lab}%` : ''}`;

  const mine = () => {
    if (!art) return '<p>Is subject ka koi saved note ya pack abhi nahi hai.</p>';
    const a = [
      ...art.pluto.map(
        (n) => `Pluto note <b>${escHtml(n.title)}</b>, saved ${n.ago} days ago`,
      ),
      ...art.kabir.map((k) => `Kabir ${k.type} <b>${escHtml(k.title)}</b>`),
      ...art.lilic.map((d) => `Lilic doubt: “${escHtml(d.q)}”`),
    ];
    return a.length
      ? li(a)
      : '<p>Is subject ka koi saved note ya pack abhi nahi hai.</p>';
  };

  const openCards = () => {
    art?.pluto.forEach((n) =>
      cards.push({
        type: 'OPEN_PLUTO_NOTE',
        label: `📝 Open Pluto note: ${n.title}`,
        title: n.title,
      }),
    );
    art?.kabir.forEach((k) =>
      cards.push({
        type: 'OPEN_KABIR_PACK',
        label: `📦 Open Kabir pack: ${k.title}`,
        title: k.title,
      }),
    );
  };

  const quizCard = () => {
    const w = weak?.[0];
    if (w) {
      cards.push({
        type: 'START_QUIZ',
        label: `🎯 Start ${w.module.split(':')[0]} practice quiz`,
        sub: w.subject,
        module: w.module,
      });
    }
  };

  const planCard = (subCode: string) => {
    cards.unshift({
      type: 'SCHEDULE_REVISION',
      label: `➕ Add ${p.exam.sub === subCode ? Math.min(3, p.exam.days) : 3}-Day ${subCode} ${p.atkt.includes(subCode) ? 'ATKT Recovery' : 'Revision'} Plan`,
      sub: subCode,
    });
  };

  if ((r.intent === 'atkt' || r.intent === 'plan') && s && weak && mat && pl) {
    const w = weak.slice(0, 2);
    const subCode = s.code;
    const planDays = p.exam.sub === subCode ? Math.min(3, p.exam.days) : 3;
    const firstMod = w[0]?.module ?? 'Module 1';
    const secondMod = w[1]?.module ?? firstMod;
    const mat0Left = mat[0]?.left ?? 0;
    const mat1Left = mat[1]?.left ?? 0;

    html = `<h3>${p.name}, ${s.name} ka scene</h3>${
      r.intent === 'atkt' && !p.atkt.includes(subCode)
        ? `<p>Tere record mein ${s.name} ka koi ATKT nahi hai. Phir bhi revision plan ye raha.</p>`
        : ''
    }<p>${p.exam.sub === subCode ? `Exam <b>${p.exam.days} din</b> mein hai. ` : ''}Tension nahi, order se karte hain.</p>${li(mat.slice(0, 2).map(matLine))}<p>Sabse kamzor:</p>${li(w.map(wLine))}<h3>${planDays} din ka plan</h3><ol><li><b>Day 1:</b> ${firstMod} theory, phir 10 questions</li><li><b>Day 2:</b> ${secondMod} aur BH Notes ke bache ${mat0Left} pages</li>${
      p.exam.sub === subCode && p.exam.days < 3
        ? ''
        : `<li><b>Day 3:</b> ${mat1Left} PYQs timed, phir VIVA IMPs</li>`
    }</ol><p>Tune pehle se ye banaya hai, isi se shuru kar:</p>${mine()}<p>${pl.overdue.length} overdue task bhi pending hai.</p>`;

    planCard(subCode);
    openCards();
    quizCard();
    if (o.ask_uzi) {
      html += `<h3><span class="badge">Uzi</span> ATKT checklist</h3>${li(o.ask_uzi.checklist)}<p><small>${o.ask_uzi.note}</small></p>`;
      cards.push({ type: 'ASK_UZI_RULE', label: '⚖️ Ask Uzi about eligibility' });
    }
  } else if (r.intent === 'what' && s && weak && mat) {
    html = `<h3>${s.name}: ye padh, isi order mein</h3><ol>${weak
      .slice(0, 3)
      .map((w) => `<li>${wLine(w)}</li>`)
      .join('')}</ol><p>Material status:</p>${li(mat.map(matLine))}<p>Tera saved kaam:</p>${mine()}`;
    planCard(s.code);
    openCards();
    quizCard();
  } else if (r.intent === 'howmuch' && s && mat && prog) {
    const pages = mat[0]?.left ?? 0;
    const pyqs = mat[1]?.left ?? 0;
    const vivas = mat[2]?.left ?? 0;
    const hrs = Math.ceil((pages * 8) / 60 + pyqs * 1.5 + (vivas * 3) / 60);
    const days = p.exam.sub === s.code ? p.exam.days : 7;
    html = `<h3>${s.name}: kitna bacha hai</h3>${li(mat.map(matLine))}<p>Estimate (8 min per page, 1.5 hr per paper, 3 min per viva question): lagbhag <b>${hrs} hours</b>, yaani <b>${(hrs / days).toFixed(1)} hours roz</b> agle ${days} din.</p><p>Is hafte tune ${prog.studyHours[0]} of ${prog.studyHours[1]} target hours padhe hain.</p>`;
    planCard(s.code);
  } else if (r.intent === 'weak' && weak && pl && prog) {
    html = `<h3>Pehle ye fix kar (saare subjects)</h3><ol>${weak
      .slice(0, 4)
      .map((w) => `<li>${wLine(w)}</li>`)
      .join('')}</ol><p>Exam ${pl.exam.sub} ka hai, ${pl.exam.days} din mein, to pehle usi ka weak module uthao. Streak: ${prog.streak} din.</p>`;
    planCard(pl.exam.sub);
    const w = weak.find((x) => x.subject === pl.exam.sub);
    if (w) {
      cards.push({
        type: 'START_QUIZ',
        label: `🎯 Quiz: ${w.module}`,
        sub: w.subject,
        module: w.module,
      });
    }
  } else if (r.intent === 'artifacts' && s) {
    html = `<h3>${s.name} ka tera saved kaam</h3>${mine()}`;
    openCards();
  } else if (r.intent === 'rules' && o.ask_uzi) {
    const u = o.ask_uzi;
    html = `<h3><span class="badge">Uzi</span> university rules</h3><p>Record ke hisaab se tere active ATKT: <b>${u.backlogs.length}</b>${u.backlogs.length ? ` (${u.backlogs.join(', ')})` : ''}.</p>${li(u.checklist)}<p>${u.note}</p>`;
  } else if (r.intent === 'kabir' && o.ask_kabir) {
    const k = o.ask_kabir;
    newPack = k;
    html = `<h3><span class="badge">Kabir</span> naya pack ready</h3><p><b>${k.title}</b> save ho gaya, right panel mein dekh.</p>${li(k.qs)}`;
    cards.push({
      type: 'OPEN_KABIR_PACK',
      label: `📦 Open ${k.title}`,
      title: k.title,
    });
  } else if (r.intent === 'lilic' && o.ask_lilic) {
    const l = o.ask_lilic;
    html = `<h3><span class="badge">Lilic</span> concept breakdown: ${l.topic.module}</h3><p>Tera is module mein ${l.topic.score}% hai. Aise tod:</p>${li(l.steps)}${
      art && art.pluto.length
        ? `<p>Saath mein apna <b>${escHtml(art.pluto[0]!.title)}</b> note khol.</p>`
        : ''
    }`;
    openCards();
    quizCard();
  } else {
    html =
      '<p>Bhai ready hai. Plan, weak topics, ATKT rules, Kabir packs ya concept doubt, kuch bhi pooch. Neeche wale prompts se shuru kar.</p>';
  }

  return { html, cards, newPack };
}

export function buildIcsContent(p: StudentProfile, id: PersonaId): string | null {
  const fmt = (d: Date) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const ev = p.plan
    .filter((t) => !t.done)
    .map((t) => {
      const d = new Date();
      d.setDate(d.getDate() + Math.max(0, t.day));
      return `BEGIN:VEVENT\r\nUID:bhai-${id}-${t.id}\r\nDTSTAMP:${fmt(new Date())}T000000Z\r\nDTSTART;VALUE=DATE:${fmt(d)}\r\nSUMMARY:${t.title.replace(/[,;]/g, '\\$&')}\r\nEND:VEVENT`;
    });
  if (!ev.length) return null;
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Bhai//EN\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR`;
}
