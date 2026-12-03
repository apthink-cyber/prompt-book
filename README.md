# 나만의 프롬프트 북

업무용 AI 프롬프트를 검색하고 **1클릭으로 복사**하는 개인용 정적 웹페이지입니다.
로그인 없이 URL만 열면 PC·스마트폰 어디서나 같은 화면을 쓸 수 있습니다.

- 배포 주소: https://apthink-cyber.github.io/prompt-book/
- 구조: `index.html` (화면 + 스타일) · `app.js` (동작) · `prompts.json` (기본 프롬프트 데이터)

## 기능

- 제목·내용·태그 **즉시 검색**, 카테고리 탭 필터
- 카드마다 **복사** 버튼 → 클립보드 복사 후 `복사됨 ✓` 표시
- 프롬프트 안 `[대괄호]` 변수를 **자동 인식** → 카드에서 값을 채우면 채운 상태로 복사됨
- **새 프롬프트 추가 / 수정 / 삭제(기본 항목은 숨기기)** — 이 브라우저(localStorage)에 저장
- **JSON 내보내기 / 가져오기** (병합 또는 전체 교체)
- 다크·라이트 모드, PC 2~3열 / 모바일 1열 반응형

## 기기 간 동기화 (GitHub 비공개 저장소)

상단 **동기화** 버튼에서 GitHub Fine-grained 토큰을 한 번 넣으면, 추가·수정·숨긴 내용이
`apthink-cyber/my-sync-data`(Private) 의 `prompt-book/state.json` 에 자동으로 저장되고
PC·휴대폰이 같은 목록을 쓴다. 토큰은 브라우저(localStorage, 키 `apthink:gh_sync_v1`)에만 남고,
같은 주소를 쓰는 빠른 메모 앱과 설정을 공유한다. 토큰이 없거나 네트워크가 막혀도 로컬 저장만으로 동작한다.

- 토큰 발급: https://github.com/settings/personal-access-tokens/new → Repository access 에서 `my-sync-data` 하나 선택 → Contents: Read and write
- **한 번에 연결(원클릭)**: `https://apthink-cyber.github.io/quick-memo/#sync=<토큰>` 처럼 주소 끝에 `#sync=토큰`을 붙인 링크를 열면 토큰이 저장되고, 주소창의 `#sync=...`는 즉시 지워지며 바로 동기화됩니다. 같은 주소를 쓰는 빠른 메모·프롬프트 북이 **함께 연결**되므로 기기마다 한 번만 열면 됩니다.
- 코드에는 토큰 값을 넣지 않습니다. `sync.js`는 주소의 해시에서 읽은 값만 쓰고, 해시는 `history.replaceState`로 바로 지웁니다.
- 병합 규칙: 항목별 `updatedAt` 이 최신인 쪽, 삭제는 툼스톤으로 전파
- 파일: `index.html`·`app.js`·`sync.js`(동기화 엔진)·`prompts.json`

## 데이터 구조

`prompts.json`

```json
{
  "version": 1,
  "updated": "2026-12-03",
  "categories": ["비즈니스 메일", "문서·계약 검토"],
  "prompts": [
    {
      "id": "mail-draft",
      "title": "영문 비즈니스 메일 작성",
      "category": "비즈니스 메일",
      "tags": ["영문", "이메일"],
      "description": "한 줄 설명",
      "content": "프롬프트 본문 ... [변수] ..."
    }
  ]
}
```

`id`를 유지하면 수정 내용이 같은 항목으로 이어집니다. 새 항목은 `id`를 새로 주거나 생략해도 됩니다.

## 프롬프트 영구 동기화 방법

1. 브라우저에서 `데이터` → **JSON 복사(또는 파일 저장)**
2. 채팅으로 붙여넣고 "이걸 prompts.json에 반영해줘"라고 요청
3. 커밋이 올라가면 새로고침만 해도 PC·폰 모두 같은 목록

로컬에서 수정한 내용은 그 브라우저에만 남으므로, 다른 기기와 맞추려면 위 방식으로 `prompts.json`에 반영합니다.

## 보안 주의

이 저장소는 **공개(public)** 입니다. 회사명, 거래처명, 프로젝트·호선명, 실제 단가, 개인정보 등
사내 기밀은 절대 넣지 마세요. 모든 예시는 `[상대방/회사]`, `[핵심 요청]` 같은 플레이스홀더로 작성합니다.
