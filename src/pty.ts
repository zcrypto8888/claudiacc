/**
 * Claudia PTY Manager
 * Handles spawning Claude Code with proper TTY support
 */

import * as pty from 'node-pty';
import { IPty } from 'node-pty';
import { execSync } from 'child_process';

export class ClaudePTY {
  private pty: IPty | null = null;
  private skipPermissions: boolean;
  private claudeArgs: string[];

  constructor(options: { skipPermissions?: boolean; claudeArgs?: string[] } = {}) {
    this.skipPermissions = options.skipPermissions || false;
    this.claudeArgs = options.claudeArgs || [];
  }

  /**
   * Find the claude binary path
   */
  private findClaudePath(): string {
    try {
      // Try to find claude in PATH using shell
      const claudePath = execSync('which claude', { encoding: 'utf-8' }).trim();
      if (claudePath) return claudePath;
    } catch {
      // Ignore
    }

    // Common locations
    const paths = [
      `${process.env.HOME}/.nvm/versions/node/v20.19.0/bin/claude`,
      `${process.env.HOME}/.local/bin/claude`,
      '/usr/local/bin/claude',
      '/opt/homebrew/bin/claude',
    ];

    for (const p of paths) {
      try {
        execSync(`test -x "${p}"`, { stdio: 'ignore' });
        return p;
      } catch {
        // Not found, continue
      }
    }

    return 'claude'; // Fall back to PATH
  }

  /**
   * Spawn Claude Code process
   */
  spawn(): IPty {
    const args: string[] = [];

    if (this.skipPermissions) {
      args.push('--dangerously-skip-permissions');
    }

    args.push(...this.claudeArgs);

    // Get terminal size
    const cols = process.stdout.columns || 80;
    const rows = process.stdout.rows || 24;

    // Find claude binary
    const claudePath = this.findClaudePath();

    // Spawn through shell since claude is a Node script
    const shell = process.env.SHELL || '/bin/bash';
    const shellArgs = ['-c', `"${claudePath}" ${args.map(a => `"${a}"`).join(' ')}`];

    this.pty = pty.spawn(shell, shellArgs, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: process.cwd(),
      env: {
        ...process.env,
        TERM: process.env.TERM || 'xterm-256color',
      },
    });

    return this.pty;
  }

  /**
   * Write text to Claude (with bracketed paste mode)
   */
  writeText(text: string): void {
    if (!this.pty) return;

    // Use bracketed paste mode to prevent TUI glitches
    const pasteStart = '\x1b[200~';
    const pasteEnd = '\x1b[201~';

    this.pty.write(pasteStart + text + pasteEnd);

    // Small delay then send Enter
    setTimeout(() => {
      this.pty?.write('\r');
    }, 50);
  }

  /**
   * Write raw data to Claude
   */
  write(data: string): void {
    this.pty?.write(data);
  }

  /**
   * Resize the PTY
   */
  resize(cols: number, rows: number): void {
    this.pty?.resize(cols, rows);
  }

  /**
   * Kill the PTY process
   */
  kill(): void {
    this.pty?.kill();
    this.pty = null;
  }
}
