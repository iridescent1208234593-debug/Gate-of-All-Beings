#!/usr/bin/env bash
# Maps changed paths to the check groups they can affect, so a push or pull request
# installs, builds and tests only those. `regression` / `merge-gate` still run and
# report on every event (a job skipped by workflow `paths` filtering leaves its
# required check "Expected" and blocks the merge); only the steps inside the job are
# selected here.
#
# PR CI compares the checked-out merge commit to its first parent. Push CI
# passes the prior commit (full SHA) in $BASE_SHA. For local tests, set
# CHANGE_SCOPE_FILES to a newline-separated path
# list to skip the diff. Fails open: an unknown path, an unavailable base, an empty
# diff, or any change to shared/build infrastructure (packages/, services/, tools/,
# root config, workflows) selects everything.
#
# Groups and the groups they can reach:
#   docs             only .md files (documentation validation only)
#   www              apps/www/** (homepage build, gallery engine tests)
#   cards            apps/cards/**
#   aeon             apps/aeon/** (AEON suite and candidate)
#   slay             apps/slay/** (Cards/Slay real navigation)
#   juling           apps/juling/** (real navigation and SQLite save)
#   huiguan          apps/huiguan/**
#   management       apps/management/**
#   ecology          apps/ecology/**
#   softie           apps/softie/**
#   world-map        apps/world-map/**
#   shell            apps/shell/** (all modules, portal routing, lifecycle)
#   activation-core  apps/activation-core/** (pnpm project)
#   lab              apps/huiguan-lab/** (separate `lab` job)
#   guild            apps/art-orders/** (dedicated candidate workflow + shared tooling)
#   toy              apps/bilibili-toy/** (package safety checks)
#   tools            tools/**, services/**, packages/**, root config (full)
# apps/activation-core/README.md is asserted by server-credentials.test.mjs and is
# therefore not treated as documentation.
set -uo pipefail

report=""
if [ "$#" -ne 0 ]; then
  if [ "$#" -ne 2 ] || [ "$1" != "--report" ]; then
    echo "Usage: $0 [--report <path>]" >&2
    exit 2
  fi
  report="$2"
fi

head="$(git rev-parse --verify HEAD 2>/dev/null)" || head=""
base=""
base_source="none"
changed=()
diff_known=false
reason="base unavailable selects everything (fail open)"
if [ -n "${CHANGE_SCOPE_FILES+set}" ]; then
  base_source="fixture"
  if [ -n "$CHANGE_SCOPE_FILES" ]; then
    mapfile -t raw_changed <<< "$CHANGE_SCOPE_FILES"
    for item in "${raw_changed[@]}"; do
      [ -n "$item" ] && changed+=("$item")
    done
  fi
  diff_known=true
else
  case "${GITHUB_EVENT_NAME:-}" in
    pull_request)
      # A full run on the wrong commit cannot validate the PR merge result.
      if [ -z "$head" ] || [ "$head" != "${GITHUB_SHA:-}" ] ||
        [[ ! "${GITHUB_REF:-}" =~ ^refs/pull/[0-9]+/merge$ ]]; then
        echo "PR regression requires the merge commit for this workflow run" >&2
        exit 1
      fi
      # Read the commit header so the parent IDs remain visible in a shallow checkout.
      parents="$(git cat-file commit "$head" | awk '/^$/ {body=1} !body && /^parent / {print $2}')" || exit 1
      mapfile -t merge_parents <<< "$parents"
      if [ "${#merge_parents[@]}" -ne 2 ]; then
        echo "PR regression requires a two-parent merge commit" >&2
        exit 1
      fi
      base="${merge_parents[0]}"
      base_source="merge_first_parent"
      ;;
    workflow_dispatch)
      reason="manual dispatch selects everything"
      ;;
    *)
      base="${BASE_SHA:-}"
      base_source="push_before"
      ;;
  esac
  if [[ "$base" =~ ^[[:xdigit:]]{40}$ && ! "$base" =~ ^0+$ ]] &&
    { git cat-file -e "$base^{commit}" 2>/dev/null ||
      git fetch --no-tags --quiet --depth=1 origin "$base" 2>/dev/null; }; then
    diff_file="$(mktemp)" || exit 1
    trap 'rm -f -- "$diff_file"' EXIT
    # Check both sides of a rename and preserve unusual file names.
    if git diff --name-only --no-renames -z "$base" "$head" -- > "$diff_file"; then
      mapfile -d '' -t changed < "$diff_file"
      diff_known=true
    else
      reason="diff unavailable selects everything (fail open)"
    fi
  fi
