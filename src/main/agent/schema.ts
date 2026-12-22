import { z } from 'zod'

/**
 * Zod schemas are the structured contract for the agent's output.
 * The agent never emits JSON as text — it fills these by *calling* the
 * submit_* tools, so all structure comes from the tool-calling API.
 */

const plainTerm = z.object({
  term: z.string().describe('The word or abbreviation as the code/your explanation uses it, e.g. "IPC", "reducer", "worktree".'),
  plain: z
    .string()
    .describe('What it means in ONE everyday sentence, with no other jargon in it. Written for someone who has never worked in this codebase.')
})

const primer = z.object({
  idea: z
    .string()
    .describe(
      'The idea in 1-2 jargon-free sentences, BEFORE any code is shown. Say what this part is for in everyday words a second-year student would understand. No file names, no identifiers, no abbreviations.'
    ),
  analogy: z
    .string()
    .optional()
    .describe('An everyday comparison for that idea (a doorman, a post office, a receipt). One sentence, concrete, never strained. Omit rather than force one.'),
  terms: z
    .array(plainTerm)
    .default([])
    .describe(
      'The 2-4 words a reader must know to follow this part — the jargon, abbreviations and domain words you are about to use. Leave out words everyone knows. Empty array only if nothing here needs explaining.'
    )
})

const miniExample = z.object({
  caption: z.string().describe('ONE line: what this simplified snippet shows. Plain words.'),
  code: z
    .string()
    .describe(
      '3-8 lines of SIMPLIFIED code showing the shape of this block idea — real syntax, invented short names, no error handling, no imports, no repo specifics. The reader sees this before the real block, labelled as simplified. Make it readable on its own.'
    )
})

const chunkStory = z.object({
  what: z.string().describe('Plain-language: what this chunk of code does.'),
  fits: z.string().describe('How this chunk fits into the overall change / why it exists.'),
  calledBy: z
    .string()
    .describe('Call-site context: what calls this, and/or what it calls. "n/a" if not applicable.'),
  gotcha: z
    .string()
    .optional()
    .describe('A subtle point, edge case, footgun, or watch-out worth knowing about this block. Optional.')
})

// The lesson asks this while the reader sees ONLY the code — before the story is
// revealed — so they commit to a reading of the block and find out if it's right.
const chunkCheck = z
  .object({
    question: z
      .string()
      .describe('A "predict before you read" question about this block, answerable from its code alone — e.g. what it does, what it returns for an input, why a line is there. Never trivia like line numbers.'),
    options: z.array(z.string()).min(3).max(4).describe('3-4 short options. The wrong ones must be plausible to someone skimming the code.'),
    correctIndex: z.number().int().describe('0-based index of the correct option.'),
    explanation: z.string().describe('One or two sentences: why the right answer is right.')
  })
  // An out-of-range index makes the question unanswerable — reject it so the model fixes it.
  .refine((c) => c.correctIndex >= 0 && c.correctIndex < c.options.length, {
    message: 'correctIndex must point at one of the options.',
    path: ['correctIndex']
  })

const readStep = z.object({
  startLine: z.number().int().min(1).describe('1-based first line of this stop (same numbering as the block).'),
  endLine: z.number().int().min(1).describe('1-based last line of this stop. 1-4 lines per stop.'),
  plain: z
    .string()
    .describe('These lines read out loud in everyday language: what happens here and to what. 1-2 short sentences a non-programmer can follow.'),
  syntax: z
    .string()
    .optional()
    .describe(
      'For someone who has NEVER programmed: the one piece of notation on these lines that would stop them, explained in a sentence ("`=>` makes a small function: inputs on the left, result on the right"). Omit when the lines use no notation that an earlier stop has not explained.'
    )
})

const whatIf = z.object({
  file: z.string().describe('Repo-relative file of the block to play with.'),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  question: z.string().describe('What the reader is varying, in plain words: "What happens for different passwords?"'),
  cases: z
    .array(
      z.object({
        input: z.string().describe('One concrete input under ~40 characters, as everyday as the code allows: `password = ""`, `no login pass`.'),
        lines: z
          .array(z.number().int().min(1))
          .describe('EVERY line number inside startLine..endLine that actually executes for this input, in order.'),
        result: z.string().describe('What comes out or happens, under ~10 words.'),
        why: z.string().describe('One or two plain sentences: which line decided it.')
      })
    )
    .describe('2-4 inputs that take DIFFERENT paths through the code.')
})

