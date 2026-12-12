import type { ParsedArgs } from './args';
import { listFlag } from './args';
import type { JsonSpec } from './playwright-list';
import { collectSpecs, listTestInventory } from './playwright-list';

/**
 * Validates the tagging convention for execution classification: every test
 * must carry a layer tag matching its top-level folder (web/api/flows) and a
 * classification tag (smoke/regression), and the layer/project pairing must
 * be consistent (web+flow -> chrome & edge; api -> api only). For BDD
 * projects, tags come from the .feature files (Feature/Scenario/Examples).
 */

export interface LayerRule {
  /** Top-level folder under testDir (for BDD: under the features root). */
  folder: string;
  /** Required tag (without @). */
  tag: string;
  /** Projects every test in this layer must be scheduled on. */
  projects: readonly string[];
}

export const DEFAULT_LAYER_RULES: readonly LayerRule[] = [
  { folder: 'web', tag: 'web', projects: ['chrome', 'edge'] },
  { folder: 'flows', tag: 'flow', projects: ['chrome', 'edge'] },
  { folder: 'api', tag: 'api', projects: ['api'] },
];

export const DEFAULT_CLASSIFICATION_TAGS: readonly string[] = ['smoke', 'regression'];

interface GroupedSpec {
  file: string;
  title: string;
  tags: string[];
  projects: Set<string>;
}

// Playwright's JSON report has one top-level suite PER PROJECT, so the same
// spec (file+title) appears once per project with only that project in its
// `tests` array — group by file+title to get the full set of projects a
// given test is actually scheduled on.
function groupSpecs(specs: JsonSpec[]): Map<string, GroupedSpec> {
  const grouped = new Map<string, GroupedSpec>();
  for (const spec of specs) {
    const key = `${spec.file}::${spec.title}`;
    const projects = spec.tests.map((test) => test.projectName);
    const existing = grouped.get(key);
    if (existing) {
      for (const project of projects) {
        existing.projects.add(project);
      }
    } else {
      grouped.set(key, { file: spec.file, title: spec.title, tags: spec.tags ?? [], projects: new Set(projects) });
    }
  }
  return grouped;
}

export function findMetadataProblems(
  specs: JsonSpec[],
  layerRules: readonly LayerRule[] = DEFAULT_LAYER_RULES,
  classificationTags: readonly string[] = DEFAULT_CLASSIFICATION_TAGS,
): { problems: string[]; testCount: number } {
  const grouped = groupSpecs(specs);
  const layerTags = layerRules.map((rule) => rule.tag);
  const problems: string[] = [];

  for (const spec of grouped.values()) {
    const tags = new Set(spec.tags.map((tag) => tag.replace(/^@/, '')));
    const [topLevelDir] = spec.file.split('/');
    const layer = layerRules.find((rule) => rule.folder === topLevelDir);
    const location = `${spec.file} > ${spec.title}`;

    if (!layer) {
      problems.push(`${location}: file is not under a recognized {${layerRules.map((rule) => rule.folder).join(',')}} folder`);
      continue;
    }
    const matchingLayerTags = layerTags.filter((tag) => tags.has(tag));
    if (matchingLayerTags.length === 0) {
      problems.push(`${location}: missing "@${layer.tag}" layer tag`);
    } else if (matchingLayerTags.length > 1 || !matchingLayerTags.includes(layer.tag)) {
      problems.push(`${location}: layer tag(s) [${matchingLayerTags.join(', ')}] don't match its folder ("${layer.tag}")`);
    }
    if (!classificationTags.some((tag) => tags.has(tag))) {
      problems.push(`${location}: missing a classification tag (@${classificationTags.join('/@')})`);
    }

    const missingProjects = layer.projects.filter((project) => !spec.projects.has(project));
    if (missingProjects.length > 0) {
      problems.push(`${location}: not scheduled on expected project(s): ${missingProjects.join(', ')}`);
    }
  }

  return { problems, testCount: grouped.size };
}

export async function checkTestMetadata(args: ParsedArgs): Promise<number> {
  const report = listTestInventory({ runBddgen: !args.flags.has('skip-bddgen') });
  const specs = report.suites.flatMap((suite) => collectSpecs(suite));
  const classificationTags = listFlag(args, 'classification-tags', DEFAULT_CLASSIFICATION_TAGS);
  const { problems, testCount } = findMetadataProblems(specs, DEFAULT_LAYER_RULES, classificationTags);

  if (problems.length > 0) {
    console.error(`[check-test-metadata] ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    return 1;
  }

  console.log(`[check-test-metadata] all ${testCount} test(s) have valid layer/classification tags and project coverage`);
  return 0;
}
