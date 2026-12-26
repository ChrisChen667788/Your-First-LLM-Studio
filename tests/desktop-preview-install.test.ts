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
