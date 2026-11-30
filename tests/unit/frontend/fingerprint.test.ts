import { expect, test } from '@playwright/test';
import { foldVector } from '../../../services/frontend-service/src/scripts/fingerprint';

test.describe('folding a vector for the fingerprint', () => {
	test('each cell keeps the neighbour with the largest absolute size, sign included', () => {
		expect(foldVector([0.1, -0.5, 0.2, 0.3, -0.1, 0.05, 0.4, -0.45], 4)).toEqual([
			-0.5, 0.3, -0.1, -0.45,
		]);
	});

	test('as many cells as numbers changes nothing, one cell keeps the peak', () => {
		const vector = [0.3, -0.2, 0.1, -0.9];

		expect(foldVector(vector, 4)).toEqual(vector);
		expect(foldVector(vector, 1)).toEqual([-0.9]);
	});
});