fi

full=false
groups=" "
add_group() { case "$groups" in *" $1 "*) ;; *) groups="$groups$1 " ;; esac; }
has_group() { case "$groups" in *" $1 "*) return 0 ;; esac; return 1; }

if [ "$diff_known" = true ] && [ "${#changed[@]}" -gt 0 ]; then
  reason="all changed paths map to a known scope"
  for path in "${changed[@]}"; do
    [ -z "$path" ] && continue
    case "$path" in
      apps/activation-core/README.md) add_group activation-core ;;
      *.md) add_group docs ;;
      apps/art-orders/*) add_group guild ;;
      apps/bilibili-toy/*) add_group toy ;;
      apps/www/*) add_group www ;;
      apps/cards/*) add_group cards ;;
      apps/aeon/*) add_group aeon ;;
      apps/slay/*) add_group slay ;;
      apps/juling/*) add_group juling ;;
      apps/huiguan-lab/*) add_group lab ;;
      apps/huiguan/*) add_group huiguan ;;
      apps/management/*) add_group management ;;
      apps/ecology/*) add_group ecology ;;
      apps/softie/*) add_group softie ;;
      apps/world-map/*) add_group world-map ;;
      apps/shell/*) add_group shell ;;
      apps/activation-core/*) add_group activation-core ;;
      *)
        full=true
        printf -v reason 'unknown path selects everything (fail open): %q' "$path"
        break
        ;;
    esac
  done
elif [ "$diff_known" = true ]; then
  full=true
  reason="empty diff selects everything (fail open)"
else
  full=true
fi

root_npm=false
pnpm=false
playwright=false
pillow=false
ffmpeg=false
gallery_engine=false
audit_root=false
audit_gallery=false
audit_cards=false
npm_modules=""
build_modules=""
build_homepage=false
build_site=false
portal=false
shell_tests=false
huiguan_register=false
domain_scan=false
module_lifecycle=false
lifecycle_modules=""
cards_navigation=false
real_navigation=false
juling_navigation=false
lab=false
verify=""
regression_groups=""

append_module() { case " $npm_modules " in *" $1 "*) ;; *) npm_modules="${npm_modules:+$npm_modules }$1" ;; esac; }
append_build() { case " $build_modules " in " all "|*" $1 "*) ;; *) build_modules="${build_modules:+$build_modules }$1" ;; esac; }
append_regression() { case " $regression_groups " in *" $1 "*) ;; *) regression_groups="${regression_groups:+$regression_groups,}$1" ;; esac; }

# Audit only changed audited manifests/lockfiles; manual and unknown scopes keep
# all audits. A scheduled run audits all without building the applications.
for path in "${changed[@]}"; do
  case "$path" in
    package.json|package-lock.json|packages/*/package.json|apps/world-map/package.json) audit_root=true ;;
    apps/www/gallery-engine/package.json|apps/www/gallery-engine/package-lock.json) audit_gallery=true ;;
    apps/cards/package.json|apps/cards/package-lock.json) audit_cards=true ;;
  esac
done
if [ "${GITHUB_EVENT_NAME:-}" = schedule ] && [ -z "${CHANGE_SCOPE_FILES+set}" ]; then
  full=false
  groups=" audit "
  reason="scheduled dependency audit only"
  audit_root=true
  audit_gallery=true
  audit_cards=true