const conceptDiagram = z.object({
  caption: z.string().describe('One plain sentence: what this picture shows.'),
  nodes: z
    .array(
      z.object({
        id: z.string().describe('Short id, referenced by steps.'),
        label: z.string().describe('1-3 everyday words. Not a file name.'),
        icon: z.string().describe('ONE emoji.'),
        plain: z.string().describe('What this part is for, in one everyday sentence.')
      })
    )
    .describe('3-5 parts, in the order they first take part.'),
  steps: z
    .array(
      z.object({
        from: z.string().describe('A node id.'),
        to: z.string().describe('A different node id.'),
        label: z.string().describe('What travels and why, in plain words, under ~12 words.')
      })
    )
    .describe('2-6 hops in the real order they happen.')
})

const walkChunk = z
  .object({
    id: z.string().describe('Short stable id, e.g. "chunk-1".'),
    title: z.string().describe('Short human title for the chunk.'),
    file: z.string().describe('Repo-relative file path this chunk lives in.'),
    startLine: z.number().int().min(1).describe('1-based start line (new file numbering).'),
    endLine: z.number().int().min(1).describe('1-based end line (new file numbering).'),
    changeKind: z
      .enum(['added', 'modified', 'removed', 'context'])
      .describe('What happened to this block in the diff. Use "context" for existing code explored in a topic journey (no diff).'),
    gist: z
      .string()
      .describe('ONE punchy line: what changed here (or, in a topic journey, what this block does). Always visible, so make it concrete and skimmable.'),
    story: chunkStory,
    check: chunkCheck
      .optional()
      .describe('The lesson question asked about this block before its story is shown. Strongly recommended for every chunk with real code.'),
    mini: miniExample
      .optional()
      .describe(
        'A simplified 3-8 line illustration of this block idea, taught BEFORE the real code so the reader meets the idea without the noise. Strongly recommended for any block with real logic; omit for trivial blocks (a renamed constant, a config line).'
      ),
    read: z
      .array(readStep)
      .optional()
      .describe(
        'The block read line by line: 2-6 stops, top to bottom, together covering the lines that matter. This is how the reader learns to READ code. Provide it for every block with real logic.'
      )
  })
  // A reversed or single-point range (e.g. both lines the same off-by-one guess)
  // silently slices to nothing in the renderer, showing a blank code block with
  // no error — reject it here so the model is asked to re-check the real lines.
  .refine((c) => c.endLine >= c.startLine, { message: 'endLine must be >= startLine.', path: ['endLine'] })

const inlineExplanation = z.object({
  symbol: z.string().describe('The exact identifier as it appears in the code.'),
  file: z.string(),
  line: z.number().int().min(1).describe('1-based line where the symbol appears.'),
  kind: z.enum(['variable', 'function', 'type', 'constant', 'parameter', 'import', 'other']),
  gist: z.string().describe('One short sentence: what it is / where it came from / what it holds here.'),
  deep: z.string().describe('A richer explanation for readers who want more depth.')
})

const traceStep = z.object({
  file: z.string(),
  line: z.number().int().min(1),
  label: z.string().describe('What happens to the value at this step.'),
  exampleValue: z
    .string()
    .optional()
    .describe('A concrete example of the value here, given the example input. Optional.')
})

const traceableValue = z.object({
  id: z.string(),
  name: z.string().describe('The value/variable being traced.'),
  description: z.string().describe('What this value represents and why it is worth tracing.'),
  steps: z.array(traceStep).describe('Ordered steps showing how the value flows through the change.')
})

const selfCheck = z.object({
  prompt: z.string().describe('A gentle "guess what this does first?" question. Never framed as a test.'),
  answer: z.string().describe('The answer to reveal after the reader guesses or skips.')
})

const quizQuestion = z
  .object({
    id: z.string().describe('Short stable id, e.g. "q1".'),
    question: z.string().describe('A question that tests real understanding of THIS code (not trivia).'),
    options: z.array(z.string()).min(2).max(4).describe('2-4 answer options.'),
    correctIndex: z.number().int().describe('0-based index of the correct option.'),
    explanation: z.string().describe('Why the correct answer is right (and others wrong).')
  })
  // Lessons won't let the reader past a question until it's answered right, so
  // an index that points at no option would trap them — reject it here.
  .refine((q) => q.correctIndex >= 0 && q.correctIndex < q.options.length, {
    message: 'correctIndex must point at one of the options.',
    path: ['correctIndex']
  })

