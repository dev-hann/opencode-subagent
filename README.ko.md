# OpenCode Subagent (OpenClaw 플러그인)

[English](README.md)

OpenClaw 에이전트가 OpenCode를 하위 에이전트(subagent)로 써서 코드 작업을 맡기게 해주는 OpenClaw 플러그인이에요.

- **기본 거부 에이전트:** 허용한 것(프로젝트 안 읽기·수정, 테스트·git 명령, 지정한 MCP)만 되고 나머지는 전부 거절돼요.
- **워크트리 격리:** 매 실행마다 git 브랜치 워크트리를 만들어 그 안에서만 작업해요.
- **멈추고 물어보기:** 판단이 필요하면 `QUESTION:`, 막히면 `BLOCKED:`, 끝나면 `DONE:` 으로 돌아와요. OpenClaw가 이걸 받아 선택지로 전달하고 같은 세션을 이어가요.

> 상태: v0.1 실험 버전. OpenCode v2.6.4, OpenClaw 2026.12.15에서 검증했어요.

## 구성

| 것 | 위치 |
|---|---|
| 스킬 (절차와 브리프 템플릿) | `skills/opencode-subagent/SKILL.md` |
| CLI | `skills/opencode-subagent/bin/opencode-subagent.mjs` |
| OpenCode 에이전트 원본 | `skills/opencode-subagent/lib/agent.mjs` (`install` 이 렌더링) |
| 실행 로그 파서 | `skills/opencode-subagent/lib/parse.mjs` |
| 테스트 | `skills/opencode-subagent/test/` |

## 설치와 사용

```bash
openclaw plugins install @dev-hann/opencode-subagent
node ~/.openclaw/extensions/opencode-subagent/skills/opencode-subagent/bin/opencode-subagent.mjs doctor
node ~/.openclaw/extensions/opencode-subagent/skills/opencode-subagent/bin/opencode-subagent.mjs install
```

`install` 은 `~/.config/opencode/agents/openclaw-subagent.md` 를 만들어요. OpenCode는 그 위치에서만 에이전트를 읽어서 설치된 파일이 실제로 쓰이는 거고, 이 플러그인이 그 원본이에요.

명령: `doctor`, `install`, `start`, `status`, `continue`, `cleanup`, `agent-file`. 종료 코드: 0 완료, 10 질문, 20 차단, 21 시간 초과, 2 미완료.

실행 흐름:

```bash
CLI=~/.openclaw/extensions/opencode-subagent/skills/opencode-subagent/bin/opencode-subagent.mjs
node $CLI start --repo ~/src/app --branch fix/empty-title --title "Fix empty title" --brief brief.md
node $CLI continue --run <runDir> --message "A"
node $CLI cleanup --run <runDir> --remove-worktree --delete-branch --delete-session
```

브리프 템플릿과 전체 절차는 패키지 안의 스킬에 있어요. OpenClaw는 `start` 와 `continue` 를 백그라운드 명령으로 돌리고, 프로세스가 끝나면 파싱된 결과와 함께 대화가 깨어나요.

## 개발

```bash
npm test          # node --test
```

의존성 없음. Node 20 이상. OpenCode 2.x 이상이 필요해요.

## 기본 내장 `coding-agent` 스킬과의 차이

OpenClaw에는 `coding-agent`라는 내장 스킬이 있어요. Codex, Claude Code, OpenCode를 백그라운드 워커로 띄우는 절차를 다루고, OpenCode는 `opencode run`을 기본 에이전트로 실행해요.

이 플러그인은 세 가지가 달라요.

| | 내장 `coding-agent` | `opencode-subagent` |
|---|---|---|
| 권한 | OpenCode 기본 정책 (전부 허용) | 전용 에이전트가 기본 거부, 허용 목록만 통과 |
| 결과 전달 | 워커가 `openclaw message send`로 직접 알림 | `QUESTION:` / `BLOCKED:` / `DONE:` 을 파싱해서 종료 코드와 JSON으로 반환 |
| 기록 | 별도 없음 | 실행마다 로그·세션 기록·정리 명령 |

워커를 직접 조종하며 지켜보고 싶을 때는 내장 스킬이 맞고, 권한 범위를 두고 맡기고 싶을 때는 이 플러그인이 맞아요.

## 한계

- 셸 허용 목록 안의 `node`, `python3`, `npm run`, `make` 은 프로젝트 코드를 호스트 사용자 권한으로 실행해요. 규칙은 사고 방지용이고 샌드박스가 아니에요.
- `opencode_worktree_remove` 는 워크트리 안에서 권한 규칙 밖으로 남아요. 브리프로 금지하고 실행 뒤 확인해요.
- 아직 네이티브 도구나 게이트웨이 훅은 없어요. 실행은 OpenClaw의 백그라운드 `exec` 를 써요.

## 라이선스

MIT
