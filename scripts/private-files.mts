import { constants } from "node:fs";
import { lstat, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { isProjectId, parseAccount } from "../src/server/config.ts";

export class OperatorError extends Error {}

function fail() {
  throw new OperatorError(
    "Use a private, owner-only .private directory and regular files (0700 and 0600). Symlinks are not allowed.",
  );
}

function checkPermissions(stat: Awaited<ReturnType<typeof lstat>>) {
  if (
    process.platform !== "win32" &&
    (stat.uid !== process.getuid?.() || Number(stat.mode) & 0o077)
  )
    fail();
}

async function privatePath(file: string, directory: string) {
  if (!/^[a-z][a-z0-9-]+\.json$/.test(file)) fail();
  const parent = await lstat(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink()) fail();
  checkPermissions(parent);
  return join(directory, file);
}

export async function readRuntime(projectId: string, directory = ".private") {
  if (!isProjectId(projectId)) fail();
  const path = await privatePath(projectId + "-runtime.json", directory);
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink()) fail();
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const actual = await file.stat();
    if (
      !actual.isFile() ||
      actual.nlink !== 1 ||
      actual.size > 65_536 ||
      actual.ino !== stat.ino ||
      actual.dev !== stat.dev
    )
      fail();
    checkPermissions(actual);
    return parseAccount(await file.readFile("utf8"), projectId);
  } finally {
    await file.close();
  }
}

// Reserve the destination before requesting a key, so an existing file,
// invalid permissions or a symlink cannot lead to an extra remote credential.
export async function writePrivate(
  fileName: string,
  contents: () => Promise<string>,
  directory = ".private",
) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = await privatePath(fileName, directory);
  const file = await open(path, "wx", 0o600);
  let complete = false;
  try {
    const value = await contents();
    await file.writeFile(value, "utf8");
    await file.sync();
    complete = true;
  } finally {
    await file.close();
    if (!complete) await unlink(path);
  }
  return path;
}
