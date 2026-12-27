# Changelog

## 0.1.2

- **Copy output** in a Claude Code session copies only Claude's latest finished response, not the whole session. If CMDora cannot confirm which response is the latest, it copies nothing and says why.
- To do this, CMDora loads a small plugin into Claude sessions in its terminals and saves the latest response for a short time. The [README](README.md#privacy) explains what is stored. To turn it off, use the new setting **Copy output in Claude**.
- **Copy output** no longer copies the unfinished output of other interactive programs.
