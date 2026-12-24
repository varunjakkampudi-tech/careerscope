// Shared by check-traceability.mjs and check-requirements-inventory.mjs so both decide the same way
// which workflow steps run on push or pull_request. A step that only a manual dispatch, a release,
// a schedule or any other non-push/pull_request event can reach is not CI-run evidence for either
// checker, and neither is a step in a workflow whose triggers never include push or pull_request,
// or a step guarded by a condition that is false for both events (`if: false`, `failure()`, …).

/**
 * True when an `if` expression can only be satisfied by a manual dispatch: it requires
 * `github.event_name == 'workflow_dispatch'` and names no other event and no negated dispatch test.
 * An expression that is absent, or that also admits push, pull_request or schedule, is not dispatch-only.
 */
export function isDispatchOnly(condition) {
  if (typeof condition !== 'string') return false;
  return (
    /==\s*['"]workflow_dispatch['"]/.test(condition) &&
    !/!=\s*['"]workflow_dispatch['"]/.test(condition) &&
    !/==\s*['"](?:push|pull_request|pull_request_target|schedule)['"]/.test(condition)
  );
}

// Three-valued condition evaluation: true, false, or null (unknown). A step counts as
// push/pull_request evidence unless its condition is provably false for both events, so
// unknown atoms (env.*, github.ref, matrix.*, unsupported functions) never hide a step,
// while event_name comparisons, dispatch inputs (empty off dispatch), boolean literals and
// always()/success()/failure()/cancelled() are decided exactly. That closes the bypass
// where `if: github.event_name == 'release'`, `if: false` or
// `if: github.event_name != 'push' && github.event_name != 'pull_request'` still counted
// as a CI-run test.
const UNKNOWN = null;

function tokenizeCondition(text) {
  const tokens = [];
  let rest = text;
  while (rest.length > 0) {
    const match = rest.match(
      /^\s*(?:(&&|\|\||==|!=|\(|\)|,|!)|'([^']*)'|"([^"]*)"|([A-Za-z_][\w.-]*)|(\d+(?:\.\d+)?))/,
    );
    if (!match) throw new Error(`unsupported condition near: ${rest.slice(0, 24)}`);
    if (match[1]) tokens.push({ type: match[1] });
    else if (match[2] !== undefined || match[3] !== undefined)
      tokens.push({ type: 'string', value: match[2] ?? match[3] });
    else if (match[4] !== undefined) tokens.push({ type: 'name', value: match[4] });
    else tokens.push({ type: 'string', value: match[5] });
    rest = rest.slice(match[0].length);
  }
  return tokens;
}

function parseOr(parser, event) {
  let value = parseAnd(parser, event);
  while (parser.tokens[parser.index]?.type === '||') {
    parser.index += 1;
    const right = parseAnd(parser, event);
    value =
      value === true || right === true
        ? true
        : value === false && right === false
          ? false
          : UNKNOWN;
  }
  return value;
}

function parseAnd(parser, event) {
  let value = parseUnary(parser, event);
  while (parser.tokens[parser.index]?.type === '&&') {
    parser.index += 1;
    const right = parseUnary(parser, event);
    value =
      value === false || right === false
        ? false
        : value === true && right === true
          ? true
          : UNKNOWN;
  }
  return value;
}

function parseUnary(parser, event) {
  const type = parser.tokens[parser.index]?.type;
  if (type === '!') {
    parser.index += 1;
    const value = parseUnary(parser, event);
    return value === UNKNOWN ? UNKNOWN : !value;
  }
  if (type === '(') {
    parser.index += 1;
    const value = parseOr(parser, event);
    if (parser.tokens[parser.index]?.type !== ')') throw new Error('expected )');
    parser.index += 1;
    return value;
  }
  return parseComparison(parser, event);
}

function parseComparison(parser, event) {
  const left = parseOperand(parser, event);
  const operator = parser.tokens[parser.index]?.type;
  if (operator !== '==' && operator !== '!=') return left;
  parser.index += 1;
  const right = parseOperand(parser, event);
  if (left === UNKNOWN || right === UNKNOWN) return UNKNOWN;
  // GitHub expression equality is loose and case-insensitive for strings.
  const equal =
    typeof left === 'string' && typeof right === 'string'
      ? left.toLowerCase() === right.toLowerCase()
      : left === right;
  return operator === '==' ? equal : !equal;
}

function callConditionFunction(name, args) {
  switch (name) {
    case 'always':
    case 'success':
      return true;
    case 'failure':
    case 'cancelled':
      return false;
    case 'fromJSON': {
      if (typeof args[0] !== 'string') return UNKNOWN;
      try {
        const parsed = JSON.parse(args[0]);
        return Array.isArray(parsed) ? parsed : UNKNOWN;
      } catch {
        return UNKNOWN;
      }
    }
    case 'contains':
      if (args.some((arg) => arg === UNKNOWN)) return UNKNOWN;
      if (Array.isArray(args[0])) return args[0].includes(args[1]);
      return String(args[0]).toLowerCase().includes(String(args[1]).toLowerCase());
    case 'startsWith':
    case 'endsWith': {
      if (args.some((arg) => arg === UNKNOWN)) return UNKNOWN;
      const haystack = String(args[0]).toLowerCase();
      const needle = String(args[1]).toLowerCase();
      return name === 'startsWith' ? haystack.startsWith(needle) : haystack.endsWith(needle);
    }
    default:
      return UNKNOWN;
  }
}

function parseOperand(parser, event) {
  const token = parser.tokens[parser.index];
  if (!token) throw new Error('unexpected end of condition');
  if (token.type === 'string') {
    parser.index += 1;
    return token.value;
  }
  if (token.type !== 'name') throw new Error(`unsupported operand ${token.type}`);
  parser.index += 1;
  const name = token.value;
  if (parser.tokens[parser.index]?.type === '(') {
    parser.index += 1;
    const args = [];
    if (parser.tokens[parser.index]?.type !== ')') {
      args.push(parseOperand(parser, event));
      while (parser.tokens[parser.index]?.type === ',') {
        parser.index += 1;
        args.push(parseOperand(parser, event));
      }
    }
    if (parser.tokens[parser.index]?.type !== ')') throw new Error('expected )');
    parser.index += 1;
    return callConditionFunction(name, args);
  }
  if (name === 'true') return true;
  if (name === 'false') return false;
  if (name === 'github.event_name') return event;
  // Dispatch inputs are empty on push and pull_request.
  if (name.startsWith('inputs.')) return '';
  return UNKNOWN;
}

function evaluateForEvent(condition, event) {
  const text = condition
    .trim()
    .replace(/^\$\{\{/, '')
    .replace(/\}\}$/, '')
    .trim();
  if (text === '') return false;
  try {
    const parser = { tokens: tokenizeCondition(text), index: 0 };
    const value = parseOr(parser, event);
    if (parser.index !== parser.tokens.length) return UNKNOWN;
    // A bare string/unknown operand is truthiness in GitHub expressions; only a
    // provably false value excludes the step.
    return value === false ? false : value === true ? true : UNKNOWN;
  } catch {
    return UNKNOWN;
  }
}

/**
 * True unless the condition is provably false on both push and pull_request.
 * An absent condition runs; `false`, `failure()`, dispatch/release/schedule-only
 * event tests and negations excluding both events do not.
 */
export function canRunOnPushOrPullRequest(condition) {
  if (condition === undefined || condition === null) return true;
  if (typeof condition === 'boolean') return condition;
  if (typeof condition !== 'string') return true;
  return ['push', 'pull_request'].some((event) => evaluateForEvent(condition, event) !== false);
}

/**
 * True when a parsed workflow's triggers can fire on push or pull_request.
 * A document with no trigger block (a fragment under unit test) keeps the
 * legacy behaviour; a real workflow always declares one, and a dispatch-,
 * release- or schedule-only workflow contributes no push/pull_request steps.
 * `pull_request_target` does not count: it runs the base branch's code, so it
 * is not evidence the pull request's tests ran.
 */
export function workflowRunsOnPushOrPullRequest(document) {
  if (!document || typeof document !== 'object') return false;
  // YAML 1.1 parsers read the bare key `on` as boolean true.
  const trigger = document.on ?? document[true];
  if (trigger === undefined || trigger === null) return true;
  const events =
    typeof trigger === 'string'
      ? [trigger]
      : Array.isArray(trigger)
        ? trigger
        : typeof trigger === 'object'
          ? Object.keys(trigger)
          : [];
  return events.includes('push') || events.includes('pull_request');
}

/** Every object that has a `steps` array (a job), wherever it sits in the parsed workflow. */
function jobsOf(node, found = []) {
  if (Array.isArray(node)) for (const item of node) jobsOf(item, found);
  else if (node && typeof node === 'object') {
    if (Array.isArray(node.steps)) found.push(node);
    for (const value of Object.values(node)) jobsOf(value, found);
  }
  return found;
}

/**
 * The shell segments of a `run` command (or package.json script) that
 * actually execute and whose failure would fail the step. Mentioning a
 * command is not running it: `echo npm run test:unit`, a comment, a
 * segment after `true ||` / `false &&`, anything after an unconditional
 * `exit 0`, and a command forgiven with `|| true` contribute no evidence.
 * This is a segment filter, not a shell parser: quotes and subshells are
 * not modelled, so an exotic construction can still hide or expose a
 * segment, but the plain neutralisations above cannot pass as evidence.
 */
export function executableRunText(run) {
  if (typeof run !== 'string') return '';
  const kept = [];
  let errexitOff = false;
  for (const line of run.split(/\r?\n/)) {
    const segments = [];
    let rest = line;
    let operator = null;
    for (;;) {
      const match = /^(.*?)(\|\||&&|;)(.*)$/.exec(rest);
      if (!match) {
        segments.push({ operator, text: rest.trim() });
        break;
      }
      segments.push({ operator, text: match[1].trim() });
      operator = match[2];
      rest = match[3];
    }
    let stopped = false;
    segments.forEach((segment, index) => {
      if (stopped || segment.text === '') return;
      const previous = segments[index - 1]?.text ?? '';
      const next = segments[index + 1];
      if (/^(?:#|echo\b|printf\b|true\b|false\b|:($|\s))/.test(segment.text)) return;
      // Negated, backgrounded and condition-position commands do not fail
      // the step when the command fails: `! cmd` inverts it, `cmd &` is
      // never waited on, and `if/while/until cmd` only branches on it.
      if (/^!\s/.test(segment.text)) return;
      if (/(?<![>&])&(?![>&])/.test(segment.text)) return;
      if (/^(?:if|elif|while|until)\s/.test(segment.text)) return;
      if (segment.operator === '||' && /^(?:true|:|echo\b|printf\b)/.test(previous)) return;
      if (segment.operator === '&&' && /^false\b/.test(previous)) return;
      // A failure forgiven by the next segment is not gate evidence.
      if (
        next?.operator === '||' &&
        /^(?:\(\s*|\{\s*)?(?:true|:|echo\b|printf\b|exit\s+0)\b/.test(next.text)
      )
        return;
      // `set +e` forgives every later failure until `set -e` restores it.
      // `set +ex`, `set +o errexit` and an ERR trap that exits 0 forgive
      // failures exactly like `set +e`; only the plain spelling was caught.
      if (
        /^set\s+\+[a-z]*e/.test(segment.text) ||
        /^set\s+\+o\s+errexit\b/.test(segment.text) ||
        (/^trap\b/.test(segment.text) &&
          /\bERR\b/.test(segment.text) &&
          /(?:exit\s+0|\btrue\b)/.test(segment.text))
      ) {
        errexitOff = true;
        return;
      }
      if (/^set\s+-[a-z]*e/.test(segment.text) || /^set\s+-o\s+errexit\b/.test(segment.text)) {
        errexitOff = false;
        return;
      }
      if (errexitOff) return;
      if (/^(?:exit(?:\s+0)?|return(?:\s+0)?)$/.test(segment.text)) {
        // Only an unconditional exit stops the rest; `cmd || exit 0`
        // still lets later lines run when cmd succeeds.
        if (segment.operator === null || segment.operator === ';') stopped = true;
        return;
      }
      kept.push(segment.text);
    });
    if (stopped) break;
  }
  return kept.join('\n');
}

/**
 * The `run` commands of one parsed workflow that execute on push or pull_request. A step whose own
 * `if` is provably false for both events, or that sits in a job whose `if` is, is left out, as is
 * every step of a workflow that never triggers on push or pull_request.
 * Each command is reduced to its executable segments (see above), so an
 * echoed or forgiven command name is not CI-run evidence.
 */
// continue-on-error forgives a failure at job or step scope; only a value
// provably false keeps the step as gate evidence (expressions included).
export function forgivesFailure(value) {
  return (
    value !== undefined &&
    value !== false &&
    value !== 'false' &&
    String(value).replace(/\s+/g, '') !== '${{false}}'
  );
}

export function runCommandsOf(document) {
  if (!workflowRunsOnPushOrPullRequest(document)) return [];
  const commands = [];
  for (const job of jobsOf(document)) {
    if (!canRunOnPushOrPullRequest(job.if)) continue;
    if (forgivesFailure(job['continue-on-error'])) continue;
    for (const step of job.steps)
      if (
        step &&
        typeof step.run === 'string' &&
        canRunOnPushOrPullRequest(step.if) &&
        !forgivesFailure(step['continue-on-error'])
      ) {
        const executable = executableRunText(step.run);
        if (executable) commands.push(executable);
      }
  }
  return commands;
}
