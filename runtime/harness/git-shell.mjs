import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
// Parse, never evaluate. Only literal command nodes identify programs. Quoted
// examples, comments and here-strings are data. No shell call gains a grant.
const inspect = String.raw`
$ErrorActionPreference='Stop'
$source=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))
$errors=$null
$tree=[System.Management.Automation.Language.Parser]::ParseInput($source,[ref]$null,[ref]$errors)
foreach($cmd in $tree.FindAll({param($n) $n -is [System.Management.Automation.Language.CommandAst]},$true)){
  $name=$cmd.GetCommandName()
  if(!$name){continue}
  $program=($name -split '[\\/]')[-1]
  if($program -notin 'git','git.exe','gh','gh.exe'){continue}
  $words=foreach($item in $cmd.CommandElements | Select-Object -Skip 1){
    if($item -is [System.Management.Automation.Language.StringConstantExpressionAst]){$item.Value}
    elseif($item -is [System.Management.Automation.Language.CommandParameterAst]){$item.Extent.Text}
    else{'?'}
  }
  $single=(!$errors.Count -and !$cmd.Redirections.Count -and $cmd.Extent.Text -ceq $source.Trim() -and $name -in 'git','git.exe')
  ConvertTo-Json -Compress -InputObject @{program=$program;words=@($words);single=$single}
}
`;
const reads = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'ls-tree', 'ls-remote',
  'diff-tree', 'diff-index', 'diff-files', 'describe', 'blame', 'shortlog', 'grep', 'version',
  'help', 'merge-base', 'for-each-ref', 'show-ref', 'check-ignore', 'check-attr', 'rev-list', 'name-rev']);

function gitArguments(words) {
  let i = 0;
  while (i < words.length) {
    const arg = words[i];
    if (arg === '-C') i += 2;
    else if (['--no-pager', '--no-optional-locks', '--literal-pathspecs', '--no-replace-objects'].includes(arg)) i++;
    else break;
  }
  return words.slice(i);
}

function classify({ program, words }) {
  if (/^gh/i.test(program)) {
    if (words[0] === 'auth' && (words[1] === 'token' || words.includes('--show-token'))) return 'deny';
    if (words[0] === 'api' || (words[0] === 'repo' && words[1] === 'clone')) return 'ask';
    return;
  }
  const [op, ...args] = gitArguments(words);
  // Shell invocations stay sandboxed and require a separate decision, even
  // when the host can clone a public GitHub repository into an empty task.
  if (['clone', 'init', 'fetch'].includes(op)) return 'ask';
  if (needsGitTool(op, args)) return 'deny';
}

// A bare name creates a ref. Only an explicit list operation takes patterns.
function listsRefs(op, args) {
  if (op !== 'branch' && op !== 'tag') return false;
  const list = args.includes('--list') || (op === 'tag' && args.includes('-l'));
  return args.every((arg, i) => {
    if (arg === '?') return false; // nonliteral PowerShell argument
    if (['--list', '--no-color', '--color=never', '--merged', '--no-merged', '--contains', '--no-contains'].includes(arg)) return true;
    if (arg.startsWith('--sort=') || arg.startsWith('--format=')) return true;
    if (op === 'branch' && (/^-[arv]+$/.test(arg) || ['--show-current', '--all', '--remotes'].includes(arg))) return true;
    if (op === 'tag' && arg === '-l') return true;
    if (arg.startsWith('-')) return false;
    return list || ['--merged', '--no-merged', '--contains', '--no-contains'].includes(args[i - 1]);
  });
}

function needsGitTool(op, args) {
  if (!op || ['--version', '-v', '--help', '-h'].includes(op)) return false;
  if (op === 'var') return !['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].includes(args[0]);
  if (['worktree', 'stash'].includes(op)) return args[0] !== 'list';
  if (op === 'branch' || op === 'tag') return !listsRefs(op, args);
  if (op === 'remote') return args.length > 0 && !['-v','--verbose','get-url','show'].includes(args[0]);
  if (op === 'config') {
    const keys = args.filter(a => !['--local', '--global', '--system', '--show-origin', '--show-scope'].includes(a));
    if (keys.length === 1 && /^user\.(name|email)$/i.test(keys[0])) return false;
    return !['--get','--get-all','--list','-l','get','list'].includes(keys[0]);
  }
  return !reads.has(op);
}

async function inspectGitShell(command, signal) {
  if (process.platform !== 'win32' || typeof command !== 'string' || !/\b(?:git|gh)\b/i.test(command)) return;
  const system = join(process.env.SystemRoot, 'System32');
  const pending = run(join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',inspect], {
      cwd: system, windowsHide: true, signal, timeout: 5000, maxBuffer: 512 * 1024,
      env: { SystemRoot: process.env.SystemRoot, PSModulePath: join(system,'WindowsPowerShell','v1.0','Modules') },
    });
  pending.child.stdin.on('error', () => {});
  pending.child.stdin.end(Buffer.from(command).toString('base64'));
  const { stdout } = await pending;
  return stdout.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

// A narrower runner is an execution optimization only. Never approve a command
// here, or infer that a pipeline, output redirect or dynamic script is read-only.
export async function isGitInspection(command, signal) {
  const calls = await inspectGitShell(command, signal);
  if (calls?.length !== 1 || !calls[0].single) return false;
  const { words } = calls[0];
  if (words.some(word => word === '?' || /^--(?:out|ext-diff|exec-path|open-files-in-pager)/.test(word))) return false;
  const [op, ...args] = gitArguments(words);
  return op === '--version' || listsRefs(op, args) || (reads.has(op) && !['help', 'grep'].includes(op));
}

export async function checkGitShell(command, signal) {
  try {
    const calls = await inspectGitShell(command, signal);
    if (!calls) return;
    const decisions = calls.map(classify);
    if (decisions.includes('deny'))
      return { kind: 'deny', reason: 'Use the built-in Git tools for repository changes (search_mcp_tools query @git). Keep read-only checks separate. Never request tokens or retry a rejected operation via shell.' };
    if (decisions.includes('ask'))
      return { kind: 'ask', reason: 'This Git or GitHub command needs separate approval. Local Git approval does not cover Shell commands.' };
  } catch {
    signal?.throwIfAborted();
    return { kind: 'deny', reason: 'Cannot inspect this PowerShell command. Use the built-in Git tools for repository operations.' };
  }
}
