# Research input: Remotion + timeline editor + BYOA chat

Source: GrokBot research on X and GitHub that Julian gathered on Dec 20, 2026. It is input, not a spec: verify the claims before relying on them.

## Key findings
- The screenshot post is a single post by @jonson_coder (Dec 17, 2026) that lists 18 repos as a "motion studio" for GPT 6.3 Astra: https://x.com/jonson_coder/status/2133565573309382796
- The closest open-source match is **OpenChatCut** (0xsline/OpenChatCut). It is a chat-driven, local-first editor with a multi-track timeline, a Remotion Player preview and Remotion export, and MCP access for Codex and Claude Code. Its motion-graphic clips store a template, code and editable props.
- **Concat** (jub0t/Concat) is a Rust open-source alternative to CapCut with a built-in MCP server (`concat --mcp`) and JSON-RPC.
- **OpenMotion** (nexu-io/openmotion) is the clearest bring-your-own-agent (BYOA) example. A local agent (over 9 MCP project tools) and the Studio (over local HTTP) edit the same HTML project, with revision checks.
- Dead links in the post:
  - Taste Skill: use `Leonxlnx/taste-skill`.
  - Blender MCP: use `ahujasid/mcp-for-blender`.

## Notable X posts
- @B_serbin: name each Excalidraw storyboard box after its scene, and reuse that name for the matching asset, so a bad render is easy to trace. Use this as a naming convention.
- @allysoncodes: OpenChatCut connects Claude Code and Codex over MCP to a real timeline, so cuts can be finished by hand afterwards.
- @AKhomssi and @JackyPengcnm: OpenMotion recreates a reference video's shots and transitions, and its HTML video stays editable. Installing the skill alone does not connect Studio and MCP.
- @XiaotiaoWang and @NkaNkOMG: through Concat's MCP, an agent created a project, cut 6 shots and exported the result.
- @kv1nsiii: Remotion's official agent skills (`npx remotion skills add`) teach Claude Code Remotion conventions.
- @celestealegre30: HyperFrames can be driven from its Studio, through skills (`npx skills add heygen-com/hyperframes`), or from chat. It needs Node and FFmpeg.
- @SzymonRybus and @TheAIToolPack: OpenCut is being rewritten (with a planned MCP server). Use OpenCut classic today. Remotion is free for teams of up to 3 people.

## Relevant repos (verified Dec 20, 2026)
| Repo | URL | Role | Priority |
|---|---|---|---|
| Remotion | https://github.com/remotion-dev/remotion | React motion graphics, @remotion/player preview, rendering to MP4 (Remotion License: free for teams of 3 or fewer) | Essential |
| Remotion Agent Skills | https://github.com/remotion-dev/skills | Teaches Codex and Claude Code Remotion conventions | Recommended |
| OpenChatCut | https://github.com/0xsline/OpenChatCut | Reference: chat, multi-track timeline, Remotion and MCP; motion clips carry templateId, code and props | Study closely |
| Concat | https://github.com/jub0t/Concat | Model for timeline commands and agent tool names | Reference |
| OpenMotion | https://github.com/nexu-io/openmotion | BYOA/BYOK; agent and Studio edit one project, with revision checks | Reference for BYOA |
| HyperFrames | https://github.com/heygen-com/hyperframes | HTML-to-MP4 renderer built for agents | Optional |
| OpenCut / OpenCut classic | https://github.com/OpenCut-app/OpenCut | CapCut alternative; timeline UI reference | Optional |
| Codex CLI | https://github.com/openai/codex | Local agent running GPT 6.3 Astra | Essential for BYOA |
| Motion Anything | https://github.com/nexu-io/motion-anything | Chat-native motion with a per-component keyframe editor | Optional |
| Video Shotcraft | https://github.com/Vincentwei1021/video-shotcraft | 124 Remotion shot recipes | Optional |
| GSAP, Taste Skill, FFmpeg, Whisper | — | Timing, design taste, media work, captions | Mixed |

