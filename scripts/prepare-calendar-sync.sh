#!/bin/bash
# Prepara la tarea de sincronización de Google Calendar.
#   --check   valida y prueba la lectura como usuario del sitio; no reemplaza el archivo final
#   --apply   hace lo mismo y, solo si todo coincide, reemplaza el archivo de forma atómica
# No imprime secretos ni los pasa como argumentos. No genera ni rota GOOGLE_CALENDAR_TOKEN_KEY.
# --fixture DIR es solo para pruebas locales: no lo uses en el servidor.
set -euo pipefail
umask 077

# Datos del servidor Plesk: se pasan por entorno (el subdominio del CRM todavía no está definido).
#   CRM_SITE=/var/www/vhosts/<dominio>/<subdominio> CRM_SITE_USER=<usuario> CRM_PRIV=/var/www/vhosts/<dominio>/private \
#   CRM_APP_URL=https://<subdominio> bash scripts/prepare-calendar-sync.sh --check
SITE=${CRM_SITE:?Definí CRM_SITE (carpeta del sitio en Plesk)}
SITE_USER=${CRM_SITE_USER:?Definí CRM_SITE_USER (usuario del sitio en Plesk)}
PRIV=${CRM_PRIV:?Definí CRM_PRIV (carpeta private del dominio)}
NODE_DIR=${CRM_NODE_DIR:-/opt/plesk/node/24/bin}
APP_URL_EXPECTED=${CRM_APP_URL:?Definí CRM_APP_URL (URL pública del CRM)}
FIXTURE=
MODE=
PROC=/proc
SKIP_CODE=0

REQUIRED=(DATABASE_URL NEXT_PUBLIC_APP_URL GOOGLE_CALENDAR_CLIENT_ID GOOGLE_CALENDAR_CLIENT_SECRET GOOGLE_CALENDAR_TOKEN_KEY)
OPTIONAL=(GOOGLE_CALENDAR_ALLOWED_DOMAIN GOOGLE_CALENDAR_PUSH_ENABLED)
ALL_KEYS=("${REQUIRED[@]}" "${OPTIONAL[@]}")

usage() {
  echo "Uso: $0 --check | --apply" >&2
  exit 1
}

parse_args() {
  MODE=
  FIXTURE=
  while [ $# -gt 0 ]; do
    case "$1" in
      --check) MODE=check ;;
      --apply) MODE=apply ;;
      --fixture)
        shift
        FIXTURE=${1:-}
        [ -n "$FIXTURE" ] || usage
        ;;
      *) usage ;;
    esac
    shift
  done
  [ -n "$MODE" ] || usage
  if [ -n "$FIXTURE" ]; then
    SITE=$FIXTURE/site
    PRIV=$FIXTURE/private
    PROC=$FIXTURE/proc
    NODE_DIR=$FIXTURE/bin
    SITE_USER=$(cat "$FIXTURE/site-user")
    SKIP_CODE=1
  fi
  ENVF=$PRIV/onlinesalud-calendar-sync.env
  LOCKF=$PRIV/onlinesalud-calendar-sync.lock
  WRAPPER=$PRIV/onlinesalud-calendar-sync.sh
}

ENVF=$PRIV/onlinesalud-calendar-sync.env
LOCKF=$PRIV/onlinesalud-calendar-sync.lock
WRAPPER=$PRIV/onlinesalud-calendar-sync.sh
NEW= CHECKER= RESULT= BAK=
cleanup() {
  [ -n "$NEW" ] && rm -f "$NEW"
  [ -n "$CHECKER" ] && rm -f "$CHECKER"
  [ -n "$RESULT" ] && rm -f "$RESULT"
}

stop() {
  echo "STOP: $*"
  exit 1
}

hashv() { printf '%s' "$1" | sha256sum | awk '{print $1}'; }

key_bytes() {
  local len
  set +o pipefail
  len=$(printf '%s' "$1" | base64 -d 2>/dev/null | wc -c | tr -d ' ' || true)
  set -o pipefail
  printf '%s' "${len:-0}"
}

