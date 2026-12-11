import type {
  MaterialTuple,
  ModuleScore,
  OrbConfig,
  PlanTask,
  QuizQuestion,
  StudentDatabase,
  Subject,
  ToolName,
} from '@/types/bhai';

const mod = (name: string, quiz: number, lab: number | null): ModuleScore => ({
  name,
  quiz,
  lab,
});

const sub = (
  code: string,
  name: string,
  mats: MaterialTuple[],
  modules: ModuleScore[],
): Subject => ({ code, name, mats, modules });

const mats = (
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
): MaterialTuple[] => [
  ['BH Notes', ...a, 'pages'],
  ['PYQs', ...b, 'papers'],
  ['VIVA IMPs', ...c, 'questions'],
  ['QBanks', ...d, 'sets'],
];

const task = (
  id: number,
  title: string,
  day: number,
  subCode: string,
  done = false,
): PlanTask => ({ id, title, day, sub: subCode, done });

export const STORAGE_KEY = 'bhai-v2';

export const SEED: StudentDatabase = {
  rohan: {
    name: 'Rohan',
    tag: 'Sem 5, OS ATKT',
    exam: { sub: 'OS', days: 4 },
    hours: [6, 15],
    streak: 2,
    atkt: ['OS'],
    subs: [
      sub(
        'OS',
        'Operating Systems',
        mats([13, 31], [0, 3], [5, 30], [0, 1]),
        [
          mod('M1: Processes', 72, 80),
          mod('M2: CPU Scheduling', 64, 70),
          mod('M3: Deadlocks', 30, null),
          mod('M4: Memory Management', 45, null),
        ],
      ),
      sub(
        'CN',
        'Computer Networks',
        mats([40, 52], [2, 3], [18, 25], [1, 2]),
        [mod('M2: Data Link Layer', 68, 75), mod('M3: Routing', 55, 62)],
      ),
      sub(
        'TCS',
        'Theory of Computation',
        mats([22, 48], [1, 3], [4, 20], [0, 2]),
        [
          mod('M2: Regular Languages', 74, null),
          mod('M4: Turing Machines', 49, null),
        ],
      ),
    ],
    notes: [
      {
        sub: 'OS',
        title: "Banker's Algorithm",
        ago: 2,
        body: 'Safe state check: Need = Max − Allocation. Find a process whose Need ≤ Available, let it finish, add its Allocation back to Available. Repeat. If all finish, the state is safe.',
      },
    ],
    packs: [
      {
        sub: 'OS',
        title: 'Deadlocks QBank',
        type: 'QBank',
        qs: [
          'State the four necessary conditions for deadlock.',
          "Explain Banker's algorithm with an example.",
          'Compare deadlock prevention and avoidance.',
        ],
      },
    ],
    doubts: [
      {
        sub: 'OS',
        q: 'Why does circular wait alone not guarantee deadlock with multiple instances?',
        ago: 3,
      },
    ],
    plan: [
      task(1, 'Revise OS Module 2 numericals', -1, 'OS'),
      task(2, 'CN routing: 10 PYQ questions', 1, 'CN'),
    ],
  },
  priya: {
    name: 'Priya',
    tag: 'Sem 3, exam week',
    exam: { sub: 'DS', days: 2 },
    hours: [17, 20],
    streak: 11,
    atkt: [],
    subs: [
      sub(
        'DS',
        'Data Structures',
        mats([58, 64], [2, 3], [22, 30], [2, 3]),
        [
          mod('M3: Trees', 52, 70),
          mod('M4: Graphs', 38, 55),
          mod('M2: Stacks and Queues', 88, 92),
        ],
      ),
      sub(
        'DBMS',
        'Database Systems',
        mats([30, 55], [1, 3], [15, 28], [1, 2]),
        [
          mod('M3: Normalization', 47, 66),
          mod('M4: Transactions', 61, null),
        ],
      ),
    ],
    notes: [
      {
        sub: 'DS',
        title: 'AVL Rotations',
        ago: 1,
        body: 'LL → right rotate. RR → left rotate. LR → left on child, then right. RL → right on child, then left.',
      },
    ],
    packs: [
      {
        sub: 'DS',
        title: 'Graphs PYQ Pack',
        type: 'PYQs',
        qs: [
          'Trace BFS and DFS on a given graph.',
          'Explain Dijkstra with an example.',
          'Find the MST using Kruskal.',
        ],
      },
    ],
    doubts: [
      { sub: 'DBMS', q: 'Difference between 3NF and BCNF?', ago: 1 },
    ],
    plan: [
      task(1, 'DS Graphs: Dijkstra practice', 0, 'DS'),
      task(2, 'DBMS normalization sheet', 1, 'DBMS'),
      task(3, 'DS full PYQ mock', 1, 'DS'),
    ],
  },
  arjun: {
    name: 'Arjun',
    tag: 'Sem 4, 2 ATKTs',
    exam: { sub: 'AOA', days: 12 },
    hours: [3, 14],
    streak: 0,
    atkt: ['AOA', 'M4'],
    subs: [
      sub(
        'AOA',
        'Analysis of Algorithms',
        mats([8, 60], [0, 3], [0, 30], [0, 2]),
        [
          mod('M2: Divide and Conquer', 41, 50),
          mod('M3: Dynamic Programming', 22, 35),
        ],
      ),
      sub(
        'M4',
        'Engineering Maths IV',
        mats([12, 45], [1, 4], [2, 15], [0, 1]),
        [
          mod('M1: Complex Integration', 33, null),
          mod('M3: Probability', 52, null),
        ],
      ),
    ],
    notes: [],
    packs: [
      {
        sub: 'M4',
        title: 'Maths IV Formula List',
        type: 'Formula List',
        qs: [
          'Cauchy integral formula',
          'Residue theorem',
          'Poisson distribution',
        ],
      },
    ],
    doubts: [],
    plan: [
      task(1, 'AOA: recurrence relations', -2, 'AOA'),
      task(2, 'Maths IV: residues', -1, 'M4'),
    ],
  },
};