The other repos in the post: Excalidraw (MIT), ComfyUI (GPL-3.0), anime.js (MIT), Motion (MIT), Lottie (lottie-web), Three.js (MIT), Blender MCP (GPL-3.0), Postprocessing (Zlib), Tone.js (MIT).

## Architecture blueprint (from the research)
- **One project document.** The timeline UI, the inspector, the built-in chat and external agents all change it through the same validated commands. The agent never hands back a finished MP4: a motion clip is a parametric Remotion component plus a props object, so it behaves like footage.
- **Project JSON:** fps, size, assets, tracks (video, overlay, audio, caption), clips, transitions, markers and a revision number.
- **Motion clip:** a componentId or generated TSX, plus props, plus a propsSchema taken from Zod. The inspector is generated from that schema.
- **Split-safe animation:** `designDurationInFrames` on split pieces, so the second half continues the animation instead of replaying the intro (OpenChatCut).
- **Commands:** addClip, trim, split, move, concatClips, setClipProps, setKeyframe, addTransition. They are validated, immutable and undoable, and each carries the expected revision, so a stale agent edit is rejected (OpenMotion).
- **Concat:** place the selected clips end to end and close the gaps. Clips can be dragged to reorder, with an optional transition at each cut.
- **Preview:** one Remotion Player plays a TimelineComposition in which each clip is a `<Sequence>`, with transforms, keyframes and motion clips from the registry.
- **Keyframes:** clip-local frames, with named or cubic-bezier easing.
- **BYOA adapter:** one AgentAdapter interface:
  - builtin/BYOK through the Vercel AI SDK, OpenAI-compatible (this includes a self-hosted OpenAI-compatible proxy);
  - local CLIs (Codex CLI `codex exec --json`, Claude Code `claude -p --output-format stream-json`) started with the editor's MCP config;
  - an MCP server;
  - a custom HTTP agent.
- **Proposals:** agent edits arrive as commands plus a rationale. The user previews, then applies, adjusts or rejects them.
- **Agent self-check:** a `frame_preview` tool returns a rendered still (like Concat's preview_frame).
- **Export:** Remotion renderMedia to MP4 or WebM, with progress events. FFmpeg handles audio and formats. SRT captions are optional.
- **Tool vocabulary** (from Concat): timeline_read, clip_add, clips_add_sequence, clip_trim, clips_split, clips_move, keyframe_set, title_add, edit_apply, edit_undo, preview_frame, export_start.

## Master prompt (GrokBot draft)
Stack: React 19, TypeScript, Vite, Zustand; remotion, @remotion/player, @remotion/bundler, @remotion/renderer, @remotion/transitions, zod, @remotion/zod-types; Node and TypeScript (Fastify) with WebSocket; FFmpeg; Vercel AI SDK; MCP SDK; child_process adapters. Projects persist under ~/.motion-studio/projects/<id>/.

Milestones:
1. Monorepo (apps/web, apps/server, packages/core with the Zod model, commands and tests).
2. Timeline and Player for media clips: import, place, move, trim, split, concat, undo/redo, save/load.
3. Motion component registry, 5 built-ins with Zod schemas, motion clips on overlay tracks, auto inspector.
4. Generated motion components: runtime TSX compile, schema derivation, split-safe designDuration.
5. Keyframes, transitions, markers, shortcuts.
6. BYOA: adapter interface, built-in AI SDK agent, MCP server, Codex CLI and Claude Code adapters, proposals UI.
7. Export with progress, plus the frame_preview self-check tool.
8. Polish and README.

Acceptance tests:
- A chat request for a 3-scene intro puts three motion clips on the timeline, in order.
- Changing the title clip's text and colour in the inspector updates the preview without a new prompt.
- Generated clips can be trimmed, split, moved and concatenated like footage, and a split title keeps animating continuously.
- Undo and redo work for both manual and agent edits.
- Switching from the built-in agent to Codex CLI (or a mock CLI) edits the same project.
- Export produces an MP4 that matches the preview.
- A stale agent proposal (older revision) is rejected with a clear message.

Note: GrokBot's draft says the agent "never edits player source directly; it emits commands." Generated TSX runs at runtime, so sandboxing it is an open design question.
