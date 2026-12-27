import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readPreviewIdentity } from "@/features/desktop/preview-identity";

test("only an embedded decision preview exposes the build number, not the package path", t => {
  const dir = mkdtempSync(join(tmpdir(), "studio preview "));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const file = join(dir, "manifest.json");
  const identity = {version:"1.5.1-decision-preview", buildId:"0123456789abcdef"};
  const manifest = {schemaVersion:"desktop.embedded-release-manifest.v1",
    ...identity, package:{embeddedApp:true, appPath:dir}};
  assert.equal(readPreviewIdentity(file),null);
  writeFileSync(file, JSON.stringify(manifest));
  assert.deepEqual(readPreviewIdentity(file),identity);
  for (const change of [{version:"1.1.0-rc.2"},{buildId:"old"},{package:{}},{schemaVersion:"unknown"}]) {
    writeFileSync(file, JSON.stringify({...manifest,...change}));
    assert.equal(readPreviewIdentity(file),null);
  }
});

test("development preview identity accepts only the supported numeric developer suffix", t => {
  const dir = mkdtempSync(join(tmpdir(), "studio-version-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "manifest.json");
  const buildId = "0123456789abcdef";
  for (const version of ["5.24.0-dev.5-decision-preview","5.24.0-dev.0-decision-preview",
      "5.24.0-dev.5", "5.24.0-dev.5/invalid-decision-preview"]) {
    writeFileSync(file, JSON.stringify({
      version, buildId, schemaVersion:"desktop.embedded-release-manifest.v1", package:{embeddedApp:true}
    }));
    assert.deepEqual(readPreviewIdentity(file), version === "5.24.0-dev.5-decision-preview" ? { version,buildId } : null);
  }
});