export const TOOL_LABELS: Record<ToolName, string> = {
  get_student_progress: 'Checking material progress and remaining pages',
  get_weak_topics: 'Checking quiz and lab scores',
  get_agent_artifacts: 'Looking up your Pluto notes and Kabir packs',
  get_study_plan: 'Checking your study plan and exam date',
  ask_uzi: 'Handing off to Uzi for ATKT rules',
  ask_kabir: 'Handing off to Kabir for a new pack',
  ask_lilic: 'Handing off to Lilic for the concept',
};

export const MASCOT_LINES = [
  'Chai pi, phir padh!',
  'Phone side mein rakh',
  'Ek module aur, bhai',
  'Tu kar lega',
  'PYQ solve kiya kya?',
];

export const AGENT_ORBS: OrbConfig[] = [
  { name: 'Progress', tool: 'get_student_progress', icon: '📈', col: '#14d9bb', job: 'material progress check karta hai' },
  { name: 'Scores', tool: 'get_weak_topics', icon: '🎯', col: '#ff6b6b', job: 'quiz aur lab scores dekhta hai' },
  { name: 'Vault', tool: 'get_agent_artifacts', icon: '🗄️', col: '#ffd23f', job: 'tera saved kaam dhoondta hai' },
  { name: 'Pluto', tool: 'pluto', icon: '📝', col: '#4d8dff', job: 'notes banata hai' },
  { name: 'Planner', tool: 'get_study_plan', icon: '📅', col: '#7bd88f', job: 'study plan sambhalta hai' },
  { name: 'Kabir', tool: 'ask_kabir', icon: '📦', col: '#ff9f43', job: 'QBank aur IMP packs banata hai' },
  { name: 'Uzi', tool: 'ask_uzi', icon: '⚖️', col: '#ff4d6d', job: 'university aur ATKT rules batata hai' },
  { name: 'Lilic', tool: 'ask_lilic', icon: '💡', col: '#5cd0ff', job: 'concept doubts samjhata hai' },
];

const Q = (
  q: string,
  a: string,
  b: string,
  c: string,
  k: number,
): QuizQuestion => [q, [a, b, c], k];

