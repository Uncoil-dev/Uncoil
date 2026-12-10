type TreeNode = { id: string; children: TreeNode[] };

/** Ids of steps that have at least one failed step below them, so a folded row can still show that something failed inside. */
export function idsWithFailedDescendant(roots: TreeNode[], isFailedId: (id: string) => boolean): Set<string> {
  const out = new Set<string>();
  // Iterative post-order walk so deep traces cannot overflow the call stack.
  const stack: { node: TreeNode; visited: boolean }[] = roots.map((node) => ({ node, visited: false }));
  const failedBelow = new Map<string, boolean>();
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (!top.visited) {
      top.visited = true;
      for (const child of top.node.children) stack.push({ node: child, visited: false });
      continue;
    }
    stack.pop();
    const hit = top.node.children.some((child) => failedBelow.get(child.id) || isFailedId(child.id));
    failedBelow.set(top.node.id, hit);
    if (hit) out.add(top.node.id);
  }
  return out;
}
