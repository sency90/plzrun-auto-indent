# plzrun-auto-indent

C/C++ 코드 자동정렬 환경을 **어느 PC(macOS / Linux / WSL Ubuntu)에서도, 외부 네트워크 없이** 한 번에 세팅하는 설치기.

> astyle 을 패키지매니저(apt/brew)·네트워크 없이 **repo 동봉 소스에서 g++ 로 직접 빌드**하므로 회사 air-gapped 환경에서도 동작합니다.

## 설치 / 제거

```bash
cd ~/github/plzrun-auto-indent
bash install.sh      # 설치
bash uninstall.sh    # 완전 제거 (만든 것만 정확히 되돌림)
```

설치 후:
- **터미널 vim**: 새로 켜고 `gg=G` → astyle 규칙으로 정렬. 일부만 `V`로 골라 `=`(또는 `==`, `=i{`) 해도 바깥 블록 깊이에 맞게 정렬
- **VSCode**: `Reload Window` 후 `gg=G`(VSCodeVim) 또는 Format Document
- **C/C++ 전처리 조건문**: VSCodeVim Normal 모드에서 `#if`부터 `#endif`까지 `%`로 이동

## 요구사항 (install.sh 가 먼저 검사, 미충족 시 아무것도 안 건드리고 중단)

| 도구 | 최소 | 비고 |
|---|---|---|
| `g++` | **8+** (또는 clang 7+) | astyle 3.6.16 = C++17/`std::filesystem`. 빌드 실패 시 설치 중단 |
| `python3` | **3.6+** | VSCode settings.json 병합용 |
| `code` (선택) | — | 있으면 VSCode 확장 자동 설치 |

검사 흐름: **요구사항 검사 → astyle 임시 빌드 성공 → 그 다음에야 실제 설치**. 어느 한 단계라도 실패하면 시스템을 전혀 변경하지 않고 멈춥니다.

## install.sh 가 하는 일

1. **astyle 빌드** — `vendor/astyle-3.6.16/src/*.cpp` 를 `g++ -std=c++17` 로 컴파일 → `~/.local/bin/astyle` (Linux 구버전은 `-lstdc++fs` 자동 폴백)
2. **`~/.astylerc`** 배치 — 정렬 규칙 단일 소스 (`astylerc` 복사)
3. **`~/.vimrc`** 패치 — c/cpp 의 `=` 연산자를 astyle 로(마커 블록, 재실행 시 경로 갱신) + Makefile/Go `noexpandtab`
   - 홈 아래 경로는 `$HOME . '/.local/bin/astyle'` 처럼 적는다. `~/.vimrc` 를 다른 기기로 가져가도 그 기기의 홈으로 풀린다
   - `~/.local/share/plzrun-auto-indent/` 에 `plzrun-reindent.vim`·`plzrun_reindent.py` 설치. `=`·`==`·visual `=` 를 받아 **버퍼 전체**를 astyle 에 넘기고 고른 범위만 바꾼다 → `V=` 해도 0열에 붙지 않음, 범위 밖 줄은 그대로, `gg=G` 결과는 예전과 바이트 단위로 같음
   - 도우미 파일이 없으면 예전처럼 `equalprg=<astyle>` 만 건다
4. **VSCode 전역 settings.json 병합** (기존 설정 보존) — astyle 포매터 등록 + cpp/c 기본 포매터 + `editor.autoIndent: "keep"`(**전역/모든 언어**: `{` 사이 Enter 시 자동 펼침 없이 개행 1개, vim 손버릇 호환) + Makefile/Go 탭 + `*.mak`/`*.mk`/`GNUmakefile` 인식. macOS / Linux / Remote-WSL 경로 자동 판별.
   - 포매터 명령은 `"$HOME/.local/bin/astyle"` 로 적는다(절대 경로 아님). 설정이 리눅스(`/home/<이름>`)에서 맥(`/Users/<이름>`)으로 넘어가도 `gg=G` 가 그대로 돈다. 옛 판이 넣은 절대 경로 값은 `install.sh` 를 다시 돌리면 새 값으로 바뀐다
   - `[cpp]`/`[c]` 는 덮어쓰지 않고 우리 키만 병합. `editor.autoIndent` 같은 **전역 공통키는 원래값을 `~/.config/plzrun-auto-indent/orig-settings.json` 에 백업** → uninstall 시 원래값으로 **완벽 복원**(원래 없었으면 제거)
   - **VSCodeVim `o`/`O` 리맵** 추가(`vim.normalModeKeyBindingsNonRecursive`): native `o`(줄 열기+입력모드) 후 **`plzrun.fixIndent`(전용 확장)** 로 브래킷 깊이 기반 들여쓰기. `autoIndent:keep`라 `{` 사이 Enter는 1줄이면서도 `ko` 손버릇에서 커서가 항상 블록에 맞는 들여쓰기로 감(**빈 줄 위가 빈 줄이어도 정확** — reindent의 0열 문제 해결). 배열엔 **우리 2개 항목만 append**(사용자 다른 리맵 보존), uninstall 시 **우리 항목만 제거**
