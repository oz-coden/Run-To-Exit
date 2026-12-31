import { build } from "vite";
import fs from "node:fs";
const root = process.cwd();
const mode = process.argv.includes("--sync")
  ? "sync"
  : process.argv.includes("--roles")
    ? "roles"
    : "crew";
const preview = { sync: "Chapter4", roles: "Chapter3", crew: "Crew" }[mode];
const { output } = await build({
  configFile: false,
  root,
  resolve: {
    alias: {
      "./campaign":
        root +
        (mode === "crew"
          ? "/tests/fixtures/crew.ts"
          : `/scripts/${mode}-preview.ts`),
    },
  },
  mode,
  build: {
    target: "es2022",
    assetsInlineLimit: 100000,
    cssCodeSplit: false,
    write: false,
    reportCompressedSize: false,
    rolldownOptions: {
      input: root + "/src/main.ts",
      output: { codeSplitting: false, format: "es" },
    },
  },
});
const chunks = output.filter((c) => c.type === "chunk");
if (chunks.length !== 1) throw Error("chunks");
const css = output
  .filter((c) => c.fileName.endsWith(".css"))
  .map((c) => c.source)
  .join("\n");
const inline = (s) => s.replace(/<\/script/gi, "<\\/script");
const html = fs
  .readFileSync("index.html", "utf8")
  .replace("</head>", () => "<style>" + css + "</style></head>")
  .replace(
    '<script type="module" src="/src/main.ts"></script>',
    () =>
      '<script type="module">' +
      inline(chunks[0].code) +
      '</script><script type="text/plain">' +
      inline(fs.readFileSync("dist/THIRD-PARTY-NOTICES.txt", "utf8")) +
      "</script>",
  );
fs.mkdirSync("crew-preview", { recursive: true });
fs.writeFileSync(`crew-preview/Run-To-Exit-${preview}.html`, html);
