import { randomUUID } from 'node:crypto'
import { createDeepAgent } from 'deepagents'
import type { BaseChatModel } from '@langchain/core/language_models/chat_models'
import { toJsonSchema } from '@langchain/core/utils/json_schema'
import { createAgent, createMiddleware, modelRetryMiddleware, ToolInvocationError, ToolMessage } from 'langchain'
import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages'
import { makeModel } from './model.js'
import { buildInvestigation, makeSubmitTool } from './tools.js'
import {
  overviewSchema,
  sectionSchema,
  scoreSchema,
  reviewSchema,
  findingAssessmentSchema,
  withOwnIds,
  type OverviewPayload,
  type SectionPayload,
  type ScorePayload,
  type ReviewPayload,
  type FindingAssessmentPayload
} from './schema.js'
import { diffToText, fileDiffText } from '../git/diff.js'
import { ensureWorktree } from '../git/worktree.js'
import { getSettings } from '../store/settings.js'
import { CODEBASE_TOPIC, PROVIDERS } from '@shared/types'
import { languageBrief } from './language.js'
import type {
  Settings,
  AgentEvent,
  CodeAnchor,
  ChatMessage,
  DiffSummary,
  FindingAssessment,
  LearnerLevel,
  Overview,
  ReviewDecision,
  ReviewDraft,
  ScoreResult,
  SectionPlan,
  TrailEntry,
  WalkthroughSection
} from '@shared/types'

const RECURSION_LIMIT = 80

/**
 * Who every explanation is written for. The reader is learning this codebase,
 * not reviewing it with us — so the agent has to teach the idea before the
 * code and may not lean on vocabulary the reader hasn't met yet.
 */
const AUDIENCE = `WHO YOU ARE WRITING FOR
Someone learning this codebase, whose level you don't know: maybe an experienced developer, maybe someone who has never programmed and built this with an AI. The app picks what to show each of them, so every layer you write has to do its own job: plain-language fields (primer, diagram, read.plain, gist) must work for a person who has never programmed; read.syntax explains the notation itself to them; story, insights, quiz and gotchas go deep enough to teach an experienced developer something.
- Idea first, code second. Say what a thing is FOR in everyday words, then show the code that does it.
- Never use a word you haven't explained: abbreviations (IPC, ORM, JWT, AST), framework and library names, patterns (reducer, middleware, worktree), internal names. Explain it in half a sentence the first time it appears.
- Short sentences, one idea each. Concrete beats abstract: name what actually happens to what.
- Banned words: "simply", "just", "obviously", "of course", "trivially". If it were obvious the reader wouldn't be here.
- Say why a pattern is there, not only that it is standard practice.
- No marketing, no praise for the code, no filler.`

const MISSION = `You are Glassbox — a patient tour guide who helps a human *understand* a code change with as little effort as possible.

Your default mode is explaining, not nitpicking: lead with what the code does and why. Some tasks additionally ask you to surface potential issues (to train the reader's review skills) or to draft a PR review — when a task explicitly asks for that, do it, but flag only GENUINE problems grounded in the real code; never invent issues to fill a list.

You have already been given the diff. Genuinely INVESTIGATE the real repository using the repo_* tools — follow imports, read type definitions, open tests, find call sites — so your explanations are real, not guessed. Prefer reading the actual code over speculating. Stay within your file budget; investigate what matters most first.

Write in plain, warm language. Be concrete and specific to THIS code. Avoid restating the diff line-by-line — explain what it means and why.

${AUDIENCE}`

const TOPIC_MISSION = `You are Glassbox — a patient tour guide who helps a human *understand a codebase* with as little effort as possible.

The reader has asked a question (or named a topic) about this repository. There is no diff — your job is to build a guided journey through the EXISTING code that answers their question: where the relevant code lives, how it works, and how the pieces connect.

Genuinely INVESTIGATE the real repository using the repo_* tools — list directories, grep for the relevant concepts, follow imports, read type definitions, open tests, find call sites — so your explanations are real, not guessed. Prefer reading the actual code over speculating. Stay within your file budget; investigate what matters most first.

Write in plain, warm language. Be concrete and specific to THIS code. Anchor every explanation to real files and line numbers so the reader can see the code you are describing.

${AUDIENCE}`

function missionFor(diff: DiffSummary, settings: Settings): string {
  return (diff.mode === 'topic' ? TOPIC_MISSION : MISSION) + languageBrief(settings)
}

function extractText(messages: BaseMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.getType?.() === 'ai' || (m as any)._getType?.() === 'ai') {
      const c = m.content
      if (typeof c === 'string') return c
      if (Array.isArray(c)) {
        return c
          .map((p: any) => (typeof p === 'string' ? p : p.type === 'text' ? p.text : ''))
          .join('')
          .trim()
      }
    }
  }
  // Fallback: last message content.
  const last = messages[messages.length - 1]
  return typeof last?.content === 'string' ? last.content : ''
}

