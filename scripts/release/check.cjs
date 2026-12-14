const assert = require('node:assert/strict');
const { version } = require('../../package.json');
const { GITHUB_REF_TYPE, GITHUB_REF_NAME } = process.env;
assert.equal(process.argv[2], `${process.platform}-${process.arch}`, 'Use a native runner');
assert.match(version, /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/);
if (GITHUB_REF_TYPE === 'tag') {
  assert.equal(GITHUB_REF_NAME, `v${version}`, 'Tag must match package.json');
}
console.log(`Building ${version} on ${process.platform}-${process.arch}, Node ${process.version}`);
