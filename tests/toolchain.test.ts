import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Packages that must move in lockstep.
 *
 * Both of these are pinned exactly in package.json, and dependabot opens one PR
 * per package by default — so it will happily raise one half of a pair and leave
 * the other behind. Neither resulting failure names the real cause:
 *
 * - react 19.2.8 against react-dom 19.2.4 broke all 19 component suites, because
 *   react-dom reaches into react internals that are only guaranteed to match
 *   within an exact version.
 * - @playwright/test 1.62.0 against playwright 1.59.1 produced "Playwright Test
 *   did not expect test() to be called here" and then "No tests found" — the
 *   runner and the test file had each loaded a different copy.
 *
 * `.github/dependabot.yml` groups each family so they are raised together. This
 * asserts the property that grouping is there to preserve, so a split still
 * fails by name if it arrives another way — a hand edit, or a group that stops
 * matching after a rename.
 */

const LOCKSTEP_FAMILIES: ReadonlyArray<readonly string[]> = [
  ["react", "react-dom"],
  ["@types/react", "@types/react-dom"],
  ["playwright", "@playwright/test"],
];

const repoRoot = resolve(__dirname, "..");

type PackageJson = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const pkg = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as PackageJson;
const declared: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };

describe("version-locked dependency families", () => {
  it.each(LOCKSTEP_FAMILIES.map((family) => [family.join(" + "), family] as const))(
    "%s declare the same version range",
    (_label, family) => {
      const present = family.filter((name) => declared[name] !== undefined);
      // Only assert on families this project actually declares; a family that is
      // absent entirely is not a violation.
      if (present.length === 0) return;
      expect(present, `${family.join(" and ")} must be declared together`).toHaveLength(
        family.length,
      );

      const ranges = new Set(present.map((name) => declared[name]));
      expect(
        ranges.size,
        `${present.map((n) => `${n}@${declared[n]}`).join(", ")} must all declare the same ` +
          "range — a split version in this family fails in a way that never names the cause",
      ).toBe(1);
    },
  );
});

/**
 * TypeScript 7 (the native port) fails `next build` here: dependabot's 5.9 → 7.0
 * PR went red on the build job. Until Next supports it, dependabot must not
 * propose a major-7 bump; patch and minor 5.x updates still arrive.
 */
describe("dependabot", () => {
  const config = readFileSync(resolve(repoRoot, ".github/dependabot.yml"), "utf8");

  it("ignores TypeScript 7 and later", () => {
    const ignore = /-\s*dependency-name:\s*"typescript"\s*\n\s*versions:\s*\[\s*">=7"\s*\]/;
    expect(config).toMatch(ignore);
  });

  it("keeps TypeScript on a 5.x range", () => {
    expect(declared.typescript).toMatch(/^\^5(\.|$)/);
  });

  // Types that run ahead of the runtime describe APIs that are not there when
  // the code executes, and the compiler reports nothing.
  it("keeps @types/node on the Node major that ci.yml installs", () => {
    const workflow = readFileSync(resolve(repoRoot, ".github/workflows/ci.yml"), "utf8");
    const majors = [...workflow.matchAll(/node-version:\s*(\d+)/g)].map((m) => Number(m[1]));
    expect(majors.length, "ci.yml must pin node-version").toBeGreaterThan(0);
    expect(new Set(majors).size, `ci.yml pins conflicting Node majors: ${majors}`).toBe(1);

    const typesMajor = Number(/^\^?(\d+)/.exec(declared["@types/node"] ?? "")?.[1]);
    expect(
      typesMajor,
      `@types/node ${declared["@types/node"]} must match the Node ${majors[0]} ci.yml installs`,
    ).toBe(majors[0]);
  });

  it("ignores @types/node majors", () => {
    const ignore =
      /-\s*dependency-name:\s*"@types\/node"\s*\n\s*update-types:\s*\[\s*"version-update:semver-major"\s*\]/;
    expect(config).toMatch(ignore);
  });
});

/**
 * Biome 2.6's `biome migrate` rewrites `"rules": { "recommended": true }` as
 * `"rules": { "preset": "none" }`, which turns every lint rule off. `pnpm lint`
 * then passes on anything, and nothing reports it. The schema must still move
 * with the CLI on each Biome bump, so this pins the property a migrate can
 * silently break.
 */
describe("biome", () => {
  const biome = JSON.parse(readFileSync(resolve(repoRoot, "biome.json"), "utf8")) as {
    linter?: { enabled?: boolean; rules?: { preset?: string; recommended?: boolean } };
  };

  it("keeps the recommended lint rules on", () => {
    expect(biome.linter?.enabled).toBe(true);
    const rules = biome.linter?.rules ?? {};
    expect(rules.preset ?? "recommended", "linter.rules.preset").toBe("recommended");
    expect(rules.recommended, "linter.rules.recommended").not.toBe(false);
  });
});
