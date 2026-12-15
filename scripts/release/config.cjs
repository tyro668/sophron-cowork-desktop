// Load one explicit config. Passing an object merges electron-builder.yml as well,
// which copies bundled runtimes twice and collides on symlinks.
const config = require('../../electron-builder.config.cjs');
const { version } = require('../../package.json');
const { artifactName } = require('../sophron-brand.cjs').getBrand();
// Keep the developer signing/update configuration out of public, ad-hoc builds.
delete config.afterAllArtifactBuild;
config.publish = null;
config.mac.identity = '-';
config.mac.gatekeeperAssess = false;
config.mac.notarize = false;
config.linux.maintainer = 'Sophron contributors';
config.linux.category = 'Office';
config.linux.artifactName = `${artifactName}-${version}-linux-${process.arch}` + '.${ext}';
config.extraMetadata.homepage = `https://github.com/${process.env.GITHUB_REPOSITORY}`;
config.extraMetadata.repository = config.extraMetadata.homepage;
// Only official public installers opt into this repository's GitHub channel.
config.extraMetadata.githubUpdates =
  process.env.GITHUB_REPOSITORY === 'tyro668/sophron-cowork-desktop' &&
  artifactName === 'sophron-cn';
config.compression = 'normal';
module.exports = config;