const codingChallenge = z.object({
  id: z.string().describe('Short stable id, e.g. "ch1".'),
  title: z.string().describe('Short, punchy exercise title (e.g. "Handle the empty diff").'),
  brief: z
    .string()
    .describe('The task in plain language: what the reader should implement/complete and why it matters in THIS code. 2-4 sentences.'),
  language: z.string().describe('Language of the snippet, e.g. "typescript", "python".'),
  starterCode: z
    .string()
    .min(1, 'starterCode cannot be empty.')
    .describe('A small, self-contained snippet (5-20 lines) adapted from this section, with ONE clearly marked gap the reader fills (e.g. "// TODO: your code here"). Keep every needed piece of context in the snippet.'),
  referenceSolution: z
    .string()
    .min(1, 'referenceSolution cannot be empty.')
    .describe('The completed snippet (or just the filled-in part) — what a correct answer looks like. Used to score the attempt and revealed afterwards.'),
  hints: z
    .array(z.string())
    .min(1)
    .max(3)
    .describe('1-3 progressive hints, from a gentle nudge to nearly-the-answer.'),
  difficulty: z.enum(['easy', 'medium', 'hard']).describe('How hard the exercise is for someone who just read the section.')
})

const reviewFinding = z
  .object({
    id: z.string().describe('Short stable id, e.g. "f1".'),
    file: z.string().describe('Repo-relative file the issue is in.'),
    startLine: z.number().int().min(1).describe('1-based start line of the problematic code (new file numbering).'),
    endLine: z.number().int().min(1).describe('1-based end line of the problematic code.'),
    severity: z.enum(['bug', 'smell', 'nit', 'question']).describe('bug = likely incorrect; smell = risky/poor; nit = minor; question = unclear intent.'),
    title: z.string().describe('Short label for the issue, shown once spotted (e.g. "Non-constant-time compare").'),
    hint: z.string().describe('A VAGUE nudge toward the area without giving it away — what to look for, not the answer.'),
    explanation: z.string().describe('The deep "why this is a problem" — concrete, grounded in THIS code, teaching the reader.'),
    suggestion: z.string().optional().describe('How a reviewer would ask for it to be fixed. Optional.')
  })
  .refine((f) => f.endLine >= f.startLine, { message: 'endLine must be >= startLine.', path: ['endLine'] })

export const sectionSchema = z.object({
  id: z.string().describe('The section id you were asked to build.'),
  title: z.string(),
  plainSummaryGist: z.string().describe('ONE plain-language sentence: the gist of this section.'),
  plainSummaryDeep: z
    .string()
    .describe('A fuller plain-language explanation (a short paragraph) for the deep-dive dial setting.'),
  primer: primer.describe(
    'The groundwork the reader gets BEFORE seeing any code in this section: the idea in everyday words, an optional everyday comparison, and the 2-4 terms they need. This is the first screen of the lesson, so write it for someone who has never seen this codebase.'
  ),
  diagram: conceptDiagram
    .optional()
    .describe('The idea of this section as a picture the reader steps through before the code. Omit only if nothing moves between parts.'),
  whatIf: whatIf
    .optional()
    .describe('An interactive block: the reader switches between inputs and watches which lines run. Use the block with the most interesting branch. Omit if no code here branches on its input.'),
  files: z.array(z.string()).describe('Repo-relative files this section covers.'),
  chunks: z.array(walkChunk).describe('The notable code chunks in this section, each with its story.'),
  // The following are best-effort enrichments. Prose-only changes (docs, config)
  // may have nothing to put here, so they default to [] rather than failing the
  // whole section if the model omits them.
  inlineExplanations: z
    .array(inlineExplanation)
    .default([])
    .describe('Hover explanations for the important symbols a reader would poke at. Empty array is fine.'),
  traceableValues: z
    .array(traceableValue)
    .default([])
    .describe('Zero or more values worth watching flow through the change. Empty array is fine.'),
  selfCheck: selfCheck.optional(),
  insights: z
    .array(z.string())
    .default([])
    .describe('2-4 "aha" insights or gotchas about this code — the non-obvious things worth knowing. Empty array is fine.'),
  quiz: z
    .array(quizQuestion)
    .default([])
    .describe('1-3 quiz questions that test real understanding of this section. Empty array is fine.'),
  codingChallenge: codingChallenge
    .optional()
    .describe('ONE hands-on coding exercise built from this section\'s code — a small "your turn" gap-fill grounded in what the reader just learned. Omit only if the section has no code to exercise (pure docs/config).'),
  reviewFindings: z
    .array(reviewFinding)
    .default([])
    .describe('0-3 GENUINE potential issues a careful reviewer would flag in THIS code (bugs, footguns, risky patterns). Only real ones — never invent problems to fill the list. Empty array is fine for clean code.')
})

export type SectionPayload = z.infer<typeof sectionSchema>

export const findingAssessmentSchema = z.object({
  score: z.number().int().describe('0-100: how real and well-substantiated the user’s flagged concern is.'),
  verdict: z.string().describe('One short line: is this a genuine issue?'),
  reasoning: z.string().describe('Why it is (or isn’t) a real problem, grounded in the actual code.'),
  severity: z.enum(['bug', 'smell', 'nit', 'question']).describe('Your severity rating for what they flagged.')
})

