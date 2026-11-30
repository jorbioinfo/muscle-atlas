#!/bin/bash
# Writes ~/Library/LaunchAgents/com.muscle-atlas.bot.plist so the bot starts when you log in,
# then prints the launchctl commands for you to run. It never runs launchctl and never needs sudo.
# The plist holds paths only; the bot reads its token and key from ~/.muscle-atlas-bot/config.json.
#
#   bash bot/install-launchd.sh              write (or rewrite) the plist
#   bash bot/install-launchd.sh --uninstall  remove the plist
set -euo pipefail

LABEL="com.muscle-atlas.bot"
PLIST_DIR="${HOME}/Library/LaunchAgents"
PLIST="${PLIST_DIR}/${LABEL}.plist"
UID_NOW="$(id -u)"

if [ "${UID_NOW}" = "0" ]; then
  echo "請不要用 sudo 或 root 執行；用你平常的帳號直接執行即可。" >&2
  exit 1
fi

if [ "${1:-}" = "--uninstall" ]; then
  if [ -e "${PLIST}" ] || [ -L "${PLIST}" ]; then
    rm -f -- "${PLIST}"
    echo "已刪除 ${PLIST}"
  else
    echo "沒有找到 ${PLIST}，不需要刪除。"
  fi
  echo
  echo "如果機器人還在背景執行，請再執行這一行讓它停下來："
  echo "  launchctl bootout \"gui/${UID_NOW}/${LABEL}\""
  exit 0
fi
if [ "$#" -gt 0 ]; then
  echo "用法：bash bot/install-launchd.sh            （安裝）" >&2
  echo "      bash bot/install-launchd.sh --uninstall（移除）" >&2
  exit 1
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd -- "${SCRIPT_DIR}/.." && pwd -P)"
TEMPLATE="${SCRIPT_DIR}/launchd/${LABEL}.plist.template"
MAIN="${REPO}/bot/main.ts"
TSX_LOADER="${REPO}/node_modules/tsx/dist/loader.mjs"
BOT_DIR="${HOME}/.muscle-atlas-bot"
LOG="${BOT_DIR}/launchd.log"

NODE="$(command -v node || true)"
case "${NODE}" in
  /*) ;;
  *)
    echo "找不到 node。請先安裝 Node.js 24，再執行一次。" >&2
    exit 1
    ;;
esac
if [ ! -f "${TSX_LOADER}" ]; then
  echo "找不到 ${TSX_LOADER}。請先在 ${REPO} 執行 npm ci。" >&2
  exit 1
fi
if [ ! -f "${TEMPLATE}" ] || [ ! -f "${MAIN}" ]; then
  echo "找不到 ${TEMPLATE} 或 ${MAIN}，專案資料夾不完整。" >&2
  exit 1
fi

# The bot's own folder (700). Refuse a symlink: the log must land in a folder that is ours.
if [ -L "${BOT_DIR}" ]; then
  echo "${BOT_DIR} 是捷徑（symlink），請改成一般資料夾。" >&2
  exit 1
fi
mkdir -p -- "${BOT_DIR}"
chmod 700 "${BOT_DIR}"
mkdir -p -- "${PLIST_DIR}"

TOOL_PATH="$(dirname -- "${NODE}"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

# Filled in by node, with every value passed as an argument and XML-escaped: no sed, no eval,
# so a path with spaces, &, < or quotes cannot change the plist's structure.
TMP="$(mktemp "${PLIST_DIR}/.${LABEL}.XXXXXX")"
trap 'rm -f -- "${TMP}"' EXIT
"${NODE}" - "${TEMPLATE}" "${TMP}" "${NODE}" "${TSX_LOADER}" "${MAIN}" "${REPO}" "${LOG}" "${TOOL_PATH}" <<'EOF'
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const [template, out, node, loader, main, repo, log, path] = process.argv.slice(2);
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const values = { NODE: node, TSX_LOADER_URL: pathToFileURL(loader).href, MAIN: main, REPO: repo, LOG: log, PATH: path };
let text = fs.readFileSync(template, 'utf8');
for (const [k, v] of Object.entries(values)) text = text.split(`{{${k}}}`).join(xml(v));
if (/\{\{[A-Z_]+\}\}/.test(text)) throw new Error('template placeholder left unfilled');
fs.writeFileSync(out, text);
EOF
chmod 644 "${TMP}"
/usr/bin/plutil -lint -s "${TMP}" >/dev/null || {
  echo "產生的 plist 格式不正確，沒有安裝。" >&2
  exit 1
}
mv -f -- "${TMP}" "${PLIST}"
trap - EXIT

echo "已寫入 ${PLIST}"
echo
echo "1. 第一次安裝，執行這一行讓機器人在背景啟動（之後每次登入都會自動啟動）："
echo "     launchctl bootstrap \"gui/${UID_NOW}\" \"${PLIST}\""
echo "   如果之前裝過，先執行下面第 2 行停掉舊的，再執行上面這一行。"
echo
echo "2. 要停止機器人："
echo "     launchctl bootout \"gui/${UID_NOW}/${LABEL}\""
echo "   這只停到下次登入；不想再自動啟動，請再執行：bash bot/install-launchd.sh --uninstall"
echo
echo "3. 看它有沒有在跑：launchctl print \"gui/${UID_NOW}/${LABEL}\" | grep state"
echo "   紀錄檔：${LOG}"
