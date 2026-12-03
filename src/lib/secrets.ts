import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "./db";

const SERVICE = "revision-brief";
const ACCOUNT = "master-key";

function run(cmd: string, args: string[], input?: string) {
  const r = spawnSync(cmd, args, { input, encoding: "utf8", timeout: 15000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function readKeyring(): string | null {
  if (process.platform === "linux") return run("secret-tool", ["lookup", "service", SERVICE, "account", ACCOUNT]);
  if (process.platform === "darwin") return run("security", ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"]);
  if (process.platform === "win32") {
    const file = join(dataDir(), "master-key.dpapi");
    if (!existsSync(file)) return null;
    const blob = readFileSync(file, "utf8");
    return run("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String('${blob}'), $null, 'CurrentUser'))`]);
  }
  return null;
}

function writeKeyring(secret: string): boolean {
  if (process.platform === "linux") return run("secret-tool", ["store", "--label=Revision Brief credentials key", "service", SERVICE, "account", ACCOUNT], secret) !== null;
  if (process.platform === "darwin") return run("security", ["add-generic-password", "-U", "-s", SERVICE, "-a", ACCOUNT, "-w", secret]) !== null;
  if (process.platform === "win32") {
    const blob = run("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String('${secret}'), $null, 'CurrentUser'))`]);
    if (!blob) return false;
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(join(dataDir(), "master-key.dpapi"), blob, { mode: 0o600 });
    return true;
  }
  return false;
}

let cached: Buffer | null = null;

export function masterKey(): Buffer | null {
  if (cached) return cached;
  let secret = readKeyring();
  if (!secret) {
    const fresh = randomBytes(32).toString("base64");
    if (!writeKeyring(fresh)) return null;
    secret = readKeyring();
  }
  if (!secret) return null;
  cached = Buffer.from(secret, "base64");
  return cached.length === 32 ? cached : null;
}

export const keyringAvailable = () => masterKey() !== null;

export function encrypt(plaintext: string): Uint8Array {
  const key = masterKey();
  if (!key) throw new Error("No OS keyring is available to protect credentials (install libsecret / gnome-keyring on Linux).");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return new Uint8Array(Buffer.concat([iv, c.getAuthTag(), body]));
}

export function decrypt(data: Uint8Array): string {
  const key = masterKey();
  if (!key) throw new Error("No OS keyring is available to read credentials.");
  const buf = Buffer.from(data);
  const d = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

export const credentialEncryption = {
  id: "revision-brief-keyring-aes256gcm-v1",
  isAvailable: keyringAvailable,
  encrypt,
  decrypt,
};