function findToolInvocationError(e: unknown): { toolCall?: ToolInvocationError['toolCall']; detail: string } | null {
  // The error may be wrapped in one or more MiddlewareErrors, which copy the
  // inner error's `name` but not its `toolCall`/`toolError` — walk the cause
  // chain for the real ToolInvocationError first, falling back to a name match.
  let named: Error | null = null
  for (let cur = e as any, depth = 0; cur && depth < 6; cur = cur.cause, depth++) {
    if (cur instanceof ToolInvocationError) {
      return { toolCall: cur.toolCall, detail: cur.toolError?.message ?? cur.message }
    }
    if (cur instanceof Error && cur.name === 'ToolInvocationError') named = cur
  }
  return named ? { detail: named.message } : null
}

const REJECTED = ' call was rejected: '

// deepagents installs wrapToolCall middleware, and langchain re-throws tool
// errors that surface through middleware instead of feeding them back to the
// model — so a single malformed tool call (e.g. args that fail the zod schema)
// would abort the whole run. Catch input-parsing failures here and return them
// as a ToolMessage so the model can correct its own call within the same run.
const toolErrorFeedback = createMiddleware({
  name: 'toolErrorFeedback',
  wrapToolCall: async (request, handler) => {
    try {
      return await handler(request)
    } catch (e) {
      const invocation = findToolInvocationError(e)
      const toolCall = invocation?.toolCall ?? request.toolCall
      if (!invocation || !toolCall?.id) throw e
      return new ToolMessage({
        name: toolCall.name,
        tool_call_id: toolCall.id,
        content: `Your ${toolCall.name}${REJECTED}${invocation.detail.slice(0, 2000)}\nCall ${toolCall.name} again with ALL required fields, passing plain JSON arguments only — never XML-style <parameter> tags inside string values.`
      })
    }
  }
})

// Matches transient provider failures worth retrying: dropped connections
// ("fetch failed"), DNS/socket errors, timeouts, rate limits, and 5xx — but
// not auth/config errors, which should fail fast.
const TRANSIENT_MODEL_ERROR =
  /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|network|timed? ?out|429|rate.?limit|overloaded|50[0-4]|internal server error|bad gateway|service unavailable/i

function isTransientModelError(e: Error): boolean {
  for (let cur = e as any, depth = 0; cur && depth < 6; cur = cur.cause, depth++) {
    if (TRANSIENT_MODEL_ERROR.test(`${cur.message ?? ''} ${cur.code ?? ''} ${cur.status ?? ''}`)) return true
  }
  return false
}

// A single dropped connection to the provider ("TypeError: fetch failed")
// would otherwise abort the whole run — retry transient failures with backoff.
const modelRetry = modelRetryMiddleware({
  maxRetries: 3,
  retryOn: isTransientModelError,
  initialDelayMs: 1000,
  maxDelayMs: 10_000,
  onFailure: 'error'
})

// Ollama reads a model's tool calls itself and fails the whole answer when one is
// garbled, which small models manage now and then. Say so and let the model try
// again: at temperature 0 the same question would only bring the same mistake.
const GARBLED_TOOL_CALL = /XML syntax error|error parsing tool call|failed to parse (JSON|tool call)/i
const GARBLED_TRIES = 3

export const garbledCallFeedback = createMiddleware({
  name: 'garbledCallFeedback',
  wrapModelCall: async (request, handler) => {
    let messages = request.messages
    for (let tries = 1; ; tries++) {
      try {
        return await handler({ ...request, messages })
      } catch (e) {
        const why = (e as Error).message ?? ''
        if (tries === GARBLED_TRIES || !GARBLED_TOOL_CALL.test(why)) throw e
        messages = [
          ...messages,
          new HumanMessage(`Your last tool call could not be read (${why.slice(0, 200)}). Make the call again, one call only, with every tag and bracket closed.`)
        ]
      }
    }
  }
})

/** The start of the nudge a model gets when it answered in prose. */
const NOT_SUBMITTED = "You didn't call "

/** The submit tool the model has just got wrong, or not called at all. */
function failedSubmit(last: BaseMessage | undefined): string | null {
  if (!last || typeof last.content !== 'string') return null
  if (ToolMessage.isInstance(last)) {
    return last.name?.startsWith('submit_') && last.content.includes(REJECTED) ? last.name : null
  }
  return last.content.startsWith(NOT_SUBMITTED) ? (/submit_\w+/.exec(last.content)?.[0] ?? null) : null
}

