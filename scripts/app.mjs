import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const PORT = 3000;
const URL = `http://localhost:${PORT}`;

// Listen on this computer only, so nobody else on the network can open the
// app (it has no login). The Cloudflare Tunnel in docs/HOUSEHOLD.md still
// works because cloudflared runs on this machine. Set FINANCE_HOST=0.0.0.0 to
// answer on the home network again.
const HOST = process.env.FINANCE_HOST || "127.0.0.1";

// A second book (see docs/BOOKS.md) runs as its own server on the next port,
// with its own database. It starts only once `npm run book:business` has
// created data/business.db, so a single-book install behaves as before.
const BUSINESS_PORT = 3001;
const BUSINESS_DB =
  process.env.FINANCE_BUSINESS_DB ?? path.join("data", "business.db");
const hasBusiness = fs.existsSync(BUSINESS_DB);
const books = [
  {
    name: "Personal",
    port: PORT,
    env: hasBusiness
      ? {
          FINANCE_BOOK: "personal",
          FINANCE_OTHER_BOOK_PORT: String(BUSINESS_PORT),
        }
      : {},
  },
];
if (hasBusiness)
  books.push({
    name: "Business",
    port: BUSINESS_PORT,
    env: {
      FINANCE_BOOK: "business",
      FINANCE_DB: BUSINESS_DB,
      FINANCE_OTHER_BOOK_PORT: String(PORT),
    },
  });
// Both books sync through one SimpleFIN connection, so they share its daily
// request count.
const shared = hasBusiness
  ? {
      FINANCE_SIMPLEFIN_COUNTER:
        process.env.FINANCE_SIMPLEFIN_COUNTER ??
        path.join("data", "simplefin-requests.json"),
    }
  : {};

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(args) {
  return new Promise((res, rej) => {
    const p = spawn(npm, args, {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    p.on("exit", (c) =>
      c === 0 ? res() : rej(new Error(`${args.join(" ")} exited ${c}`)),
    );
  });
}
const ping = (port = PORT) =>
  new Promise((res) =>
    http
      .get(`http://127.0.0.1:${port}`, (r) =>
        res(r.statusCode === 200 || r.statusCode === 307),
      )
      .on("error", () => res(false)),
  );

function openBrowser() {
  const candidates =
    process.platform === "win32"
      ? [
          "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
          `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
        ]
      : [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
        ];
  const exe = candidates.find((c) => fs.existsSync(c));
  if (!exe) {
    console.log(`Open ${URL} in your browser.`);
    return;
  }
  spawn(exe, [`--app=${URL}`, "--window-size=1400,900"], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

const WATCHED = ["src", "package.json", "next.config.ts"];

/** Newest mtime under the given files/directories, 0 if none exist. */
function newestMtime(targets) {
  let newest = 0;
  const visit = (target) => {
    let st;
    try {
      st = fs.statSync(target);
    } catch {
      return; // deleted or unreadable: nothing to compare
    }
    if (st.isDirectory()) {
      for (const entry of fs.readdirSync(target))
        visit(path.join(target, entry));
    } else if (st.mtimeMs > newest) {
      newest = st.mtimeMs;
    }
  };
  for (const t of targets) visit(t);
  return newest;
}

/**
 * `next start` serves whatever is in .next, so a stale build silently shows
 * yesterday's app. Rebuild when there is no build at all, or when any source
 * file is newer than the one we have.
 */
function needsBuild() {
  let builtAt;
  try {
    builtAt = fs.statSync(path.join(".next", "BUILD_ID")).mtimeMs;
  } catch {
    return true;
  }
  return newestMtime(WATCHED) > builtAt;
}

// Closing the app window does not stop the server, so a second `npm run app`
// (from another terminal, or after closing the window) just reopens the window.
const down = [];
for (const b of books) if (!(await ping(b.port))) down.push(b);
if (down.length === 0) {
  console.log(`Finance is already running at ${URL}. Opening a window.`);
  openBrowser();
  process.exit(0);
}

if (needsBuild()) await run(["run", "build"]);
const servers = down.map((b) =>
  spawn(npm, ["run", "start", "--", "-H", HOST, "-p", String(b.port)], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...shared, ...b.env },
  }),
);

function stopServers() {
  for (const server of servers) {
    if (process.platform === "win32" && server.pid) {
      spawn("taskkill", ["/pid", String(server.pid), "/t", "/f"], {
        stdio: "ignore",
      });
    } else {
      server.kill();
    }
  }
}
process.on("SIGINT", () => {
  stopServers();
  setTimeout(() => process.exit(0), 300);
});
process.on("SIGTERM", () => {
  stopServers();
  setTimeout(() => process.exit(0), 300);
});
for (const b of down)
  for (let i = 0; i < 60 && !(await ping(b.port)); i++)
    await new Promise((r) => setTimeout(r, 500));
openBrowser();
const where = books
  .map((b) => `${b.name}: http://localhost:${b.port}`)
  .join("\n");
console.log(
  `\nFinance is running.\n${where}\nClosed the window? Run \`npm run app\` again to reopen it.\nPress Ctrl-C here to stop the server${servers.length > 1 ? "s" : ""}.`,
);
