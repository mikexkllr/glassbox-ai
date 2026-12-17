import type { Overview, SectionPlan, WalkthroughSection } from '../src/shared/types'

export const plan: SectionPlan = { id: 'sec-login', title: 'Logging in', teaser: 'Who gets in', files: ['src/auth.ts'] }

const chunk = (id: string, startLine: number, endLine: number): WalkthroughSection['chunks'][number] => ({
  id,
  title: `Block ${id}`,
  file: 'src/auth.ts',
  startLine,
  endLine,
  changeKind: 'context',
  gist: `Gist of ${id}`,
  story: { what: `What ${id} does`, fits: 'It fits', calledBy: 'n/a' },
  check: { question: `What does ${id} do?`, options: ['right', 'wrong a', 'wrong b'], correctIndex: 0, explanation: 'Because.' },
  mini: { caption: 'Small version', code: 'if (ok) go()' },
  read: [
    { startLine, endLine: startLine + 1, plain: 'Looks the person up.', syntax: '`const` names a value.' },
    { startLine: startLine + 2, endLine, plain: 'Turns strangers away.' }
  ]
})

export const section: WalkthroughSection = {
  id: 'sec-login',
  title: 'Logging in',
  plainSummaryGist: 'Checks who you are.',
  plainSummaryDeep: 'Checks who you are, at length.',
  primer: {
    idea: 'A doorman for the app.',
    terms: [
      { term: 'token', plain: 'A ticket that proves you logged in.' },
      { term: 'hash', plain: 'A scrambled form of a password.' },
      { term: 'session', plain: 'The time between arriving and leaving.' }
    ]
  },
  diagram: {
    caption: 'How a visitor gets in',
    nodes: [
      { id: 'v', label: 'Visitor', icon: '🧍', plain: 'Wants in.' },
      { id: 'd', label: 'Doorman', icon: '💂', plain: 'Checks the list.' },
      { id: 'l', label: 'Guest list', icon: '📋', plain: 'Knows the names.' }
    ],
    steps: [
      { from: 'v', to: 'd', label: 'gives a name' },
      { from: 'd', to: 'l', label: 'looks it up' }
    ]
  },
  whatIf: {
    file: 'src/auth.ts',
    startLine: 1,
    endLine: 6,
    question: 'What happens for different names?',
    cases: [
      { input: 'name = "ada"', lines: [1, 2, 5], result: 'gets in', why: 'Line 5 runs.' },
      { input: 'name = ""', lines: [1, 2, 3], result: 'is refused', why: 'Line 3 returns early.' }
    ]
  },
  files: ['src/auth.ts'],
  chunks: [chunk('c1', 1, 6), chunk('c2', 10, 16), chunk('c3', 20, 28)],
  inlineExplanations: [],
  traceableValues: [
    {
      id: 't1',
      name: 'name',
      description: 'The visitor name',
      steps: [
        { file: 'src/auth.ts', line: 1, label: 'arrives from the form', exampleValue: '" Ada L."' },
        { file: 'src/auth.ts', line: 2, label: 'is made lowercase', exampleValue: '"ada"' },
        { file: 'src/auth.ts', line: 5, label: 'is looked up', exampleValue: '{ id: 7 }' }
      ]
    }
  ],
  selfCheck: { prompt: 'Who gets in?', answer: 'Anyone on the list.' },
  insights: [],
  quiz: [
    { id: 'q1', question: 'Q1?', options: ['a', 'b'], correctIndex: 1, explanation: 'e' },
    { id: 'q2', question: 'Q2?', options: ['a', 'b'], correctIndex: 0, explanation: 'e' }
  ],
  reviewFindings: [],
  investigationTrail: []
}

export const overview: Overview = {
  title: 'The app',
  whatGist: 'An app.',
  whatDeep: 'An app with a door.',
  why: 'Doors are useful.',
  highlights: [],
  sections: [plan]
}
