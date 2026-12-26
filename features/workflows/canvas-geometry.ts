import type { WorkflowNodePosition as Point } from "./graph-contract";

export const NODE_WIDTH = 168;
export const NODE_HEIGHT = 100;

// Choose ports on facing sides, even after dragging one node behind another.
// Separating the handles prevents a short connection from looping back on itself.
export function connectNodes(from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const vertical = Math.abs(dy) - NODE_HEIGHT > Math.abs(dx) - NODE_WIDTH;
  const sign = (vertical ? dy : dx) >= 0 ? 1 : -1;
  const u = vertical ? 0 : sign;
  const v = vertical ? sign : 0;
  const x1 = from.x + NODE_WIDTH / 2 + u * (NODE_WIDTH / 2 + 4);
  const y1 = from.y + NODE_HEIGHT / 2 + v * (NODE_HEIGHT / 2 + 4);
  const x2 = to.x + NODE_WIDTH / 2 - u * (NODE_WIDTH / 2 + 5);
  const y2 = to.y + NODE_HEIGHT / 2 - v * (NODE_HEIGHT / 2 + 5);
  const reach = Math.max(0, (u * (x2 - x1) + v * (y2 - y1)) * 0.53);
  const path = `M ${x1} ${y1} C ${x1 + u * reach} ${y1 + v * reach}, ${x2 - u * reach} ${y2 - v * reach}, ${x2} ${y2}`;
  return { path, x1, y1, x2, y2, vertical, rotation: vertical ? sign * 90 : sign < 0 ? 180 : 0 };
}

export function adjacentNode(points: Point[], index: number, key: string) {
  const axis = key === "ArrowLeft" || key === "ArrowRight" ? "x" : "y";
  const perpendicular = axis === "x" ? "y" : "x";
  const direction = key === "ArrowDown" || key === "ArrowRight" ? 1 : -1;
  let closest = -1;
  let best = Infinity;
  points.forEach((point, i) => {
    const forward = (point[axis] - points[index][axis]) * direction;
    const cross = Math.abs(point[perpendicular] - points[index][perpendicular]);
    const distance = forward + cross * 2;
    if (forward > 0 && distance < best) {
      closest = i;
      best = distance;
    }
  });
  return closest;
}