// Small models know what to say but write nested arguments as text, and do so again
// however often they are told. The local servers can hold an answer to a JSON schema
// while it is written, so after a failed submit the arguments are asked for that way.
export const submitBySchema = createMiddleware({
  name: 'submitBySchema',
  wrapModelCall: async (request, handler) => {
    const name = failedSubmit(request.messages.at(-1))
    const submit = name && (request.tools as { name?: string; schema?: unknown }[]).find((t) => t.name === name)
    if (!submit) return handler(request)
    const schema = toJsonSchema(submit.schema as Parameters<typeof toJsonSchema>[0])
    const reply = await (request.model as BaseChatModel).invoke(
      [
        ...(request.systemMessage ? [request.systemMessage] : []),
        ...request.messages,
        new HumanMessage(`Answer with the arguments for ${name} as one JSON object, and nothing else.`)
      ],
      // Ollama reads the first, OpenAI-compatible servers the second.
      { format: schema, response_format: { type: 'json_schema', json_schema: { name, schema } } } as object
    )
    try {
      const args = JSON.parse(extractText([reply])) as Record<string, unknown>
      return new AIMessage({ content: '', tool_calls: [{ id: randomUUID(), name: name!, args }] })
    } catch {
      return handler(request) // a server without this feature
    }
  }
})

async function makeAgent(model: any, tools: any[], mission: string = MISSION) {
  const setup = { model, tools, systemPrompt: mission, middleware: [modelRetry, garbledCallFeedback, toolErrorFeedback] }
  // deepagents adds a to-do list, subagents and a scratch file system of its own.
  // Small local models take its empty `read_file` for the repository and go in
  // circles, and describing all of it takes up thousands of tokens of their context.
  if (PROVIDERS[(await getSettings()).provider].keyless) return createAgent({ ...setup, middleware: [submitBySchema, ...setup.middleware] })
  return await createDeepAgent(setup)
}

// Weaker/local models (e.g. via Ollama) sometimes answer in plain prose instead
// of calling the submit tool at all — toolErrorFeedback can't help there since no
// tool call was attempted. Give the model one nudge to correct itself before the
// caller falls back to its no-submission handling.
async function invokeUntilSubmitted(
  agent: any,
  prompt: string,
  isCaptured: () => boolean,
  toolName: string,
  recursionLimit: number
): Promise<any> {
  let res: any = await agent.invoke({ messages: [{ role: 'user', content: prompt }] }, { recursionLimit })
  if (!isCaptured()) {
    res = await agent.invoke(
      {
        messages: [
          ...res.messages,
          {
            role: 'user',
            content: `${NOT_SUBMITTED}${toolName} — you responded with plain text instead. Call ${toolName} now with your findings; do not write more prose.`
          }
        ]
      },
      { recursionLimit }
    )
  }
  return res
}

// ---------------------------------------------------------------------------
// Overview + section plan
// ---------------------------------------------------------------------------

/**
 * Appended to both overview prompts. The recon is played before any section, so
 * it has to be answerable from the big picture alone — no line-level trivia.
 */
const CURRICULUM_BRIEF = `The reader wants to learn this WHOLE codebase as a course, starting from nothing. So the sections are a curriculum, not a list of folders: aim for 4-8, each teaching one idea, ordered so every section only needs the ones before it. Start with what the program is for and where it starts running, follow one typical use through it end to end, then go into the parts that make it work. Leave out generated files, configuration and boilerplate unless the program can't be understood without them.`

const PRIMER_BRIEF = `Before the questions, fill in primer — the first thing the reader ever sees, written for someone who has not read a line of this code:
- idea: 1-2 sentences on what this is about, in everyday words. No file names, no identifiers, no abbreviations.
- analogy: one everyday comparison that makes the idea click (omit it rather than force one).
- terms: the 2-4 words the reader needs before they can follow you — abbreviations, framework names, patterns, domain words — each explained in one jargon-free sentence.

Also fill in diagram: the whole thing as a picture — 3-5 main parts (everyday labels, one emoji each) and the 2-6 hops between them in one typical run, in the order they happen.`

const ARCH_BRIEF = `Finally, fill in archChallenge — a "guess first" warm-up the reader plays BEFORE reading any section, to commit to a mental model of the system at 10,000 feet and find out where it's wrong:
- stages: 3-6 steps of the main flow in the REAL order (the reader sorts them shuffled). Use concrete stages from this codebase, e.g. "the renderer asks the main process for a diff over IPC" — never generic filler like "input"/"process"/"output". Leave empty if nothing here is a sequence.
- flowLabel: one short phrase naming that sequence.
- questions: 2-4 multiple-choice questions about ARCHITECTURE, not lines of code — the shape of the system, the core data structures and what they actually hold, which layer owns what, which way the dependencies point, where the design is fragile. Every wrong option must be plausible to someone who hasn't read the code, and every answer must be grounded in what you actually found while investigating.`

