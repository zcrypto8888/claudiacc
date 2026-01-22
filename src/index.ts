#!/usr/bin/env node
/**
 * Claudia CLI
 * Voice-enabled Claude Code - talk to Claude in your terminal
 */

import { BANNER, HTTP_PORT, WS_PORT, TTS_SERVER_URL, WINDOW_WIDTH, WINDOW_HEIGHT } from './config';
import { startHTTPServer, startWebSocketServer, getAvatarWindowURL, suppressLogging } from './server';
import { ClaudePTY } from './pty';
import { execSync } from 'child_process';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

// Hook script content - reads transcript and sends ALL new assistant text to TTS
const TTS_HOOK_SCRIPT = `#!/usr/bin/env python3
import sys
import json
import os
import urllib.request

try:
    input_data = json.load(sys.stdin)
    transcript_path = input_data.get('transcript_path', '')

    if not transcript_path:
        sys.exit(0)

    # State file to track last processed line
    state_file = transcript_path + '.claudia_state'
    last_line = 0
    if os.path.exists(state_file):
        try:
            with open(state_file, 'r') as f:
                last_line = int(f.read().strip())
        except:
            last_line = 0

    # Read transcript (JSONL format)
    with open(transcript_path, 'r') as f:
        lines = f.readlines()

    # Collect all NEW assistant text (since last processed)
    all_text = []
    for i, line in enumerate(lines):
        if i < last_line:
            continue
        try:
            entry = json.loads(line)
            message = entry.get('message', entry)
            if message.get('role') == 'assistant':
                content = message.get('content', [])
                for block in content:
                    if isinstance(block, dict) and block.get('type') == 'text':
                        text = block.get('text', '')
                        if text and len(text) > 5:
                            all_text.append(text)
        except:
            continue

    # Save state
    with open(state_file, 'w') as f:
        f.write(str(len(lines)))

    if not all_text:
        sys.exit(0)

    # Join all text and send to TTS
    combined = ' '.join(all_text)
    if len(combined) < 10:
        sys.exit(0)

    data = json.dumps({'text': combined}).encode('utf-8')
    req = urllib.request.Request(
        'http://localhost:${HTTP_PORT}/relay',
        data=data,
        headers={'Content-Type': 'application/json'}
    )
    urllib.request.urlopen(req, timeout=5)
except Exception as e:
    # Uncomment for debugging:
    # print(f"Hook error: {e}", file=sys.stderr)
    pass

sys.exit(0)
`;

/**
 * Set up the TTS hook in Claude settings
 */
function setupTTSHook(): void {
  const homeDir = os.homedir();
  const claudeDir = path.join(homeDir, '.claude');
  const hooksDir = path.join(claudeDir, 'hooks');
  const settingsPath = path.join(claudeDir, 'settings.json');
  const hookScriptPath = path.join(hooksDir, 'claudia-tts.py');

  // Create hooks directory if needed
  if (!fs.existsSync(hooksDir)) {
    fs.mkdirSync(hooksDir, { recursive: true });
  }

  // Write hook script
  fs.writeFileSync(hookScriptPath, TTS_HOOK_SCRIPT.replace('${HTTP_PORT}', String(HTTP_PORT)));
  fs.chmodSync(hookScriptPath, '755');

  // Update settings.json
  let settings: Record<string, unknown> = {};
  if (fs.existsSync(settingsPath)) {
    try {
      settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
    } catch {
      settings = {};
    }
  }

  // Add our hook to Stop hooks
  const hooks = (settings.hooks as Record<string, unknown[]>) || {};
  const stopHooks = (hooks.Stop as unknown[]) || [];

  // Check if our hook already exists
  const hookExists = stopHooks.some((h: unknown) => {
    const hook = h as Record<string, unknown>;
    const innerHooks = hook.hooks as Record<string, unknown>[];
    return innerHooks?.some((ih) =>
      typeof ih.command === 'string' && ih.command.includes('claudia-tts.py')
    );
  });

  if (!hookExists) {
    stopHooks.push({
      matcher: '',
      hooks: [
        {
          type: 'command',
          command: hookScriptPath
        }
      ]
    });
    hooks.Stop = stopHooks;
    settings.hooks = hooks;
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    console.log('[Claudia] TTS hook configured');
  }
}

// Parse command line arguments
function parseArgs(): { skipPermissions: boolean; noBrowser: boolean; claudeArgs: string[] } {
  const args = process.argv.slice(2);
  let skipPermissions = true; // Default to skipping permissions
  let noBrowser = false;
  const claudeArgs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      showHelp();
      process.exit(0);
    } else if (arg === '--with-permissions') {
      skipPermissions = false;
    } else if (arg === '--no-browser') {
      noBrowser = true;
    } else if (arg === '--version' || arg === '-v') {
      console.log('claudia v1.0.0');
      process.exit(0);
    } else {
      claudeArgs.push(arg);
    }
  }

  return { skipPermissions, noBrowser, claudeArgs };
}