export type FindingAssessmentPayload = z.infer<typeof findingAssessmentSchema>

export const scoreSchema = z.object({
  score: z.number().int().describe('0-100: how well the user understood, judged generously but honestly.'),
  verdict: z.string().describe('One short encouraging line summarizing their answer.'),
  good: z.string().describe('Specifically what the user got right.'),
  missing: z.string().describe('Specifically what they missed or got wrong (a helpful hint, not harsh).')
})

export type ScorePayload = z.infer<typeof scoreSchema>

export const reviewSchema = z.object({
  summary: z.string().describe('A 1-2 sentence plain-language summary of the change for the PR review.'),
  positives: z.array(z.string()).describe('Concrete good things about the change.'),
  concerns: z.array(z.string()).describe('Concrete concerns, risks, or suggested changes (empty if approving cleanly).'),
  body: z.string().describe('The full review comment body in markdown, ready to post.')
})

export type ReviewPayload = z.infer<typeof reviewSchema>

const sectionPlan = z.object({
  id: z.string().describe('Short stable id, e.g. "sec-auth".'),
  title: z.string().describe('Short title WITHOUT a number — the app numbers the lessons.'),
  teaser: z.string().describe('One line teasing what this section covers.'),
  files: z.array(z.string()).describe('Repo-relative files belonging to this section.')
})

const archQuestion = z
  .object({
    id: z.string().describe('Short stable id, e.g. "a1".'),
    facet: z
      .enum(['shape', 'data', 'flow', 'boundary', 'risk'])
      .describe(
        'shape = how the system is structured; data = the core data structures and what they hold; flow = what happens in what order; boundary = which layer owns what / which way dependencies point; risk = where the design is fragile.'
      ),
    question: z.string().describe('A HIGH-LEVEL question about the architecture — never about a specific line.'),
    options: z.array(z.string()).min(2).max(4).describe('2-4 options. The wrong ones must be plausible to someone who has not read the code.'),
    correctIndex: z.number().int().describe('0-based index of the correct option.'),
    explanation: z.string().describe('Why the right answer is right — the mental model the reader should walk away with.')
  })
  // An out-of-range index makes the question unanswerable, and the guided tour
  // gates progress on answering it — so reject it here rather than trap the reader.
  .refine((q) => q.correctIndex >= 0 && q.correctIndex < q.options.length, {
    message: 'correctIndex must point at one of the options.',
    path: ['correctIndex']
  })

const archChallenge = z.object({
  flowLabel: z
    .string()
    .optional()
    .describe('What the stages describe, e.g. "one diff, from branch pick to rendered walkthrough".'),
  stages: z
    .array(z.string())
    .default([])
    .describe(
      '3-6 stages of the main flow, IN THE REAL ORDER (the reader gets them shuffled and sorts them). Name concrete stages from THIS codebase, not generic ones like "input"/"process"/"output". Empty array if there is no meaningful sequence.'
    ),
  questions: z
    .array(archQuestion)
    .default([])
    .describe('2-4 questions about the architecture at 10,000 feet. Empty array is fine.')
})

export const overviewSchema = z.object({
  title: z.string().describe('A concise title for the whole change.'),
  whatGist: z.string().describe('ONE plain sentence: what this PR does.'),
  whatDeep: z.string().describe('A short paragraph: what this PR does, in plain language.'),
  why: z.string().describe('Why this change exists / the problem it solves.'),
  highlights: z.array(z.string()).default([]).describe('3-6 high-level bullet highlights. Empty array is fine.'),
  primer: primer.describe(
    'The groundwork for the WHOLE change, in everyday words: what it is about (no file names or identifiers), an optional everyday comparison, and the 2-4 terms the reader needs before any lesson. This is the very first thing they read.'
  ),
  diagram: conceptDiagram
    .optional()
    .describe('The whole system as a picture: the 3-5 main parts and what travels between them in one typical run.'),
  archChallenge: archChallenge
    .optional()
    .describe('The guess-first architecture warm-up the reader plays before any section. Omit only if you truly could not form a big-picture model.'),
  sections: z
    .array(sectionPlan)
    .min(1, 'A course needs at least one section.')
    .describe('A logical breakdown of the change into walkthrough sections, top-down.')
})

export type OverviewPayload = z.infer<typeof overviewSchema>

/** Progress, content and status are all kept by section id, next to these ids of the app's own. */
const TAKEN = ['overview', 'warmup', 'practice', 'finale', 'chat', 'review', 'score', 'assess']

/** Gives every section an id to itself: models reuse them, or call the first one "overview". */
export function withOwnIds<T extends { id: string }>(sections: T[]): T[] {
  const used = new Set(TAKEN)
  return sections.map((p) => {
    const base = p.id.trim() || 'section'
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    return { ...p, id }
  })
}
