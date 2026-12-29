// Maintainer-only build. The installed skill and the reader use no package manager.
const { buildSync } = require("esbuild");
const path = require("node:path");
const hl = require("highlight.js/lib/core");
const languages = [
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "dart",
  "diff",
  "dockerfile",
  "go",
  "graphql",
  "ini",
  "java",
  "javascript",
  "json",
  "kotlin",
  "lua",
  "markdown",
  "nginx",
  "php",
  "powershell",
  "protobuf",
  "python",
  "ruby",
  "rust",
  "scala",
  "sql",
  "swift",
  "typescript",
  "xml",
  "yaml",
];
const source = [
  'const hl = require("highlight.js/lib/core");',
  ...languages.map(
    (lang) => 'hl.registerLanguage("' + lang + '",require("highlight.js/lib/languages/' + lang + '"));',
  ),
  "module.exports = hl;",
].join("\n");
buildSync({
  stdin: { contents: source, resolveDir: __dirname },
  nodePaths: require("node:module").globalPaths,
  platform: "node",
  bundle: true,
  minify: true,
  supported: { "template-literal": false },
  format: "cjs",
  banner: { js: "// highlight.js " + hl.versionString + " | BSD-3-Clause | see LICENSE.txt" },
  outfile: path.join(__dirname, "../skills/answer-with-uml/vendor/highlight/highlight.cjs"),
});