elif [ "$full" = true ]; then
  audit_root=true
  audit_gallery=true
  audit_cards=true
  groups=" all "
  root_npm=true
  pnpm=true
  playwright=true
  pillow=true
  ffmpeg=true
  npm_modules="cards management ecology softie"
  build_modules="all"
  build_homepage=true
  build_site=true
  portal=true
  shell_tests=true
  huiguan_register=true
  domain_scan=true
  module_lifecycle=true
  cards_navigation=true
  real_navigation=true
  juling_navigation=true
  lab=true
  verify="modules,homepage,site"
  regression_groups="all"
elif [ "$groups" = " docs " ]; then
  reason="documentation only: documentation validation only"
else
  # Every code change also means the release/tooling contracts and the Python
  # syntax scan are cheap enough to keep.
  append_regression tools
  if has_group cards; then
    root_npm=true
    playwright=true
    append_module cards
    append_build cards
    append_regression cards
  fi
  if has_group aeon; then
    append_build aeon
    append_regression aeon
  fi
  if has_group juling; then
    root_npm=true
    playwright=true
    juling_navigation=true
    append_build juling
  fi
  if has_group huiguan; then
    root_npm=true
    playwright=true
    pillow=true
    huiguan_register=true
    append_regression huiguan
  fi
  if has_group management; then
    append_module management
    append_build management
    append_regression management
  fi
  if has_group ecology; then
    append_module ecology
    append_build ecology
    append_regression ecology
  fi
  if has_group softie; then
    append_module softie
    append_build softie
    append_regression softie
  fi
  if has_group world-map; then
    # world-map is a root workspace, so the root install is what builds it.
    root_npm=true
    append_build world-map
    append_regression world-map
  fi
  if has_group activation-core; then
    pnpm=true
    append_regression activation-core
  fi
  if has_group www; then
    gallery_engine=true
    ffmpeg=true
    build_homepage=true
    append_regression www
  fi
  if has_group shell; then
    # Shell changes can reach any module mount, so build the whole candidate set.
    root_npm=true
    playwright=true
    shell_tests=true
    juling_navigation=true
    portal=true
    build_modules="all"
    npm_modules="cards management ecology softie"
    append_regression shell
  fi
  has_group lab && lab=true
  # The Cards/Slay browser also mounts Management, even for Slay-only changes.
  if has_group cards || has_group slay; then
    root_npm=true
    playwright=true
    cards_navigation=true
    append_build cards
    append_build slay
    append_build management
    append_module cards
    append_module management
  fi
  if has_group management || has_group ecology || has_group softie || has_group world-map; then
    real_navigation=true
    root_npm=true
    playwright=true
    for module in management softie ecology aeon world-map; do
      append_build "$module"
    done
    append_module management
    append_module softie
    append_module ecology
  fi
  if [ -n "$build_modules" ]; then
    domain_scan=true
    verify="modules"
    if [ "$build_modules" = "all" ]; then
      module_lifecycle=true
    else
      # The real mount harness only knows these three modules (it switches their
      # embedded views); ecology and world-map are built and tested without it.
      lifecycle=""
      for module in cards management softie; do
        has_group "$module" && lifecycle="${lifecycle:+$lifecycle,}$module"
      done
      if [ -n "$lifecycle" ]; then
        module_lifecycle=true
        lifecycle_modules="$lifecycle"
        # The harness always anchors on Softie, so a partial candidate needs it
        # built and installed even when it did not change.
        if ! printf ' %s ' "$build_modules" | grep -q ' softie '; then
          append_build softie
          append_module softie
        fi
      fi
    fi
  fi
  if [ "$build_homepage" = true ]; then
    domain_scan=true
    verify="${verify:+$verify,}homepage"
  fi
  if [ "$build_site" = true ]; then
    verify="${verify:+$verify,}site"
  fi
fi

groups_out="all"
if [ "$full" != true ]; then
  groups_out="$(echo $groups)"
fi

skipped=""
if [ "$full" != true ]; then
  for group in www cards aeon slay juling huiguan lab management ecology softie world-map shell activation-core guild toy docs; do
    has_group "$group" || skipped="${skipped:+$skipped,}$group"
  done