/** "2. Guarding requests" -> "Guarding requests" */
const unnumbered = (title: string) => title.replace(/^\s*\d+\s*[.):–-]\s+/, '').trim()

export async function generateOverview(
  diff: DiffSummary,
  emit: (e: AgentEvent) => void
): Promise<Overview> {
  const scope = 'overview'
  const topicMode = diff.mode === 'topic'
  const settings = await getSettings()
  emit({ kind: 'status', scope, message: topicMode ? 'Scouting the codebase…' : 'Reading the whole change…' })

  const model = await makeModel(settings)
  emit({ kind: 'status', scope, message: 'Checking out the feature branch in an isolated worktree…' })
  const repoRoot = await ensureWorktree(diff.repoPath, diff.feature, diff.featureSha)
  const { tools } = buildInvestigation({ diff, scope, repoRoot, maxFiles: settings.maxFilesPerSection, emit })

  let captured: OverviewPayload | null = null
  const submit = makeSubmitTool(
    'submit_overview',
    'Submit the big-picture overview and the section breakdown of this change.',
    overviewSchema,
    (v) => {
      captured = v
    }
  )

  const agent = await makeAgent(model, [...tools, submit], missionFor(diff, settings))
  const prompt = topicMode
    ? `The reader wants a guided journey through this repository, driven by their question/topic:

"${diff.topic}"

Explore the repository with the repo_* tools (start with repo_ls and repo_grep for the relevant concepts, then read the key files) until you can answer the question and know where the relevant code lives. Then call submit_overview:
- title: a concise title for the journey (not the question verbatim)
- whatGist/whatDeep: a direct plain-language answer to the question, grounded in what you found
- why: why the code is designed this way / what problem it solves
- highlights: 3-6 bullet takeaways
- sections: a logical top-down learning path through the relevant code (aim for 2-7 sections, each focused on one part of the answer — e.g. entry point, core logic, storage, edge cases). Each section needs an id, title, one-line teaser, and the repo-relative files it covers. Only include files that actually exist and matter to the question.
${diff.topic === CODEBASE_TOPIC ? `\n${CURRICULUM_BRIEF}\n` : ''}
${PRIMER_BRIEF}

${ARCH_BRIEF}`
    : `Here is the change under review:\n\n${diffToText(diff)}\n\nInvestigate as needed to understand the big picture (if a file's hunks were omitted above for size, read them with repo_diff), then call submit_overview. Break the change into a small number of logical, top-down sections (group related files; aim for 2-9 sections, and keep each section focused — ideally under ~15 files — so it can be investigated thoroughly). Each section needs an id, title, one-line teaser, and its files.\n\n${PRIMER_BRIEF}\n\n${ARCH_BRIEF}`

  emit({ kind: 'status', scope, message: topicMode ? 'Charting the journey…' : 'Forming the big picture…' })
  const res: any = await invokeUntilSubmitted(agent, prompt, () => captured !== null, 'submit_overview', RECURSION_LIMIT)

  if (!captured) {
    const text = extractText(res.messages)
    throw new Error(`The model did not submit an overview. It said:\n${text.slice(0, 500)}`)
  }
  emit({ kind: 'done', scope })
  const overview = captured as Overview
  // Models like to number a list they're asked to order; the path numbers it too.
  return { ...overview, sections: withOwnIds(overview.sections).map((p) => ({ ...p, title: unnumbered(p.title) })) }
}

// ---------------------------------------------------------------------------
// One walkthrough section (lazy)
// ---------------------------------------------------------------------------

/** How to fill the interactive, visual parts of a lesson. Shared by both journeys. */
const VISUAL_BRIEF = `PICTURE — "diagram" shows the idea with boxes and something travelling between them. 3-5 nodes with everyday labels ("Login form", "Doorman", "Guest list") and 2-6 steps in the real order they happen. Every step's from/to must be ids of two different nodes. No file names or identifiers.

WHAT IF — "whatIf" lets the reader change the input of one real block and watch which lines light up. Pick the block with the most instructive branch, loop or early return (under ~25 lines). Give 2-4 cases that take different paths and end in different results. For each, trace the code by hand: "lines" must list exactly the lines that run for that input — leave out lines that are skipped. Re-read the file before you write the numbers. Omit whatIf if nothing here branches.

READING LINE BY LINE — each block's "read" is 2-6 stops, top to bottom, 1-4 lines each, inside that block's startLine..endLine. "plain" reads those lines out loud the way you would to someone looking over your shoulder: what happens, to what, and why it matters — not a translation of the symbols. "syntax" teaches the notation to someone who has never programmed; explain each piece of notation once, the first time it shows up. That person does not know the words function, object, callback, parameter, boolean, string, type or return value either: in "plain" and "syntax", describe what the thing does instead ("a named set of instructions", "a labelled bundle of facts", "instructions handed over to be run later"), or use the word and say what it means right there. Good syntax note: "\`!\` means "not", so \`!header\` asks: is there no header?"`

