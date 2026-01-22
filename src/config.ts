/**
 * Claudia CLI Configuration
 */

// Production TTS server URL (deployed on Render)
export const TTS_SERVER_URL = process.env.CLAUDIA_SERVER || 'https://api.claudia.bot';

// Local server ports
export const HTTP_PORT = parseInt(process.env.CLAUDIA_HTTP_PORT || '3457', 10);
export const WS_PORT = parseInt(process.env.CLAUDIA_WS_PORT || '3458', 10);

// Avatar window size
export const WINDOW_WIDTH = 300;
export const WINDOW_HEIGHT = 350;

// CLI branding
export const BANNER = `
\x1b[36m  ____ _                 _ _
 / ___| | __ _ _   _  __| (_) __ _
| |   | |/ _\` | | | |/ _\` | |/ _\` |
| |___| | (_| | |_| | (_| | | (_| |
 \\____|_|\\__,_|\\__,_|\\__,_|_|\\__,_|
\x1b[0m`;
