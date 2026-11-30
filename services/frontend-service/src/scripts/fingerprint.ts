/**
 * Folds a vector into `cells` numbers: of each group of neighbours the one with the largest
 * absolute size, so peaks survive the compression. `cells` must divide the vector length.
 */
export function foldVector(vector: number[], cells: number): number[] {
	const group = vector.length / cells;

	return Array.from({ length: cells }, (_, cell) => {
		let strongest = 0;

		for (let k = 0; k < group; k++) {
			const value = vector[cell * group + k];

			if (Math.abs(value) > Math.abs(strongest)) {
				strongest = value;
			}
		}

		return strongest;
	});
}