# Passenger pone el título "Passenger NodeApp: <app>" y ese texto no contiene "node" en minúsculas.
# Solo cuenta el título de ESTA app, o node ejecutando exactamente su app.js.
cmdline_kind() {
  local cmd=$1 marker="Passenger NodeApp: $SITE" appjs="$SITE/app.js" token has_node=0 has_app=0
  # El título real es "Passenger NodeApp": la N va en mayúscula y el texto no tiene "node".
  if [[ "$cmd" == "$marker" || "$cmd" == "$marker "* ]]; then
    printf passenger
    return 0
  fi
  # Solo un binario llamado node (minúsculas) con este app.js como argumento completo.
  set -f
  for token in $cmd; do
    [[ "$token" == "node" || "$token" == */node ]] && has_node=1
    [[ "$token" == "$appjs" ]] && has_app=1
  done
  set +f
  if [ "$has_node" -eq 1 ] && [ "$has_app" -eq 1 ]; then
    printf appjs
  fi
  return 0
}

read_cmdline() {
  local file=$PROC/$1/cmdline cmd
  [ -f "$file" ] || return 0
  if [ -n "$FIXTURE" ]; then
    cmd=$(tr -d '\r' < "$file")
  else
    cmd=$(tr '\0' ' ' < "$file" 2>/dev/null || true)
  fi
  cmd=${cmd%$'\n'}
  printf '%s' "${cmd%"${cmd##*[![:space:]]}"}"
}

read_environ_var() {
  local file=$PROC/$1/environ name=$2 item
  [ -f "$file" ] || return 0
  while IFS= read -r -d '' item || [ -n "${item:-}" ]; do
    if [[ "$item" == "$name="* ]]; then
      printf '%s' "${item#"$name="}"
      break
    fi
  done < "$file"
  return 0
}

read_owner() {
  if [ -n "$FIXTURE" ]; then
    tr -d '[:space:]' < "$PROC/$1/owner"
    return 0
  fi
  ps -o user= -p "$1" 2>/dev/null | tr -d '[:space:]' || true
}

fileval() {
  local file=$1 name=$2 line val n
  [ -f "$file" ] || return 0
  n=$(grep -cE "^(export[[:space:]]+)?${name}=" "$file" || true)
  [ "$n" -gt 1 ] && echo "AVISO: $name aparece $n veces en $file; se usa la primera" >&2
  line=$(grep -m1 -E "^(export[[:space:]]+)?${name}=" "$file" || true)
  [ -n "$line" ] || return 0
  val=${line#*=}
  val=${val%$'\r'}
  if [[ "$val" == \"*\" && "$val" == *\" ]]; then
    val=${val:1:${#val}-2}
  elif [[ "$val" == \'*\' && "$val" == *\' ]]; then
    val=${val:1:${#val}-2}
  fi
  printf '%s' "$val"
}

site_group() {
  if getent group psacln >/dev/null 2>&1; then
    printf psacln
  else
    id -gn "$SITE_USER"
  fi
}

run_as_site_user() {
  if [ "$(id -u)" -eq 0 ] && [ -x /usr/sbin/runuser ]; then
    /usr/sbin/runuser -u "$SITE_USER" -- /bin/bash "$@"
  else
    sudo -u "$SITE_USER" -H /bin/bash "$@"
  fi
}

check_code() {
  [ "$SKIP_CODE" -eq 1 ] && return 0
  local ver
  [ -x "$NODE_DIR/node" ] || stop "no está $NODE_DIR/node"
  ver=$("$NODE_DIR/node" -v)
  echo "node: $ver"
  [[ "$ver" == v24.* ]] || stop "Node no es 24 ($ver)"
  [ -x "$SITE/node_modules/.bin/tsx" ] || stop "falta tsx"
  [ -x /usr/bin/flock ] || stop "falta flock"
  [ -e "$SITE/.env.local" ] && stop "existe .env.local"
  [ -e "$SITE/.env.production.local" ] && stop "existe .env.production.local"
  grep -q synced_commitment "$SITE/src/db/migrations/0000_init.sql" || stop "el código desplegado no tiene synced_commitment"
  grep -q replaceManagedFields "$SITE/src/features/agenda/google-event.ts" || stop "el código desplegado no tiene replaceManagedFields"
  grep -q 'sendUpdates=none' "$SITE/src/integrations/google-calendar/live-api.ts" || stop "el código desplegado no envía sendUpdates=none"
  grep -q 'accept-new-key' "$SITE/scripts/calendar-sync.ts" || stop "falta scripts/calendar-sync.ts"
  echo "código: marcadores de la agenda ok"
  if [ -z "$FIXTURE" ]; then
    curl -fsS -o /dev/null "$APP_URL_EXPECTED/api/health" || stop "health no responde"
    echo "health: ok"
  fi
}

select_process() {
  local pid owner cmd kind token_hash first_hash="" selected=()
  [ -d "$PROC" ] || stop "no existe $PROC"
  for dir in "$PROC"/*; do
    pid=$(basename "$dir")
    [[ "$pid" =~ ^[0-9]+$ ]] || continue
    owner=$(read_owner "$pid")
    [ "$owner" = "$SITE_USER" ] || continue
    cmd=$(read_cmdline "$pid")
    [ -n "$cmd" ] || continue
    [[ "$cmd" == *calendar-sync* ]] && continue
    kind=$(cmdline_kind "$cmd")
    [ -n "$kind" ] || continue
    token_hash=$(hashv "$(read_environ_var "$pid" GOOGLE_CALENDAR_TOKEN_KEY)")
    empty_hash=$(hashv "")
    if [ "$token_hash" = "$empty_hash" ]; then
      echo "PID=$pid tipo=$kind TOKEN_KEY=ausente"
    else
      echo "PID=$pid tipo=$kind TOKEN_KEY=presente"
    fi
    if [ -n "$first_hash" ] && [ "$token_hash" != "$first_hash" ]; then
      stop "los procesos de esta app no tienen la misma GOOGLE_CALENDAR_TOKEN_KEY"
    fi
    first_hash=$token_hash
    selected+=("$pid")
  done
  [ "${#selected[@]}" -gt 0 ] || stop "no hay un Passenger NodeApp ni un node app.js de $SITE para $SITE_USER"
  APP_PID=${selected[0]}
  echo "APP_PID=$APP_PID procesos=${#selected[@]}"
}

source_label() {
  local proc_hash=$1 other=$2 other_hash
  [ -n "$other" ] || { printf ausente; return 0; }
  if [ -n "$proc_hash" ]; then
    other_hash=$(hashv "$other")
    if [ "$other_hash" = "$proc_hash" ]; then printf presente; else printf DISTINTA; fi
  else
    printf presente
  fi
}

load_values() {
  local name proc prod filev proc_hash
  declare -gA EFF SRC
  for name in "${ALL_KEYS[@]}"; do
    proc=$(read_environ_var "$APP_PID" "$name")
    prod=$(fileval "$SITE/.env.production" "$name")
    filev=$(fileval "$SITE/.env" "$name")
    proc_hash=
    [ -n "$proc" ] && proc_hash=$(hashv "$proc")
    printf '%s: proceso=%s .env.production=%s .env=%s' \
      "$name" \
      "$([ -n "$proc" ] && echo presente || echo ausente)" \
      "$(source_label "$proc_hash" "$prod")" \
      "$(source_label "$proc_hash" "$filev")"
    if [ -n "$proc" ]; then
      EFF[$name]=$proc
      SRC[$name]=proceso
      [ "$(source_label "$proc_hash" "$prod")" = DISTINTA ] && printf ' AVISO: .env.production difiere; se usa el proceso'
      [ "$(source_label "$proc_hash" "$filev")" = DISTINTA ] && printf ' AVISO: .env difiere; se usa el proceso'
      echo " -> efectiva=proceso"
    elif [ -n "$prod" ] && [ -n "$filev" ] && [ "$(hashv "$prod")" != "$(hashv "$filev")" ]; then
      echo
      stop "$name no está en el proceso y .env.production difiere de .env"
    elif [ -n "$prod" ]; then
      EFF[$name]=$prod
      SRC[$name]=.env.production
      echo " -> efectiva=.env.production"
    elif [ -n "$filev" ]; then
      EFF[$name]=$filev
      SRC[$name]=.env
      echo " -> efectiva=.env"
    else
      EFF[$name]=""
      SRC[$name]=ausente
      echo " -> efectiva=ausente"
    fi
    case "${EFF[$name]}" in
      *$'\n'*) stop "$name contiene un salto de línea" ;;
    esac
  done
  [ -n "${EFF[GOOGLE_CALENDAR_ALLOWED_DOMAIN]:-}" ] || { EFF[GOOGLE_CALENDAR_ALLOWED_DOMAIN]=onlinesalud.com.ar; SRC[GOOGLE_CALENDAR_ALLOWED_DOMAIN]=predeterminado; echo "GOOGLE_CALENDAR_ALLOWED_DOMAIN: ausente, se usa onlinesalud.com.ar"; }
  [ -n "${EFF[GOOGLE_CALENDAR_PUSH_ENABLED]:-}" ] || { EFF[GOOGLE_CALENDAR_PUSH_ENABLED]=false; SRC[GOOGLE_CALENDAR_PUSH_ENABLED]=predeterminado; echo "GOOGLE_CALENDAR_PUSH_ENABLED: ausente, se usa false"; }
}

validate_values() {
  local name
  for name in "${REQUIRED[@]}"; do
    [ -n "${EFF[$name]:-}" ] || stop "falta $name"
  done
  case "${EFF[DATABASE_URL]}" in
    *_dev_password*|*:5433/*) stop "DATABASE_URL parece de desarrollo" ;;
  esac
  echo "NEXT_PUBLIC_APP_URL=${EFF[NEXT_PUBLIC_APP_URL]}"
  [ "${EFF[NEXT_PUBLIC_APP_URL]%/}" = "$APP_URL_EXPECTED" ] || stop "NEXT_PUBLIC_APP_URL no es $APP_URL_EXPECTED"
  echo "GOOGLE_CALENDAR_ALLOWED_DOMAIN=${EFF[GOOGLE_CALENDAR_ALLOWED_DOMAIN]}"
  echo "GOOGLE_CALENDAR_PUSH_ENABLED=${EFF[GOOGLE_CALENDAR_PUSH_ENABLED]}"
  case "${EFF[GOOGLE_CALENDAR_PUSH_ENABLED]}" in
    false) ;;
    *) stop "GOOGLE_CALENDAR_PUSH_ENABLED no es false" ;;
  esac
  if [ "$(key_bytes "${EFF[GOOGLE_CALENDAR_TOKEN_KEY]}")" != 32 ]; then
    stop "GOOGLE_CALENDAR_TOKEN_KEY no decodifica a 32 bytes"
  fi
  echo "GOOGLE_CALENDAR_TOKEN_KEY: 32 bytes"
}

write_env_file() {
  local dest=$1 name
  : > "$dest"
  for name in "${ALL_KEYS[@]}"; do
    printf '%s=%q\n' "$name" "${EFF[$name]}"
  done > "$dest"
}

write_checker() {
  local dest=$1
  cat > "$dest" <<'EOF'
#!/bin/bash
set -euo pipefail
ENVF=$1
OUT=$2
set -a
# El archivo lo generó printf %q. Esta línea es la lectura real, en un bash nuevo.
. "$ENVF"
set +a
: > "$OUT"
for key in DATABASE_URL NEXT_PUBLIC_APP_URL GOOGLE_CALENDAR_CLIENT_ID GOOGLE_CALENDAR_CLIENT_SECRET GOOGLE_CALENDAR_TOKEN_KEY GOOGLE_CALENDAR_ALLOWED_DOMAIN GOOGLE_CALENDAR_PUSH_ENABLED; do
  value=${!key-}
  if [ -z "$value" ]; then
    printf '%s AUSENTE\n' "$key" >> "$OUT"
  else
    printf '%s %s\n' "$key" "$(printf '%s' "$value" | sha256sum | awk '{print $1}')" >> "$OUT"
  fi
done
EOF
  chmod 755 "$dest"
}

compare_result() {
  local name got expected bad=0
  local -A GOT
  while read -r name got; do
    GOT[$name]=$got
  done < "$RESULT"
  for name in "${ALL_KEYS[@]}"; do
    expected=$(hashv "${EFF[$name]}")
    got=${GOT[$name]:-AUSENTE}
    if [ "$got" = "$expected" ]; then
      echo "$name: igual"
    else
      echo "$name: ${got}"
      bad=1
    fi
  done
  [ "$bad" -eq 0 ]
}

write_wrapper() {
  local dest=$1
  cat > "$dest" <<EOF
#!/bin/bash
set -euo pipefail
PRIV=$(printf '%q' "$PRIV")
set -a
. "\$PRIV/onlinesalud-calendar-sync.env"
set +a
export NODE_ENV=production
export PATH=$(printf '%q' "$NODE_DIR"):\$PATH
export DOTENV_CONFIG_QUIET=true
unset DOTENV_CONFIG_OVERRIDE
cd $(printf '%q' "$SITE")
exec 9>"\$PRIV/onlinesalud-calendar-sync.lock"
if ! /usr/bin/flock -n 9; then
  exit 0
fi
exec $(printf '%q' "$NODE_DIR")/npm run --silent calendar:sync
EOF
  chmod 700 "$dest"
}

main() {
  trap cleanup EXIT
  parse_args "$@"
  [ "$(id -u)" -eq 0 ] || stop "hay que ejecutarlo como root"
  id "$SITE_USER" >/dev/null 2>&1 || stop "no existe el usuario $SITE_USER"
  local group
  group=$(site_group)
  check_code
  select_process
  load_values
  validate_values

  install -d -m 700 -o "$SITE_USER" -g "$group" "$PRIV"
  NEW=$(mktemp -p "$PRIV" .onlinesalud-calendar-sync.env.XXXXXXXX)
  CHECKER=$(mktemp -p /tmp onlinesalud-calendar-sync-check.XXXXXXXX.sh)
  RESULT=$(mktemp -p "$PRIV" .onlinesalud-calendar-sync-read.XXXXXXXX)
  chmod 600 "$NEW" "$RESULT"
  write_env_file "$NEW"
  chown "$SITE_USER:$group" "$NEW" "$RESULT"
  write_checker "$CHECKER"

  echo "paso lectura_usuario"
  if ! run_as_site_user "$CHECKER" "$NEW" "$RESULT"; then
    stop "el usuario $SITE_USER no pudo leer el archivo nuevo; no se reemplazó $ENVF"
  fi
  if ! compare_result; then
    stop "la lectura del usuario $SITE_USER no coincide con la configuración efectiva; no se reemplazó $ENVF"
  fi
  echo "lectura del usuario del sitio: ok"

  if [ "$MODE" = check ]; then
    echo "comprobación ok; no se reemplazó el archivo"
    exit 0
  fi

  if [ -f "$ENVF" ]; then
    BAK=$ENVF.bak.$(date -u +%Y%m%dT%H%M%S)
    cp -a "$ENVF" "$BAK"
    chown "$SITE_USER:$group" "$BAK"
    chmod 600 "$BAK"
    echo "resguardo: $BAK"
  fi
  chown "$SITE_USER:$group" "$NEW"
  chmod 600 "$NEW"
  echo "paso reemplazo"
  mv -f "$NEW" "$ENVF"
  NEW=
  chmod 600 "$ENVF"
  chown "$SITE_USER:$group" "$ENVF"

  local wrapper_new
  wrapper_new=$(mktemp -p "$PRIV" .onlinesalud-calendar-sync.sh.XXXXXXXX)
  write_wrapper "$wrapper_new"
  chown "$SITE_USER:$group" "$wrapper_new"
  chmod 700 "$wrapper_new"
  grep -q 'accept-new-key' "$wrapper_new" && stop "el script de la tarea no debe usar --accept-new-key"
  mv -f "$wrapper_new" "$WRAPPER"
  if [ ! -e "$LOCKF" ]; then
    install -m 600 -o "$SITE_USER" -g "$group" /dev/null "$LOCKF"
  fi
  stat -c 'env %a %U:%G' "$ENVF"
  stat -c 'wrapper %a %U:%G' "$WRAPPER"
  echo "reemplazado"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
