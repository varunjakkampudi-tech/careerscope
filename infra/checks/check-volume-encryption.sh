#!/usr/bin/env bash
# Deploy-time gate (Stage 4.02): prove the filesystems holding CareerScope
# data sit on encrypted volumes before the stack is allowed to serve.
#
# Application-layer encryption covers resume objects (CSR2) and parsed resume
# text (CSP1), but the database volume still holds derived resume fields,
# profile data and every other table, and the private volume holds the
# encryption key file. Host-volume encryption (LUKS or the cloud provider's
# encrypted volume) is therefore a deployment requirement, not an option.
# There is no production host yet, so this check cannot pass today; it exists
# so the first deployment cannot silently skip the requirement.
#
# Usage:
#   check-volume-encryption.sh [PATH ...]
# Paths default to $CAREERSCOPE_ENCRYPTED_PATHS (space-separated), then to the
# Docker data root and the private resume directory when set. Read-only: it
# inspects mount and block-device metadata and changes nothing.
set -u

paths=("$@")
if [ "${#paths[@]}" -eq 0 ] && [ -n "${CAREERSCOPE_ENCRYPTED_PATHS:-}" ]; then
  # shellcheck disable=SC2206
  paths=(${CAREERSCOPE_ENCRYPTED_PATHS})
fi
if [ "${#paths[@]}" -eq 0 ]; then
  paths=(/var/lib/docker)
  [ -n "${RESUME_STORAGE_DIRECTORY:-}" ] && paths+=("${RESUME_STORAGE_DIRECTORY}")
fi

fail=0
for path in "${paths[@]}"; do
  if [ ! -e "$path" ]; then
    echo "FAIL $path: path does not exist" >&2
    fail=1
    continue
  fi
  read -r source fstype <<<"$(findmnt -no SOURCE,FSTYPE --target "$path" 2>/dev/null)"
  if [ -z "${source:-}" ]; then
    echo "FAIL $path: could not determine backing mount" >&2
    fail=1
    continue
  fi
  case "$fstype" in
    ecryptfs | fscrypt)
      echo "OK   $path: filesystem-level encryption ($fstype on $source)"
      continue
      ;;
  esac
  # Walk the block-device ancestry (device -> parent -> ...) looking for a
  # dm-crypt (LUKS) layer. Cloud encrypted volumes present as plain devices
  # to the guest; those must be attested by the operator instead, see
  # docs/operations/DEPLOYMENT.md.
  device="$source"
  encrypted=0
  for _ in 1 2 3 4 5 6 7 8; do
    type="$(lsblk -no TYPE "$device" 2>/dev/null | head -n 1 | tr -d ' ')"
    if [ "$type" = "crypt" ]; then
      encrypted=1
      break
    fi
    parent="$(lsblk -no PKNAME "$device" 2>/dev/null | head -n 1 | tr -d ' ')"
    [ -z "$parent" ] && break
    device="/dev/$parent"
  done
  if [ "$encrypted" -eq 1 ]; then
    echo "OK   $path: LUKS-backed volume ($source, $fstype)"
  else
    echo "FAIL $path: no LUKS layer under $source ($fstype); host-volume encryption is a deploy-time gate" >&2
    fail=1
  fi
done

exit "$fail"