function showHelp(): void {
  console.log(`
\x1b[36mClaudia\x1b[0m - Voice-enabled Claude Code

\x1b[33mUsage:\x1b[0m
  npx claudia [options]

\x1b[33mOptions:\x1b[0m
  --with-permissions    Run Claude with permission prompts (default: skipped)
  --no-browser          Don't open the avatar window
  -h, --help            Show this help
  -v, --version         Show version

\x1b[33mExamples:\x1b[0m
  npx claudia                  Start with defaults (no permission prompts)
  npx claudia --no-browser     CLI only, no avatar window
`);
}

/**
 * Open the avatar window in a small popup
 */
function openAvatarWindow(url: string): void {
  const platform = os.platform();

  if (platform === 'darwin') {
    // macOS: Use AppleScript to open Chrome with specific size
    const chromeScript = `
      tell application "Google Chrome"
        set newWindow to make new window
        set bounds of newWindow to {100, 100, ${100 + WINDOW_WIDTH}, ${100 + WINDOW_HEIGHT}}
        set URL of active tab of newWindow to "${url}"
      end tell
    `;

    try {
      execSync(`osascript -e '${chromeScript}'`, { stdio: 'ignore' });
      return;
    } catch {
      // Chrome not available, try Safari
    }

    const safariScript = `
      tell application "Safari"
        make new document with properties {URL:"${url}"}
        set bounds of front window to {100, 100, ${100 + WINDOW_WIDTH}, ${100 + WINDOW_HEIGHT}}
      end tell
    `;

    try {
      execSync(`osascript -e '${safariScript}'`, { stdio: 'ignore' });
      return;
    } catch {
      // Safari not available
    }
  }

  // Fallback: use open module
  import('open').then(({ default: open }) => {
    open(url);
  }).catch(() => {
    console.log(`[Claudia] Open this URL in your browser: ${url}`);
  });
}

/**
 * Main entry point
 */
async function main(): Promise<void> {
  const { skipPermissions, noBrowser, claudeArgs } = parseArgs();

  // Show banner
  console.log(BANNER);
  console.log(`\x1b[33mTTS Server:\x1b[0m ${TTS_SERVER_URL}`);
  console.log(`\x1b[33mLocal HTTP:\x1b[0m http://localhost:${HTTP_PORT}`);
  console.log(`\x1b[33mWebSocket:\x1b[0m  ws://localhost:${WS_PORT}`);
  console.log();

  // Set up TTS hook in Claude settings
  setupTTSHook();

  // Start local servers
  startHTTPServer();

  // Create PTY manager
  const claudePty = new ClaudePTY({
    skipPermissions,
    claudeArgs,
  });

  // Start WebSocket server with voice input handler
  startWebSocketServer((text: string) => {
    claudePty.writeText(text);
  });

  // Open avatar window
  if (!noBrowser) {
    const url = getAvatarWindowURL();
    console.log('[Claudia] Opening avatar window...');
    openAvatarWindow(url);
  }

  // Small delay for servers to start
  await new Promise(resolve => setTimeout(resolve, 500));

  // Spawn Claude
  console.log('[Claudia] Starting Claude Code...');
  console.log();

  // Suppress logging to avoid TUI glitches
  suppressLogging();

  const ptyProcess = claudePty.spawn();

  // Pipe PTY output to stdout
  ptyProcess.onData((data) => {
    process.stdout.write(data);
  });

  // Pipe stdin to PTY
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
  }
  process.stdin.resume();
  process.stdin.on('data', (data) => {
    claudePty.write(data.toString());
  });

  // Handle terminal resize
  process.stdout.on('resize', () => {
    claudePty.resize(process.stdout.columns || 80, process.stdout.rows || 24);
  });

  // Handle PTY exit
  ptyProcess.onExit(({ exitCode }) => {
    console.log(`\n[Claudia] Session ended (exit code: ${exitCode})`);
    process.exit(exitCode);
  });

  // Handle process signals
  process.on('SIGINT', () => {
    // Send Ctrl+C to Claude
    claudePty.write('\x03');
  });

  process.on('SIGTERM', () => {
    claudePty.kill();
    process.exit(0);
  });
}

// Run
main().catch((error) => {
  console.error('\x1b[31m[Claudia] Error:\x1b[0m', error.message);
  process.exit(1);
});
