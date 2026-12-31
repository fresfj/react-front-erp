const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');
const config = getDefaultConfig(projectRoot);

config.watchFolders = [
  path.resolve(workspaceRoot, 'packages/erp-core'),
  path.resolve(workspaceRoot, 'packages/design-tokens'),
];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
config.resolver.extraNodeModules = {
  '@erp/core': path.resolve(workspaceRoot, 'packages/erp-core/src'),
  '@erp/design-tokens': path.resolve(workspaceRoot, 'packages/design-tokens/src'),
};

module.exports = config;
