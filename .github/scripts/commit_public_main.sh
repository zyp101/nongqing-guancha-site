#!/usr/bin/env bash
# 安全地把本次数据更新提交并推送到公开仓 main。
# 背景：多个工作流都可能写 public/；若只是 commit 后直接 push，后到者会因
# main 已前进而冲突；旧逻辑在 rebase 冲突后仍继续发布，曾把冲突标记带上线。
# 这里改为：先提交本地改动；推送前 fetch + merge origin/main；仅允许版本指纹类
# 文件冲突并在合并后重算指纹；出现任何数据文件冲突立即失败中止发布。
#
# 用法：commit_public_main.sh <提交信息> <bump_versions脚本路径或-> <路径> [路径...]
set -euo pipefail

if [ "$#" -lt 3 ]; then
  echo "用法：commit_public_main.sh <msg> <bump_script|-> <path> [path...]" >&2
  exit 2
fi
msg="$1"
bump="$2"
shift 2
paths=("$@")

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

git add -- "${paths[@]}"
if git diff --cached --quiet; then
  echo "无变化，跳过提交"
  echo "changed=false" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi

git commit -q -m "$msg"

is_fingerprint_file() {
  case "$1" in
    public/index.html|public/data.js|public/sw.js|public/dem-hillshade.js|public/phenology-kpi.js|public/map.js|public/report.js|public/disaster-monitor.js|public/monitoring-views.js|public/ndvi-curve.js|public/pixel-pilot.js|public/*.css|public/data/version.json|public/data/health.json)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

merge_remote_main() {
  git fetch -q origin main
  if git merge-base --is-ancestor origin/main HEAD; then
    return 0
  fi
  if git merge --no-edit -q origin/main; then
    return 0
  fi
  # 合并冲突：只允许版本指纹类文件冲突（各工作流都改了版本号），其余冲突必须中止。
  local conflicts f
  conflicts="$(git diff --name-only --diff-filter=U)"
  if [ -z "$conflicts" ]; then
    echo "公开仓 main 合并失败但未找到冲突文件" >&2
    git merge --abort || true
    return 1
  fi
  for f in $conflicts; do
    if ! is_fingerprint_file "$f"; then
      echo "公开仓 main 合并出现非预期冲突：$f" >&2
      git merge --abort || true
      return 1
    fi
    # merge 冲突中 --theirs 是 origin/main 的版本；先取远端，随后重算指纹。
    git checkout --theirs -- "$f"
    git add -- "$f"
  done
  if [ "$bump" != "-" ] && [ -f "$bump" ]; then
    python3 "$bump"
    git add -- "${paths[@]}"
  fi
  git commit -q --no-edit
}

for attempt in 1 2 3 4; do
  if ! merge_remote_main; then
    exit 1
  fi
  if git push -q origin HEAD:main; then
    echo "changed=true" >> "${GITHUB_OUTPUT:-/dev/null}"
    echo "sha=$(git rev-parse HEAD)" >> "${GITHUB_OUTPUT:-/dev/null}"
    exit 0
  fi
  echo "公开仓 main 推送被拒绝，第 ${attempt} 次合并远端后重试..." >&2
  sleep $((attempt * 3))
done

echo "公开仓 main 推送失败（已重试 4 次）" >&2
exit 1