fi
count=""
[ "$diff_known" = false ] || count="${#changed[@]}"

echo "checkout SHA: ${head:-unavailable}"
echo "base SHA: ${base:-unavailable} ($base_source)"
echo "changed files: ${count:-unavailable}"
for path in "${changed[@]}"; do
  printf '  %q\n' "$path"
done
echo "selected groups: ${groups_out:-none}"
echo "skipped groups: ${skipped:-none}"
echo "reason: $reason"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    printf '### Change scope\n\n'
    printf -- '- Checkout: %s\n' "${head:-unavailable}"
    printf -- '- Base: %s (%s)\n' "${base:-unavailable}" "$base_source"
    printf -- '- Changed files: %s\n' "${count:-unavailable}"
    printf -- '- Selected groups: %s\n' "${groups_out:-none}"
    printf -- '- Skipped groups: %s\n' "${skipped:-none}"
    printf -- '- Planned regression groups: %s\n' "${regression_groups:-none}"
    printf -- '- Real navigation: Cards/Slay=%s, Juling=%s, save/navigation=%s\n' "$cards_navigation" "$juling_navigation" "$real_navigation"
    printf -- '- Reason: %s\n' "$reason"
  } >> "$GITHUB_STEP_SUMMARY" || exit 1
fi
if [ -n "$report" ]; then
  if python3 -c '' >/dev/null 2>&1; then
    py=python3
  else
    py=python
  fi
  "$py" - "$report" "$head" "$base" "$base_source" "$count" "$groups_out" "$skipped" "$regression_groups" "$reason" <<'PYTHON' || exit 1
import json
from pathlib import Path
import sys

path, head, base, source, count, selected, skipped, regression, reason = sys.argv[1:]
scope = {
    "head_sha": head or None,
    "base_sha": base or None,
    "base_source": source,
    "changed_file_count": int(count) if count else None,
    "selected_groups": selected.split(),
    "skipped_groups": skipped.split(",") if skipped else [],
    "regression_groups": regression.split(",") if regression else [],
    "reason": reason,
}
report = Path(path)
report.parent.mkdir(parents=True, exist_ok=True)
report.write_text(json.dumps(scope, indent=2) + "\n", encoding="utf-8")
PYTHON
fi
echo "installs: root_npm=$root_npm pnpm=$pnpm playwright=$playwright pillow=$pillow ffmpeg=$ffmpeg gallery_engine=$gallery_engine"
echo "builds: modules=[$build_modules] homepage=$build_homepage site=$build_site verify=[$verify]"
echo "checks: regression_groups=[$regression_groups] portal=$portal shell=$shell_tests huiguan_register=$huiguan_register cards_navigation=$cards_navigation real_navigation=$real_navigation juling_navigation=$juling_navigation lab=$lab"

emit() {
  printf '%s=%s\n' "$1" "$2"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf '%s=%s\n' "$1" "$2" >> "$GITHUB_OUTPUT"
  fi
}

emit full "$full"
emit groups "$groups_out"
emit root_npm "$root_npm"
emit pnpm "$pnpm"
emit playwright "$playwright"
emit pillow "$pillow"
emit ffmpeg "$ffmpeg"
emit gallery_engine "$gallery_engine"
emit audit_root "$audit_root"
emit audit_gallery "$audit_gallery"
emit audit_cards "$audit_cards"
emit npm_modules "$npm_modules"
emit build_modules "$build_modules"
emit build_homepage "$build_homepage"
emit build_site "$build_site"
emit portal "$portal"
emit shell_tests "$shell_tests"
emit huiguan_register "$huiguan_register"
emit domain_scan "$domain_scan"
emit module_lifecycle "$module_lifecycle"
emit lifecycle_modules "$lifecycle_modules"
emit cards_navigation "$cards_navigation"
emit real_navigation "$real_navigation"
emit juling_navigation "$juling_navigation"
emit verify "$verify"
emit regression_groups "$regression_groups"
emit lab "$lab"
emit reason "$reason"
