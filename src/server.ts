/**
 * Claudia Local Servers
 * - HTTP server: serves the avatar window HTML and assets
 * - WebSocket server: relays messages between browser and Claude PTY
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { HTTP_PORT, WS_PORT, TTS_SERVER_URL } from './config';

// Global state
let browserSocket: WebSocket | null = null;
let voiceInputCallback: ((text: string) => void) | null = null;
let loggingEnabled = true;

/**
 * Suppress logging (call after Claude starts to avoid TUI glitches)
 */
export function suppressLogging(): void {
  loggingEnabled = false;
}

/**
 * Log message only if logging is enabled
 */
function log(message: string): void {
  if (loggingEnabled) {
    console.log(message);
  }
}

// MIME types for static files
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

/**
 * Get the assets directory path
 */
function getAssetsDir(): string {
  // Check if running from dist or src
  const distAssets = path.join(__dirname, '..', 'assets');
  const srcAssets = path.join(__dirname, '..', '..', 'assets');

  if (fs.existsSync(distAssets)) return distAssets;
  if (fs.existsSync(srcAssets)) return srcAssets;

  // Fall back to parent directory
  return path.join(__dirname, '..');
}

/**
 * Start HTTP server for serving static files
 */
export function startHTTPServer(): http.Server {
  const assetsDir = getAssetsDir();

  const server = http.createServer((req, res) => {
    // Handle CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    // Handle POST to /relay (from TTS hook)
    if (req.method === 'POST' && req.url === '/relay') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        try {
          const data = JSON.parse(body);
          if (data.text && browserSocket?.readyState === WebSocket.OPEN) {
            browserSocket.send(JSON.stringify({
              type: 'claude_response',
              text: data.text
            }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } catch {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
      return;
    }

    // Serve static files
    let filePath = req.url === '/' ? '/cli-window.html' : req.url || '/cli-window.html';

    // Remove query string
    filePath = filePath.split('?')[0];

    // Prevent path traversal
    if (filePath.includes('..')) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    // Try assets directory first
    let fullPath = path.join(assetsDir, filePath);

    if (!fs.existsSync(fullPath)) {
      // Try parent directory as fallback
      fullPath = path.join(__dirname, '..', '..', filePath);
    }

    if (!fs.existsSync(fullPath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(fullPath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    try {
      const content = fs.readFileSync(fullPath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache'
      });
      res.end(content);
    } catch {
      res.writeHead(500);
      res.end('Error reading file');
    }
  });

  server.listen(HTTP_PORT, () => {
    log(`[Claudia] HTTP server: http://localhost:${HTTP_PORT}`);
  });

  return server;
}

/**
 * Start WebSocket server for browser relay
 */
export function startWebSocketServer(onVoiceInput: (text: string) => void): WebSocketServer {
  voiceInputCallback = onVoiceInput;

  const wss = new WebSocketServer({ port: WS_PORT });

  wss.on('connection', (ws) => {
    log('[Claudia] Browser connected');
    browserSocket = ws;

    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());

        if (message.type === 'voice_input' && message.text) {
          log(`[Claudia] Voice: "${message.text.substring(0, 50)}..."`);
          voiceInputCallback?.(message.text);
        }
      } catch {
        // Ignore parse errors
      }
    });

    ws.on('close', () => {
      log('[Claudia] Browser disconnected');
      if (browserSocket === ws) {
        browserSocket = null;
      }
    });

    ws.on('error', () => {
      // Ignore errors
    });
  });

  log(`[Claudia] WebSocket server: ws://localhost:${WS_PORT}`);

  return wss;
}

/**
 * Get the URL for the avatar window
 */
export function getAvatarWindowURL(): string {
  return `http://localhost:${HTTP_PORT}/cli-window.html?port=${WS_PORT}&server=${encodeURIComponent(TTS_SERVER_URL)}`;
}
