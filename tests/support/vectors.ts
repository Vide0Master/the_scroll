export const MODEL = 'scroll-student-v4-q8';
export const SIZE = 384;

/** A unit-length vector pointing mostly along `axis`, a little along `side`. */
export function unit(axis: number, side = axis, tilt = 0): number[] {
	const vector = Array<number>(SIZE).fill(0);
	vector[axis] = 1;
	vector[side] += tilt;
	const norm = Math.hypot(...vector);
	return vector.map((x) => x / norm);
}
