const source = "^src/";
const testCode = "^tests/|(?:^|/)__tests__/|\\.(?:test|spec)\\.[cm]?[jt]sx?$";
const nodeModules = "(?:^|/)node_modules/";
const production = { path: source, pathNot: testCode };

module.exports = { source, testCode, nodeModules, production };