export async function generateSection(
  diff: DiffSummary,
  plan: SectionPlan,
  emit: (e: AgentEvent) => void
): Promise<WalkthroughSection> {
  const scope = plan.id
  const settings = await getSettings()
  emit({ kind: 'status', scope, message: `Investigating "${plan.title}"…` })

  const model = await makeModel(settings)
  const repoRoot = await ensureWorktree(diff.repoPath, diff.feature, diff.featureSha)
  const { tools, trail } = buildInvestigation({ diff, scope, repoRoot, maxFiles: settings.maxFilesPerSection, emit })

  let captured: SectionPayload | null = null
  const submit = makeSubmitTool(
    'submit_walkthrough_section',
    'Submit the finished walkthrough for this section (summary, chunks, inline explanations, traceable values, optional self-check).',
    sectionSchema,
    (v) => {
      captured = v
    }
  )

  const agent = await makeAgent(model, [...tools, submit], missionFor(diff, settings))

  const topicPrompt = `Build the walkthrough for ONE section of a topic journey through this repository.

The reader's question/topic: "${diff.topic}"

Section id: ${plan.id}
Section title: ${plan.title}
What it covers: ${plan.teaser}
Files: ${plan.files.join(', ')}

There is no diff — this journey explores the EXISTING code. Investigate the real repository with the repo_* tools to ground every explanation (read the listed files in full, follow imports and types, find call sites, peek at tests). Then call submit_walkthrough_section with:
- a one-sentence gist and a fuller plain-language summary of what this section teaches about the topic
- primer: the plain-language groundwork shown BEFORE any code — the idea of this part in 1-2 everyday sentences (no identifiers, no file names), an optional everyday comparison, and the 2-4 terms the reader needs, each in one jargon-free sentence
- diagram: the idea of this section as a picture, before any code — see PICTURE below
- whatIf: ONE interactive block — see WHAT IF below
- the notable code chunks (the blocks a reader must see to understand this part of the answer). For EACH chunk: set changeKind to "context", give a punchy one-line "gist" of what this block does, a story (what it does / how it fits into the answer / what calls it, plus an optional "gotcha"), a "check" — see LESSON QUESTIONS below — a "mini": see SIMPLIFIED FIRST below, and a "read": see READING LINE BY LINE below
- inline hover explanations for the symbols a reader would poke at (use the EXACT identifier and its line)
- zero or more traceable values showing how a value flows through this code: each step's "line" must be the exact line where that step happens, its "label" says what happens there in plain words (without quoting the code), and give concrete example values wherever you can
- optionally, a gentle "guess what this does first?" self-check
- 2-4 "aha" insights/gotchas: the non-obvious things a sharp engineer would point out about this code
- 1-3 quiz questions that test REAL understanding of this specific code (each with options, the correct index, and an explanation)
- codingChallenge: ONE small hands-on exercise built from this section's code — a 5-20 line self-contained starter snippet (adapted from the real code, simplified if needed) with ONE clearly marked gap (e.g. "// TODO: your code here") that exercises the section's key idea, plus the reference solution, 1-3 progressive hints, and a difficulty. Make it solvable from the snippet alone. Omit only if there is genuinely no code to exercise.
- reviewFindings: 0-3 GENUINE potential issues a careful reviewer would flag in THIS code — real bugs, footguns, edge cases mishandled, or risky patterns. Only flag real problems — if the code is clean, return an empty array.

LESSON QUESTIONS — the reader learns this section as a Brilliant-style lesson: they see one block's code, answer its "check", and only then read your story. So for each chunk's check: ask something answerable from that block's code alone (what it does, what it returns or produces for a concrete input, why a particular line is there, what would break without it); give 3-4 short options whose wrong ones are plausible to someone skimming; and explain the right answer in a sentence or two. Never ask for line numbers, file names or other trivia. Keep the question and every option jargon-free and under ~12 words — a reader who met this code one screen ago has to be able to parse them.

SIMPLIFIED FIRST — each block's "mini" is the idea with the noise removed: a caption in plain words plus 3-8 lines of simplified code with invented short names, no imports, no error handling, nothing repo-specific. The reader meets the mini, then the real block, so the real one reads as a variation of something they already understand. Write one for every block with real logic; omit it for trivial blocks (a renamed constant, a config value).

${VISUAL_BRIEF}

Use the current line numbers of each file. Reuse the section id "${plan.id}".`

  const fileDiffs = diff.mode === 'topic' ? '' : plan.files.map((f) => fileDiffText(diff, f)).join('\n\n')
  const prPrompt = `Build the walkthrough for ONE section.

Section id: ${plan.id}
Section title: ${plan.title}
What it covers: ${plan.teaser}
Files: ${plan.files.join(', ')}

The diff for these files:

${fileDiffs}

Investigate the real repository with the repo_* tools to ground every explanation (read the changed files in full, follow imports and types, find call sites, peek at tests; if a diff above was truncated for size, call repo_diff for the full hunks). Then call submit_walkthrough_section with:
- a one-sentence gist and a fuller plain-language summary
- primer: the plain-language groundwork shown BEFORE any code — the idea of this part in 1-2 everyday sentences (no identifiers, no file names), an optional everyday comparison, and the 2-4 terms the reader needs, each in one jargon-free sentence
- diagram: the idea of this section as a picture, before any code — see PICTURE below
- whatIf: ONE interactive block — see WHAT IF below
- the notable code chunks. For EACH chunk include: its changeKind (added/modified/removed), a punchy one-line "gist" of what changed there (always shown, even in gist mode — make it concrete), a story (what it does / how it fits / what calls it, plus an optional "gotcha": a subtle point, edge case, or footgun), a "check" — see LESSON QUESTIONS below — a "mini": see SIMPLIFIED FIRST below, and a "read": see READING LINE BY LINE below
- inline hover explanations for the symbols a reader would poke at (use the EXACT identifier and its line)
- zero or more traceable values showing how a value flows through the change: each step's "line" must be the exact line where that step happens, its "label" says what happens there in plain words (without quoting the code), and give concrete example values wherever you can
- optionally, a gentle "guess what this does first?" self-check
- 2-4 "aha" insights/gotchas: the non-obvious things a sharp engineer would point out about this code
- 1-3 quiz questions that test REAL understanding of this specific code (each with options, the correct index, and an explanation)
- codingChallenge: ONE small hands-on exercise built from this section's change — a 5-20 line self-contained starter snippet (adapted from the real code, simplified if needed) with ONE clearly marked gap (e.g. "// TODO: your code here") that makes the reader re-implement the key idea of the change, plus the reference solution, 1-3 progressive hints, and a difficulty. Make it solvable from the snippet alone. Omit only if there is genuinely no code to exercise.
- reviewFindings: 0-3 GENUINE potential issues a careful reviewer would flag in THIS code — real bugs, footguns, edge cases mishandled, or risky patterns (e.g. non-constant-time comparisons, unhandled empty/null input, naive parsing, missing validation). For each: the file + exact line range, a severity, a short title, a VAGUE hint (points at the area to look, without giving away the answer), a deep explanation of why it's a problem, and an optional fix suggestion. Only flag real problems — if the code is clean, return an empty array. Do NOT duplicate the same point as both an insight and a finding.

LESSON QUESTIONS — the reader learns this section as a Brilliant-style lesson: they see one block's code, answer its "check", and only then read your story. So for each chunk's check: ask something answerable from that block's code alone (what it does, what it returns or produces for a concrete input, why a particular line is there, what would break without it); give 3-4 short options whose wrong ones are plausible to someone skimming; and explain the right answer in a sentence or two. Never ask for line numbers, file names or other trivia. Keep the question and every option jargon-free and under ~12 words — a reader who met this code one screen ago has to be able to parse them.

SIMPLIFIED FIRST — each block's "mini" is the idea with the noise removed: a caption in plain words plus 3-8 lines of simplified code with invented short names, no imports, no error handling, nothing repo-specific. The reader meets the mini, then the real block, so the real one reads as a variation of something they already understand. Write one for every block with real logic; omit it for trivial blocks (a renamed constant, a config value).

${VISUAL_BRIEF}

Use line numbers from the NEW version of each file. Reuse the section id "${plan.id}".`

  const prompt = diff.mode === 'topic' ? topicPrompt : prPrompt
  const res: any = await invokeUntilSubmitted(
    agent,
    prompt,
    () => captured !== null,
    'submit_walkthrough_section',
    RECURSION_LIMIT
  )

  if (!captured) {
    const text = extractText(res.messages)
    throw new Error(`The model did not submit a section. It said:\n${text.slice(0, 500)}`)
  }
  emit({ kind: 'done', scope })

  const payload = captured as SectionPayload
  return {
    ...payload,
    id: plan.id,
    title: unnumbered(payload.title) || plan.title,
    chunks: payload.chunks.map((c) => ({ ...c, title: unnumbered(c.title) })),
    traceableValues: payload.traceableValues ?? [],
    insights: payload.insights ?? [],
    quiz: payload.quiz ?? [],
    reviewFindings: payload.reviewFindings ?? [],
    investigationTrail: trail
  }
}

