#!/bin/bash
# Connects to fresh Ubuntu SSH hosts like the desktop app does. For disposable CI runners only: it
# adds host entries to ~/.ssh/config.
set -euo pipefail
version=$1
work=$(mktemp -d)
# The packaged app carries each archive with its checksum beside it.
archives=$work/archives
mkdir "$archives"
cp "$2"/*.tar.gz "$archives"
(cd "$archives" && for file in *.tar.gz; do sha256sum "$file" > "$file.sha256"; done)
ssh-keygen -q -t ed25519 -N '' -f "$work/key"
mkdir -p ~/.ssh
port=2300
for ubuntu in 18.04 24.04; do
  host="ubuntu-$ubuntu" port=$((port + 1))
  # openssh-server is what makes it an SSH host; full Ubuntu installs already have the rest.
  docker build -q -t "$host" - <<EOF
FROM ubuntu:$ubuntu
RUN apt-get update -qq && apt-get install -qq -y openssh-server libatomic1 git >/dev/null
RUN mkdir -p /run/sshd && useradd -m -s /bin/bash user && usermod -p '*' user && install -d -m 700 -o user /home/user/.ssh
CMD ["/usr/sbin/sshd", "-D", "-e"]
EOF
  docker run -d --init --name "$host" -p "127.0.0.1:$port:22" "$host"
  docker exec -i -u user "$host" sh -c 'umask 077; cat > ~/.ssh/authorized_keys' < "$work/key.pub"
  cat >> ~/.ssh/config <<EOF
Host $host
  HostName 127.0.0.1
  Port $port
  User user
  IdentityFile $work/key
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
  UserKnownHostsFile $work/known_hosts
EOF
  chmod 600 ~/.ssh/config
  for _ in $(seq 30); do ssh "$host" true 2>/dev/null && break; sleep 1; done
  ssh "$host" 'getconf GNU_LIBC_VERSION'
  # Twice: the first connection installs, the second one finds what is already running.
  for _ in 1 2; do
    node packages/ssh/src/hostInstall.smoke.ts "$host" "$version" "$archives" ||
      { docker logs --tail 20 "$host"; ssh "$host" 'find ~/.ntpo -name "*.log" -exec tail -n 40 {} +'; exit 1; }
  done
  ssh "$host" "~/.ntpo/runtime/ntpo/versions/$version/ntpo --version" | grep -Fx "ntpo v$version"
done

# On the oldest host, Node and the terminal library must work, and file search must be refused with
# the message that makes ntpo use its plain search.
node - "$work/node" <<'EOF'
const fs = require("node:fs");
import(process.cwd() + "/scripts/lib/linux-glibc-floor.ts").then(({ lowerLinuxGlibcFloor }) =>
  fs.writeFileSync(process.argv[2], lowerLinuxGlibcFloor(fs.readFileSync(process.execPath)), { mode: 0o755 }),
);
EOF
docker cp "$work/node" ubuntu-18.04:/usr/local/bin/node
# From a file: a script on stdin has a global __dirname, which misleads fff's own lookup.
ssh ubuntu-18.04 "cat > ~/check.cjs && cd ~/.ntpo/runtime/ntpo/versions/$version && node ~/check.cjs" <<'EOF'
const load = require("node:module").createRequire(process.cwd() + "/");
const { FileFinder } = load("@ff-labs/fff-node");
let refused = "";
try { FileFinder.ensureLoaded(); } catch (cause) { refused = String(cause); }
console.log("file search:", refused || "loaded");
if (!refused.includes("GLIBC_")) process.exit(1);
require("node:fs").statSync(".");
const terminal = load("node-pty").spawn("/bin/echo", ["terminal works"], {});
let output = "";
terminal.onData((data) => { output += data; });
terminal.onExit(() => { console.log(output.trim()); process.exit(output.includes("terminal works") ? 0 : 1); });
EOF
docker rm -f ubuntu-18.04 ubuntu-24.04 >/dev/null
