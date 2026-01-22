# Claudia

Voice-enabled Claude Code - talk to Claude in your terminal with an animated avatar.

## Requirements

- Node.js 18+
- [Claude Code](https://claude.ai/code) installed (`npm install -g @anthropic-ai/claude-code`)
- Google Chrome or Safari (for avatar window)
- Microphone access

## Usage

```bash
npx claudiacc
```

This will:
1. Start Claude Code with voice input enabled
2. Open a small avatar window in your browser
3. Click "Start" in the avatar window to begin speaking

## Options

```
--with-permissions    Run Claude with permission prompts (default: skipped)
--no-browser          Don't open the avatar window
-h, --help            Show help
-v, --version         Show version
```

## How it works

- **Speech-to-Text**: Uses Web Speech API (browser-native, instant)
- **Text-to-Speech**: Uses ElevenLabs API via hosted server
- **Avatar**: Animated MP4 that syncs with speech

## License

MIT