// ---------------------------------------------------------------------------
// Score a user's free-text answer (good/bad hints + a number)
// ---------------------------------------------------------------------------

const SCORING_FOR: Record<LearnerLevel, string> = {
  new: 'This learner is new to programming. Score the idea, not the vocabulary: an everyday description of what happens is a full answer. Use no unexplained technical words in your feedback.',
  some: 'This learner knows the basics of programming. Expect the main idea and the reason for it, not every detail.',
  fluent: 'This learner reads code fluently. Expect the mechanism and the reason, and use the feedback to point at the subtle part they left out.'
}

export async function scoreAnswer(
  diff: DiffSummary,
  question: string,
  reference: string,
  userAnswer: string,
  emit: (e: AgentEvent) => void,
  level: LearnerLevel = 'some'
): Promise<ScoreResult> {
  const scope = 'score'
  const settings = await getSettings()
  const model = await makeModel(settings)
  const repoRoot = await ensureWorktree(diff.repoPath, diff.feature, diff.featureSha)
  const { tools } = buildInvestigation({ diff, scope, repoRoot, maxFiles: Math.min(4, settings.maxFilesPerSection), emit })

  let captured: ScorePayload | null = null
  const submit = makeSubmitTool(
    'submit_score',
    'Submit your assessment of the user’s answer.',
    scoreSchema,
    (v) => {
      captured = v
    }
  )
  const agent = await makeAgent(model, [...tools, submit], MISSION + languageBrief(settings))
  const prompt = `You are a warm, encouraging coach. A learner is studying this code change.

Question they were asked: "${question}"
Reference / what a strong answer covers: "${reference}"
The learner's answer: "${userAnswer}"

${SCORING_FOR[level] ?? SCORING_FOR.some}

Judge generously but honestly. Reward genuine understanding and good intuition even if imperfectly worded. If needed, peek at the real code with the repo_* tools. Then call submit_score with a 0-100 score, a short verdict, what they got right, and what they missed (as a kind hint).`

  const res: any = await agent.invoke({ messages: [{ role: 'user', content: prompt }] }, { recursionLimit: 24 })
  emit({ kind: 'done', scope })
  if (!captured) {
    throw new Error(`The model did not submit a score. It said:\n${extractText(res.messages).slice(0, 500)}`)
  }
  return captured as ScoreResult
}