5. **[macOS 한정] VSCode keybindings 병합** — `Option+←/→` → 커서 위치 히스토리 뒤로/앞으로(`navigateBack/Forward`, Windows의 `Alt+←/→`와 동일). 기존 바인딩 보존 + 우리 2개 항목만 append, uninstall 시 그 2개만 제거. 부작용: 에디터의 Option+←/→ 기본 '단어 단위 이동'이 덮임(Cmd+←/→, vim `b`/`w`는 그대로)
6. **VSCode 확장 자동 설치** — `jkillian.custom-local-formatters` (astyle 포매터 다리)
7. **전용 확장 `plzrun-vim-indent` 빌드+설치** — `vscode-extension/` 소스를 즉석에서 `.vsix`(zip)로 만들어 `code --install-extension`. 명령 2개: `plzrun.fixIndent`(o/O 줄 들여쓰기), `plzrun.reindentSelection`(visual `=` 선택영역 재들여쓰기 — 바깥 맥락 유지). 둘 다 파일 처음부터 미닫힌 `{` 개수로 블록 깊이 계산(`}` 시작 줄은 −1). VSCode 전용(Visual Studio 아님). 같은 확장이 전처리 지시문에서 `%` 이동도 지원한다.

## uninstall.sh 가 되돌리는 것

- `~/.local/bin/astyle` (우리가 빌드한 Artistic Style 인지 확인 후)
- `~/.astylerc` (우리 마커 헤더 있을 때만)
- `~/.vimrc` 의 `plzrun-auto-indent` 마커 블록 + `~/.local/share/plzrun-auto-indent/` (vim 범위 `=` 도우미)
- VSCode settings.json 에서 **우리가 넣은 키만** (사용자 다른 설정 보존)
- (macOS) keybindings.json 의 Option+←/→ 히스토리 항목 2개 (exact match 만 제거)
- VSCode 확장 `jkillian.custom-local-formatters`

## 정렬 규칙 (astylerc)

| 항목 | 동작 |
|---|---|
| 여는 중괄호 | 같은 줄 + 공백 한 칸 (`if(x) {`) |
| else/catch | 앞에서 개행 |
| 들여쓰기 | 스페이스 4칸 (탭→스페이스 변환) |
| `if (`/`for (`/`while (` | → `if(` 강제 |
| namespace 내부 | 들여쓰기 |
| goto 라벨 | 0열(맨 왼쪽), `BRK:;` 한 줄 유지 |
| 한 줄 함수/블록 | 보존 |
| 연산자(`=` `+` `-`) 공백 | **건드리지 않음** (사용자 자유) |

규칙 변경: `astylerc` 수정 후 `install.sh` 재실행.

## 동작 원리

정렬은 전부 `astyle` + `~/.astylerc` 가 수행. VSCode·터미널 vim 의 `gg=G` 는 같은 astyle 을 호출하는 "방아쇠"라 **두 환경 결과가 동일**.

## 구성

```
plzrun-auto-indent/
├── install.sh
├── uninstall.sh
├── astylerc
├── README.md
├── LICENSE
└── vendor/astyle-3.6.16/   # astyle 소스 (MIT), g++로 빌드됨
```

## 라이선스

이 프로젝트는 **MIT License** (루트 `LICENSE`).

번들된 third-party:
- **Artistic Style (astyle)** — MIT License, (c) The Artistic Style Authors.
  소스: `vendor/astyle-3.6.16/`, 라이선스 전문: `vendor/astyle-3.6.16/LICENSE.md`,
  홈: https://astyle.sourceforge.net/

## VSCodeVim 전처리 조건문 이동

C/C++ 파일의 Normal 모드에서 지시문 이름 위나 앞에 커서를 두고 `%`를 누른다.
`#if`, `#ifdef`, `#ifndef`에서 같은 묶음의 다음 `#elif`, `#else`, `#endif`로 이동한다.
`#endif`에서는 여는 지시문으로 돌아가며, 중첩된 다른 묶음은 건너뛴다.

기존 괄호 이동, `50%` 같은 줄 이동, 사용자 리맵에는 설정을 추가하거나 덮어쓰지 않는다.
VSCodeVim 1.33.1에서 확인했다. 두 확장이 같은 곳에서 실행될 때만 전처리기 이동이 추가된다.
VSCodeVim 버전이 바뀌어 내부 연결을 쓸 수 없으면 원래 `%` 동작을 유지한다.
