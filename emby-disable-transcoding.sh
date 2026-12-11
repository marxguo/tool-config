#!/bin/bash
set -euo pipefail

# ===== Emby 配置 =====
EMBY_URL="https://bdl-in.ccwu.cc:8443/emby"
API_KEY="0800e434f751449cb9d3666e80e3e3f1"

# 忽略自签名证书时可设置为 true
CURL_INSECURE=true

CURL_OPTS=(-fsS --connect-timeout 5)
[[ "$CURL_INSECURE" == "true" ]] && CURL_OPTS+=(-k)

BASE="${EMBY_URL%/}"
AUTH_HEADER="X-Emby-Token: ${API_KEY}"

# 检查依赖
command -v curl >/dev/null || { echo "缺少 curl"; exit 1; }
command -v jq >/dev/null || { echo "缺少 jq，请先安装：apt install jq"; exit 1; }

echo "正在获取 Emby 用户列表..."

USERS=$(curl "${CURL_OPTS[@]}" \
  -H "$AUTH_HEADER" \
  "$BASE/Users")

COUNT=$(echo "$USERS" | jq 'length')
echo "共发现 ${COUNT} 个用户"

if [[ "$COUNT" -eq 0 ]]; then
    echo "没有找到用户，退出"
    exit 0
fi

SUCCESS=0
FAILED=0

while IFS= read -r USER; do
    USER_ID=$(echo "$USER" | jq -r '.Id')
    USER_NAME=$(echo "$USER" | jq -r '.Name')

    echo "正在处理用户：${USER_NAME}"

    POLICY=$(echo "$USER" | jq '.Policy')

    # 只修改转码相关权限，其他策略全部保留
    NEW_POLICY=$(echo "$POLICY" | jq '
      .EnableVideoPlaybackTranscoding = false |
      .EnableAudioPlaybackTranscoding = false |
      .EnablePlaybackRemuxing = false
    ')

    if curl "${CURL_OPTS[@]}" \
        -o /dev/null \
        -X POST \
        -H "$AUTH_HEADER" \
        -H "Content-Type: application/json" \
        -d "$NEW_POLICY" \
        "$BASE/Users/$USER_ID/Policy"; then

        echo "  [成功] ${USER_NAME}"
        ((SUCCESS+=1))
    else
        echo "  [失败] ${USER_NAME}"
        ((FAILED+=1))
    fi

done < <(echo "$USERS" | jq -c '.[]')

echo
echo "========== 执行结果 =========="
echo "总用户数：${COUNT}"
echo "成功数量：${SUCCESS}"
echo "失败数量：${FAILED}"