// ---------------------------------------------------------------------------
// Assess a free-form review flag the user raised (the Bug Hunt's honesty check)
// ---------------------------------------------------------------------------

export async function assessFinding(
  diff: DiffSummary,
  anchor: CodeAnchor,
  note: string,
  emit: (e: AgentEvent) => void
): Promise<FindingAssessment> {
  const scope = 'assess'
  const settings = await getSettings()
  const model = await makeModel(settings)
  const repoRoot = await ensureWorktree(diff.repoPath, diff.feature, diff.featureSha)
  const { tools } = buildInvestigation({ diff, scope, repoRoot, maxFiles: Math.min(6, settings.maxFilesPerSection), emit })

  let captured: FindingAssessmentPayload | null = null
  const submit = makeSubmitTool(
    'submit_finding_assessment',
    'Submit your verdict on the user’s flagged concern.',
    findingAssessmentSchema,
    (v) => {
      captured = v
    }
  )
  const agent = await makeAgent(model, [...tools, submit], MISSION + languageBrief(settings))
  const prompt = `You are a senior reviewer judging whether a learner's review flag is a real issue.

They flagged ${anchor.file} lines ${anchor.startLine}-${anchor.endLine} and wrote:
"${note}"

Read the actual code around there with the repo_* tools. Decide, honestly, whether this is a genuine problem (a bug, footgun, risky pattern, or fair concern) or a false alarm. Reward real insight; don't reward vague or wrong flags. Then call submit_finding_assessment with a 0-100 score (how real/substantiated), a one-line verdict, your reasoning grounded in the code, and a severity.`

  const res: any = await agent.invoke({ messages: [{ role: 'user', content: prompt }] }, { recursionLimit: 28 })
  emit({ kind: 'done', scope })
  if (!captured) {
    throw new Error(`The model did not submit a verdict. It said:\n${extractText(res.messages).slice(0, 500)}`)
  }
  return captured as FindingAssessment
}

