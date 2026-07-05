#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env"

printf "Paste your DeepSeek API key. Input is hidden: "
IFS= read -rs DEEPSEEK_KEY
printf "\n"

if [[ -z "$DEEPSEEK_KEY" ]]; then
  echo "No key entered. Nothing changed."
  exit 1
fi

touch "$ENV_FILE"
chmod 600 "$ENV_FILE"

upsert_env() {
  local name="$1"
  local value="$2"
  local tmp_file
  tmp_file="$(mktemp)"

  if grep -q "^${name}=" "$ENV_FILE"; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      if [[ "$line" == "$name="* ]]; then
        printf "%s=%s\n" "$name" "$value" >> "$tmp_file"
      else
        printf "%s\n" "$line" >> "$tmp_file"
      fi
    done < "$ENV_FILE"
    mv "$tmp_file" "$ENV_FILE"
  else
    printf "%s=%s\n" "$name" "$value" >> "$ENV_FILE"
    rm -f "$tmp_file"
  fi
}

upsert_env "LLM_PROVIDER" "deepseek"
upsert_env "DEEPSEEK_API_KEY" "$DEEPSEEK_KEY"
upsert_env "DEEPSEEK_BASE_URL" "https://api.deepseek.com"
upsert_env "DEEPSEEK_MODEL" "deepseek-v4-flash"

echo "DeepSeek API key saved to $ENV_FILE"
