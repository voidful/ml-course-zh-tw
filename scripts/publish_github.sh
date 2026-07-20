#!/usr/bin/env bash
set -euo pipefail

OWNER="${GITHUB_OWNER:-voidful}"
REPO="${GITHUB_REPOSITORY_NAME:-ml-course-zh-tw}"
VISIBILITY="${GITHUB_VISIBILITY:-public}"
FULL_NAME="${OWNER}/${REPO}"
REMOTE_URL="https://github.com/${FULL_NAME}.git"
EXPECTED_PAGES_URL="https://${OWNER}.github.io/${REPO}/"

fail() {
  printf '錯誤：%s\n' "$*" >&2
  exit 1
}

command -v gh >/dev/null 2>&1 || fail "找不到 GitHub CLI。請先安裝 gh。"
command -v git >/dev/null 2>&1 || fail "找不到 git。"
gh auth status >/dev/null 2>&1 || fail "GitHub CLI 尚未登入。請先執行 gh auth login。"

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || fail "目前目錄不在 Git repository 中。"
cd "$ROOT"

[[ "$(git branch --show-current)" == "main" ]] || fail "發布分支必須是 main。"
[[ -z "$(git status --porcelain)" ]] || fail "工作目錄尚有未提交變更。請先提交後再發布。"

case "$VISIBILITY" in
  public|private|internal) ;;
  *) fail "GITHUB_VISIBILITY 只能是 public、private 或 internal。" ;;
esac

make check
node --check site/assets/app.js

if ! gh repo view "$FULL_NAME" >/dev/null 2>&1; then
  gh repo create "$FULL_NAME" "--${VISIBILITY}" \
    --description "LeeDL 臺灣繁體中文互動教材。20 章逐句校訂版。"
fi

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REMOTE_URL"
else
  git remote add origin "$REMOTE_URL"
fi

# The first push creates the default branch and makes the Pages workflow visible.
# It may start an early workflow run before Pages is enabled. A manual dispatch
# below starts the authoritative run after the Pages site is configured.
git push -u origin main

if gh api \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2026-03-10" \
  "repos/${FULL_NAME}/pages" >/dev/null 2>&1; then
  gh api --method PUT \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2026-03-10" \
    "repos/${FULL_NAME}/pages" \
    -f build_type=workflow >/dev/null
else
  gh api --method POST \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2026-03-10" \
    "repos/${FULL_NAME}/pages" \
    -f build_type=workflow >/dev/null
fi

gh workflow run pages.yml --repo "$FULL_NAME" --ref main

printf '已推送：%s\n' "$REMOTE_URL"
printf '已啟用：GitHub Pages，build_type=workflow\n'
printf '已觸發：%s/actions/workflows/pages.yml\n' "https://github.com/${FULL_NAME}"
printf '預期正式網址：%s\n' "$EXPECTED_PAGES_URL"
printf '\n檢查部署：\n'
printf '  gh run list --repo %s --workflow pages.yml --limit 1\n' "$FULL_NAME"
printf '  gh run watch --repo %s --exit-status\n' "$FULL_NAME"
printf '  gh api repos/%s/pages --jq .html_url\n' "$FULL_NAME"
