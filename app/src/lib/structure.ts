import type { Section } from '../db/types';

/** Узел дерева структуры: раздел, его уровень и вложенные подразделы. */
export interface StructureNode {
  section: Section;
  /** Уровень вложенности: 0 — глава/раздел верхнего уровня, 1 — подраздел, 2 — подпункт. */
  depth: number;
  children: StructureNode[];
}

/**
 * Строит дерево разделов всех уровней: корни — разделы без parentId (или с потерянным
 * родителем), дети — разделы, у которых parentId указывает на родителя. Внутри уровня
 * порядок — по полю order.
 */
export function buildStructureTree(sections: Section[]): StructureNode[] {
  const byParent = new Map<string | null, Section[]>();
  const ids = new Set(sections.map((section) => section.id));

  for (const section of sections) {
    const parent = section.parentId && ids.has(section.parentId) ? section.parentId : null;
    const list = byParent.get(parent) ?? [];
    list.push(section);
    byParent.set(parent, list);
  }

  const sortByOrder = (list: Section[]) => [...list].sort((a, b) => a.order - b.order);

  const build = (parent: string | null, depth: number): StructureNode[] =>
    sortByOrder(byParent.get(parent) ?? []).map((section) => ({
      section,
      depth,
      children: build(section.id, depth + 1),
    }));

  return build(null, 0);
}

/** Плоский обход дерева в порядке отображения (для списков и подсчётов). */
export function flattenStructure(nodes: StructureNode[]): StructureNode[] {
  const result: StructureNode[] = [];
  const walk = (list: StructureNode[]) => {
    for (const node of list) {
      result.push(node);
      walk(node.children);
    }
  };
  walk(nodes);
  return result;
}