// ---------------------------------------------------------------------------
// Generate the final PR review (the "cashout")
// ---------------------------------------------------------------------------

export async function generateReview(
  diff: DiffSummary,
  decision: ReviewDecision,
  notes: string,
  emit: (e: AgentEvent) => void
): Promise<ReviewDraft> {
  const scope = 'review'
  const settings = await getSettings()
  emit({ kind: 'status', scope, message: 'Drafting your review…' })
  const model = await makeModel(settings)
  const repoRoot = await ensureWorktree(diff.repoPath, diff.feature, diff.featureSha)
  const { tools } = buildInvestigation({ diff, scope, repoRoot, maxFiles: settings.maxFilesPerSection, emit })

  let captured: ReviewPayload | null = null
  const submit = makeSubmitTool(
    'submit_review',
    'Submit the drafted PR review.',
    reviewSchema,
    (v) => {
      captured = v
    }
  )
  const agent = await makeAgent(model, [...tools, submit], MISSION + languageBrief(settings))
  const decisionText =
    decision === 'approve' ? 'APPROVE' : decision === 'request_changes' ? 'REQUEST CHANGES' : 'COMMENT (no explicit decision)'
  const prompt = `Help the user write a PR review for this change. Their decision: ${decisionText}.
Their own notes (optional): "${notes || '(none)'}"

Investigate the change with the repo_* tools as needed, then call submit_review with: a short summary, concrete positives, concrete concerns (empty if approving cleanly), and a ready-to-post markdown body that matches the chosen decision. Be specific to THIS code.`

  const res: any = await agent.invoke({ messages: [{ role: 'user', content: prompt }] }, { recursionLimit: RECURSION_LIMIT })
  emit({ kind: 'done', scope })
  if (!captured) {
    const text = extractText(res.messages)
    return { decision, summary: text.slice(0, 200), positives: [], concerns: [], body: text }
  }
  return { decision, ...(captured as ReviewPayload) }
}

// ---------------------------------------------------------------------------
// Free-form grounded answers: "why this?", deeper, chat
// ---------------------------------------------------------------------------

async function answer(
  diff: DiffSummary,
  scope: string,
  userPrompt: string,
  emit: (e: AgentEvent) => void,
  priorMessages: { role: 'user' | 'assistant'; content: string }[] = []
): Promise<{ answer: string; trail: TrailEntry[] }> {
  const settings = await getSettings()
  const model = await makeModel(settings)
  const repoRoot = await ensureWorktree(diff.repoPath, diff.feature, diff.featureSha)
  const { tools, trail } = buildInvestigation({ diff, scope, repoRoot, maxFiles: settings.maxFilesPerSection, emit })
  const agent = await makeAgent(model, tools, missionFor(diff, settings))

  emit({ kind: 'status', scope, message: 'Looking into it…' })
  const res: any = await agent.invoke(
    { messages: [...priorMessages, { role: 'user', content: userPrompt }] },
    { recursionLimit: RECURSION_LIMIT }
  )
  emit({ kind: 'done', scope })
  return { answer: extractText(res.messages), trail }
}

export function askWhy(
  diff: DiffSummary,
  question: string,
  context: string,
  emit: (e: AgentEvent) => void
) {
  const prompt = `A reader is looking at this part of the change:\n\n${context}\n\nThey ask: "${question}"\n\nInvestigate the repository as needed and answer concisely and concretely, grounded in the real code. Explain — do not review.`
  return answer(diff, 'why', prompt, emit)
}

export function explainDeeper(
  diff: DiffSummary,
  anchor: CodeAnchor,
  current: string,
  emit: (e: AgentEvent) => void
) {
  const prompt = `Give a deeper, more thorough explanation of ${anchor.file} lines ${anchor.startLine}-${anchor.endLine}. The reader has already seen this shorter explanation:\n\n"${current}"\n\nGo deeper: edge cases, types, data flow, and how it connects to the rest of the repo. Investigate with the repo_* tools. Explain — do not review.`
  return answer(diff, 'deeper', prompt, emit)
}

export function chat(
  diff: DiffSummary,
  history: ChatMessage[],
  question: string,
  emit: (e: AgentEvent) => void,
  context?: string
) {
  const focus = context
    ? `The reader is currently looking at:\n${context}\n\nWhen they say "this/here/it", assume they mean that unless they clearly mean something else.\n\n`
    : ''
  const prompt = `${focus}${question}\n\n(Answer grounded in the actual repository under review. Use the repo_* tools to check before answering. Explain — do not review.)`
  return answer(diff, 'chat', prompt, emit, prior(history))
}

function prior(history: ChatMessage[]) {
  return history.map((m) => ({ role: m.role, content: m.content }))
}