export const QUIZ_BANK: Record<string, QuizQuestion[]> = {
  'M3: Deadlocks': [
    Q('Which is NOT a necessary condition for deadlock?', 'Mutual exclusion', 'Preemption', 'Circular wait', 1),
    Q("Banker's algorithm is used for deadlock...", 'avoidance', 'detection only', 'recovery', 0),
    Q('Need matrix equals', 'Max − Allocation', 'Allocation − Max', 'Max + Available', 0),
  ],
  'M4: Memory Management': [
    Q('Paging removes which fragmentation?', 'Internal', 'External', 'Both', 1),
    Q('TLB is a cache for', 'page table entries', 'disk blocks', 'registers', 0),
    Q("Belady's anomaly occurs in", 'LRU', 'FIFO', 'Optimal', 1),
  ],
  'M1: Processes': [
    Q('A PCB stores', 'process state and registers', 'only source code', 'disk partitions', 0),
    Q('fork() creates', 'a child process', 'a new CPU', 'a file', 0),
    Q('A process waiting for I/O is in which state?', 'Running', 'Waiting', 'Terminated', 1),
  ],
  'M2: CPU Scheduling': [
    Q('Which can cause a convoy effect?', 'FCFS', 'Round Robin', 'SRTF', 0),
    Q('Round Robin depends on', 'time quantum', 'page size', 'block size', 0),
    Q('SJF minimises average', 'waiting time', 'memory use', 'disk seeks', 0),
  ],
  'M2: Data Link Layer': [
    Q('CRC is used for', 'error detection', 'routing', 'encryption', 0),
    Q('The data link layer unit is a', 'segment', 'frame', 'packet', 1),
    Q('CSMA/CD is associated with', 'classic Ethernet', 'Bluetooth pairing', 'DNS', 0),
  ],
  'M3: Routing': [
    Q('OSPF is a', 'link state protocol', 'distance vector protocol', 'transport protocol', 0),
    Q('RIP maximum usable hop count is', '15', '16', '255', 0),
    Q("Dijkstra's algorithm is used in", 'link state routing', 'distance vector routing', 'ARP', 0),
  ],
  'M2: Regular Languages': [
    Q('Regular languages are accepted by', 'finite automata', 'only Turing machines', 'only PDAs', 0),
    Q('Pumping lemma is mainly used to prove a language is', 'not regular', 'regular', 'decidable', 0),
    Q('NFA and DFA have', 'equal expressive power', 'different language classes', 'no relation', 0),
  ],
  'M4: Turing Machines': [
    Q('The halting problem is', 'undecidable', 'decidable', 'regular', 0),
    Q('A Turing machine tape is', 'unbounded', '8 bits', 'a stack only', 0),
    Q('Compared to single tape, multi tape TMs are', 'equal in power', 'strictly stronger', 'weaker', 0),
  ],
  'M3: Trees': [
    Q('Inorder traversal of a BST gives', 'sorted order', 'level order', 'random order', 0),
    Q('AVL balance factor can be', '-1, 0 or 1', 'only 0', 'any integer', 0),
    Q('Maximum nodes at level L (root is 0) of a binary tree', '2^L', 'L²', '2L', 0),
  ],
  'M4: Graphs': [
    Q('BFS uses a', 'queue', 'stack', 'heap only', 0),
    Q('Dijkstra fails with', 'negative edge weights', 'undirected graphs', 'sparse graphs', 0),
    Q('A spanning tree of V vertices has', 'V−1 edges', 'V edges', '2V edges', 0),
  ],
  'M2: Stacks and Queues': [
    Q('A stack is', 'LIFO', 'FIFO', 'sorted', 0),
    Q('Postfix evaluation uses a', 'stack', 'queue', 'tree only', 0),
    Q('A circular queue helps', 'reuse freed slots', 'sort data', 'search faster', 0),
  ],
  'M3: Normalization': [
    Q('2NF removes', 'partial dependency', 'transitive dependency', 'multivalued dependency', 0),
    Q('3NF removes', 'transitive dependency', 'atomicity', 'indexes', 0),
    Q('In BCNF every determinant is a', 'super key', 'foreign key', 'non-key', 0),
  ],
  'M4: Transactions': [
    Q('ACID: I stands for', 'Isolation', 'Integrity', 'Indexing', 0),
    Q('Two phase locking guarantees', 'conflict serializability', 'no deadlock', 'faster reads', 0),
    Q('COMMIT makes changes', 'permanent', 'temporary', 'hidden forever', 0),
  ],
  'M2: Divide and Conquer': [
    Q('Merge sort worst case is', 'O(n log n)', 'O(n²)', 'O(n)', 0),
    Q('Binary search runs in', 'O(log n)', 'O(n)', 'O(n log n)', 0),
    Q('Quick sort worst case is', 'O(n²)', 'O(n log n)', 'O(log n)', 0),
  ],
  'M3: Dynamic Programming': [
    Q('DP needs optimal substructure and', 'overlapping subproblems', 'greedy choice only', 'sorted input', 0),
    Q('0/1 knapsack table DP runs in', 'O(nW)', 'O(n)', 'O(2^W)', 0),
    Q('Memoization is', 'top-down', 'bottom-up', 'random', 0),
  ],
  'M1: Complex Integration': [
    Q('Residue theorem: closed integral equals', '2πi × sum of residues', 'π × sum of poles', 'zero always', 0),
    Q('Cauchy theorem gives zero when f is', 'analytic inside and on the contour', 'discontinuous', 'only real', 0),
    Q('Residue of 1/z at z=0 is', '1', '0', '2πi', 0),
  ],
  'M3: Probability': [
    Q('Poisson mean equals its', 'variance', 'median always', 'mode always', 0),
    Q('For independent A and B, P(A and B) is', 'P(A)P(B)', 'P(A)+P(B)', '0', 0),
    Q('Total area under a density curve is', '1', '0', '100', 0),
  ],
};

export function getShuffledQuizSet(moduleName: string): QuizQuestion[] | null {
  const raw = QUIZ_BANK[moduleName];
  if (!raw) return null;
  return raw.map(([q, opts, rightIdx]) => {
    const right = opts[rightIdx];
    const shuffled = [...opts]
      .map((o) => ({ r: Math.random(), o }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.o) as [string, string, string];
    return [q, shuffled, shuffled.indexOf(right ?? '')];
  });
}
